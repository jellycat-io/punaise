// When each MCP client was last used and connected (Connections): stamped from the MCP server at
// most once per five minutes, by the database's clock, readable by its person only, on the web,
// and gone with the client's grants or the account. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as board from '../../src/db/board.ts';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import { editClientGrants, listClientUse, revokeClient } from '../../src/db/grants.ts';
import { createMcpHandler } from '../../server/mcp.ts';
import {
  DB_URL,
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  authorize,
  cleanUp,
  join,
  registerClient,
  testUser,
  userClient,
} from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

async function connected(user: User, workspaceId: string) {
  const clientId = await registerClient('Claude');
  const token = await authorize(clientId, user.db, async () => {
    const { error } = await user.db.rpc('set_client_grants', {
      client: clientId,
      client_name: 'Claude',
      workspaces: [workspaceId],
      actions: ['read'],
    });
    if (error) throw error;
  });
  return { clientId, token, db: userClient(token) };
}

/** The stamp as the database holds it, read past RLS. */
async function stamp(userId: string, clientId: string): Promise<Date | null> {
  const db = new SQL(DB_URL);
  try {
    const rows =
      await db`select last_used_at from public.client_use where user_id = ${userId} and client_id = ${clientId}`;
    return (rows[0]?.last_used_at as Date | undefined) ?? null;
  } finally {
    await db.close();
  }
}

/** Moves the stamp back by `minutes`, as if the client had last acted then. */
async function age(userId: string, clientId: string, minutes: number): Promise<Date> {
  const db = new SQL(DB_URL);
  try {
    const rows = await db`update public.client_use set last_used_at = last_used_at - make_interval(mins => ${minutes})
      where user_id = ${userId} and client_id = ${clientId} returning last_used_at`;
    return rows[0].last_used_at as Date;
  } finally {
    await db.close();
  }
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('client use', () => {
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

  async function mcp(token: string): Promise<Client> {
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    return client;
  }

  test('a client is never used until it calls the MCP server, then stamped once per five minutes', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { clientId, token, db } = await connected(max, marrow.id);

    const before = (await listClientUse(max.db)).find((c) => c.client_id === clientId);
    expect(before?.last_used_at).toBeNull();
    expect(before?.connected_at).not.toBeNull();

    const client = await mcp(token);
    await client.callTool({ name: 'list_workspaces', arguments: {} });
    const first = await stamp(max.id, clientId);
    expect(first).not.toBeNull();
    const listed = (await listClientUse(max.db)).find((c) => c.client_id === clientId);
    expect(new Date(listed?.last_used_at ?? 0).getTime()).toBe(first?.getTime() ?? -1);

    // More calls within five minutes write nothing, through the server or straight to the database.
    await client.callTool({ name: 'list_workspaces', arguments: {} });
    await board.touchClient(db);
    expect((await stamp(max.id, clientId))?.getTime()).toBe(first?.getTime() ?? -1);
    await client.close();

    const aged = await age(max.id, clientId, 4);
    await board.touchClient(db);
    expect((await stamp(max.id, clientId))?.getTime()).toBe(aged.getTime());

    await age(max.id, clientId, 2);
    await board.touchClient(db);
    expect((await stamp(max.id, clientId))?.getTime()).toBeGreaterThan(aged.getTime());
  });

  test('the stamp is its person’s alone: co-members and MCP clients read none of it', async () => {
    const max = await testUser('max');
    const other = await testUser('other');
    const shared = await board.createWorkspace(max.db, 'Shared');
    await join(shared.id, other.id);
    const { clientId, db } = await connected(max, shared.id);
    await board.touchClient(db);

    expect((await other.db.from('client_use').select('*')).data).toEqual([]);
    expect((await listClientUse(other.db)).map((c) => c.client_id)).not.toContain(clientId);

    expect((await db.from('client_use').select('*')).data).toEqual([]);
    await expect(listClientUse(db)).rejects.toThrow('from the web app');
    expect((await max.db.from('client_use').select('client_id')).data).toEqual([{ client_id: clientId }]);
  });

  test('a client touches only its own row, at the database’s time, and writes nothing else', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { clientId, db } = await connected(max, marrow.id);
    const other = await connected(max, marrow.id);
    await board.touchClient(db);
    const first = await stamp(max.id, clientId);

    const forged = await db
      .from('client_use')
      .insert({ user_id: max.id, client_id: other.clientId, last_used_at: '2030-01-01T00:00:00Z' });
    expect(forged.error?.message).toMatch(/^new row violates row-level security policy for table "client_use"$/);
    const moved = await db
      .from('client_use')
      .update({ last_used_at: '2030-01-01T00:00:00Z' })
      .eq('client_id', clientId)
      .select();
    expect(moved.data ?? []).toEqual([]);
    const webMoved = await max.db
      .from('client_use')
      .update({ last_used_at: '2030-01-01T00:00:00Z' })
      .eq('client_id', clientId)
      .select();
    expect(webMoved.data ?? []).toEqual([]);
    await db.from('client_use').delete().eq('client_id', clientId);

    expect((await stamp(max.id, clientId))?.getTime()).toBe(first?.getTime() ?? -1);
    expect(await stamp(max.id, other.clientId)).toBeNull();
    // The web session is no client, so it has no use to record.
    await expect(board.touchClient(max.db)).rejects.toThrow('only an MCP client');
  });

  test('revoking clears the stamp, and a revoked client cannot stamp again; an edit keeps it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const side = await board.createWorkspace(max.db, 'Side');
    const { clientId, db } = await connected(max, marrow.id);
    await board.touchClient(db);

    await editClientGrants(max.db, clientId, [{ workspaceId: side.id, actions: ['read'] }]);
    expect(await stamp(max.id, clientId)).not.toBeNull();

    await revokeClient(max.db, clientId);
    expect(await stamp(max.id, clientId)).toBeNull();
    // Its token may outlive the consent for a while: still no grant, so no stamp.
    await db.rpc('touch_client');
    expect(await stamp(max.id, clientId)).toBeNull();
  });

  test('the export holds the stamps, and deleting the account removes them', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { clientId, db } = await connected(max, marrow.id);
    await board.touchClient(db);

    const data = (await exportMyData(max.db)) as {
      client_use: { user_id: string; client_id: string; last_used_at: string }[];
    };
    expect(data.client_use).toEqual([{ user_id: max.id, client_id: clientId, last_used_at: expect.any(String) }]);

    await deleteMyAccount(max.db);
    expect(await stamp(max.id, clientId)).toBeNull();
  });
});
