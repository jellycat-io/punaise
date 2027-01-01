// The handoff slice end to end against local Supabase (`bun run test:db`): a web user pins
// a card, an OAuth client granted on that workspace reads it and hands off through MCP, and
// the grant limits every step. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import app from '../../package.json' with { type: 'json' };
import * as board from '../../src/db/board.ts';
import { listUsage } from '../../src/db/usage.ts';
import { EMPTY_VIEW } from '../../src/domain/card-filter.ts';
import { cardLink } from '../../src/domain/card-ref.ts';
import { createMcpHandler } from '../../server/mcp.ts';
import {
  DB_URL,
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  GITHUB_INGEST_SECRET,
  authorize,
  cleanUp,
  consentedClient,
  coverRepos,
  githubId,
  githubInstallation,
  join,
  registerClient,
  testUser,
  useIngestSecret,
  userClient,
} from './oauth-fixture.ts';

const APP = 'http://app.test';
type Tool = { isError?: boolean; content: { type: string; text: string }[] };

const call = async (c: Client, name: string, args: Record<string, unknown> = {}) =>
  (await c.callTool({ name, arguments: args })) as Tool;
/** The refusal's text, after asserting the call was refused: tests match it to the reason. */
const refusal = (r: Tool) => {
  expect(r.isError).toBe(true);
  return r.content[0]?.text ?? '';
};
const json = (r: Tool) => JSON.parse(r.content[0]?.text ?? 'null') as unknown;

const grantedClient = consentedClient;

describe.skipIf(process.env.PUNAISE_DB !== '1')('MCP handoff', () => {
  let server: ReturnType<typeof Bun.serve>;
  let base: string;
  const logs: string[] = [];
  /** What the GitHub App's refresh was asked, and what it does in the cache when asked. */
  const refreshes: { url: string; auth: string | null; body: unknown }[] = [];
  let onRefresh: (() => Promise<void>) | null = null;

  beforeAll(() => {
    const handle = createMcpHandler({
      supabaseUrl: SUPABASE_URL,
      supabaseKey: PUBLISHABLE_KEY,
      appUrl: APP,
      log: (l) => logs.push(l),
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        refreshes.push({
          url: String(input),
          auth: new Headers(init?.headers).get('authorization'),
          body: JSON.parse(String(init?.body)),
        });
        await onRefresh?.();
        return Response.json({ refreshed: 1 });
      }) as typeof fetch,
    });
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(() => server.stop(true));
  afterEach(cleanUp);

  async function connect(token: string): Promise<Client> {
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    return client;
  }
  test('a granted client reads the card by its link and hands off; the board shows who and through what', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow', 'salty-max/marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Fix the save migration' });
    const claude = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment', 'manage_cards']);
    const mcp = await connect(claude.token);
    expect(mcp.getServerVersion()).toMatchObject({ name: 'punaise', version: app.version });

    const listed = json(await call(mcp, 'list_workspaces')) as { name: string; repository: string | null }[];
    expect(listed.map((w) => [w.name, w.repository])).toEqual([['Marrow', 'salty-max/marrow']]);

    const read = json(await call(mcp, 'read_card', { card: cardLink(APP, marrow.id, card.id) })) as { title: string };
    expect(read.title).toBe('Fix the save migration');

    const handoff = await call(mcp, 'comment_on_card', {
      card: card.id,
      body: 'Migration runs; one test left.',
      handoff: {
        changed: ['save v3 reader'],
        decided: ['keep v2 files readable'],
        links: ['https://github.com/salty-max/marrow/pull/12'],
        next: 'Fix the failing roundtrip test',
      },
    });
    expect(handoff.isError).toBeFalsy();
    expect(json(await call(mcp, 'move_card', { card: card.id, column: 'Review' }))).toMatchObject({ id: card.id });
    expect(json(await call(mcp, 'archive_card', { card: card.id }))).toMatchObject({ id: card.id });
    expect(
      (json(await call(mcp, 'read_card', { card: card.id })) as { archived_at: string | null }).archived_at,
    ).not.toBeNull();

    // What the web board reads, with the web session.
    const seen = await board.readCard(max.db, card.id);
    expect(seen.column?.name).toBe('Review');
    expect(seen.comments).toHaveLength(1);
    expect(seen.comments[0]).toMatchObject({ kind: 'handoff', client_name: 'Claude Code', client_id: claude.clientId });
    expect(seen.comments[0]?.author?.display_name).toBe('max');
    expect(seen.comments[0]?.body).toContain('**Next step**\nFix the failing roundtrip test');
    expect(seen.activity.map((a) => [a.kind, a.client_name])).toEqual([
      ['card.created', null],
      ['comment.added', 'Claude Code'],
      ['link.added', 'Claude Code'],
      ['card.moved', 'Claude Code'],
      ['card.archived', 'Claude Code'],
    ]);
    expect(logs.some((l) => l.startsWith('tool comment_on_card ok'))).toBe(true);
  });

  test('blank text is refused like empty text, and padded text is stored trimmed', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Quiet' });
    const mcp = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment', 'create'])).token,
    );

    const empty = await call(mcp, 'comment_on_card', { card: card.id, body: '' });
    const blank = await call(mcp, 'comment_on_card', { card: card.id, body: ' \n\t ' });
    expect(refusal(empty)).toMatch(/Input validation error: .*expected string to have >=1 characters at body/);
    expect(blank.isError).toBe(true);
    expect(blank.content[0]?.text).toBe(empty.content[0]?.text);
    const handoff = (next: string, changed: string[] = []) => ({
      card: card.id,
      body: 'Done.',
      handoff: { changed, decided: [], links: [], next },
    });
    expect(refusal(await call(mcp, 'comment_on_card', handoff('  ')))).toMatch(
      /expected string to have >=1 characters at handoff.next/,
    );
    expect(refusal(await call(mcp, 'comment_on_card', handoff('Ship it', [' '])))).toMatch(
      /expected string to have >=1 characters at handoff.changed\[0\]/,
    );
    expect(refusal(await call(mcp, 'create_card', { workspace_id: marrow.id, title: ' \t' }))).toMatch(
      /expected string to have >=1 characters at title/,
    );
    expect((await board.readCard(max.db, card.id)).comments).toEqual([]);

    expect((await call(mcp, 'comment_on_card', { card: card.id, body: '  hi \n' })).isError).toBeFalsy();
    const created = json(await call(mcp, 'create_card', { workspace_id: marrow.id, title: '  Padded  ' })) as {
      title: string;
    };
    expect(created.title).toBe('Padded');
    expect((await call(mcp, 'comment_on_card', handoff(' Ship it ', [' save reader ']))).isError).toBeFalsy();
    const bodies = (await board.readCard(max.db, card.id)).comments.map((c) => c.body);
    expect(bodies[0]).toBe('hi');
    expect(bodies[1]).toContain('- save reader\n');
    expect(bodies[1]).toContain('**Next step**\nShip it');
  });

  test('a client sees nothing of a workspace it was not granted, and only does what it was granted', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const secret = await board.createWorkspace(max.db, 'Secret');
    const hidden = await board.createCard(max.db, { workspaceId: secret.id, title: 'Hidden' });
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Visible' });
    const codex = await grantedClient(max, 'Codex', marrow.id, ['read']);
    const mcp = await connect(codex.token);

    expect((json(await call(mcp, 'list_workspaces')) as { name: string }[]).map((w) => w.name)).toEqual(['Marrow']);
    expect(refusal(await call(mcp, 'read_card', { card: hidden.id }))).toMatch(
      /^read card: not found, or not granted$/,
    );
    expect(json(await call(mcp, 'search_cards', { query: 'Hidden' }))).toEqual([]);
    expect((await call(mcp, 'list_cards', { workspace_id: secret.id })).content[0]?.text).toBe('[]');
    expect(refusal(await call(mcp, 'comment_on_card', { card: card.id, body: 'hi' }))).toMatch(
      /^comment: not granted$/,
    );
    expect(refusal(await call(mcp, 'move_card', { card: card.id, column: 'Done' }))).toMatch(
      /^move card: not found, or not granted$/,
    );
    expect(refusal(await call(mcp, 'archive_card', { card: card.id }))).toMatch(
      /^archive card: not found, or not granted$/,
    );
    expect(refusal(await call(mcp, 'create_card', { workspace_id: marrow.id, title: 'x' }))).toMatch(
      /^create card: not granted$/,
    );

    // Another user's client, granted on its own workspace, still sees none of max's.
    const other = await testUser('other');
    const theirs = await board.createWorkspace(other.db, 'Theirs');
    const otherClient = await grantedClient(other, 'Claude Code', theirs.id, ['read', 'comment']);
    const otherMcp = await connect(otherClient.token);
    expect(refusal(await call(otherMcp, 'read_card', { card: card.id }))).toMatch(
      /^read card: not found, or not granted$/,
    );
  });

  test('the grant actions are read, create, comment, the three management grants, claim and report_usage', async () => {
    const db = new SQL(DB_URL);
    try {
      const [row] = await db`select enum_range(null::public.grant_action)::text as actions`;
      expect(row.actions).toBe('{read,create,comment,manage_cards,manage_board,claim,report_usage,manage_workspace}');
    } finally {
      await db.close();
    }
  });

  test('a client cannot grant itself access', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const secret = await board.createWorkspace(max.db, 'Secret');
    const client = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment', 'manage_cards', 'create']);
    const widened = await userClient(client.token)
      .from('mcp_grants')
      .insert({ client_id: client.clientId, client_name: 'x', workspace_id: secret.id, actions: ['read'] });
    expect(widened.error?.message).toMatch(/^new row violates row-level security policy for table "mcp_grants"$/);
  });

  test('card management edits a title and description, attributed to the client; without it, nothing changes', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Title' });
    const managing = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_cards'])).token,
    );
    const edited = await call(managing, 'update_card', { card: card.id, title: '  Renamed  ', description: 'Why' });
    expect(edited.isError).toBeFalsy();
    expect(json(edited)).toMatchObject({ title: 'Renamed', description: 'Why' });
    const after = await board.readCard(max.db, card.id);
    expect(after.activity.find((a) => a.kind === 'card.edited')?.client_name).toBe('Claude Code');
    expect(refusal(await call(managing, 'update_card', { card: card.id }))).toMatch(/^update card: nothing to change$/);

    const reading = await connect((await grantedClient(max, 'Codex', marrow.id, ['read', 'comment', 'create'])).token);
    expect(refusal(await call(reading, 'update_card', { card: card.id, title: 'Hijacked' }))).toMatch(
      /^update card: not found, or not granted$/,
    );
    expect((await board.readCard(max.db, card.id)).title).toBe('Renamed');
  });

  test('card fields over MCP: set at creation, changed by name, read back, and refused bad input', async () => {
    const max = await testUser('max', { user_name: 'max', full_name: 'Max' });
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const agent = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'create', 'manage_cards'])).token,
    );
    const [workspace] = json(await call(agent, 'list_workspaces')) as { members: { id: string }[] }[];
    expect(workspace?.members.map((m) => m.id)).toEqual([max.id]);

    const created = json(
      await call(agent, 'create_card', {
        workspace_id: marrow.id,
        title: 'Fields',
        priority: 'high',
        due: '2027-03-01',
        assignee: 'me',
        blocked_reason: 'Waiting on review',
      }),
    ) as { id: string };
    expect(created).toMatchObject({
      priority: 'high',
      due: '2027-03-01',
      blocked: true,
      blocked_reason: 'Waiting on review',
      assignee: { id: max.id },
    });

    const updated = await call(agent, 'update_card', {
      card: created.id,
      priority: 'low',
      due: null,
      assignee: null,
      blocked: false,
    });
    expect(json(updated)).toMatchObject({
      priority: 'low',
      due: null,
      assignee: null,
      blocked: false,
      blocked_reason: null,
    });
    // A reason given alone blocks the card.
    expect(json(await call(agent, 'update_card', { card: created.id, blocked_reason: 'Again' }))).toMatchObject({
      blocked: true,
      blocked_reason: 'Again',
    });
    expect(json(await call(agent, 'read_card', { card: created.id }))).toMatchObject({
      priority: 'low',
      blocked: true,
    });
    const [backlog] = json(await call(agent, 'list_cards', { workspace_id: marrow.id })) as { cards: unknown[] }[];
    expect(backlog?.cards[0]).toMatchObject({ id: created.id, priority: 'low' });

    expect(refusal(await call(agent, 'update_card', { card: created.id, due: '2027-02-30' }))).toMatch(
      /a calendar date, YYYY-MM-DD at due/,
    );
    expect(refusal(await call(agent, 'update_card', { card: created.id, priority: 'asap' }))).toMatch(
      /Invalid option: expected one of .* at priority/,
    );
    // By name, case ignored; a name two members share is refused with their ids.
    const ana = await testUser('ana', { user_name: 'ana' });
    await join(marrow.id, ana.id);
    expect(json(await call(agent, 'update_card', { card: created.id, assignee: 'ANA' }))).toMatchObject({
      assignee: { id: ana.id },
    });
    const twin = await testUser('ana', { user_name: 'ana' });
    await join(marrow.id, twin.id);
    const ambiguous = await call(agent, 'update_card', { card: created.id, assignee: 'ana' });
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.content[0]?.text).toContain(twin.id);
    const contradiction = await call(agent, 'update_card', { card: created.id, blocked: false, blocked_reason: 'x' });
    expect(contradiction.content[0]?.text).toContain('give one or the other');
    const born = await call(agent, 'create_card', {
      workspace_id: marrow.id,
      title: 'Both',
      blocked: false,
      blocked_reason: 'x',
    });
    expect(born.content[0]?.text).toContain('give one or the other');
    const stranger = await call(agent, 'update_card', { card: created.id, assignee: 'nobody' });
    expect(stranger.isError).toBe(true);
    expect(stranger.content[0]?.text).toContain('no member');
  });

  test('labels over MCP: the palette under board management, a card labelled by name', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const cardsOnly = await connect(
      (await grantedClient(max, 'Codex', marrow.id, ['read', 'create', 'manage_cards'])).token,
    );
    expect(refusal(await call(cardsOnly, 'create_label', { workspace_id: marrow.id, name: 'bug' }))).toMatch(
      /^create label: not granted$/,
    );

    const palette = await connect((await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_board'])).token);
    const bug = json(await call(palette, 'create_label', { workspace_id: marrow.id, name: 'bug', color: 'red' })) as {
      id: string;
    };
    await call(palette, 'create_label', { workspace_id: marrow.id, name: 'ui' });
    expect(
      json(await call(palette, 'update_label', { workspace_id: marrow.id, label: 'UI', color: 'blue' })),
    ).toMatchObject({ name: 'ui', color: 'blue' });
    expect(refusal(await call(palette, 'create_label', { workspace_id: marrow.id, name: 'x', color: 'teal' }))).toMatch(
      /Invalid option: expected one of .* at color/,
    );

    const created = json(
      await call(cardsOnly, 'create_card', { workspace_id: marrow.id, title: 'Labelled', labels: ['Bug', 'ui'] }),
    ) as { id: string; labels: { name: string }[] };
    expect(created.labels.map((l) => l.name).toSorted()).toEqual(['bug', 'ui']);
    const missing = await call(cardsOnly, 'create_card', { workspace_id: marrow.id, title: 'No', labels: ['nope'] });
    expect(missing.content[0]?.text).toContain('no label "nope"; the labels are bug, ui');

    const changed = json(
      await call(cardsOnly, 'update_card', { card: created.id, remove_labels: ['ui'], priority: 'high' }),
    ) as { labels: { id: string }[]; priority: string };
    expect(changed).toMatchObject({ labels: [{ id: bug.id }], priority: 'high' });
    // A label that does not exist changes nothing, the fields given with it included.
    const refused = await call(cardsOnly, 'update_card', { card: created.id, add_labels: ['nope'], priority: 'low' });
    expect(refusal(refused)).toMatch(/^no label "nope"; the labels are bug, ui$/);
    const read = json(await call(cardsOnly, 'read_card', { card: created.id })) as {
      labels: { name: string }[];
      priority: string;
    };
    expect(read).toMatchObject({ labels: [{ name: 'bug' }], priority: 'high' });
    const [listed] = json(await call(cardsOnly, 'list_cards', { workspace_id: marrow.id })) as {
      cards: { labels: { name: string }[] }[];
    }[];
    expect(listed?.cards[0]?.labels.map((l) => l.name)).toEqual(['bug']);
    const [found] = json(await call(cardsOnly, 'search_cards', { query: 'Labelled' })) as {
      labels: { name: string }[];
    }[];
    expect(found?.labels.map((l) => l.name)).toEqual(['bug']);

    expect(json(await call(palette, 'delete_label', { workspace_id: marrow.id, label: 'bug' }))).toMatchObject({
      deleted: { id: bug.id },
    });
    const [workspace] = json(await call(cardsOnly, 'list_workspaces')) as { labels: { name: string }[] }[];
    expect(workspace?.labels.map((l) => l.name)).toEqual(['ui']);
  });

  test('milestones over MCP: managed under board management, set on cards by name, filtered and read back', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const cardsOnly = await connect(
      (await grantedClient(max, 'Codex', marrow.id, ['read', 'create', 'manage_cards'])).token,
    );
    expect(refusal(await call(cardsOnly, 'create_milestone', { workspace_id: marrow.id, name: 'M1' }))).toMatch(
      /^create milestone: not granted$/,
    );

    const planner = await connect((await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_board'])).token);
    const m2 = json(await call(planner, 'create_milestone', { workspace_id: marrow.id, name: 'M2' })) as { id: string };
    const m1 = json(
      await call(planner, 'create_milestone', { workspace_id: marrow.id, name: 'M1', due: '2027-01-10' }),
    ) as { id: string };
    expect(
      json(await call(planner, 'update_milestone', { workspace_id: marrow.id, milestone: 'm1', after: null })),
    ).toMatchObject({ id: m1.id, name: 'M1', due: '2027-01-10', closed: false, done: 0, total: 0 });
    // A refused rename leaves the order as it was; a milestone can't go after itself.
    const clash = await call(planner, 'update_milestone', {
      workspace_id: marrow.id,
      milestone: 'M1',
      after: 'M2',
      name: 'm2',
    });
    expect(refusal(clash)).toMatch(/^update milestone: a milestone with that name is already in this workspace$/);
    const self = await call(planner, 'update_milestone', { workspace_id: marrow.id, milestone: 'M1', after: 'M1' });
    expect(self.content[0]?.text).toContain("can't go after itself");
    const order = json(await call(planner, 'list_milestones', { workspace_id: marrow.id })) as { name: string }[];
    expect(order.map((m) => m.name)).toEqual(['M1', 'M2']);

    const created = json(
      await call(cardsOnly, 'create_card', { workspace_id: marrow.id, title: 'In M1', milestone: 'M1' }),
    ) as { id: string; milestone: { id: string; name: string } };
    expect(created.milestone).toEqual({ id: m1.id, name: 'M1' });
    const looseCard = json(await call(cardsOnly, 'create_card', { workspace_id: marrow.id, title: 'Loose' })) as {
      id: string;
    };
    expect(json(await call(cardsOnly, 'update_card', { card: created.id, milestone: 'M2' }))).toMatchObject({
      milestone: { id: m2.id, name: 'M2' },
    });

    const [listed] = json(await call(cardsOnly, 'list_cards', { workspace_id: marrow.id, milestone: 'M2' })) as {
      cards: { title: string }[];
    }[];
    expect(listed?.cards.map((c) => c.title)).toEqual(['In M1']);
    const loose = json(await call(cardsOnly, 'search_cards', { query: 'o', milestone: 'none' })) as { title: string }[];
    expect(loose.map((c) => c.title)).toEqual(['Loose']);
    const unknown = await call(cardsOnly, 'list_cards', { workspace_id: marrow.id, milestone: 'M9' });
    expect(unknown.content[0]?.text).toContain('no milestone "M9"; the milestones are M1, M2');
    expect(json(await call(cardsOnly, 'read_card', { card: created.id }))).toMatchObject({
      milestone: { id: m2.id, name: 'M2' },
    });

    expect(
      json(await call(planner, 'update_milestone', { workspace_id: marrow.id, milestone: m2.id, closed: true })),
    ).toMatchObject({ closed: true, total: 1 });
    const [workspace] = json(await call(cardsOnly, 'list_workspaces')) as { milestones: { name: string }[] }[];
    expect(workspace?.milestones.map((m) => m.name)).toEqual(['M1']);
    const all = json(await call(cardsOnly, 'list_milestones', { workspace_id: marrow.id, include_closed: true })) as {
      name: string;
    }[];
    expect(all.map((m) => m.name)).toEqual(['M1', 'M2']);
    // A card keeps a milestone that closed, but none is put into it.
    const intoClosed = await call(cardsOnly, 'update_card', { card: looseCard.id, milestone: 'M2' });
    expect(intoClosed.content[0]?.text).toContain('closed');
    expect(json(await call(cardsOnly, 'update_card', { card: created.id, milestone: null }))).toMatchObject({
      milestone: null,
    });
  });

  test('claims over MCP: next_card picks and claims, read_card shows the own claim id, renew and release by it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, doing] = await board.listColumns(max.db, marrow.id);
    if (!backlog || !doing) throw new Error('a new workspace has four columns');
    const planner = await connect((await grantedClient(max, 'Planner', marrow.id, ['read', 'manage_board'])).token);
    const agent = await connect((await grantedClient(max, 'Claude Code', marrow.id, ['read', 'claim'])).token);
    const codex = await connect((await grantedClient(max, 'Codex', marrow.id, ['read', 'claim'])).token);

    const first = await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'First',
      columnId: doing.id,
      priority: 'high',
    });
    const second = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Second', columnId: doing.id });
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Stuck', columnId: doing.id, blocked: true });

    const none = await call(agent, 'next_card', { workspace_id: marrow.id });
    expect(none.content[0]?.text).toContain('no ready column');
    expect(
      json(await call(planner, 'update_column', { workspace_id: marrow.id, column: doing.name, ready: true })),
    ).toMatchObject({
      id: doing.id,
      ready: true,
    });

    const picked = json(await call(agent, 'next_card', { workspace_id: marrow.id, minutes: 60 })) as {
      card: { id: string; claim: { id: string; mine: boolean } };
      claim: { id: string; until: string };
      column: { id: string };
      column_rule: string;
    };
    expect(picked).toMatchObject({ card: { id: first.id }, column: { id: doing.id }, column_rule: 'marked' });
    expect(picked.card.claim).toMatchObject({ id: picked.claim.id, mine: true, client: 'Claude Code' });
    // Another client sees the claim without its id, and is refused it with the holder.
    const seen = json(await call(codex, 'read_card', { card: first.id })) as { claim: Record<string, unknown> };
    expect(seen.claim).toMatchObject({ holder: { id: max.id, name: 'max' }, client: 'Claude Code' });
    expect(seen.claim.id).toBeUndefined();
    const refused = await call(codex, 'claim_card', { card: first.id });
    expect(refused.content[0]?.text).toContain('already claimed by max through Claude Code');
    const listed = json(await call(codex, 'list_cards', { workspace_id: marrow.id })) as {
      cards: { id: string; claim: unknown }[];
    }[];
    expect(listed.flatMap((c) => c.cards).find((c) => c.id === first.id)?.claim).toMatchObject({
      client: 'Claude Code',
    });

    const claimed = json(await call(codex, 'claim_card', { card: second.id, minutes: 15 })) as {
      claim: { id: string };
    };
    const empty = json(await call(agent, 'next_card', { workspace_id: marrow.id })) as Record<string, unknown>;
    expect(empty).toMatchObject({ card: null, skipped: { blocked: 1, claimed: 2, assigned_to_others: 0, waiting: 0 } });

    const renewed = json(
      await call(agent, 'renew_claim', { card: first.id, claim_id: picked.claim.id, minutes: 120 }),
    ) as { claim: { id: string; until: string } };
    expect(renewed.claim.id).toBe(picked.claim.id);
    expect(Date.parse(renewed.claim.until)).toBeGreaterThan(Date.parse(picked.claim.until));
    const wrong = await call(agent, 'release_card', { card: second.id, claim_id: claimed.claim.id });
    expect(wrong.content[0]?.text).toContain('no longer yours');
    expect(json(await call(agent, 'release_card', { card: first.id, claim_id: picked.claim.id }))).toEqual({
      released: true,
    });
    expect(json(await call(agent, 'read_card', { card: first.id }))).toMatchObject({ claim: null });
    expect(refusal(await call(agent, 'claim_card', { card: first.id, minutes: 5 }))).toMatch(
      /expected number to be >=15 at minutes/,
    );
    // Asking for its own work, the agent is told the unassigned card is there, not someone else's.
    expect(json(await call(agent, 'next_card', { workspace_id: marrow.id, assignee: 'me' }))).toMatchObject({
      card: null,
      skipped: { blocked: 1, claimed: 1, assigned_to_others: 0, unassigned: 1 },
    });
    expect(
      (await call(planner, 'update_column', { workspace_id: marrow.id, column: backlog.name, done: true, ready: true }))
        .content[0]?.text,
    ).toContain("can't also be the done column");
    // The ready column becomes the done column in one call.
    expect(
      json(
        await call(planner, 'update_column', { workspace_id: marrow.id, column: doing.name, done: true, ready: false }),
      ),
    ).toMatchObject({ id: doing.id, done: true, ready: false });
  });

  test('token counts over MCP: the flag on a claim, the report hidden from the model, and refusals that say nothing', async () => {
    const max = await testUser('max');
    const ws = await board.createWorkspace(max.db, 'Stargate Command');
    const [, ready, , done] = await board.listColumns(max.db, ws.id);
    if (!ready || !done) throw new Error('a new workspace has four columns');
    await board.setReadyColumn(max.db, ws.id, ready.id);
    await board.setDoneColumn(max.db, ws.id, done.id);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Dial Abydos', columnId: ready.id });
    const agent = await connect(
      (await grantedClient(max, 'Claude Code', ws.id, ['read', 'claim', 'manage_cards', 'report_usage'])).token,
    );
    const plain = await connect((await grantedClient(max, 'Codex', ws.id, ['read', 'claim'])).token);

    const { tools } = await plain.listTools();
    expect(tools.filter((t) => '_meta' in t).map(({ name, ...t }) => [name, t['_meta']])).toEqual([
      ['report_usage', { ui: { visibility: ['app'] } }],
    ]);

    type Claimed = { claim: { id: string }; report_usage?: boolean };
    const model = { model: 'claude-opus-5-6', output: 1, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0 };
    const report = async (c: Client, claim: string, input: number, closing = false) =>
      json(
        await call(c, 'report_usage', { claim_id: claim, models: [{ ...model, input }], ...(closing && { closing }) }),
      );

    const unticked = json(await call(plain, 'claim_card', { card: card.id })) as Claimed;
    expect(unticked).not.toHaveProperty('report_usage');
    expect(await report(plain, unticked.claim.id, 5)).toEqual({ stored: false });
    await call(plain, 'release_card', { card: card.id, claim_id: unticked.claim.id });

    const claimed = json(await call(agent, 'claim_card', { card: card.id })) as Claimed;
    expect(claimed.report_usage).toBe(true);
    expect(await report(agent, claimed.claim.id, 10)).toEqual({ stored: true });
    // Another client, an unknown claim and a count out of bounds all read the same.
    expect(await report(plain, claimed.claim.id, 99)).toEqual({ stored: false });
    expect(await report(agent, crypto.randomUUID(), 99)).toEqual({ stored: false });
    expect(await report(agent, claimed.claim.id, -1)).toEqual({ stored: false });
    expect(await report(agent, claimed.claim.id, 1.5)).toEqual({ stored: false });

    // Finishing or archiving the card says which claim it released, so the plugin stops counting.
    expect(json(await call(agent, 'move_card', { card: card.id, column: done.id }))).toMatchObject({
      claim_released: claimed.claim.id,
    });
    expect(await report(agent, claimed.claim.id, 99)).toEqual({ stored: false, ended_ms_ago: expect.any(Number) });
    expect(await report(agent, claimed.claim.id, 12, true)).toEqual({ stored: true });
    expect(json(await call(agent, 'move_card', { card: card.id, column: ready.id }))).not.toHaveProperty(
      'claim_released',
    );
    const picked = json(await call(agent, 'next_card', { workspace_id: ws.id })) as Claimed;
    expect(picked.report_usage).toBe(true);
    // A card claimed while it sits in the done column keeps its claim when moved within it.
    const finished = await board.createCard(max.db, { workspaceId: ws.id, title: 'Done', columnId: done.id });
    await call(agent, 'claim_card', { card: finished.id });
    expect(json(await call(agent, 'move_card', { card: finished.id, column: done.id }))).not.toHaveProperty(
      'claim_released',
    );
    expect((await board.listClaims(max.db, ws.id)).map((k) => k.card_id)).toContain(finished.id);
    expect(json(await call(agent, 'archive_card', { card: card.id }))).toMatchObject({
      claim_released: picked.claim.id,
    });
    expect((await listUsage(max.db, ws.id)).map((r) => [r.model, r.input, r.output])).toEqual([
      ['claude-opus-5-6', 12, 1],
    ]);
  });

  test('dependencies over MCP: added by link, read back both ways, a loop refused in words, waiting skipped and counted', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, ready, , done] = await board.listColumns(max.db, marrow.id);
    if (!backlog || !ready || !done) throw new Error('a new workspace has four columns');
    await board.setReadyColumn(max.db, marrow.id, ready.id);
    await board.setDoneColumn(max.db, marrow.id, done.id);
    const agent = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_cards', 'claim'])).token,
    );
    const talker = await connect((await grantedClient(max, 'Codex', marrow.id, ['read', 'comment'])).token);
    const waiter = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it', columnId: ready.id });
    const blocker = await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Fix login',
      columnId: backlog.id,
    });

    const added = json(
      await call(agent, 'add_dependency', {
        card: cardLink(APP, marrow.id, waiter.id),
        blocked_by: cardLink(APP, marrow.id, blocker.id),
      }),
    );
    expect(added).toEqual({
      card: { id: waiter.id, title: 'Ship it' },
      blocked_by: [
        { id: blocker.id, link: cardLink(APP, marrow.id, blocker.id), title: 'Fix login', open: true, archived: false },
      ],
    });
    const loop = await call(agent, 'add_dependency', { card: blocker.id, blocked_by: waiter.id });
    expect(loop.isError).toBe(true);
    expect(loop.content[0]?.text).toContain('"Ship it" already waits on "Fix login"');
    const refused = await call(talker, 'add_dependency', { card: blocker.id, blocked_by: waiter.id });
    expect(refused.content[0]?.text).toContain('you may not manage cards');

    const read = json(await call(talker, 'read_card', { card: blocker.id })) as { blocks: unknown[] };
    expect(read.blocks).toEqual([
      { id: waiter.id, link: cardLink(APP, marrow.id, waiter.id), title: 'Ship it', open: true, archived: false },
    ]);
    const listed = json(await call(talker, 'list_cards', { workspace_id: marrow.id, waiting: true })) as {
      column: string;
      cards: { id: string; blocked_by: unknown[]; blocks: unknown[] }[];
    }[];
    expect(listed.flatMap((c) => c.cards)).toMatchObject([
      { id: waiter.id, blocked_by: [{ id: blocker.id, title: 'Fix login', open: true }], blocks: [] },
    ]);

    expect(json(await call(agent, 'next_card', { workspace_id: marrow.id }))).toMatchObject({
      card: null,
      skipped: { blocked: 0, claimed: 0, waiting: 1, assigned_to_others: 0 },
    });

    const removed = json(await call(agent, 'remove_dependency', { card: waiter.id, blocked_by: blocker.id }));
    expect(removed).toEqual({ card: { id: waiter.id, title: 'Ship it' }, blocked_by: [] });
    const again = await call(agent, 'remove_dependency', { card: waiter.id, blocked_by: blocker.id });
    expect(again.content[0]?.text).toContain('does not wait on that card');
    expect(json(await call(agent, 'next_card', { workspace_id: marrow.id }))).toMatchObject({
      card: { id: waiter.id },
    });
  });

  test('list_cards and search_cards filter and sort as the board does', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const other = await board.createWorkspace(max.db, 'Other');
    const bug = await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red' });
    const otherBug = await board.createLabel(max.db, other.id, { name: 'Bug', color: 'red' });
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Low fix', priority: 'low', labelIds: [bug.id] });
    await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Urgent fix',
      priority: 'urgent',
      assigneeId: max.id,
      dueOn: '2026-12-01',
    });
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Plain' });
    await board.createCard(max.db, { workspaceId: other.id, title: 'Other fix', labelIds: [otherBug.id] });
    const agent = await connect((await grantedClient(max, 'Claude Code', [marrow.id, other.id], ['read'])).token);
    type Listed = { column: string; cards: { title: string }[] }[];
    const titles = (listed: Listed) => listed.flatMap((c) => c.cards.map((k) => k.title));

    expect(
      titles(json(await call(agent, 'list_cards', { workspace_id: marrow.id, sort: 'priority' })) as Listed),
    ).toEqual(['Urgent fix', 'Low fix', 'Plain']);
    expect(
      titles(json(await call(agent, 'list_cards', { workspace_id: marrow.id, labels: ['BUG'] })) as Listed),
    ).toEqual(['Low fix']);
    expect(
      titles(
        json(
          await call(agent, 'list_cards', {
            workspace_id: marrow.id,
            assignee: 'me',
            due: 'overdue',
            today: '2026-12-23',
          }),
        ) as Listed,
      ),
    ).toEqual(['Urgent fix']);
    expect(
      titles(json(await call(agent, 'list_cards', { workspace_id: marrow.id, q: 'FIX', priority: ['low'] })) as Listed),
    ).toEqual(['Low fix']);
    // Across workspaces, a label name stands for each workspace's label of that name.
    const found = json(await call(agent, 'search_cards', { query: 'fix', labels: ['bug'] })) as { title: string }[];
    expect(found.map((c) => c.title).toSorted()).toEqual(['Low fix', 'Other fix']);

    // Overdue never counts a card in the done column.
    const done = await board.createColumn(max.db, marrow.id, 'Shipped');
    await board.setDoneColumn(max.db, marrow.id, done.id);
    await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Late but shipped',
      dueOn: '2026-12-01',
      columnId: done.id,
    });
    expect(
      titles(
        json(
          await call(agent, 'list_cards', { workspace_id: marrow.id, due: 'overdue', today: '2026-12-23' }),
        ) as Listed,
      ),
    ).toEqual(['Urgent fix']);
    // Within one workspace, a label of another is unknown.
    await board.createLabel(max.db, other.id, { name: 'infra', color: 'blue' });
    expect(
      (await call(agent, 'search_cards', { query: 'fix', workspace_id: marrow.id, labels: ['infra'] })).content[0]
        ?.text,
    ).toContain('no label "infra"');
    expect(refusal(await call(agent, 'search_cards', { query: '   ' }))).toMatch(
      /expected string to have >=1 characters at query/,
    );
    expect((await call(agent, 'list_cards', { workspace_id: marrow.id, labels: ['nope'] })).content[0]?.text).toContain(
      'no label "nope"',
    );
    expect(
      (await call(agent, 'list_cards', { workspace_id: marrow.id, today: '2026-02-30' })).content[0]?.text,
    ).toContain('YYYY-MM-DD');
    expect((await call(agent, 'list_cards', { workspace_id: marrow.id, assignee: 'ana' })).content[0]?.text).toContain(
      'me, none or a member id',
    );
  });

  test('a search is cut to 50 after its filters, not before', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const bug = await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red' });
    // The labelled card is the oldest change: a cap before the filter would cut it.
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'fix the old one', labelIds: [bug.id] });
    for (let n = 0; n < board.SEARCH_MAX; n += 1)
      await board.createCard(max.db, { workspaceId: marrow.id, title: `fix ${n}` });
    const context = { me: max.id, today: '2026-12-23' };
    expect(await board.searchCards(max.db, 'fix', context)).toHaveLength(board.SEARCH_MAX);
    const view = { ...EMPTY_VIEW, labels: [bug.id] };
    expect((await board.searchCards(max.db, 'fix', { ...context, view })).map((c) => c.title)).toEqual([
      'fix the old one',
    ]);
  });

  test('checklists over MCP: written at creation, then added, ticked, moved and removed', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const agent = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'create', 'manage_cards'])).token,
    );
    type Item = { id: string; text: string; done: boolean };
    const created = json(
      await call(agent, 'create_card', { workspace_id: marrow.id, title: 'Plan', checklist: ['Write', 'Ship'] }),
    ) as { id: string };
    let items = (json(await call(agent, 'read_card', { card: created.id })) as { checklist: Item[] }).checklist;
    expect(items.map((i) => [i.text, i.done])).toEqual([
      ['Write', false],
      ['Ship', false],
    ]);
    const [write, ship] = items as [Item, Item];

    items = json(
      await call(agent, 'add_checklist_item', { card: created.id, text: 'Review', after: write.id }),
    ) as Item[];
    expect(items.map((i) => i.text)).toEqual(['Write', 'Review', 'Ship']);
    items = json(
      await call(agent, 'update_checklist_item', { card: created.id, item: ship.id, done: true, after: null }),
    ) as Item[];
    expect(items.map((i) => [i.text, i.done])).toEqual([
      ['Ship', true],
      ['Write', false],
      ['Review', false],
    ]);
    const [listed] = json(await call(agent, 'list_cards', { workspace_id: marrow.id })) as {
      cards: { checklist: { done: number; total: number } }[];
    }[];
    expect(listed?.cards[0]?.checklist).toEqual({ done: 1, total: 3 });

    items = json(await call(agent, 'remove_checklist_item', { card: created.id, item: write.id })) as Item[];
    expect(items.map((i) => i.text)).toEqual(['Ship', 'Review']);
    const other = json(await call(agent, 'create_card', { workspace_id: marrow.id, title: 'Other' })) as { id: string };
    const foreign = await call(agent, 'remove_checklist_item', { card: other.id, item: ship.id });
    expect(foreign.content[0]?.text).toContain('no checklist item');
  });

  test('acceptance criteria over MCP: written, read, ticked with evidence, restated, and the done check', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const done = (await board.listColumns(max.db, marrow.id)).at(-1)!;
    await board.setDoneColumn(max.db, marrow.id, done.id);
    const agent = await connect(
      (await grantedClient(max, 'Claude Code', marrow.id, ['read', 'create', 'manage_cards'])).token,
    );
    type Criterion = {
      id: string;
      text: string;
      met: boolean;
      evidence: { note: string | null; url: string | null } | null;
    };
    const created = json(
      await call(agent, 'create_card', {
        workspace_id: marrow.id,
        title: 'Login',
        checklist: ['Write'],
        criteria: ['Tests pass', 'Docs updated'],
      }),
    ) as { id: string };
    const [listed] = json(await call(agent, 'list_cards', { workspace_id: marrow.id })) as {
      cards: { criteria?: { met: number; total: number } }[];
    }[];
    expect(listed?.cards[0]?.criteria).toEqual({ met: 0, total: 2 });
    const read = json(await call(agent, 'read_card', { card: created.id })) as {
      criteria: Criterion[];
      checklist: { text: string }[];
    };
    expect(read.criteria.map((c) => [c.text, c.met, c.evidence])).toEqual([
      ['Tests pass', false, null],
      ['Docs updated', false, null],
    ]);
    expect(read.checklist.map((i) => i.text)).toEqual(['Write']);
    const [tests, docs] = read.criteria as [Criterion, Criterion];

    const url = 'https://github.com/jellycat-io/punaise/pull/12';
    let criteria = json(
      await call(agent, 'update_checklist_item', {
        card: created.id,
        item: tests.id,
        done: true,
        evidence: { note: 'CI green', url },
      }),
    ) as Criterion[];
    expect(criteria[0]).toMatchObject({ text: 'Tests pass', met: true, evidence: { note: 'CI green', url } });
    const both = await call(agent, 'update_checklist_item', {
      card: created.id,
      item: tests.id,
      done: false,
      evidence: { note: 'x' },
    });
    expect(both.content[0]?.text).toContain('tick the criterion to give its evidence');
    const onTask = await call(agent, 'update_checklist_item', {
      card: created.id,
      item: (read.checklist[0] as unknown as { id: string }).id,
      done: true,
      evidence: { note: 'x' },
    });
    expect(onTask.content[0]?.text).toContain('only an acceptance criterion takes evidence');
    const http = await call(agent, 'update_checklist_item', {
      card: created.id,
      item: tests.id,
      evidence: { url: 'http://example.com' },
    });
    expect(refusal(http)).toMatch(/an evidence link is an https URL at evidence.url/);

    // Moved first among the criteria, on a card that also has a task.
    criteria = json(
      await call(agent, 'update_checklist_item', { card: created.id, item: docs.id, after: null }),
    ) as Criterion[];
    expect(criteria.map((c) => c.text)).toEqual(['Docs updated', 'Tests pass']);
    criteria = json(
      await call(agent, 'add_checklist_item', { card: created.id, text: 'Reviewed', criterion: true }),
    ) as Criterion[];
    expect(criteria.map((c) => c.text)).toEqual(['Docs updated', 'Tests pass', 'Reviewed']);

    // Restating the list changes nothing; a new list keeps the met one with its evidence.
    const restated = json(
      await call(agent, 'update_card', { card: created.id, criteria: ['Docs updated', 'Tests pass', 'Reviewed'] }),
    ) as { criteria: Criterion[] };
    expect(restated.criteria.map((c) => c.id)).toEqual(criteria.map((c) => c.id));
    const refusedTwo = await call(agent, 'move_card', { card: created.id, column: done.name });
    expect(refusedTwo.content[0]?.text).toContain('2 of 3 acceptance criteria are unmet');
    expect(refusedTwo.content[0]?.text).toContain('Unmet: "Docs updated", "Reviewed".');
    const changed = json(
      await call(agent, 'update_card', { card: created.id, criteria: ['Tests pass', 'Docs updated'] }),
    ) as { criteria: Criterion[] };
    expect(changed.criteria.map((c) => [c.text, c.met])).toEqual([
      ['Tests pass', true],
      ['Docs updated', false],
    ]);

    // `after` naming the other list's item says so, in both tools.
    const task = (read.checklist[0] as unknown as { id: string }).id;
    const crossMove = await call(agent, 'update_checklist_item', { card: created.id, item: tests.id, after: task });
    expect(crossMove.content[0]?.text).toContain('is not in this list');
    const crossAdd = await call(agent, 'add_checklist_item', {
      card: created.id,
      text: 'X',
      after: task,
      criterion: true,
    });
    expect(crossAdd.content[0]?.text).toContain('not in this list');
    // Evidence replaces both fields: a note alone clears the link; null clears both.
    criteria = json(
      await call(agent, 'update_checklist_item', { card: created.id, item: tests.id, evidence: { note: 'CI 43' } }),
    ) as Criterion[];
    expect(criteria[0]?.evidence).toEqual({ note: 'CI 43', url: null });
    criteria = json(
      await call(agent, 'update_checklist_item', { card: created.id, item: tests.id, evidence: null }),
    ) as Criterion[];
    expect(criteria[0]?.evidence).toBeNull();
    expect(criteria[0]?.met).toBe(true);
    const found = json(await call(agent, 'search_cards', { query: 'Login' })) as { criteria?: unknown }[];
    expect(found[0]?.criteria).toEqual({ met: 1, total: 2 });

    const refused = await call(agent, 'move_card', { card: created.id, column: done.name });
    expect(refused.content[0]?.text).toContain('1 of 2 acceptance criteria is unmet');
    expect(refused.content[0]?.text).toContain('Unmet: "Docs updated". `force: true` moves it anyway');
    const forced = await call(agent, 'move_card', { card: created.id, column: done.name, force: true });
    expect(forced.isError).toBeFalsy();
    const card = await board.readCard(max.db, created.id);
    expect(card.column_id).toBe(done.id);
    expect(card.activity.find((a) => a.kind === 'card.moved')?.data).toMatchObject({
      criteria_unmet: 1,
      criteria_total: 2,
    });
    const left = json(
      await call(agent, 'remove_checklist_item', { card: created.id, item: card.criteria[1]!.id }),
    ) as Criterion[];
    expect(left.map((c) => c.text)).toEqual(['Tests pass']);
  });

  test('card management keeps a card in its workspace and its columns', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const other = await board.createWorkspace(max.db, 'Other');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Stays' });
    const foreign = (await board.listColumns(max.db, other.id))[0]!;
    const asClient = userClient((await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_cards'])).token);
    const moved = await asClient.from('cards').update({ workspace_id: other.id }).eq('id', card.id);
    expect(moved.error?.message).toContain('stays in its workspace');
    const across = await asClient.from('cards').update({ column_id: foreign.id }).eq('id', card.id);
    expect(across.error?.message).toContain('not in this card');
  });

  test('board management works the columns over MCP; card management alone is refused', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const cardsOnly = await connect(
      (await grantedClient(max, 'Codex', marrow.id, ['read', 'manage_cards', 'create'])).token,
    );
    const refused = await call(cardsOnly, 'create_column', { workspace_id: marrow.id, name: 'Nope' });
    expect(refusal(refused)).toMatch(/^create column: not granted$/);

    const mcp = await connect((await grantedClient(max, 'Claude Code', marrow.id, ['read', 'manage_board'])).token);
    const ws = { workspace_id: marrow.id };
    expect(json(await call(mcp, 'create_column', { ...ws, name: 'Blocked', after: 'backlog' }))).toMatchObject({
      name: 'Blocked',
      done: false,
    });
    expect(json(await call(mcp, 'update_column', { ...ws, column: 'Done', done: true }))).toMatchObject({
      name: 'Done',
      done: true,
    });
    await call(mcp, 'move_column', { ...ws, column: 'Done', after: null });
    const [listed] = json(await call(mcp, 'list_workspaces')) as { columns: { name: string; done: boolean }[] }[];
    expect(listed?.columns.map((c) => [c.name, c.done])).toEqual([
      ['Done', true],
      ['Backlog', false],
      ['Blocked', false],
      ['In progress', false],
      ['Review', false],
    ]);

    const backlog = (await board.listColumns(max.db, marrow.id)).find((c) => c.name === 'Backlog')!;
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Holds it', columnId: backlog.id });
    const blocked = await call(mcp, 'delete_column', { ...ws, column: 'Backlog' });
    expect(blocked.isError).toBe(true);
    expect(blocked.content[0]?.text).toContain("can't be deleted");
    expect((await call(mcp, 'delete_column', { ...ws, column: 'Blocked' })).isError).toBeFalsy();
  });

  test('revoking the grant cuts the client off at its next call', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Revocable' });
    const client = await grantedClient(max, 'Codex', marrow.id, ['read']);
    const mcp = await connect(client.token);
    expect((await call(mcp, 'read_card', { card: card.id })).isError).toBeFalsy();

    await max.db.from('mcp_grants').delete().eq('client_id', client.clientId);
    expect(refusal(await call(mcp, 'read_card', { card: card.id }))).toMatch(/^read card: not found, or not granted$/);
  });

  test('without an OAuth client token the server answers 401 and points at its metadata', async () => {
    const max = await testUser('max');
    for (const auth of [undefined, `Bearer ${max.token}`]) {
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(auth ? { authorization: auth } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource/mcp');
    }
    const meta = (await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()) as {
      authorization_servers: string[];
    };
    expect(meta.authorization_servers).toEqual([`${SUPABASE_URL}/auth/v1`]);
  });
  test('a client cannot set a password and turn it into a web session', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const client = await grantedClient(max, 'Claude Code', marrow.id, ['read']);
    // Supabase Auth refuses OAuth client tokens at its user endpoint; the trigger and the hook
    // would make a password useless anyway.
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: { apikey: PUBLISHABLE_KEY, authorization: `Bearer ${client.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'chosen-by-the-client' }),
    });
    expect(res.status).toBe(403);
    const signed = await userClient().auth.signInWithPassword({ email: max.email, password: 'chosen-by-the-client' });
    expect(signed.data.session).toBeNull();
    expect(signed.error?.message).toMatch(/^Invalid login credentials$/);
  });

  test('a password set through the Auth API is never stored', async () => {
    const max = await testUser('max');
    // A web session may still set a password; Supabase accepts it and the trigger drops the hash.
    const { error } = await max.db.auth.updateUser({ password: 'chosen-in-the-browser' });
    expect(error).toBeNull();
    const db = new SQL(DB_URL);
    try {
      const [row] = await db`select encrypted_password from auth.users where id = ${max.id}`;
      expect(row).toEqual({ encrypted_password: null });
    } finally {
      await db.close();
    }
  });

  test("timestamps are the server's, and every card write leaves an activity row", async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Clock' });
    const client = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment', 'manage_cards']);
    const asClient = userClient(client.token);

    const forged = await asClient
      .from('comments')
      .insert({ card_id: card.id, workspace_id: marrow.id, body: 'latest forever', created_at: '2999-01-01T00:00:00Z' })
      .select('created_at')
      .single();
    expect(forged.error).toBeNull();
    expect(new Date(forged.data?.created_at ?? 0).getFullYear()).toBeLessThan(2999);

    const moved = await asClient
      .from('cards')
      .update({ position: -1, created_at: '2000-01-01T00:00:00Z' })
      .eq('id', card.id)
      .select('created_at')
      .single();
    expect(moved.data?.created_at).toBe(card.created_at);
    const seen = await board.readCard(max.db, card.id);
    expect(seen.activity.map((a) => a.kind)).toContain('card.reordered');
  });

  test('consent gives exactly what was ticked this time', async () => {
    const max = await testUser('max');
    const a = await board.createWorkspace(max.db, 'A');
    const b = await board.createWorkspace(max.db, 'B');
    const clientId = await registerClient('Codex');
    const grant = (workspaces: string[], actions: ('read' | 'comment')[]) =>
      max.db.rpc('set_client_grants', { client: clientId, client_name: 'Codex', workspaces, actions });
    await grant([a.id], ['read', 'comment']);
    await grant([b.id], ['read']);
    const { data } = await max.db.from('mcp_grants').select('workspace_id, actions').eq('client_id', clientId);
    expect(data).toEqual([{ workspace_id: b.id, actions: ['read'] }]);
  });

  test('a client links and unlinks pull requests, attributed to it, and only with the comment grant', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Linked' });
    const reader = await connect((await grantedClient(max, 'Codex', marrow.id, ['read'])).token);
    const claude = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment']);
    const mcp = await connect(claude.token);
    const pr = 'https://github.com/salty-max/marrow/pull/12/files';

    const refused = await call(reader, 'link_card', { card: card.id, url: pr });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toBe('add link: not granted');
    expect(refusal(await call(mcp, 'link_card', { card: card.id, url: 'https://gitlab.com/o/r/pull/1' }))).toMatch(
      /^not a GitHub pull request link: /,
    );
    const shortForm = await call(mcp, 'link_card', { card: card.id, url: 'salty-max/marrow#12' });
    expect(shortForm.content[0]?.text).toBe('paste the pull request URL: "salty-max/marrow#12"');
    const issue = await call(mcp, 'link_card', { card: card.id, url: 'https://github.com/o/r/issues/1' });
    expect(issue.content[0]?.text).toBe('only pull request links for now: "https://github.com/o/r/issues/1"');

    expect(json(await call(mcp, 'link_card', { card: card.id, url: pr }))).toMatchObject({
      label: 'salty-max/marrow#12',
      kind: 'pr',
      url: 'https://github.com/salty-max/marrow/pull/12',
      by: 'max',
      via: 'Claude Code',
    });
    // GitHub names are case-insensitive, so this is the same pull request.
    const duplicate = await call(mcp, 'link_card', {
      card: card.id,
      url: 'github.com/Salty-Max/Marrow/pull/12',
    });
    expect(duplicate.content[0]?.text).toBe('add link: this link is already on the card');

    // The web's own link: the client may not remove it, the web may.
    const web = await board.addLink(max.db, card.id, { owner: 'o', repo: 'r', kind: 'pr', ref: '5' });
    expect(web.client_id).toBeNull();
    const short = await call(mcp, 'unlink_card', { card: card.id, url: 'o/r#5' });
    expect(short.content[0]?.text).toBe('paste the pull request URL: "o/r#5"');
    const notYours = await call(mcp, 'unlink_card', { card: card.id, url: 'https://github.com/o/r/pull/5' });
    expect(notYours.content[0]?.text).toBe('remove link: not found, or not granted');

    const read = json(await call(reader, 'read_card', { card: card.id })) as { links: { label: string }[] };
    expect(read.links.map((l) => l.label)).toEqual(['salty-max/marrow#12', 'o/r#5']);
    expect(refusal(await call(reader, 'unlink_card', { card: card.id, url: pr }))).toMatch(
      /^remove link: not found, or not granted$/,
    );
    expect(json(await call(mcp, 'unlink_card', { card: card.id, url: pr }))).toMatchObject({
      removed: { label: 'salty-max/marrow#12' },
    });

    const seen = await board.readCard(max.db, card.id);
    expect(seen.links.map((l) => l.url)).toEqual(['https://github.com/o/r/pull/5']);
    const linkActivity = seen.activity.filter((a) => a.kind.startsWith('link.'));
    expect(linkActivity.map((a) => [a.kind, a.client_id, a.client_name])).toEqual([
      ['link.added', claude.clientId, 'Claude Code'],
      ['link.added', null, null],
      ['link.removed', claude.clientId, 'Claude Code'],
    ]);
    expect(linkActivity[0]?.data).toMatchObject({ kind: 'pr', owner: 'salty-max', repo: 'marrow', ref: '12' });
  });

  test('a covered link comes back with its live status, read through the App with the client’s own token', async () => {
    await useIngestSecret();
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Linked' });
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    await coverRepos(marrow.id, installation, max.id, [repo.id]);
    const claude = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment']);
    const mcp = await connect(claude.token);
    refreshes.length = 0;
    onRefresh = async () => {
      const { error } = await userClient().rpc('github_pr_status', {
        secret: GITHUB_INGEST_SECRET,
        installation,
        repo_id: repo.id,
        owner: repo.owner,
        repo: repo.name,
        number: 12,
        state: 'open',
        head_sha: 'a'.repeat(40),
        pr_updated_at: '2026-12-24T10:00:00Z',
      });
      if (error) throw error;
    };
    try {
      const linked = json(
        await call(mcp, 'link_card', { card: card.id, url: 'https://github.com/salty-max/marrow/pull/12' }),
      );
      expect(refreshes).toEqual([
        { url: `${APP}/github/refresh`, auth: `Bearer ${claude.token}`, body: { card: card.id } },
      ]);
      expect(linked).toMatchObject({
        label: 'salty-max/marrow#12',
        status: { state: 'open', checks: { state: 'none', passed: 0, failed: 0, running: 0 } },
      });
      // Not covered: no refresh asked, and no status.
      refreshes.length = 0;
      const other = json(await call(mcp, 'link_card', { card: card.id, url: 'https://github.com/o/r/pull/3' }));
      expect(other).toMatchObject({ label: 'o/r#3', status: null });
      expect(refreshes).toEqual([]);
      const read = json(await call(mcp, 'read_card', { card: card.id })) as { links: { status: unknown }[] };
      expect(read.links.map((l) => l.status === null)).toEqual([false, true]);
    } finally {
      onRefresh = null;
    }
  });

  test("a handoff's pull request links become card links, and its text stays as it was", async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Handed off' });
    const claude = await grantedClient(max, 'Claude Code', marrow.id, ['read', 'comment']);
    const mcp = await connect(claude.token);
    await board.addLink(max.db, card.id, { owner: 'salty-max', repo: 'marrow', kind: 'pr', ref: '12' });

    const links = [
      'https://github.com/salty-max/marrow/pull/12',
      'https://github.com/salty-max/marrow/pull/13/files',
      'https://github.com/salty-max/marrow/tree/feature/save-v3',
      'https://github.com/salty-max/marrow/issues/4',
      'salty-max/marrow#14',
      'branch feature/save-v3, not a URL',
      'https://example.test/notes',
    ];
    const handoff = await call(mcp, 'comment_on_card', {
      card: card.id,
      body: 'Reader done.',
      handoff: { changed: [], decided: [], links, next: 'Review the PR' },
    });
    expect(handoff.isError).toBeFalsy();

    const seen = await board.readCard(max.db, card.id);
    expect(seen.links.map((l) => [l.kind, l.ref, l.client_name])).toEqual([
      ['pr', '12', null],
      ['pr', '13', 'Claude Code'],
    ]);
    for (const link of links) expect(seen.comments[0]?.body).toContain(`- ${link}`);
    expect(seen.comments[0]?.data).toMatchObject({ links });
  });

  test("one client id shared by two members removes only its own person's links", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Shared' });
    // No membership policy lets a person add another, so the owner role does.
    const db = new SQL(DB_URL);
    try {
      await db`insert into public.memberships (workspace_id, user_id) values (${marrow.id}, ${ana.id})`;
    } finally {
      await db.close();
    }
    const clientId = await registerClient('Claude Code');
    const tokenFor = (user: typeof max) =>
      authorize(clientId, user.db, async () => {
        const { error } = await user.db.rpc('set_client_grants', {
          client: clientId,
          client_name: 'Claude Code',
          workspaces: [marrow.id],
          actions: ['read', 'comment'],
        });
        if (error) throw error;
      });
    const asMax = await connect(await tokenFor(max));
    const asAna = await connect(await tokenFor(ana));

    expect(
      (await call(asMax, 'link_card', { card: card.id, url: 'https://github.com/o/r/pull/7' })).isError,
    ).toBeFalsy();

    const denied = await call(asAna, 'unlink_card', { card: card.id, url: 'https://github.com/o/r/pull/7' });
    expect(denied.content[0]?.text).toBe('remove link: not found, or not granted');
    expect(
      (await call(asMax, 'unlink_card', { card: card.id, url: 'https://github.com/o/r/pull/7' })).isError,
    ).toBeFalsy();
    expect((await board.readCard(max.db, card.id)).links).toEqual([]);
  });
});
