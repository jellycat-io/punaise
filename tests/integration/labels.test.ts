// Labels against local Supabase (`bun run test:db`): the palette under board management, a
// card's labels under card management or at creation, the caps, the log, and what deletes take.
// Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { LABEL_COLORS } from '../../src/domain/label-palette.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

async function log(user: User, workspaceId: string, prefix: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data, card_id')
    .eq('workspace_id', workspaceId)
    .like('kind', `${prefix}%`)
    .order('id');
  if (error) throw error;
  return data;
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('labels', () => {
  afterEach(cleanUp);

  test('the palette in the code is the database enum, in order', async () => {
    const db = new SQL(DB_URL);
    try {
      const [row] = await db`select enum_range(null::public.label_color)::text[] as colors`;
      expect(row.colors).toEqual([...LABEL_COLORS]);
    } finally {
      await db.close();
    }
  });

  test('a member makes, renames, recolours and deletes labels, each logged', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const bug = await board.createLabel(max.db, marrow.id, { name: ' bug ', color: 'red' });
    expect(bug).toMatchObject({ name: 'bug', color: 'red', created_by: max.id });
    await expect(board.createLabel(max.db, marrow.id, { name: 'BUG', color: 'blue' })).rejects.toThrow(
      'already in this workspace',
    );
    await expect(board.createLabel(max.db, marrow.id, { name: '   ', color: 'blue' })).rejects.toThrow(
      /^create label: a label name is 1 to 30 characters$/,
    );
    await board.updateLabel(max.db, bug.id, { name: 'defect', color: 'orange' });
    // The author is the token's, and only an account deletion clears it.
    const { error: unstamp } = await max.db.from('labels').update({ created_by: null }).eq('id', bug.id);
    expect(unstamp?.message).toContain('name and colour only');

    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Carries it' });
    await board.setCardLabels(max.db, card.id, { add: [bug.id] });
    await board.deleteLabel(max.db, bug.id);
    expect((await board.readCard(max.db, card.id)).labels).toEqual([]);

    expect((await log(max, marrow.id, 'label.')).map((r) => [r.kind, r.data])).toEqual([
      ['label.created', { label_id: bug.id, name: 'bug', color: 'red' }],
      [
        'label.changed',
        { label_id: bug.id, from: { name: 'bug', color: 'red' }, to: { name: 'defect', color: 'orange' } },
      ],
      ['label.deleted', { label_id: bug.id, name: 'defect', cards: 1 }],
    ]);
    // Taken off with the label: the label's row says so, the card's log does not.
    expect((await log(max, marrow.id, 'card.label')).map((r) => r.kind)).toEqual(['card.label_added']);
  });

  test("a card's labels: added and removed in one call, logged, and only its workspace's", async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const other = await board.createWorkspace(max.db, 'Other');
    const [bug, ui] = await Promise.all([
      board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red' }),
      board.createLabel(max.db, marrow.id, { name: 'ui', color: 'blue' }),
    ]);
    const foreign = await board.createLabel(max.db, other.id, { name: 'bug', color: 'red' });
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Labelled' });

    expect(await board.setCardLabels(max.db, card.id, { add: [bug.id, ui.id, bug.id] })).toHaveLength(2);
    expect(await board.setCardLabels(max.db, card.id, { add: [bug.id], remove: [ui.id] })).toEqual([
      { label_id: bug.id },
    ]);
    await expect(board.setCardLabels(max.db, card.id, { add: [foreign.id] })).rejects.toThrow(
      "not in this card's workspace",
    );
    expect((await log(max, marrow.id, 'card.label')).map((r) => [r.kind, (r.data as { name: string }).name])).toEqual([
      ['card.label_added', 'bug'],
      ['card.label_added', 'ui'],
      ['card.label_removed', 'ui'],
    ]);
    const [listed] = await board.listCards(max.db, marrow.id);
    expect(listed?.labels).toEqual([{ label_id: bug.id }]);
  });

  test('caps: 50 labels per workspace, 10 per card', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const db = new SQL(DB_URL);
    try {
      await db`insert into public.labels (workspace_id, name)
               select ${marrow.id}, 'label ' || n from generate_series(1, 50) n`;
    } finally {
      await db.close();
    }
    await expect(board.createLabel(max.db, marrow.id, { name: 'one more', color: 'gray' })).rejects.toThrow(
      'at most 50 labels',
    );
    const labels = await board.listLabels(max.db, marrow.id);
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Crowded' });
    await board.setCardLabels(max.db, card.id, { add: labels.slice(0, 10).map((l) => l.id) });
    await expect(board.setCardLabels(max.db, card.id, { add: [labels[10]!.id] })).rejects.toThrow('at most 10 labels');
    // Fields and labels are one transaction: the refused label leaves the priority as it was.
    await expect(board.updateCard(max.db, card.id, { priority: 'urgent' }, { add: [labels[10]!.id] })).rejects.toThrow(
      'at most 10 labels',
    );
    expect((await board.readCard(max.db, card.id)).priority).toBe('none');
    const edited = await board.updateCard(
      max.db,
      card.id,
      { priority: 'high' },
      { add: [labels[10]!.id], remove: [labels[0]!.id] },
    );
    expect(edited.priority).toBe('high');
    expect(edited.labels).toHaveLength(10);
    const { error: unknown } = await max.db.rpc('update_card', { card: card.id, fields: { column_id: card.id } });
    expect(unknown?.message).toContain('a card has no field column_id');
    await expect(
      board.createCard(max.db, {
        workspaceId: marrow.id,
        title: 'Too many',
        labelIds: labels.slice(0, 11).map((l) => l.id),
      }),
    ).rejects.toThrow('at most 10 labels');
  });

  test('the palette is board management; a card is labelled under card management, or at creation', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const bug = await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red' });
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Existing' });

    const cards = await grantedClient(max, marrow.id, ['read', 'manage_cards']);
    await expect(board.createLabel(cards, marrow.id, { name: 'agent', color: 'gray' })).rejects.toThrow(
      /^create label: not granted$/,
    );
    await expect(board.updateLabel(cards, bug.id, { name: 'renamed' })).rejects.toThrow('not found, or not granted');
    await expect(board.deleteLabel(cards, bug.id)).rejects.toThrow('not found, or not granted');
    expect(await board.setCardLabels(cards, card.id, { add: [bug.id] })).toEqual([{ label_id: bug.id }]);

    const creator = await grantedClient(max, marrow.id, ['read', 'create']);
    const born = await board.createCard(creator, {
      workspaceId: marrow.id,
      title: 'Born labelled',
      labelIds: [bug.id],
    });
    expect((await board.readCard(max.db, born.id)).labels).toEqual([{ label_id: bug.id }]);
    // Create alone labels only the card its own call pinned.
    await expect(board.setCardLabels(creator, card.id, { remove: [bug.id] })).rejects.toThrow(
      "may not change this card's labels",
    );
    await expect(board.setCardLabels(creator, born.id, { remove: [bug.id] })).rejects.toThrow(
      "may not change this card's labels",
    );

    const palette = await grantedClient(max, marrow.id, ['read', 'manage_board']);
    const added = await board
      .createLabel(palette, marrow.id, { name: 'agent', color: 'teal' as board.LabelColor })
      .catch((e: Error) => e);
    expect(added).toBeInstanceOf(Error);
    const made = await board.createLabel(palette, marrow.id, { name: 'agent', color: 'green' });
    const { data } = await max.db
      .from('activity')
      .select('client_name')
      .eq('kind', 'label.created')
      .eq('data->>label_id', made.id);
    expect(data).toEqual([{ client_name: 'Claude Code' }]);
  });

  test('deleting a card, a workspace or an account leaves no stray label rows', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const bug = await board.createLabel(ana.db, marrow.id, { name: 'bug', color: 'red' });
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Gone soon', labelIds: [bug.id] });
    await board.setCardLabels(ana.db, card.id, { add: [bug.id] });

    const exported = (await exportMyData(ana.db)) as { labels: { id: string }[] };
    expect(exported.labels.map((l) => l.id)).toEqual([bug.id]);
    await deleteMyAccount(ana.db);
    expect((await board.listLabels(max.db, marrow.id))[0]).toMatchObject({ id: bug.id, created_by: null });

    // A deleted card takes its own log with it, and taking its labels off writes none.
    await board.deleteCard(max.db, card.id);
    expect(await log(max, marrow.id, 'card.label')).toEqual([]);

    const solo = await board.createWorkspace(max.db, 'Solo');
    const tag = await board.createLabel(max.db, solo.id, { name: 'tag', color: 'pink' });
    await board.createCard(max.db, { workspaceId: solo.id, title: 'Tagged', labelIds: [tag.id] });
    await board.deleteWorkspace(max.db, solo.id);
    const db = new SQL(DB_URL);
    try {
      const [left] = await db`select count(*)::int as n from public.labels where workspace_id = ${solo.id}`;
      expect(left.n).toBe(0);
    } finally {
      await db.close();
    }
  });
});
