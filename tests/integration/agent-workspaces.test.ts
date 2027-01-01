// A client that opens and manages workspaces, against local Supabase (`bun run test:db`): only with
// the permission its person ticked, never beyond it, through the MCP tools and straight to the
// API alike, and with two requests at once. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import {
  editClientGrants,
  listAccountGrants,
  listClientUse,
  listGrants,
  revokeClient,
  setClientGrants,
  type GrantAction,
} from '../../src/db/grants.ts';
import { createMcpHandler } from '../../server/mcp.ts';
import {
  DB_URL,
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  adminClient,
  claims,
  cleanUp,
  consentedClient,
  join,
  stillWaiting,
  testUser,
  twoSessions,
  userClient,
} from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;
type Tool = { isError?: boolean; content: { type: string; text: string }[] };
type Made = {
  id: string;
  name: string;
  repository: string | null;
  columns: { name: string }[];
  link: string;
  created: boolean;
  note?: string;
};

const ON_CREATION: GrantAction[] = [
  'read',
  'create',
  'comment',
  'claim',
  'manage_cards',
  'manage_board',
  'manage_workspace',
];
const NOT_ALLOWED = 'this client may not create workspaces';
const NAME_TAKEN = 'the person already has a workspace with that name';
const LIMIT = 20;

/** A client allowed to create workspaces, with `actions` on `workspaces` if any. */
async function creator(user: User, workspaces: string[] = [], actions: GrantAction[] = [], name = 'Claude Code') {
  const made = await consentedClient(user, name, workspaces, actions, ['create_workspaces']);
  return { ...made, db: userClient(made.token) };
}

/** Runs `query` past RLS. */
async function asOwner<T>(query: (db: SQL) => Promise<T>): Promise<T> {
  const db = new SQL(DB_URL);
  try {
    return await query(db);
  } finally {
    await db.close();
  }
}

/** One character from each range that prints nothing: controls, format characters, selectors, fillers. */
const INVISIBLE = Array.from(
  '\u0001\u001f\u007f\u0086\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u180b\u180e\u200b\u202e\u2060\u2069\u206f' +
    '\ufe0f\ufeff\ufff0\ufff9\ufffb\u{13430}\u{1bca0}\u{1d173}\u{e0001}\u{e0041}\u{e0100}',
);

/** `n` workspaces to insert, named `prefix 0` and up. */
const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ({ name: `${prefix} ${i}` }));

const names = async (user: User) => (await board.listWorkspaces(user.db)).map((w) => w.name).toSorted();
const grantsOf = async (user: User, clientId: string) =>
  (await listGrants(user.db)).filter((g) => g.client_id === clientId);
const mayCreate = async (user: User, clientId: string) =>
  (await listAccountGrants(user.db)).some((g) => g.client_id === clientId);

/**
 * A GraphQL request's answer as text, for a client's token. The extension may be off on the local
 * stack, where a hosted project has it on: it is made in the transaction, which is then undone.
 */
async function graphql(token: string, query: string): Promise<string> {
  const db = new SQL(DB_URL, { max: 1 });
  try {
    await db`begin`;
    await db`create extension if not exists pg_graphql with schema graphql`;
    await db`select set_config('request.jwt.claims', ${JSON.stringify(claims(token))}, true)`;
    await db`set local role authenticated`;
    const [row] = await db`select graphql.resolve(${query})::text as answer`;
    return row.answer as string;
  } finally {
    await db`rollback`;
    await db.close();
  }
}

/** Workspaces of these names with no member: nobody could open or delete one. */
const orphans = (name: string) =>
  asOwner(async (db) => {
    const rows = await db`select w.id from public.workspaces w where w.name = ${name}
      and not exists (select 1 from public.memberships m where m.workspace_id = w.id)`;
    return rows.length as number;
  });

describe.skipIf(process.env.PUNAISE_DB !== '1')('a client’s workspaces', () => {
  let server: ReturnType<typeof Bun.serve>;
  let base: string;
  beforeAll(() => {
    const handle = createMcpHandler({
      supabaseUrl: SUPABASE_URL,
      supabaseKey: PUBLISHABLE_KEY,
      appUrl: 'http://app.test',
    });
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(() => server.stop(true));
  afterEach(cleanUp);

  async function connect(token: string) {
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await client.callTool({ name, arguments: args })) as Tool;
    return {
      json: async <T = Made>(name: string, args?: Record<string, unknown>) => {
        const r = await call(name, args);
        if (r.isError) throw new Error(r.content[0]?.text);
        return JSON.parse(r.content[0]?.text ?? 'null') as T;
      },
      refusal: async (name: string, args?: Record<string, unknown>) => {
        const r = await call(name, args);
        expect(r.isError).toBe(true);
        return r.content[0]?.text ?? '';
      },
    };
  }

  describe('the tools', () => {
    test('a client opens a workspace, then works in it with no reconnection', async () => {
      const max = await testUser('max');
      const { clientId, token } = await creator(max);
      const mcp = await connect(token);
      expect(await mcp.json<unknown[]>('list_workspaces')).toEqual([]);

      const made = await mcp.json('create_workspace', {
        name: '  Shader lab ',
        repository: 'https://github.com/salty-max/shader-lab',
      });
      expect(made).toMatchObject({
        name: 'Shader lab',
        repository: 'salty-max/shader-lab',
        link: `http://app.test/w/${made.id}`,
        created: true,
      });
      expect(made.columns.map((c) => c.name)).toEqual(['Backlog', 'In progress', 'Review', 'Done']);
      expect((await mcp.json<Made[]>('list_workspaces')).map((w) => w.id)).toEqual([made.id]);

      // Each of the seven actions it got, used at once.
      const card = await mcp.json<{ id: string }>('create_card', { workspace_id: made.id, title: 'First card' });
      await mcp.json('comment_on_card', { card: card.id, body: 'Started.' });
      await mcp.json('claim_card', { card: card.id });
      await mcp.json('update_card', { card: card.id, title: 'The first card' });
      await mcp.json('create_column', { workspace_id: made.id, name: 'Blocked' });
      expect(await mcp.json('read_card', { card: card.id })).toMatchObject({ title: 'The first card' });
      const corrected = { name: 'Shaders', repository: 'salty-max/shaders' };
      expect(await mcp.json('update_workspace', { workspace_id: made.id, ...corrected })).toMatchObject(corrected);

      // Exactly those: not the token counts.
      const [grant, ...others] = await grantsOf(max, clientId);
      expect(others).toEqual([]);
      expect([...(grant?.actions ?? [])].toSorted()).toEqual(ON_CREATION.toSorted());
      expect(grant?.actions).not.toContain('report_usage');

      // The person owns it, and the web sees which client opened it.
      const [seen] = await board.listWorkspaces(max.db);
      expect(seen).toMatchObject({ created_by: max.id, client_id: clientId, client_name: 'Claude Code' });
      expect(await board.myRole(max.db, made.id, max.id)).toBe('owner');
    });

    test('managing what it opened gives it no other workspace, no name already taken and no deletion', async () => {
      const max = await testUser('max');
      const [atelier, marrow] = [
        await board.createWorkspace(max.db, 'Atelier'),
        await board.createWorkspace(max.db, 'Marrow'),
      ];
      const { clientId, token, db } = await creator(
        max,
        [marrow.id],
        ON_CREATION.filter((a) => a !== 'manage_workspace'),
      );
      const mcp = await connect(token);
      const { id } = await mcp.json('create_workspace', { name: 'Lab' });

      const notGranted = 'update workspace: not found, or not granted';
      for (const other of [atelier, marrow]) {
        expect(await mcp.refusal('update_workspace', { workspace_id: other.id, name: 'Mine' })).toBe(notGranted);
        const direct = await db
          .from('workspaces')
          .update({ name: 'Mine', repository: 'a/b' })
          .eq('id', other.id)
          .select();
        expect(direct.data).toEqual([]);
      }
      expect(await mcp.refusal('update_workspace', { workspace_id: id, name: 'atelier' })).toContain(NAME_TAKEN);
      expect((await db.from('workspaces').update({ name: 'Marrow ' }).eq('id', id)).error?.message).toContain(
        NAME_TAKEN,
      );
      expect((await db.from('workspaces').delete().eq('id', id).select()).data).toEqual([]);
      expect(await names(max)).toEqual(['Atelier', 'Lab', 'Marrow']);

      // Taken back in Connections, it is gone at the next call.
      await editClientGrants(max.db, clientId, [{ workspaceId: id, actions: ['read'] }]);
      expect(await mcp.refusal('update_workspace', { workspace_id: id, name: 'Mine' })).toBe(notGranted);
    });

    test('the default columns follow the language asked for', async () => {
      const max = await testUser('max');
      const mcp = await connect((await creator(max)).token);
      const made = await mcp.json('create_workspace', { name: 'Atelier', language: 'fr' });
      expect(made.columns.map((c) => c.name)).toEqual(['À faire', 'En cours', 'En revue', 'Terminé']);
    });

    test('the same name again gives the same workspace, and says when its repository differs', async () => {
      const max = await testUser('max');
      const mcp = await connect((await creator(max)).token);
      const first = await mcp.json('create_workspace', { name: 'Lab', repository: 'salty-max/lab' });
      const same = await mcp.json('create_workspace', { name: 'LAB', repository: 'Salty-Max/lab' });
      expect(same).toMatchObject({ id: first.id, name: 'Lab', created: false });
      expect(same.note).toBeUndefined();

      const other = await mcp.json('create_workspace', { name: 'Lab', repository: 'salty-max/other' });
      expect(other).toMatchObject({ id: first.id, repository: 'salty-max/lab', created: false });
      expect(other.note).toContain('its repository is salty-max/lab, not salty-max/other');
      expect(await names(max)).toEqual(['Lab']);
    });

    test('without the permission it is refused, and told who can give it', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { token } = await consentedClient(max, 'Codex', marrow.id, ON_CREATION);
      const mcp = await connect(token);
      expect(await mcp.refusal('create_workspace', { name: 'Lab' })).toBe(
        'create workspace: this client may not create workspaces; the person can allow it in Connections, Change access',
      );
      expect(await names(max)).toEqual(['Marrow']);
    });

    test('a value GitHub would not accept is refused, and nothing is created', async () => {
      const max = await testUser('max');
      const mcp = await connect((await creator(max)).token);
      expect(await mcp.refusal('create_workspace', { name: 'Lab', repository: 'https://gitlab.com/a/b' })).toContain(
        'not a GitHub repository',
      );
      expect(await names(max)).toEqual([]);
    });

    test('with the manage grant it renames a workspace and sets or clears its repository, each logged', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId, token } = await consentedClient(max, 'Codex', marrow.id, ['read', 'manage_workspace']);
      const mcp = await connect(token);
      const both = { workspace_id: marrow.id, name: 'Marrow 2', repository: 'salty-max/marrow' };
      expect(await mcp.json('update_workspace', both)).toMatchObject({
        id: marrow.id,
        name: 'Marrow 2',
        repository: 'salty-max/marrow',
      });
      // A field left out stays; null clears.
      expect(await mcp.json('update_workspace', { workspace_id: marrow.id, repository: null })).toMatchObject({
        name: 'Marrow 2',
        repository: null,
      });
      expect(await mcp.refusal('update_workspace', { workspace_id: marrow.id })).toBe(
        'update workspace: nothing to change',
      );

      const history = await board.listWorkspaceHistory(max.db, marrow.id);
      expect(history.map((h) => [h.kind, h.client_name, h.data])).toEqual([
        ['workspace.repository_changed', 'Codex', { from: 'salty-max/marrow', to: null }],
        ['workspace.repository_changed', 'Codex', { from: null, to: 'salty-max/marrow' }],
        ['workspace.renamed', 'Codex', { from: 'Marrow', to: 'Marrow 2' }],
        ['workspace.created', null, { name: 'Marrow' }],
      ]);
      expect(history.slice(0, 3).every((h) => h.client_id === clientId && h.actor?.id === max.id)).toBe(true);
      // Managing the workspace is not managing what is in it, nor deleting it.
      expect(await mcp.refusal('create_card', { workspace_id: marrow.id, title: 'x' })).toContain('not granted');
      await expect(board.deleteWorkspace(userClient(token), marrow.id)).rejects.toThrow('not found, or not granted');
    });

    test('a workspace is logged as created before its repository is', async () => {
      const max = await testUser('max');
      const mcp = await connect((await creator(max)).token);
      const made = await mcp.json('create_workspace', { name: 'Lab', repository: 'salty-max/lab' });
      expect((await board.listWorkspaceHistory(max.db, made.id)).map((h) => [h.kind, h.client_name])).toEqual([
        ['workspace.repository_changed', 'Claude Code'],
        ['workspace.created', 'Claude Code'],
      ]);
    });

    test('where the person is not an owner, the manage grant changes nothing', async () => {
      const [owner, member] = [await testUser('owner'), await testUser('member')];
      const shared = await board.createWorkspace(owner.db, 'Shared');
      await join(shared.id, member.id);
      const { token } = await consentedClient(member, 'Codex', shared.id, ['read', 'manage_workspace']);
      const mcp = await connect(token);
      expect(await mcp.refusal('update_workspace', { workspace_id: shared.id, name: 'Taken' })).toBe(
        'update workspace: not found, or not granted',
      );
      expect(await names(owner)).toEqual(['Shared']);
    });
  });

  describe('a client never goes beyond what was ticked', () => {
    test('it gives itself no permission, and widens none it holds', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId, token } = await consentedClient(max, 'Codex', marrow.id, ['read']);
      const db = userClient(token);
      const given = await db
        .from('mcp_account_grants')
        .insert({ client_id: clientId, client_name: 'x', action: 'create_workspaces' });
      expect(given.error?.message).toContain('row-level security');
      await expect(
        setClientGrants(db, {
          clientId,
          clientName: 'x',
          workspaceIds: [marrow.id],
          actions: ['read', 'manage_workspace'],
          account: ['create_workspaces'],
        }),
      ).rejects.toThrow('not granted');
      await expect(
        editClientGrants(db, clientId, [{ workspaceId: marrow.id, actions: ['read'] }], ['create_workspaces']),
      ).rejects.toThrow("change a client's grants from the web app");
      const widened = await db
        .from('mcp_grants')
        .update({ actions: ['read', 'manage_workspace'] })
        .eq('client_id', clientId)
        .select();
      expect(widened.data ?? []).toEqual([]);
      const revoked = await db.rpc('revoke_client_grants', { client: clientId });
      expect(revoked.error?.message).toBe('revoke a client from the web app');
      expect(await mayCreate(max, clientId)).toBe(false);
      expect((await grantsOf(max, clientId)).map((g) => g.actions)).toEqual([['read']]);
      // It reads no permission either.
      expect((await db.from('mcp_account_grants').select('action')).data).toEqual([]);
    });

    test('straight to the API it meets the same rules: author and client stamped, its seven actions, no more', async () => {
      const [max, eve] = [await testUser('max'), await testUser('eve')];
      const { clientId, db } = await creator(max);
      const forged = await db
        .from('workspaces')
        .insert({ name: 'Lab', created_by: eve.id, client_id: crypto.randomUUID(), client_name: 'Someone' });
      expect(forged.error).toBeNull();
      const [made] = await board.listWorkspaces(max.db);
      expect(made).toMatchObject({ name: 'Lab', created_by: max.id, client_id: clientId, client_name: 'Claude Code' });
      expect((await grantsOf(max, clientId)).map((g) => g.actions.toSorted())).toEqual([ON_CREATION.toSorted()]);
      expect(await names(eve)).toEqual([]);

      const id = made?.id ?? '';
      const change = { name: 'Lab 2', repository: 'salty-max/lab' };
      const renamed = await db.from('workspaces').update(change).eq('id', id).select();
      expect(renamed.data).toEqual([expect.objectContaining(change)]);
      const deleted = await db.from('workspaces').delete().eq('id', id).select();
      expect(deleted.data).toEqual([]);
      const invited = await db.from('memberships').insert({ workspace_id: id, user_id: eve.id });
      expect(invited.error?.message).toContain('row-level security');
      expect(await names(max)).toEqual(['Lab 2']);
    });

    test('without the permission a direct insert, an upsert and a GraphQL mutation create nothing', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId, token } = await consentedClient(max, 'Codex', marrow.id, ['read', 'manage_board']);
      const db = userClient(token);
      expect((await db.from('workspaces').insert({ name: 'Lab' })).error?.message).toContain(NOT_ALLOWED);
      expect((await db.from('workspaces').upsert({ id: marrow.id, name: 'Taken' })).error?.message).toContain(
        NOT_ALLOWED,
      );
      const insert = 'mutation { insertIntoworkspacesCollection(objects: [{name: "Lab"}]) { affectedCount } }';
      expect(await graphql(token, insert)).toContain(NOT_ALLOWED);
      const rename = `mutation { updateworkspacesCollection(set: {name: "Taken"}, filter: {id: {eq: "${marrow.id}"}}) { affectedCount } }`;
      expect(await graphql(token, rename)).toContain('"affectedCount": 0');
      const give = `mutation { insertIntomcp_account_grantsCollection(objects: [{client_id: "${clientId}", client_name: "x", action: create_workspaces}]) { affectedCount } }`;
      expect(await graphql(token, give)).toContain('row-level security');
      expect(await names(max)).toEqual(['Marrow']);
    });

    test('with it, an upsert or another workspace’s id changes no existing workspace', async () => {
      const max = await testUser('max');
      const eve = await testUser('eve');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const eves = await board.createWorkspace(eve.db, 'Eve’s');
      const { clientId, db } = await creator(max);
      for (const id of [marrow.id, eves.id]) {
        expect((await db.from('workspaces').upsert({ id, name: 'Taken' })).error).not.toBeNull();
        await expect(board.createWorkspace(db, 'Taken', null, 'en', id)).rejects.toThrow('that id is already in use');
      }
      expect([await names(max), await names(eve)]).toEqual([['Marrow'], ['Eve’s']]);
      expect(await grantsOf(max, clientId)).toEqual([]);
    });

    test('the permission is one client’s, for one person', async () => {
      const [max, eve] = [await testUser('max'), await testUser('eve')];
      const { clientId } = await creator(max);
      const evesWorkspace = await board.createWorkspace(eve.db, 'Eve’s');
      const sibling = await consentedClient(max, 'Codex', [], []);
      const elsewhere = await consentedClient(eve, 'Codex', evesWorkspace.id, ['read']);
      for (const { token } of [sibling, elsewhere])
        await expect(board.createWorkspace(userClient(token), 'Lab')).rejects.toThrow(NOT_ALLOWED);
      // Eve neither sees nor removes what max gave, and cannot edit max's client.
      expect(await mayCreate(eve, clientId)).toBe(false);
      await eve.db.from('mcp_account_grants').delete().eq('client_id', clientId);
      await expect(editClientGrants(eve.db, clientId, [], ['create_workspaces'])).rejects.toThrow(
        'that client holds no grant of yours',
      );
      expect(await mayCreate(max, clientId)).toBe(true);
    });

    test('renaming needs read too, so a client never learns a name it may not see', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { token } = await consentedClient(max, 'Codex', marrow.id, ['manage_workspace']);
      const blind = await userClient(token).from('workspaces').update({ name: 'Blind' }).eq('id', marrow.id);
      expect(blind.error).toBeNull();
      expect(await names(max)).toEqual(['Marrow']);
    });

    test('no update passes a workspace off as opened by another client, on the web either', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      await max.db
        .from('workspaces')
        .update({ client_id: crypto.randomUUID(), client_name: 'Claude Code' })
        .eq('id', marrow.id);
      expect((await board.listWorkspaces(max.db))[0]).toMatchObject({ client_id: null, client_name: null });
    });
  });

  describe('names and the limit', () => {
    test('a client reuses no name the person already has, when it creates or renames', async () => {
      const max = await testUser('max');
      await board.createWorkspace(max.db, 'Atelier');
      const other = await board.createWorkspace(max.db, 'Other');
      const { db } = await creator(max, [other.id], ['read', 'manage_workspace']);
      await expect(board.createWorkspace(db, 'ATELIER')).rejects.toThrow(NAME_TAKEN);
      expect((await db.from('workspaces').insert({ name: ' atelier ' })).error?.message).toContain(NAME_TAKEN);
      await expect(board.renameWorkspace(db, other.id, 'Atelier')).rejects.toThrow(NAME_TAKEN);
      // Nor one that only looks the same, nor the same one twice in a single insert.
      await board.createWorkspace(max.db, 'Café');
      for (const name of [
        'Atelier\t',
        'Atelier\u00a0',
        'Atelier\u0085',
        'Atelier\u2029',
        'Atelier\u2800',
        'Atelier\u3164',
        ...INVISIBLE.map((c) => `Ate${c}lier`),
        '\uff21telier',
        'Cafe\u200b\u0301',
      ])
        expect((await db.from('workspaces').insert({ name })).error?.message).toContain(NAME_TAKEN);
      const twins = await db.from('workspaces').insert([{ name: 'Twin' }, { name: 'twin ' }]);
      expect(twins.error?.message).toContain(NAME_TAKEN);
      // The case of its own name is the client's to change, and the website may reuse a name.
      expect((await board.renameWorkspace(db, other.id, 'OTHER')).name).toBe('OTHER');
      await board.createWorkspace(max.db, 'Atelier');
      expect(await names(max)).toEqual(['Atelier', 'Atelier', 'Café', 'OTHER']);
    });

    test('a client opens at most twenty that still exist, one request at a time or all at once', async () => {
      const max = await testUser('max');
      const { db } = await creator(max);
      const refusal = `this client already opened ${LIMIT} workspaces for the person, the most it may; ask them to delete one, or to create this one on the website`;

      expect((await db.from('workspaces').insert(many(LIMIT + 1, 'Bulk'))).error?.message).toBe(refusal);
      expect(await names(max)).toEqual([]);

      expect((await db.from('workspaces').insert(many(LIMIT, 'Lab'))).error).toBeNull();
      await expect(board.createWorkspace(db, 'One more')).rejects.toThrow(refusal);
      // A retry of one it has still answers, the website is not limited, nor is another client.
      expect((await board.createWorkspace(db, 'Lab 3')).name).toBe('Lab 3');
      await board.createWorkspace(max.db, 'By hand');
      const codex = await creator(max, [], [], 'Codex');
      await board.createWorkspace(codex.db, 'By Codex');

      const [gone] = (await board.listWorkspaces(max.db)).filter((w) => w.name === 'Lab 0');
      await board.deleteWorkspace(max.db, gone?.id ?? '');
      expect((await board.createWorkspace(db, 'One more')).name).toBe('One more');
    });
  });

  describe('giving and taking back', () => {
    test('a client already connected gains nothing until the person ticks it', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId, token } = await consentedClient(max, 'Codex', marrow.id, ['read']);
      const db = userClient(token);
      await expect(board.createWorkspace(db, 'Lab')).rejects.toThrow(NOT_ALLOWED);

      await editClientGrants(max.db, clientId, [{ workspaceId: marrow.id, actions: ['read'] }], ['create_workspaces']);
      // The same token, at its next call.
      const made = await board.createWorkspace(db, 'Lab');

      // Unticked, it opens no more, and keeps its access to the one it opened.
      const kept = (await grantsOf(max, clientId)).map((g) => ({ workspaceId: g.workspace_id, actions: g.actions }));
      await editClientGrants(max.db, clientId, kept, []);
      await expect(board.createWorkspace(db, 'Lab 2')).rejects.toThrow(NOT_ALLOWED);
      expect((await board.listColumns(db, made.id)).length).toBe(4);
    });

    test('a page that does not know the permission leaves it, in an edit; a new consent removes it', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId } = await creator(max, [marrow.id], ['read']);
      const edited = await max.db.rpc('edit_client_grants', {
        client: clientId,
        grants: [{ workspace: marrow.id, actions: ['read', 'comment'] }],
      });
      expect(edited.error).toBeNull();
      expect(await mayCreate(max, clientId)).toBe(true);
      const set = await max.db.rpc('set_client_grants', {
        client: clientId,
        client_name: 'Claude Code',
        workspaces: [marrow.id],
        actions: ['read'],
      });
      expect(set.error).toBeNull();
      expect(await mayCreate(max, clientId)).toBe(false);
    });

    test('a client may hold the permission alone: listed, dated, edited and revoked like any other', async () => {
      const max = await testUser('max');
      const { clientId, token, db } = await creator(max);
      expect((await listClientUse(max.db)).map((c) => [c.client_id, c.last_used_at])).toEqual([[clientId, null]]);
      await (await connect(token)).json<unknown[]>('list_workspaces');
      expect((await listClientUse(max.db))[0]?.last_used_at).not.toBeNull();

      // Its last workspace deleted, it is still there, and so is the date of its last use.
      const made = await board.createWorkspace(db, 'Lab');
      await board.deleteWorkspace(max.db, made.id);
      expect((await listClientUse(max.db))[0]).toMatchObject({ client_id: clientId });
      expect((await listClientUse(max.db))[0]?.last_used_at).not.toBeNull();

      await expect(editClientGrants(max.db, clientId, [], [])).rejects.toThrow('keep at least one permission');
      await editClientGrants(max.db, clientId, []);
      expect(await mayCreate(max, clientId)).toBe(true);

      await revokeClient(max.db, clientId);
      expect(await listClientUse(max.db)).toEqual([]);
      await expect(board.createWorkspace(db, 'Again')).rejects.toThrow(NOT_ALLOWED);
      const stamps = await asOwner(
        async (sql) => await sql`select 1 from public.client_use where client_id = ${clientId}`,
      );
      expect(stamps.length).toBe(0);
    });

    test('revoking removes the permission and every workspace’s access, for this client only', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const claude = await creator(max, [marrow.id], ['read']);
      const codex = await creator(max, [marrow.id], ['read'], 'Codex');
      await board.createWorkspace(claude.db, 'Lab');
      await revokeClient(max.db, claude.clientId);
      expect(await grantsOf(max, claude.clientId)).toEqual([]);
      expect(await mayCreate(max, claude.clientId)).toBe(false);
      expect(await board.listWorkspaces(claude.db)).toEqual([]);
      expect(await grantsOf(max, codex.clientId)).toHaveLength(1);
      expect(await mayCreate(max, codex.clientId)).toBe(true);
    });

    test('the record tells what the person ticked from what a creation gave, and the export holds both', async () => {
      const max = await testUser('max');
      const { clientId, db } = await creator(max);
      const made = await board.createWorkspace(db, 'Lab');
      await revokeClient(max.db, clientId);
      const { data } = await max.db
        .from('grant_audit')
        .select('kind, account_action, workspace_name')
        .eq('client_id', clientId)
        .order('id');
      expect(data).toEqual([
        { kind: 'grant.given', account_action: 'create_workspaces', workspace_name: null },
        { kind: 'grant.given_on_creation', account_action: null, workspace_name: 'Lab' },
        { kind: 'grant.removed', account_action: 'create_workspaces', workspace_name: null },
        { kind: 'grant.removed', account_action: null, workspace_name: 'Lab' },
      ]);

      const codex = await creator(max, [made.id], ['read'], 'Codex');
      const exported = (await exportMyData(max.db)) as {
        mcp_account_grants: unknown[];
        grant_audit: { kind: string }[];
      };
      expect(exported.mcp_account_grants).toEqual([
        expect.objectContaining({ client_id: codex.clientId, client_name: 'Codex', action: 'create_workspaces' }),
      ]);
      expect(exported.grant_audit.map((a) => a.kind)).toContain('grant.given_on_creation');
    });

    test('whoever leaves a workspace takes their clients’ access with them, for good', async () => {
      const [owner, member] = [await testUser('owner'), await testUser('member')];
      const shared = await board.createWorkspace(owner.db, 'Shared');
      await join(shared.id, member.id);
      const theirs = await consentedClient(member, 'Codex', shared.id, ['read']);
      const owners = await consentedClient(owner, 'Claude Code', shared.id, ['read']);
      const left = await adminClient()
        .from('memberships')
        .delete()
        .eq('workspace_id', shared.id)
        .eq('user_id', member.id);
      expect(left.error).toBeNull();
      await join(shared.id, member.id);
      expect(await board.listWorkspaces(userClient(theirs.token))).toEqual([]);
      expect(await board.listWorkspaces(userClient(owners.token))).toHaveLength(1);
    });
  });

  describe('two requests at once', () => {
    test('two tries of one creation make one workspace', async () => {
      const max = await testUser('max');
      const { clientId } = await creator(max);
      const { sql, open } = await twoSessions(max, clientId);
      try {
        const [first, second] = [await open(), await open()];
        const [made] = await first`select (public.create_workspace('Lab')).id`;
        const waiting = second`select (public.create_workspace('Lab')).id`;
        expect(await stillWaiting(waiting)).toBe(true);
        await first`commit`;
        expect(await waiting).toEqual([made]);
        await second`commit`;
        first.release();
        second.release();
      } finally {
        await sql.close();
      }
      expect(await names(max)).toEqual(['Lab']);
    });

    test('a revoke during a creation leaves the client nothing', async () => {
      const max = await testUser('max');
      const { clientId } = await creator(max);
      const { sql, open } = await twoSessions(max);
      try {
        const [client, web] = [await open(clientId), await open(null)];
        await client`select public.create_workspace('Lab')`;
        const revoking = web`select public.revoke_client_grants(${clientId}::uuid)`;
        expect(await stillWaiting(revoking)).toBe(true);
        await client`commit`;
        await revoking;
        await web`commit`;
        client.release();
        web.release();
      } finally {
        await sql.close();
      }
      // The workspace stays, the person's.
      expect(await names(max)).toEqual(['Lab']);
      expect(await grantsOf(max, clientId)).toEqual([]);
      expect(await mayCreate(max, clientId)).toBe(false);
    });

    test.each(['edit', 'consent'])('an %s that removes everything else waits for a creation too', async (how) => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const { clientId } = await creator(max, [marrow.id], ['read']);
      const { sql, open } = await twoSessions(max);
      try {
        const [client, web] = [await open(clientId), await open(null)];
        await client`select public.create_workspace('Lab')`;
        const grants = JSON.stringify([{ workspace: marrow.id, actions: ['read'] }]);
        const saving =
          how === 'edit'
            ? web`select public.edit_client_grants(${clientId}::uuid, ${grants}::text::jsonb, '{}')`
            : web`select public.set_client_grants(${clientId}::uuid, 'x', array[${marrow.id}::uuid], '{read}', '{create_workspaces}')`;
        expect(await stillWaiting(saving)).toBe(true);
        await client`commit`;
        await saving;
        await web`commit`;
        client.release();
        web.release();
      } finally {
        await sql.close();
      }
      expect((await grantsOf(max, clientId)).map((g) => g.workspace_id)).toEqual([marrow.id]);
      expect(await mayCreate(max, clientId)).toBe(how === 'consent');
    });

    test.each(['web', 'client'])(
      'an account deleted while its %s creates a workspace leaves none behind',
      async (through) => {
        const max = await testUser('max');
        const { clientId } = await creator(max);
        const name = `Left behind ${crypto.randomUUID()}`;
        const { sql, open } = await twoSessions(max);
        try {
          const [creating, deleting] = [await open(through === 'web' ? null : clientId), await open(null)];
          await creating`select public.create_workspace(${name})`;
          const gone = deleting`select public.delete_my_account()`;
          expect(await stillWaiting(gone)).toBe(true);
          await creating`commit`;
          await gone;
          await deleting`commit`;
          creating.release();
          deleting.release();
        } finally {
          await sql.close();
        }
        expect(await orphans(name)).toBe(0);
        const left = await asOwner(async (db) => await db`select 1 from public.workspaces where name = ${name}`);
        expect(left.length).toBe(0);
      },
    );

    // A write as its foreign keys take their rows, or as `touch_client` does: what the deletion needs
    // too, one row after the other, then the profile. The deletion must wait for the first without
    // holding the next.
    test.each(['workspaces', 'mcp_grants'])(
      'a write holding a row of %s can still reach the profile of an account being deleted',
      async (table) => {
        const max = await testUser('max');
        const ids = [
          (await board.createWorkspace(max.db, 'Lab')).id,
          (await board.createWorkspace(max.db, 'Atelier')).id,
        ];
        await consentedClient(max, 'Claude Code', ids, ['read', 'comment']);
        const [first, second] = ids.toSorted();
        const { sql, open } = await twoSessions(max);
        const other = new SQL(DB_URL, { max: 1 });
        try {
          const [writing, deleting] = [await other.reserve(), await open(null)];
          await writing`begin`;
          const hold = (ws = '') =>
            table === 'workspaces'
              ? writing`select 1 from public.workspaces where id = ${ws} for key share`
              : writing`select 1 from public.mcp_grants where user_id = ${max.id} and workspace_id = ${ws} for key share`;
          await hold(first);
          const gone = deleting`select public.delete_my_account()`;
          expect(await stillWaiting(gone)).toBe(true);
          if (table === 'mcp_grants') await hold(second);
          await writing`select 1 from public.profiles where id = ${max.id} for key share`;
          await writing`commit`;
          await gone;
          await deleting`commit`;
          writing.release();
          deleting.release();
        } finally {
          await Promise.all([sql.close(), other.close()]);
        }
      },
    );

    test('two members deleting their accounts at once leave no workspace behind', async () => {
      const [max, ana] = [await testUser('max'), await testUser('ana')];
      const name = `Shared ${crypto.randomUUID()}`;
      const ws = await board.createWorkspace(max.db, name);
      await asOwner((db) => db`insert into public.memberships (workspace_id, user_id) values (${ws.id}, ${ana.id})`);
      const [first, second] = [await twoSessions(max), await twoSessions(ana)];
      try {
        const [leaving, last] = [await first.open(null), await second.open(null)];
        await leaving`select public.delete_my_account()`;
        const gone = last`select public.delete_my_account()`;
        expect(await stillWaiting(gone)).toBe(true);
        await leaving`commit`;
        await gone;
        await last`commit`;
        leaving.release();
        last.release();
      } finally {
        await Promise.all([first.sql.close(), second.sql.close()]);
      }
      const left = await asOwner(async (db) => await db`select 1 from public.workspaces where name = ${name}`);
      expect(left.length).toBe(0);
    });

    test('two clients of one person cannot give the same name at once', async () => {
      const max = await testUser('max');
      const [claude, codex] = [await creator(max), await creator(max, [], [], 'Codex')];
      const { sql, open } = await twoSessions(max);
      try {
        const [one, two] = [await open(claude.clientId), await open(codex.clientId)];
        await one`select public.create_workspace('Lab')`;
        const late = two`select public.create_workspace('Lab')`.then(
          () => 'made',
          (e: Error) => e.message,
        );
        expect(await stillWaiting(late)).toBe(true);
        await one`commit`;
        expect(await late).toContain(NAME_TAKEN);
        await two`rollback`;
        one.release();
        two.release();
      } finally {
        await sql.close();
      }
      expect(await names(max)).toEqual(['Lab']);
    });

    test('an account already being deleted creates nothing', async () => {
      const max = await testUser('max');
      await creator(max);
      const name = `Too late ${crypto.randomUUID()}`;
      const { sql, open } = await twoSessions(max);
      try {
        const [deleting, creating] = [await open(null), await open(null)];
        await deleting`select public.delete_my_account()`;
        const late = creating`select public.create_workspace(${name})`.then(
          () => 'made',
          () => 'refused',
        );
        expect(await stillWaiting(late)).toBe(true);
        await deleting`commit`;
        expect(await late).toBe('refused');
        await creating`rollback`;
        creating.release();
        deleting.release();
      } finally {
        await sql.close();
      }
      expect(await orphans(name)).toBe(0);
    });
  });

  test('the permissions go with the account, and the record of them too', async () => {
    const max = await testUser('max');
    const { clientId, db } = await creator(max);
    await board.createWorkspace(db, 'Lab');
    await deleteMyAccount(max.db);
    const left = await asOwner(async (sql) => {
      const [row] = await sql`select
        (select count(*) from public.mcp_account_grants where client_id = ${clientId})
        + (select count(*) from public.mcp_grants where client_id = ${clientId})
        + (select count(*) from public.grant_audit where client_id = ${clientId})
        + (select count(*) from public.workspaces where client_id = ${clientId}) as n`;
      return Number(row.n);
    });
    expect(left).toBe(0);
  });
});
