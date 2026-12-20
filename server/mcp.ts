// The remote MCP server: one Streamable HTTP endpoint for Claude Code and Codex. It holds
// no state and no secret: each request carries the user's OAuth access token from
// Supabase's OAuth 2.1 server, and every query runs with that token, so RLS applies.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../src/db/database.types.ts';
import * as board from '../src/db/board.ts';
import { cardLink, parseCardRef } from '../src/domain/card-ref.ts';

export type McpConfig = {
  supabaseUrl: string;
  supabaseKey: string;
  /** The web app's origin, for card links. */
  appUrl: string;
  /** Logs one line per request and per tool call; see docs/debugging.md. */
  log?: (line: string) => void;
};

type Caller = { userId: string; clientId: string; db: board.Db };

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const failure = (message: string) => ({ ...text(message), isError: true });

function cardRef(ref: string): string {
  const id = parseCardRef(ref);
  if (!id) throw new board.BoardError(`not a card id or card link: ${ref}`);
  return id;
}

async function columnByName(db: board.Db, workspaceId: string, column: string): Promise<string> {
  const columns = await board.listColumns(db, workspaceId);
  const found = columns.find((c) => c.id === column || c.name.toLowerCase() === column.trim().toLowerCase());
  if (!found)
    throw new board.BoardError(`no column "${column}"; the columns are ${columns.map((c) => c.name).join(', ')}`);
  return found.id;
}

function tools(server: McpServer, caller: Caller, config: McpConfig): void {
  const { db } = caller;
  const link = (c: { workspace_id: string; id: string }) => cardLink(config.appUrl, c.workspace_id, c.id);
  const summary = (c: board.Card) => ({ id: c.id, title: c.title, column_id: c.column_id, link: link(c) });
  const run =
    <A>(name: string, fn: (args: A) => Promise<unknown>) =>
    async (args: A) => {
      const started = performance.now();
      try {
        const result = await fn(args);
        config.log?.(`tool ${name} ok ${Math.round(performance.now() - started)}ms client=${caller.clientId}`);
        return text(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        config.log?.(`tool ${name} error "${message}" client=${caller.clientId}`);
        return failure(message);
      }
    };

  server.registerTool(
    'list_workspaces',
    {
      description: 'The workspaces this client was granted, with their columns.',
      annotations: { readOnlyHint: true },
    },
    run('list_workspaces', async () =>
      Promise.all(
        (await board.listWorkspaces(db)).map(async (w) => ({
          id: w.id,
          name: w.name,
          columns: (await board.listColumns(db, w.id)).map((c) => c.name),
        })),
      ),
    ),
  );

  server.registerTool(
    'list_cards',
    {
      description: 'Every card of a workspace, grouped by column.',
      inputSchema: { workspace_id: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    run('list_cards', async ({ workspace_id }: { workspace_id: string }) => {
      const [columns, cards] = await Promise.all([
        board.listColumns(db, workspace_id),
        board.listCards(db, workspace_id),
      ]);
      return columns.map((c) => ({ column: c.name, cards: cards.filter((k) => k.column_id === c.id).map(summary) }));
    }),
  );

  server.registerTool(
    'search_cards',
    {
      description: 'Cards whose title or description contains the query, newest change first.',
      inputSchema: { query: z.string().min(1), workspace_id: z.string().uuid().optional() },
      annotations: { readOnlyHint: true },
    },
    run('search_cards', async ({ query, workspace_id }: { query: string; workspace_id?: string | undefined }) =>
      (await board.searchCards(db, query, workspace_id)).map(summary),
    ),
  );

  server.registerTool(
    'read_card',
    {
      description:
        'A card in full: description, column, comments (handoffs included) and activity. Start here when ' +
        'given a card link as task context: the latest handoff says where to pick up.',
      inputSchema: { card: z.string().describe('The card id or its board link') },
      annotations: { readOnlyHint: true },
    },
    run('read_card', async ({ card }: { card: string }) => {
      const c = await board.readCard(db, cardRef(card));
      return {
        id: c.id,
        link: link(c),
        title: c.title,
        column: c.column?.name,
        description: c.description,
        comments: c.comments.map((m) => ({
          at: m.created_at,
          by: m.author?.display_name,
          via: m.client_name ?? 'web',
          kind: m.kind,
          body: m.body,
        })),
        activity: c.activity.map((a) => ({
          at: a.created_at,
          by: a.actor?.display_name,
          via: a.client_name ?? 'web',
          kind: a.kind,
        })),
      };
    }),
  );

  server.registerTool(
    'create_card',
    {
      description: 'Pins a new card, in the first column unless one is named.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        title: z.string().min(1).max(200),
        description: z.string().max(20000).optional(),
        column: z.string().optional().describe('A column name or id'),
      },
    },
    run(
      'create_card',
      async (a: {
        workspace_id: string;
        title: string;
        description?: string | undefined;
        column?: string | undefined;
      }) => {
        const columnId = a.column ? await columnByName(db, a.workspace_id, a.column) : undefined;
        const created = await board.createCard(db, {
          workspaceId: a.workspace_id,
          title: a.title,
          ...(a.description !== undefined ? { description: a.description } : {}),
          ...(columnId ? { columnId } : {}),
        });
        return summary(created);
      },
    ),
  );

  server.registerTool(
    'comment_on_card',
    {
      description:
        'Adds a comment. To hand the task off, fill `handoff`: what changed, what was decided, the branch ' +
        'or PR links, and the next step, so a fresh session can pick up from the card alone.',
      inputSchema: {
        card: z.string().describe('The card id or its board link'),
        body: z.string().min(1).max(20000).describe('The comment, or the handoff summary'),
        handoff: z
          .object({
            changed: z.array(z.string()),
            decided: z.array(z.string()),
            links: z.array(z.string()).describe('Branch, issue or pull request URLs'),
            next: z.string().min(1),
          })
          .optional(),
      },
    },
    run(
      'comment_on_card',
      async (a: {
        card: string;
        body: string;
        handoff?: { changed: string[]; decided: string[]; links: string[]; next: string } | undefined;
      }) => {
        const id = cardRef(a.card);
        const c = a.handoff
          ? await board.addHandoff(db, id, a.body, a.handoff)
          : await board.addComment(db, id, a.body);
        return { id: c.id, kind: c.kind, by: c.author?.display_name, via: c.client_name };
      },
    ),
  );

  server.registerTool(
    'move_card',
    {
      description: 'Moves a card to another column of its workspace.',
      inputSchema: {
        card: z.string().describe('The card id or its board link'),
        column: z.string().describe('A column name or id'),
      },
    },
    run('move_card', async ({ card, column }: { card: string; column: string }) => {
      const current = await board.readCard(db, cardRef(card));
      const moved = await board.moveCard(db, current.id, await columnByName(db, current.workspace_id, column));
      return summary(moved);
    }),
  );
}

// The header carries a fixed description: Supabase's error text could hold a quote or a line
// break, which would break the header (or make Response throw) and lose the discovery URL.
function unauthorized(origin: string): Response {
  return new Response(JSON.stringify({ error: 'invalid_token', error_description: 'authorization required' }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': `Bearer error="invalid_token", error_description="authorization required", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    },
  });
}

export function createMcpHandler(config: McpConfig): (req: Request) => Promise<Response> {
  const authServer = `${config.supabaseUrl.replace(/\/+$/, '')}/auth/v1`;

  const metadata = (origin: string) =>
    Response.json({
      resource: `${origin}/mcp`,
      authorization_servers: [authServer],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'email', 'profile'],
      resource_name: 'Punaise',
    });

  async function authenticate(req: Request): Promise<Caller | string> {
    const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!token) return 'no bearer token';
    const db = createClient<Database>(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    // getUser asks Supabase Auth, so an expired token or a revoked session fails here.
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return `token refused by Supabase Auth: ${error?.message ?? 'no user'}`;
    const claims = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as {
      client_id?: string;
    };
    // A web-session token has no client: refusing it keeps every MCP change attributable.
    if (!claims.client_id) return 'not an OAuth client token: authorize this client through the app';
    return { userId: data.user.id, clientId: claims.client_id, db };
  }

  return async (req: Request) => {
    const url = new URL(req.url);
    // Vercel may hand the function its own path (/api/mcp) after the rewrite from /mcp.
    if (url.pathname === '/api/mcp') url.pathname = '/mcp';
    const origin = url.origin;
    const started = performance.now();
    const done = (res: Response, note = '') => {
      config.log?.(
        `${req.method} ${url.pathname} ${res.status} ${Math.round(performance.now() - started)}ms ${note}`.trim(),
      );
      return res;
    };

    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return done(metadata(origin));
    if (url.pathname !== '/mcp') return done(new Response('not found', { status: 404 }));
    if (req.method !== 'POST') return done(new Response(null, { status: 405, headers: { allow: 'POST' } }));

    const caller = await authenticate(req);
    if (typeof caller === 'string') return done(unauthorized(origin), caller);

    // Stateless (no session id generator): a server and a transport per request, nothing kept.
    const server = new McpServer({ name: 'punaise', version: '0.0.0' });
    tools(server, caller, config);
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    const res = await transport.handleRequest(req);
    return done(res, `user=${caller.userId} client=${caller.clientId}`);
  };
}

export function configFromEnv(env: Record<string, string | undefined>, log?: (line: string) => void): McpConfig {
  const need = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`${key} is not set (see .env.example)`);
    return value;
  };
  return {
    supabaseUrl: need('SUPABASE_URL'),
    supabaseKey: need('SUPABASE_PUBLISHABLE_KEY'),
    appUrl: need('APP_URL'),
    ...(log ? { log } : {}),
  };
}
