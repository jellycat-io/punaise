// Exporting your data and deleting your account against local Supabase (`bun run test:db`):
// what goes, what stays in a workspace shared with others, and that an MCP client can do
// neither. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { adminClient, authorize, registerClient, testUser, userClient } from './oauth-fixture.ts';

type Export = {
  account: { email: string; identities: { provider: string }[]; sessions: unknown[] };
  memberships: { workspace: string; role: string }[];
  comments: { body: string }[];
  cards_created: { title: string }[];
};

/** Makes `user` a member of `workspaceId`: there is no invitation flow yet, so the admin key does it. */
async function join(workspaceId: string, userId: string) {
  const { error } = await adminClient().from('memberships').insert({ workspace_id: workspaceId, user_id: userId });
  if (error) throw error;
}

/** Auth's audit rows naming `userId`, as actor or as target; PostgREST does not serve `auth`. */
async function auditRows(userId: string): Promise<number> {
  const db = new SQL(process.env.SUPABASE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  try {
    const [row] = await db`select count(*)::int as n from auth.audit_log_entries
      where payload ->> 'actor_id' = ${userId} or payload -> 'traits' ->> 'user_id' = ${userId}`;
    return (row as { n: number }).n;
  } finally {
    await db.close();
  }
}

/** Who belongs to a workspace and as what, owners first. */
const roles = async (workspaceId: string) =>
  (await adminClient().from('memberships').select('user_id, role').eq('workspace_id', workspaceId).order('role')).data;

async function clientToken(user: Awaited<ReturnType<typeof testUser>>, workspaceId: string) {
  const clientId = await registerClient('Claude Code');
  return authorize(clientId, user.db, async () => {
    const { error } = await user.db.rpc('set_client_grants', {
      client: clientId,
      client_name: 'Claude Code',
      workspaces: [workspaceId],
      actions: ['read', 'comment', 'move', 'create'],
    });
    if (error) throw error;
  });
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('account', () => {
  test('the export holds your account and what you wrote, and nothing written by others', async () => {
    const max = await testUser('max');
    const other = await testUser('other');
    const shared = await board.createWorkspace(max.db, 'Shared');
    await join(shared.id, other.id);
    const card = await board.createCard(max.db, { workspaceId: shared.id, title: 'Mine' });
    await board.addComment(max.db, card.id, 'my comment');
    await board.addComment(other.db, card.id, 'their comment');

    const data = (await exportMyData(max.db)) as Export;
    expect(data.account.email).toBe(max.email);
    expect(data.account.identities.map((i) => i.provider)).toEqual(['email']);
    expect(data.account.sessions.length).toBeGreaterThan(0);
    expect(data.memberships).toEqual([expect.objectContaining({ workspace: 'Shared', role: 'owner' })]);
    expect(data.cards_created.map((c) => c.title)).toEqual(['Mine']);
    expect(data.comments.map((c) => c.body)).toEqual(['my comment']);
  });

  test('an MCP client can neither export nor delete the account', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const asClient = userClient(await clientToken(max, marrow.id));
    await expect(exportMyData(asClient)).rejects.toThrow('from the web app');
    await expect(deleteMyAccount(asClient)).rejects.toThrow('from the web app');
    expect(await board.listWorkspaces(max.db)).toHaveLength(1);
  });

  test('deleting the account removes its own workspaces and keeps its words in shared ones, unattributed', async () => {
    const max = await testUser('max');
    const other = await testUser('other');
    const alone = await board.createWorkspace(max.db, 'Alone');
    const aloneCard = await board.createCard(max.db, { workspaceId: alone.id, title: 'Private' });
    const shared = await board.createWorkspace(max.db, 'Shared');
    await join(shared.id, other.id);
    const card = await board.createCard(max.db, { workspaceId: shared.id, title: 'Kept' });
    await board.addComment(max.db, card.id, 'kept comment');
    await clientToken(max, shared.id);
    const before = await board.readCard(max.db, card.id);
    // The fixture creates users through the admin API and signs them in: both kinds of audit row.
    expect(await auditRows(max.id)).toBeGreaterThan(1);

    await deleteMyAccount(max.db);

    const admin = adminClient();
    expect((await admin.from('workspaces').select('id').eq('id', alone.id)).data).toEqual([]);
    expect((await admin.from('cards').select('id').eq('id', aloneCard.id)).data).toEqual([]);
    expect((await admin.auth.admin.getUserById(max.id)).data.user).toBeNull();
    expect((await admin.from('mcp_grants').select('client_id').eq('user_id', max.id)).data).toEqual([]);

    // The other member still has the shared board, now as its owner, with the words unattributed.
    const seen = await board.readCard(other.db, card.id);
    expect(seen.created_by).toBeNull();
    expect(seen.updated_at).toBe(before.updated_at);
    expect(seen.comments.map((c) => [c.body, c.author])).toEqual([['kept comment', null]]);
    expect(await roles(shared.id)).toEqual([{ user_id: other.id, role: 'owner' }]);
    const { data: log } = await other.db
      .from('activity')
      .select('kind, actor_id, data')
      .eq('workspace_id', shared.id)
      .is('card_id', null)
      .order('id');
    expect(log).toEqual([
      { kind: 'owner.changed', actor_id: null, data: { to: other.id } },
      { kind: 'member.deleted', actor_id: null, data: {} },
    ]);
    expect(await auditRows(max.id)).toBe(0);
  });

  test('ownership passes to the longest-standing member, and only when the owner leaves', async () => {
    const max = await testUser('max');
    const [first, second] = [await testUser('first'), await testUser('second')];
    const owned = await board.createWorkspace(max.db, 'Owned');
    await join(owned.id, first.id);
    await join(owned.id, second.id);
    const theirs = await board.createWorkspace(first.db, 'Theirs');
    await join(theirs.id, max.id);

    await deleteMyAccount(max.db);

    expect(await roles(owned.id)).toEqual([
      { user_id: first.id, role: 'owner' },
      { user_id: second.id, role: 'member' },
    ]);
    expect(await roles(theirs.id)).toEqual([{ user_id: first.id, role: 'owner' }]);
  });

  test('a description has the same bound in the app and in the database', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Long' });
    const long = 'x'.repeat(board.DESCRIPTION_MAX + 1);
    await expect(board.editCard(max.db, card.id, { description: long })).rejects.toThrow('limit');
    const direct = await max.db.from('cards').update({ description: long }).eq('id', card.id);
    expect(direct.error?.message).toContain('cards_description_length');
  });

  test('a card still keeps its author against a member who tries to clear it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Signed' });
    const cleared = await max.db.from('cards').update({ created_by: null }).eq('id', card.id);
    expect(cleared.error?.message).toContain('keeps its author');
  });
});
