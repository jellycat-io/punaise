// A debugging MCP client: the SDK's own OAuth flow (discovery from the 401, dynamic client
// registration, PKCE, a local callback) and every HTTP hop logged. Tokens persist in
// .cache/mcp-client.json (or MCP_STORE), so a second run skips the browser.
//   bun scripts/mcp-client.ts tools
//   bun scripts/mcp-client.ts call read_card '{"card":"<link>"}'
//   bun scripts/mcp-client.ts reset          (forget the client and its tokens)
// MCP_URL picks the server and MCP_STORE the token file, so a deployment keeps its own client;
// VERCEL_PROTECTION_BYPASS reaches a protected Vercel deployment and is sent to that server only.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const SERVER = new URL(process.env.MCP_URL ?? 'http://127.0.0.1:8787/mcp');
const STORE = process.env.MCP_STORE ?? '.cache/mcp-client.json';
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS;
const PORT = 8976;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const NAME = process.env.MCP_CLIENT_NAME ?? 'Punaise debug client';
// One state per run: the callback listener takes only the code that answers this run's
// authorization URL, so an older URL approved in the browser cannot reach the token exchange.
const STATE = crypto.randomUUID();

type Store = { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; verifier?: string };
const load = (): Store => (existsSync(STORE) ? (JSON.parse(readFileSync(STORE, 'utf8')) as Store) : {});
const save = (patch: Store) => {
  mkdirSync(dirname(STORE), { recursive: true });
  writeFileSync(STORE, JSON.stringify({ ...load(), ...patch }, null, 2));
};

const provider: OAuthClientProvider = {
  redirectUrl: REDIRECT,
  clientMetadata: {
    client_name: NAME,
    redirect_uris: [REDIRECT],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  },
  clientInformation: () => load().client,
  saveClientInformation: (client) => save({ client }),
  tokens: () => load().tokens,
  saveTokens: (tokens) => save({ tokens }),
  saveCodeVerifier: (verifier) => save({ verifier }),
  codeVerifier: () => load().verifier ?? '',
  state: () => STATE,
  redirectToAuthorization: (url) => console.error(`\n[auth] open this in a browser to authorize:\n${url.href}\n`),
};

// Every request the SDK makes, the OAuth ones included, with its status.
const traced: typeof fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (BYPASS && new URL(url).origin === SERVER.origin) {
      // Not followed across a redirect, which would carry the header to another host.
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set('x-vercel-protection-bypass', BYPASS);
      init = { ...init, headers, redirect: 'manual' };
    }
    const res = await fetch(input, init);
    const www = res.headers.get('www-authenticate');
    console.error(`[http] ${init?.method ?? 'GET'} ${url} -> ${res.status}${www ? `  www-authenticate: ${www}` : ''}`);
    return res;
  },
  { preconnect: fetch.preconnect },
);

function waitForCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: PORT,
      fetch(req) {
        const url = new URL(req.url);
        const code = url.searchParams.get('code');
        if (url.pathname !== '/callback') return new Response('not found', { status: 404 });
        if (url.searchParams.get('state') !== STATE) {
          console.error("[auth] ignored a callback without this run's state; open the latest URL");
          return new Response('This callback does not answer the latest authorization URL.', { status: 400 });
        }
        const denied = url.searchParams.get('error');
        if (denied) {
          setTimeout(() => {
            void server.stop();
            reject(new Error(`authorization refused: ${denied}`));
          }, 10);
          return new Response('Authorization refused.');
        }
        if (!code) return new Response('no code', { status: 400 });
        setTimeout(() => {
          void server.stop();
          resolve(code);
        }, 10);
        return new Response('Authorized. You can close this tab.');
      },
    });
  });
}

const make = () => new StreamableHTTPClientTransport(SERVER, { authProvider: provider, fetch: traced });

async function connect(): Promise<Client> {
  const client = new Client({ name: NAME, version: '0.0.0' });
  const transport = make();
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
    await transport.finishAuth(await waitForCode());
    const again = new Client({ name: NAME, version: '0.0.0' });
    await again.connect(make());
    return again;
  }
}

const [command = 'tools', tool, args = '{}'] = process.argv.slice(2);
if (command === 'reset') {
  rmSync(STORE, { force: true });
  console.log('forgot the client and its tokens');
  process.exit(0);
}
const client = await connect();
if (command === 'tools') {
  console.log((await client.listTools()).tools.map((t) => `${t.name}: ${t.description}`).join('\n'));
} else if (command === 'call' && tool) {
  const result = await client.callTool({ name: tool, arguments: JSON.parse(args) as Record<string, unknown> });
  for (const part of result.content as { type: string; text?: string }[]) console.log(part.text ?? part);
  if (result.isError) process.exitCode = 1;
} else {
  console.error('usage: bun scripts/mcp-client.ts tools | call <tool> <json args> | reset');
  process.exitCode = 2;
}
await client.close();
