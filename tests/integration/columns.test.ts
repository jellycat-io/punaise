// Columns against local Supabase (`bun run test:db`): creating, renaming, reordering, the done
// column, and deleting only an empty one, with what happens to its archived cards. Skipped unless
// PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import type { GrantAction } from '../../src/db/grants.ts';
import { DB_URL, adminClient, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

const names = async (user: User, workspaceId: string) =>
  (await board.listColumns(user.db, workspaceId)).map((c) => c.name);

/** The workspace's column rows of the log, oldest first. */
async function columnLog(user: User, workspaceId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data')
    .eq('workspace_id', workspaceId)
    .like('kind', 'column.%')
    .order('id');
  if (error) throw error;
  return data;
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('columns', () => {
  afterEach(cleanUp);

  test('a member creates, renames and reorders columns, each logged', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog] = await board.listColumns(max.db, marrow.id);
    const blocked = await board.createColumn(max.db, marrow.id, 'Blocked', backlog!.id);
    const shipped = await board.createColumn(max.db, marrow.id, 'Shipped');
    expect(await names(max, marrow.id)).toEqual(['Backlog', 'Blocked', 'In progress', 'Review', 'Done', 'Shipped']);

    await board.renameColumn(max.db, blocked.id, 'Waiting');
    await board.moveColumnBetween(max.db, shipped.id, { above: null, below: backlog!.id });
    expect(await names(max, marrow.id)).toEqual(['Shipped', 'Backlog', 'Waiting', 'In progress', 'Review', 'Done']);

    const log = await columnLog(max, marrow.id);
    // The four default columns came with the workspace; only the changes after it are logged.
    expect(log.map((r) => r.kind)).toEqual(['column.created', 'column.created', 'column.renamed', 'column.moved']);
    expect(log[2]?.data).toMatchObject({ from: 'Blocked', to: 'Waiting' });
  });

  test('moving between tied columns renumbers them quietly', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const columns = await board.listColumns(max.db, marrow.id);
    const db = new SQL(DB_URL);
    try {
      await db`update public.columns set position = 1 where workspace_id = ${marrow.id}`;
    } finally {
      await db.close();
    }
    const tied = await board.listColumns(max.db, marrow.id);
    const before = (await columnLog(max, marrow.id)).length;
    const last = tied.at(-1)!;
    await board.moveColumnBetween(max.db, last.id, { above: tied[0]!.id, below: tied[1]!.id });
    const after = await board.listColumns(max.db, marrow.id);
    expect(after.map((c) => c.id)).toEqual([tied[0]!.id, last.id, tied[1]!.id, tied[2]!.id]);
    expect(new Set(after.map((c) => c.position)).size).toBe(columns.length);
    // The renumber writes nothing: one row, the move itself.
    expect((await columnLog(max, marrow.id)).slice(before).map((r) => r.kind)).toEqual(['column.moved']);
  });

  test('one done column per workspace, moved in one call, and cleared', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const columns = await board.listColumns(max.db, marrow.id);
    const done = columns.find((c) => c.name === 'Done')!;
    const review = columns.find((c) => c.name === 'Review')!;
    expect((await board.setDoneColumn(max.db, marrow.id, done.id))?.id).toBe(done.id);
    expect((await board.setDoneColumn(max.db, marrow.id, review.id))?.id).toBe(review.id);
    expect((await board.listColumns(max.db, marrow.id)).filter((c) => c.done).map((c) => c.id)).toEqual([review.id]);
    expect(await board.setDoneColumn(max.db, marrow.id, null)).toBeNull();
    expect((await board.listColumns(max.db, marrow.id)).some((c) => c.done)).toBe(false);
    // A new column is never born done, whatever the body says.
    const forged = await max.db
      .from('columns')
      .insert({ workspace_id: marrow.id, name: 'Sneaky', position: 99, done: true })
      .select()
      .single();
    expect(forged.data?.done).toBe(false);
    expect((await columnLog(max, marrow.id)).map((r) => r.kind).filter((k) => k.startsWith('column.done'))).toEqual([
      'column.done_set',
      'column.done_cleared',
      'column.done_set',
      'column.done_cleared',
    ]);
  });

  test('only an empty column is deleted; its archived cards lose their column and come back to a chosen one', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, progress] = await board.listColumns(max.db, marrow.id);
    const live = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Live', columnId: progress!.id });
    const shelved = await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Shelved',
      columnId: progress!.id,
    });
    await board.archiveCard(max.db, shelved.id);

    await expect(board.deleteColumn(max.db, progress!.id)).rejects.toThrow("can't be deleted");
    await board.archiveCard(max.db, live.id);
    const deleted = await board.deleteColumn(max.db, progress!.id);
    expect(deleted.id).toBe(progress!.id);
    expect(await names(max, marrow.id)).toEqual(['Backlog', 'Review', 'Done']);
    expect((await columnLog(max, marrow.id)).at(-1)).toMatchObject({
      kind: 'column.deleted',
      data: { name: 'In progress', archived_cards: 2 },
    });

    const archived = await board.listArchivedCards(max.db, marrow.id);
    expect(archived.map((c) => c.column_id)).toEqual([null, null]);
    // The card's own log says nothing of the delete: the column's row does.
    expect((await board.readCard(max.db, live.id)).activity.map((a) => a.kind)).toEqual([
      'card.created',
      'card.archived',
    ]);
    await expect(board.restoreCard(max.db, live.id)).rejects.toThrow('choose a column');
    const restored = await board.restoreCard(max.db, live.id, backlog!.id);
    expect(restored.column_id).toBe(backlog!.id);
    expect((await board.readCard(max.db, live.id)).activity.at(-1)).toMatchObject({
      kind: 'card.restored',
      data: { column_id: backlog!.id },
    });
  });

  test('no caller nulls a card column itself, archived or not', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Kept' });
    await board.archiveCard(max.db, card.id);
    const agent = await grantedClient(max, marrow.id, ['read', 'manage_cards']);
    for (const db of [max.db, agent]) {
      const nulled = await db.from('cards').update({ column_id: null }).eq('id', card.id);
      expect(nulled.error?.message).toContain('keeps its column');
    }
  });

  test('a workspace keeps one column, even under two concurrent deletes', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const columns = await board.listColumns(max.db, marrow.id);
    await board.deleteColumn(max.db, columns[0]!.id);
    await board.deleteColumn(max.db, columns[1]!.id);
    const results = await Promise.allSettled([
      board.deleteColumn(max.db, columns[2]!.id),
      board.deleteColumn(max.db, columns[3]!.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(String((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toContain(
      'at least one column',
    );
    expect(await board.listColumns(max.db, marrow.id)).toHaveLength(1);
  });

  test('a move racing the delete never strands a live card', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, progress] = await board.listColumns(max.db, marrow.id);
    const cards = await Promise.all(
      ['a', 'b', 'c', 'd'].map((title) =>
        board.createCard(max.db, { workspaceId: marrow.id, title, columnId: backlog!.id }),
      ),
    );
    await Promise.allSettled([
      board.deleteColumn(max.db, progress!.id),
      ...cards.map((c) => board.moveCard(max.db, c.id, progress!.id)),
    ]);
    const live = await board.listCards(max.db, marrow.id);
    const columnIds = new Set((await board.listColumns(max.db, marrow.id)).map((c) => c.id));
    expect(live).toHaveLength(4);
    expect(live.every((c) => c.column_id !== null && columnIds.has(c.column_id))).toBe(true);
  });

  test('a workspace holds at most 20 columns', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    for (let i = 0; i < 16; i++) await board.createColumn(max.db, marrow.id, `Column ${i}`);
    await expect(board.createColumn(max.db, marrow.id, 'One more')).rejects.toThrow('at most 20 columns');
  });

  test('board management is its own grant: card management and read are refused every board write', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, progress] = await board.listColumns(max.db, marrow.id);
    for (const actions of [['read'], ['read', 'comment', 'manage_cards', 'create']] satisfies GrantAction[][]) {
      const agent = await grantedClient(max, marrow.id, actions);
      await expect(board.createColumn(agent, marrow.id, 'Agent column')).rejects.toThrow(
        /^create column: not granted$/,
      );
      await expect(board.renameColumn(agent, backlog!.id, 'Renamed')).rejects.toThrow('not found, or not granted');
      await expect(board.moveColumnBetween(agent, progress!.id, { above: null, below: backlog!.id })).rejects.toThrow(
        /^move column: not found, or not granted$/,
      );
      await expect(board.setDoneColumn(agent, marrow.id, progress!.id)).rejects.toThrow('manage this board');
      await expect(board.setDoneColumn(agent, marrow.id, null)).rejects.toThrow('manage this board');
      await expect(board.deleteColumn(agent, progress!.id)).rejects.toThrow('not found, or not granted');
    }
    expect(await names(max, marrow.id)).toEqual(['Backlog', 'In progress', 'Review', 'Done']);

    const manager = await grantedClient(max, marrow.id, ['read', 'manage_board']);
    const added = await board.createColumn(manager, marrow.id, 'Agent column');
    await board.setDoneColumn(manager, marrow.id, added.id);
    await board.deleteColumn(manager, progress!.id);
    expect((await columnLog(max, marrow.id)).at(-3)).toMatchObject({ kind: 'column.created' });
    const { data } = await max.db
      .from('activity')
      .select('client_name')
      .eq('kind', 'column.deleted')
      .eq('workspace_id', marrow.id);
    expect(data?.[0]?.client_name).toBe('Claude Code');
  });

  test('board management alone deletes a column holding archived cards, which keep their updated_at', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [, progress] = await board.listColumns(max.db, marrow.id);
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Shelved', columnId: progress!.id });
    const archived = await board.archiveCard(max.db, card.id);
    const manager = await grantedClient(max, marrow.id, ['read', 'manage_board']);
    await board.deleteColumn(manager, progress!.id);
    const [orphan] = await board.listArchivedCards(max.db, marrow.id);
    expect(orphan).toMatchObject({ id: card.id, column_id: null, updated_at: archived.updated_at });
  });

  test('a done mark or a neighbour outside the workspace is refused and changes nothing', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const other = await board.createWorkspace(max.db, 'Other');
    const columns = await board.listColumns(max.db, marrow.id);
    const [foreign] = await board.listColumns(max.db, other.id);
    const done = columns.find((c) => c.name === 'Done')!;
    const review = columns.find((c) => c.name === 'Review')!;
    await board.setDoneColumn(max.db, marrow.id, done.id);

    await expect(board.setDoneColumn(max.db, marrow.id, foreign!.id)).rejects.toThrow('not in this workspace');
    await board.deleteColumn(max.db, review.id);
    await expect(board.setDoneColumn(max.db, marrow.id, review.id)).rejects.toThrow('not in this workspace');
    expect((await board.listColumns(max.db, marrow.id)).filter((c) => c.done).map((c) => c.id)).toEqual([done.id]);

    await expect(board.createColumn(max.db, marrow.id, 'Stray', foreign!.id)).rejects.toThrow('not in this workspace');
    await expect(
      board.moveColumnBetween(max.db, done.id, { above: foreign!.id, below: columns[0]!.id }),
    ).rejects.toThrow('not in this workspace');
    expect(await names(max, marrow.id)).toEqual(['Backlog', 'In progress', 'Done']);
  });

  test('two concurrent done marks end with one of them, both succeeding', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const columns = await board.listColumns(max.db, marrow.id);
    const results = await Promise.allSettled(columns.map((c) => board.setDoneColumn(max.db, marrow.id, c.id)));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect((await board.listColumns(max.db, marrow.id)).filter((c) => c.done)).toHaveLength(1);
  });

  test('a plain member manages columns on the web too', async () => {
    const max = await testUser('max');
    const ada = await testUser('ada');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ada.id);
    const added = await board.createColumn(ada.db, marrow.id, 'Ada’s');
    await board.renameColumn(ada.db, added.id, 'Ada’s column');
    await board.deleteColumn(ada.db, added.id);
    expect(await names(max, marrow.id)).toEqual(['Backlog', 'In progress', 'Review', 'Done']);
  });

  test('deleting a workspace or an account takes its columns, archived cards and all', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog] = await board.listColumns(max.db, marrow.id);
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'Live' });
    const shelved = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Shelved', columnId: backlog!.id });
    await board.archiveCard(max.db, shelved.id);
    await board.deleteWorkspace(max.db, marrow.id);
    const { count } = await adminClient()
      .from('columns')
      .select('*', { count: 'exact', head: true })
      .eq('workspace_id', marrow.id);
    expect(count).toBe(0);

    const ada = await testUser('ada');
    const adas = await board.createWorkspace(ada.db, 'Ada’s');
    await board.createCard(ada.db, { workspaceId: adas.id, title: 'Live' });
    const gone = await board.createCard(ada.db, { workspaceId: adas.id, title: 'Shelved' });
    await board.archiveCard(ada.db, gone.id);
    const { error } = await ada.db.rpc('delete_my_account');
    expect(error).toBeNull();
    const left = await adminClient().from('workspaces').select('id').eq('id', adas.id);
    expect(left.data).toEqual([]);
  });

  test('a column keeps its author: a forged or cleared author is refused, a rename and a reorder are not', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const shipped = await board.createColumn(ana.db, marrow.id, 'Shipped');
    expect(shipped.created_by).toBe(ana.id);

    // An insert that names someone else is stamped with its caller all the same.
    const inserted = await max.db
      .from('columns')
      .insert({ workspace_id: marrow.id, name: 'Forged', position: 99, created_by: ana.id })
      .select('created_by')
      .single();
    expect(inserted.error).toBeNull();
    expect(inserted.data).toEqual({ created_by: max.id });

    const authorOf = async () =>
      (await board.listColumns(max.db, marrow.id)).find((c) => c.id === shipped.id)?.created_by;
    for (const [who, value] of [
      [max, max.id],
      [max, null],
      [ana, null],
    ] as const) {
      const { error } = await who.db.from('columns').update({ created_by: value }).eq('id', shipped.id);
      expect(error?.message).toBe('a column stays in its workspace and keeps its author');
      expect(await authorOf()).toBe(ana.id);
    }

    await board.renameColumn(max.db, shipped.id, 'Released');
    const [first] = await board.listColumns(max.db, marrow.id);
    await board.moveColumnBetween(max.db, shipped.id, { above: null, below: first!.id });
    const after = await board.listColumns(max.db, marrow.id);
    expect(after[0]).toMatchObject({ id: shipped.id, name: 'Released', created_by: ana.id });
  });
});
