// Checklists against local Supabase (`bun run test:db`): items added, edited, ticked, moved and
// removed under card management, written at creation under `create`, the cap, the progress view,
// the log, and what deletes take. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

async function log(user: User, cardId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data')
    .eq('card_id', cardId)
    .like('kind', 'checklist.%')
    .order('id');
  if (error) throw error;
  return data;
}

const bodies = async (user: User, cardId: string) =>
  (await board.readCard(user.db, cardId)).checklist.map((i) => i.body);

describe.skipIf(process.env.PUNAISE_DB !== '1')('checklists', () => {
  afterEach(cleanUp);

  test('items are added, edited, ticked, moved and removed, each logged once', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it' });

    const write = await board.addChecklistItem(max.db, card.id, ' Write tests ');
    const ship = await board.addChecklistItem(max.db, card.id, 'Ship');
    const review = await board.addChecklistItem(max.db, card.id, 'Review', write.id);
    expect(write).toMatchObject({ body: 'Write tests', done_at: null, created_by: max.id, workspace_id: marrow.id });
    expect(await bodies(max, card.id)).toEqual(['Write tests', 'Review', 'Ship']);

    const ticked = await board.updateChecklistItem(max.db, write.id, { done: true });
    expect(ticked.done_at).not.toBeNull();
    // Ticked again: the first tick's time stays.
    expect((await board.updateChecklistItem(max.db, write.id, { done: true })).done_at).toBe(ticked.done_at);
    await board.updateChecklistItem(max.db, review.id, { body: 'Review the diff' });
    await board.moveChecklistItemBetween(max.db, ship.id, { above: null, below: write.id });
    expect(await bodies(max, card.id)).toEqual(['Ship', 'Write tests', 'Review the diff']);
    await board.moveChecklistItemBetween(max.db, ship.id, { above: review.id, below: null });
    expect(await bodies(max, card.id)).toEqual(['Write tests', 'Review the diff', 'Ship']);

    const [listed] = await board.listCards(max.db, marrow.id);
    expect(listed?.checklist).toEqual([{ done: 1, total: 3, criteria_met: 0, criteria_total: 0 }]);
    await board.updateChecklistItem(max.db, write.id, { done: false });
    await board.removeChecklistItem(max.db, ship.id);
    await expect(board.addChecklistItem(max.db, card.id, '   ')).rejects.toThrow('1 to 500 characters');

    expect((await log(max, card.id)).map((r) => r.kind)).toEqual([
      'checklist.item_added',
      'checklist.item_added',
      'checklist.item_added',
      'checklist.item_checked',
      'checklist.item_edited',
      'checklist.item_moved',
      'checklist.item_moved',
      'checklist.item_unchecked',
      'checklist.item_removed',
    ]);
  });

  test('a move names neighbours next to each other on its card, or one that stands for its place', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Order',
      checklist: ['a', 'b', 'c', 'd'],
    });
    const [a, , c, d] = (await board.readCard(max.db, card.id)).checklist as board.ChecklistItem[] as [
      board.ChecklistItem,
      board.ChecklistItem,
      board.ChecklistItem,
      board.ChecklistItem,
    ];
    await expect(board.moveChecklistItemBetween(max.db, d.id, { above: a.id, below: c.id })).rejects.toThrow(
      'not next to each other',
    );
    await expect(board.moveChecklistItemBetween(max.db, d.id, { above: c.id, below: a.id })).rejects.toThrow(
      'not next to each other',
    );
    await expect(board.moveChecklistItemBetween(max.db, d.id, { above: d.id, below: null })).rejects.toThrow(
      'not its own neighbour',
    );
    // `above` alone, not last: the item lands right after it, before the next.
    await board.moveChecklistItemBetween(max.db, d.id, { above: a.id, below: null });
    expect(await bodies(max, card.id)).toEqual(['a', 'd', 'b', 'c']);
    await board.moveChecklistItemBetween(max.db, a.id, { above: null, below: c.id });
    expect(await bodies(max, card.id)).toEqual(['d', 'b', 'a', 'c']);
    await board.addChecklistItem(max.db, card.id, 'e', d.id);
    expect(await bodies(max, card.id)).toEqual(['d', 'e', 'b', 'a', 'c']);
  });

  test('a renumber keeps the order and writes no row', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Tight' });
    const a = await board.addChecklistItem(max.db, card.id, 'a');
    const b = await board.addChecklistItem(max.db, card.id, 'b');
    const c = await board.addChecklistItem(max.db, card.id, 'c');
    const db = new SQL(DB_URL);
    try {
      // No room between a and b: the next move renumbers the card's items first.
      await db`update public.checklist_items set position = 1 where id = ${a.id}`;
      await db`update public.checklist_items set position = 1 + 1e-12 where id = ${b.id}`;
      await db`update public.checklist_items set position = 2 where id = ${c.id}`;
    } finally {
      await db.close();
    }
    const before = (await log(max, card.id)).length;
    await board.moveChecklistItemBetween(max.db, c.id, { above: a.id, below: b.id });
    expect(await bodies(max, card.id)).toEqual(['a', 'c', 'b']);
    // The move is logged; the renumber before it is not.
    expect((await log(max, card.id)).slice(before).map((r) => r.kind)).toEqual(['checklist.item_moved']);
  });

  test('create pins a card with its checklist; ticking needs card management', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const creator = await grantedClient(max, marrow.id, ['read', 'create']);
    const card = await board.createCard(creator, {
      workspaceId: marrow.id,
      title: 'Planned',
      checklist: ['One', ' Two '],
    });
    const items = (await board.readCard(max.db, card.id)).checklist;
    expect(items.map((i) => [i.body, i.client_name])).toEqual([
      ['One', 'Claude Code'],
      ['Two', 'Claude Code'],
    ]);
    await expect(board.updateChecklistItem(creator, items[0]!.id, { done: true })).rejects.toThrow(
      'not found, or not granted',
    );
    await expect(board.addChecklistItem(creator, card.id, 'Three')).rejects.toThrow(
      /^add checklist item: not granted$/,
    );

    const cards = await grantedClient(max, marrow.id, ['read', 'manage_cards']);
    expect((await board.updateChecklistItem(cards, items[0]!.id, { done: true })).done_at).not.toBeNull();
    await expect(
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Long', checklist: ['x'.repeat(501)] }),
    ).rejects.toThrow('1 to 500 characters');
  });

  test('caps at 100 items, and an item stays on its card', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, {
      workspaceId: marrow.id,
      title: 'Full',
      checklist: Array.from({ length: 100 }, (_, n) => `item ${n}`),
    });
    await expect(board.addChecklistItem(max.db, card.id, 'one more')).rejects.toThrow('at most 100 checklist items');
    await expect(
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Too full', checklist: Array(101).fill('x') }),
    ).rejects.toThrow('at most 100 checklist items');
    // The database's own count, past board.ts's check: one call's items see each other.
    const { error: capped } = await max.db.rpc('create_card', {
      ws: marrow.id,
      title: 'Too full',
      checklist: Array<string>(101).fill('x'),
    });
    expect(capped?.message).toContain('at most 100 checklist items');

    const other = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Other', checklist: ['mine'] });
    const [item] = (await board.readCard(max.db, other.id)).checklist;
    const { error } = await max.db.from('checklist_items').update({ card_id: card.id }).eq('id', item!.id);
    expect(error?.message).toContain('text, done mark, evidence and place only');
    const [first] = (await board.readCard(max.db, card.id)).checklist;
    await expect(board.moveChecklistItemBetween(max.db, item!.id, { above: first!.id, below: null })).rejects.toThrow(
      'not on this card',
    );
  });

  test('deleting a card, a workspace or an account leaves no stray rows and no stray name', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Shared' });
    const hers = await board.addChecklistItem(ana.db, card.id, 'Hers');

    const exported = (await exportMyData(ana.db)) as { checklist_items: { id: string }[] };
    expect(exported.checklist_items.map((i) => i.id)).toEqual([hers.id]);
    await deleteMyAccount(ana.db);
    const [kept] = (await board.readCard(max.db, card.id)).checklist;
    expect(kept).toMatchObject({ id: hers.id, created_by: null, updated_at: hers.updated_at });

    await board.deleteCard(max.db, card.id);
    const solo = await board.createWorkspace(max.db, 'Solo');
    await board.createCard(max.db, { workspaceId: solo.id, title: 'Listed', checklist: ['a', 'b'] });
    await board.deleteWorkspace(max.db, solo.id);
    const db = new SQL(DB_URL);
    try {
      const [left] = await db`select count(*)::int as n from public.checklist_items
                              where card_id = ${card.id} or workspace_id = ${solo.id}`;
      expect(left.n).toBe(0);
    } finally {
      await db.close();
    }
  });
});
