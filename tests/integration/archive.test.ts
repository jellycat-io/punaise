// Archiving, restoring and deleting cards against local Supabase (`bun run test:db`): who may do
// each, what the board and the log show after. Skipped unless PUNAISE_DB=1.
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { adminClient, authorize, cleanUp, registerClient, testUser, userClient } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** Makes `user` a plain member of `workspaceId`: there is no invitation flow yet, so the admin key does it. */
async function join(workspaceId: string, userId: string) {
  const { error } = await adminClient().from('memberships').insert({ workspace_id: workspaceId, user_id: userId });
  if (error) throw error;
}

/** An MCP client of `user`'s, granted every action on `workspaceId`. */
async function client(user: User, workspaceId: string) {
  const clientId = await registerClient('Claude Code');
  const token = await authorize(clientId, user.db, async () => {
    const { error } = await user.db.rpc('set_client_grants', {
      client: clientId,
      client_name: 'Claude Code',
      workspaces: [workspaceId],
      actions: ['read', 'comment', 'move', 'create'],
    });
    if (error) throw error;
  });
  return userClient(token);
}

/** The workspace's log, oldest first, as kinds and data. */
async function log(user: User, workspaceId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, card_id, data')
    .eq('workspace_id', workspaceId)
    .order('id');
  if (error) throw error;
  return data;
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('archive and delete', () => {
  afterEach(cleanUp);

  test('an archived card leaves the board and search, and comes back where it was', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Shelved idea' });

    const archived = await board.archiveCard(max.db, card.id);
    expect(archived.archived_at).not.toBeNull();
    expect(await board.listCards(max.db, marrow.id)).toEqual([]);
    expect(await board.searchCards(max.db, 'Shelved')).toEqual([]);
    expect((await board.listArchivedCards(max.db, marrow.id)).map((c) => c.id)).toEqual([card.id]);
    // Archiving again keeps the first time.
    expect((await board.archiveCard(max.db, card.id)).archived_at).toBe(archived.archived_at);

    const restored = await board.restoreCard(max.db, card.id);
    expect(restored.archived_at).toBeNull();
    expect(restored.column_id).toBe(card.column_id);
    expect((await board.listCards(max.db, marrow.id)).map((c) => c.id)).toEqual([card.id]);
    expect((await board.readCard(max.db, card.id)).activity.map((a) => a.kind)).toEqual([
      'card.created',
      'card.archived',
      'card.restored',
    ]);
  });

  test('the archive time comes from the clock, and an update that also moves logs both', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Backdated' });
    const columns = await board.listColumns(max.db, marrow.id);
    const done = columns.at(-1)!;

    const before = Date.now();
    const { data, error } = await max.db
      .from('cards')
      .update({ archived_at: '2000-01-01T00:00:00Z', column_id: done.id })
      .eq('id', card.id)
      .select()
      .single();
    if (error) throw error;
    expect(new Date(data.archived_at!).getTime()).toBeGreaterThanOrEqual(before - 5000);
    expect((await board.readCard(max.db, card.id)).activity.map((a) => a.kind)).toEqual([
      'card.created',
      'card.archived',
      'card.moved',
    ]);
  });

  test('an MCP client archives under its move grant, but neither restores nor deletes', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Agent work' });
    const agent = await client(max, marrow.id);

    await expect(board.deleteCard(agent, card.id)).rejects.toThrow('delete card: not found, or not granted');
    const archived = await board.archiveCard(agent, card.id);
    expect(archived.archived_at).not.toBeNull();
    const entry = (await board.readCard(max.db, card.id)).activity.at(-1);
    expect(entry).toMatchObject({ kind: 'card.archived', client_name: 'Claude Code' });
    await expect(board.restoreCard(agent, card.id)).rejects.toThrow('may archive a card, not restore it');
    expect((await board.readCard(max.db, card.id)).archived_at).not.toBeNull();
  });

  test('a member deletes their own card for good, and the log keeps its title', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Mistake' });
    await board.addComment(max.db, card.id, 'a comment');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'o', repo: 'r', ref: '1' });

    await board.deleteCard(max.db, card.id);
    await expect(board.readCard(max.db, card.id)).rejects.toThrow('not found');
    const admin = adminClient();
    for (const table of ['comments', 'card_links', 'activity'] as const) {
      const { count } = await admin.from(table).select('*', { count: 'exact', head: true }).eq('card_id', card.id);
      expect(count).toBe(0);
    }
    expect((await log(max, marrow.id)).at(-1)).toEqual({
      kind: 'card.deleted',
      card_id: null,
      data: { card_id: card.id, title: 'Mistake' },
    });
  });

  test('only the card’s author or a workspace owner deletes it; any member archives and restores', async () => {
    const owner = await testUser('owner');
    const author = await testUser('author');
    const other = await testUser('other');
    const shared = await board.createWorkspace(owner.db, 'Shared');
    await join(shared.id, author.id);
    await join(shared.id, other.id);
    const card = await board.createCard(author.db, { workspaceId: shared.id, title: 'By the author' });

    await expect(board.deleteCard(other.db, card.id)).rejects.toThrow('delete card: not found, or not granted');
    await board.archiveCard(other.db, card.id);
    await board.restoreCard(other.db, card.id);

    await board.deleteCard(owner.db, card.id);
    await expect(board.readCard(author.db, card.id)).rejects.toThrow('not found');

    const own = await board.createCard(author.db, { workspaceId: shared.id, title: 'Author deletes' });
    await board.deleteCard(author.db, own.id);
    expect(await board.listCards(owner.db, shared.id)).toEqual([]);
  });

  test('a workspace deleted with its cards leaves no card.deleted row behind', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Goes with it' });
    // Workspaces have no delete policy; an account deletion is the path that removes one.
    const { error } = await adminClient().from('workspaces').delete().eq('id', marrow.id);
    expect(error).toBeNull();
    const { count } = await adminClient()
      .from('activity')
      .select('*', { count: 'exact', head: true })
      .eq('workspace_id', marrow.id);
    expect(count).toBe(0);
  });
});
