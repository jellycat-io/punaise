// Milestones against local Supabase (`bun run test:db`): the list under board management, a
// card's milestone under card management or at creation, closing, progress, the log, and what
// deletes take. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

async function log(user: User, workspaceId: string, prefix: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data, card_id, client_name')
    .eq('workspace_id', workspaceId)
    .like('kind', `${prefix}%`)
    .order('id');
  if (error) throw error;
  return data;
}

async function columns(user: User, workspaceId: string) {
  const [todo, doing, , done] = await board.listColumns(user.db, workspaceId);
  if (!todo || !doing || !done) throw new Error('a new workspace has four columns');
  await board.setDoneColumn(user.db, workspaceId, done.id);
  return { todo, doing, done };
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('milestones', () => {
  afterEach(cleanUp);

  test('a member makes, renames, re-dates, reorders, closes and reopens milestones, each logged', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const m1 = await board.createMilestone(max.db, marrow.id, { name: ' M1 ', dueOn: '2027-01-10' });
    const m2 = await board.createMilestone(max.db, marrow.id, { name: 'M2' });
    expect(m1).toMatchObject({ name: 'M1', due_on: '2027-01-10', closed_at: null, created_by: max.id });
    await expect(board.createMilestone(max.db, marrow.id, { name: 'm1' })).rejects.toThrow('already in this workspace');
    await expect(board.createMilestone(max.db, marrow.id, { name: '  ' })).rejects.toThrow(
      /^create milestone: a milestone name is 1 to 40 characters$/,
    );

    const m0 = await board.createMilestone(max.db, marrow.id, { name: 'M0', after: null });
    await board.moveMilestoneBetween(max.db, m0.id, { above: null, below: m1.id });
    expect((await board.listMilestones(max.db, marrow.id)).map((m) => m.name)).toEqual(['M0', 'M1', 'M2']);

    await board.updateMilestone(max.db, m1.id, { name: 'Beta', dueOn: null });
    const closed = await board.updateMilestone(max.db, m2.id, { closed: true });
    expect(closed.closed_at).not.toBeNull();
    // Closing again keeps the first close's time.
    const again = await board.updateMilestone(max.db, m2.id, { closed: true });
    expect(again.closed_at).toBe(closed.closed_at);
    // Closed ones come after the open ones.
    expect((await board.listMilestones(max.db, marrow.id)).map((m) => m.name)).toEqual(['M0', 'Beta', 'M2']);
    await board.updateMilestone(max.db, m2.id, { closed: false });

    const { error: unstamp } = await max.db.from('milestones').update({ created_by: null }).eq('id', m1.id);
    expect(unstamp?.message).toContain('open state only');

    expect((await log(max, marrow.id, 'milestone.')).map((r) => [r.kind, r.data])).toEqual([
      ['milestone.created', { milestone_id: m1.id, name: 'M1', due: '2027-01-10' }],
      ['milestone.created', { milestone_id: m2.id, name: 'M2', due: null }],
      ['milestone.created', { milestone_id: m0.id, name: 'M0', due: null }],
      ['milestone.moved', { milestone_id: m0.id }],
      [
        'milestone.changed',
        { milestone_id: m1.id, from: { name: 'M1', due: '2027-01-10' }, to: { name: 'Beta', due: null } },
      ],
      ['milestone.closed', { milestone_id: m2.id, name: 'M2' }],
      ['milestone.reopened', { milestone_id: m2.id, name: 'M2' }],
    ]);
  });

  test("a card's milestone: set and cleared, logged, its workspace's only, never a closed one", async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const other = await board.createWorkspace(max.db, 'Other');
    const m1 = await board.createMilestone(max.db, marrow.id, { name: 'M1' });
    const shut = await board.createMilestone(max.db, marrow.id, { name: 'Shut' });
    await board.updateMilestone(max.db, shut.id, { closed: true });
    const foreign = await board.createMilestone(max.db, other.id, { name: 'M1' });

    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Born in M1', milestoneId: m1.id });
    expect(card.milestone_id).toBe(m1.id);
    await expect(
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Into a closed one', milestoneId: shut.id }),
    ).rejects.toThrow('that milestone is closed');
    await expect(board.updateCard(max.db, card.id, { milestoneId: foreign.id })).rejects.toThrow(
      'not in this workspace',
    );
    await expect(board.updateCard(max.db, card.id, { milestoneId: shut.id })).rejects.toThrow('closed');

    // A card keeps a milestone that closes, and its other edits still save.
    await board.updateMilestone(max.db, m1.id, { closed: true });
    await board.updateCard(max.db, card.id, { title: 'Still in M1' });
    await board.updateMilestone(max.db, m1.id, { closed: false });
    await board.updateCard(max.db, card.id, { milestoneId: null });

    expect((await log(max, marrow.id, 'card.milestone')).map((r) => r.data)).toEqual([
      { from: m1.id, to: null, name: 'M1' },
    ]);
  });

  test('milestones are board management; a card is put in one under card management, or at creation', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const m1 = await board.createMilestone(max.db, marrow.id, { name: 'M1' });
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Existing' });

    const reader = await grantedClient(max, marrow.id, ['read']);
    expect((await board.listMilestones(reader, marrow.id)).map((m) => m.id)).toEqual([m1.id]);
    await expect(board.updateCard(reader, card.id, { milestoneId: m1.id })).rejects.toThrow(
      /^update card: not found, or not granted$/,
    );

    const cards = await grantedClient(max, marrow.id, ['read', 'manage_cards']);
    await expect(board.createMilestone(cards, marrow.id, { name: 'M2' })).rejects.toThrow(
      /^create milestone: not granted$/,
    );
    await expect(board.updateMilestone(cards, m1.id, { closed: true })).rejects.toThrow('not found, or not granted');
    expect((await board.updateCard(cards, card.id, { milestoneId: m1.id })).milestone_id).toBe(m1.id);

    const creator = await grantedClient(max, marrow.id, ['read', 'create']);
    const born = await board.createCard(creator, { workspaceId: marrow.id, title: 'Born', milestoneId: m1.id });
    expect(born.milestone_id).toBe(m1.id);

    const planner = await grantedClient(max, marrow.id, ['read', 'manage_board']);
    const m2 = await board.createMilestone(planner, marrow.id, { name: 'M2' });
    await board.updateMilestone(planner, m2.id, { closed: true });
    // Deleting is the web's own: a client closes, never deletes.
    await expect(board.deleteMilestone(planner, m2.id)).rejects.toThrow('not found, or not granted');
    expect((await log(max, marrow.id, 'milestone.created')).at(-1)?.client_name).toBe('Claude Code');
  });

  test('progress counts the done column, live or archived, and drops work archived elsewhere', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { todo, doing, done } = await columns(max, marrow.id);
    const m1 = await board.createMilestone(max.db, marrow.id, { name: 'M1' });
    const make = (title: string, columnId: string) =>
      board.createCard(max.db, { workspaceId: marrow.id, title, columnId, milestoneId: m1.id });
    await make('open', todo.id);
    await make('working', doing.id);
    await make('finished', done.id);
    const shipped = await make('shipped and archived', done.id);
    const dropped = await make('dropped', todo.id);
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'no milestone', columnId: done.id });
    await board.archiveCard(max.db, shipped.id);
    await board.archiveCard(max.db, dropped.id);

    expect(await board.listMilestones(max.db, marrow.id)).toMatchObject([{ id: m1.id, done: 2, total: 4 }]);

    // With no done column nothing counts as done.
    await board.setDoneColumn(max.db, marrow.id, null);
    expect(await board.listMilestones(max.db, marrow.id)).toMatchObject([{ id: m1.id, done: 0, total: 3 }]);
  });

  test('deleting a milestone clears its cards quietly and logs the count', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const m1 = await board.createMilestone(max.db, marrow.id, { name: 'M1' });
    const live = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Live', milestoneId: m1.id });
    const archived = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Old', milestoneId: m1.id });
    await board.archiveCard(max.db, archived.id);
    const before = await board.readCard(max.db, live.id);

    await board.deleteMilestone(max.db, m1.id);
    const after = await board.readCard(max.db, live.id);
    expect(after.milestone_id).toBeNull();
    expect(after.updated_at).toBe(before.updated_at);
    expect((await board.readCard(max.db, archived.id)).milestone_id).toBeNull();
    expect((await log(max, marrow.id, 'milestone.deleted')).map((r) => r.data)).toEqual([
      { milestone_id: m1.id, name: 'M1', cards: 2 },
    ]);
    expect(await log(max, marrow.id, 'card.milestone')).toEqual([]);
  });

  test('an account and a workspace delete leave no stray milestone rows', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const m1 = await board.createMilestone(ana.db, marrow.id, { name: 'M1' });
    await board.createCard(max.db, { workspaceId: marrow.id, title: 'In M1', milestoneId: m1.id });

    const exported = (await exportMyData(ana.db)) as { milestones: { id: string }[] };
    expect(exported.milestones.map((m) => m.id)).toEqual([m1.id]);
    await deleteMyAccount(ana.db);
    expect((await board.listMilestones(max.db, marrow.id))[0]).toMatchObject({ id: m1.id, created_by: null });

    const solo = await board.createWorkspace(max.db, 'Solo');
    const s1 = await board.createMilestone(max.db, solo.id, { name: 'S1' });
    await board.createCard(max.db, { workspaceId: solo.id, title: 'In S1', milestoneId: s1.id });
    await board.deleteWorkspace(max.db, solo.id);
    const db = new SQL(DB_URL);
    try {
      const [row] = await db`
        select (select count(*) from public.milestones where workspace_id = ${solo.id})::int as milestones,
               (select count(*) from public.activity where workspace_id = ${solo.id})::int as activity`;
      expect(row).toEqual({ milestones: 0, activity: 0 });
    } finally {
      await db.close();
    }
  });

  test('labels named like milestones convert in one go: numeric order, the lowest wins, labels kept or deleted', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const label = (name: string) => board.createLabel(max.db, marrow.id, { name, color: 'blue' });
    const [m10, m2, m1, bug] = [await label('M10'), await label('Milestone 2'), await label('m1'), await label('bug')];
    const both = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Both', labelIds: [m10.id, m2.id] });
    const old = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Old', labelIds: [m1.id] });
    await board.archiveCard(max.db, old.id);
    const plain = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Plain', labelIds: [bug.id] });

    // Refused: an MCP token, a label that isn't named like a milestone, one from elsewhere.
    const planner = await grantedClient(max, marrow.id, ['read', 'manage_board', 'manage_cards']);
    await expect(
      board.convertLabelsToMilestones(planner, marrow.id, { labelIds: [m1.id], deleteLabels: false }),
    ).rejects.toThrow('done on the web');
    await expect(
      board.convertLabelsToMilestones(max.db, marrow.id, { labelIds: [m1.id, bug.id], deleteLabels: false }),
    ).rejects.toThrow('only labels named like M1');
    const other = await board.createWorkspace(max.db, 'Other');
    const stray = await board.createLabel(max.db, other.id, { name: 'M3', color: 'blue' });
    await expect(
      board.convertLabelsToMilestones(max.db, marrow.id, { labelIds: [m1.id, stray.id], deleteLabels: false }),
    ).rejects.toThrow('not in this workspace');
    expect(await board.listMilestones(max.db, marrow.id)).toEqual([]);

    const made = await board.convertLabelsToMilestones(max.db, marrow.id, {
      labelIds: [m10.id, m2.id, m1.id],
      deleteLabels: false,
    });
    expect(made.map((m) => m.name)).toEqual(['m1', 'Milestone 2', 'M10']);
    const id = (name: string) => made.find((m) => m.name === name)?.id ?? null;
    const read = async (cardId: string) => (await board.readCard(max.db, cardId)).milestone_id;
    expect(await read(both.id)).toBe(id('Milestone 2'));
    expect(await read(old.id)).toBe(id('m1'));
    expect(await read(plain.id)).toBeNull();
    expect((await board.listLabels(max.db, marrow.id)).map((l) => l.name).toSorted()).toEqual(
      ['M10', 'Milestone 2', 'bug', 'm1'].toSorted(),
    );
    expect((await log(max, marrow.id, 'card.milestone_set')).length).toBe(2);
    // Once a workspace has milestones, the conversion is over.
    await expect(
      board.convertLabelsToMilestones(max.db, marrow.id, { labelIds: [m1.id], deleteLabels: false }),
    ).rejects.toThrow('already has milestones');

    // Deleting the labels afterwards, in another workspace: their cards keep the milestone.
    const lab = await board.createWorkspace(max.db, 'Lab');
    const a = await board.createLabel(max.db, lab.id, { name: 'M1', color: 'blue' });
    const b = await board.createLabel(max.db, lab.id, { name: 'M2', color: 'blue' });
    const card = await board.createCard(max.db, { workspaceId: lab.id, title: 'Card', labelIds: [a.id] });
    const [first] = await board.convertLabelsToMilestones(max.db, lab.id, {
      labelIds: [a.id, b.id],
      deleteLabels: true,
    });
    expect(await board.listLabels(max.db, lab.id)).toEqual([]);
    expect(await read(card.id)).toBe(first?.id ?? null);

    // Any member converts, not only the owner.
    const ana = await testUser('ana');
    const shared = await board.createWorkspace(max.db, 'Shared');
    await join(shared.id, ana.id);
    const s1 = await board.createLabel(max.db, shared.id, { name: 'M1', color: 'blue' });
    const s2 = await board.createLabel(max.db, shared.id, { name: 'M2', color: 'blue' });
    const byAna = await board.convertLabelsToMilestones(ana.db, shared.id, {
      labelIds: [s1.id, s2.id],
      deleteLabels: false,
    });
    expect(byAna.map((m) => [m.name, m.created_by])).toEqual([
      ['M1', ana.id],
      ['M2', ana.id],
    ]);
  });
});
