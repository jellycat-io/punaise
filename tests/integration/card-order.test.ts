// Cards dropped between two others against local Supabase (`bun run test:db`): the order holds when
// the gap runs out, the column's quiet renumber logs nothing, and no caller can make a move quiet.
// Skipped unless PUNAISE_DB=1.
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { adminClient, authorize, cleanUp, registerClient, testUser, userClient } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** The workspace's move and reorder rows, oldest first, as kind and card. */
async function moves(user: User, workspaceId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, card_id')
    .eq('workspace_id', workspaceId)
    .in('kind', ['card.moved', 'card.reordered'])
    .order('id');
  if (error) throw error;
  return data;
}

/** A card's row as the database holds it now. */
async function row(cardId: string) {
  const { data, error } = await adminClient().from('cards').select('position, updated_at').eq('id', cardId).single();
  if (error) throw error;
  return data;
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('card order', () => {
  afterEach(cleanUp);

  test('thirty drops into the same gap keep their order, and the renumber that makes room logs nothing', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, doing] = await board.listColumns(max.db, marrow.id);
    const top = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Top', columnId: backlog!.id });
    const bottom = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Bottom', columnId: backlog!.id });
    const bottomBefore = await row(bottom.id);
    const dropped: string[] = [];
    for (let i = 1; i <= 30; i++)
      dropped.push(
        (await board.createCard(max.db, { workspaceId: marrow.id, title: `Card ${i}`, columnId: doing!.id })).id,
      );

    // Each card goes right under Top: between Top and the card dropped before it.
    let below = bottom.id;
    for (const id of dropped) {
      await board.moveCardBetween(max.db, id, backlog!.id, { above: top.id, below });
      below = id;
    }

    const order = (await board.listCards(max.db, marrow.id)).map((c) => c.id);
    expect(order).toEqual([top.id, ...dropped.toReversed(), bottom.id]);
    // Thirty halvings of a gap of milliseconds outrun a double near epoch seconds: the column was
    // renumbered, which moved Bottom without a row or a new updated_at.
    const bottomAfter = await row(bottom.id);
    expect(bottomAfter.position).not.toBe(bottomBefore.position);
    expect(bottomAfter.updated_at).toBe(bottomBefore.updated_at);
    expect(await moves(max, marrow.id)).toEqual(dropped.map((id) => ({ kind: 'card.moved', card_id: id })));
  });

  test('a reorder within a column logs one row, and neighbours gone from the column count as absent', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, doing] = await board.listColumns(max.db, marrow.id);
    const card = (title: string) => board.createCard(max.db, { workspaceId: marrow.id, title, columnId: backlog!.id });
    const a = await card('A');
    const b = await card('B');
    const c = await card('C');

    await board.moveCardBetween(max.db, c.id, backlog!.id, { above: null, below: a.id });
    expect((await board.listCards(max.db, marrow.id)).map((x) => x.title)).toEqual(['C', 'A', 'B']);
    expect(await moves(max, marrow.id)).toEqual([{ kind: 'card.reordered', card_id: c.id }]);

    // A board that has not seen B leave still names it: the card goes last, after A.
    await board.moveCard(max.db, b.id, doing!.id);
    await board.moveCardBetween(max.db, c.id, backlog!.id, { above: a.id, below: b.id });
    expect(
      (await board.listCards(max.db, marrow.id)).filter((x) => x.column_id === backlog!.id).map((x) => x.title),
    ).toEqual(['A', 'C']);
  });

  test('no caller can turn the quiet renumber on, nor renumber or move in a workspace it is not in', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog] = await board.listColumns(max.db, marrow.id);
    const a = await board.createCard(max.db, { workspaceId: marrow.id, title: 'A', columnId: backlog!.id });
    const b = await board.createCard(max.db, { workspaceId: marrow.id, title: 'B', columnId: backlog!.id });

    // PostgREST exposes neither set_config nor the private schema.
    expect(
      (await eve.db.rpc('set_config', { setting_name: 'punaise.renumbering', new_value: 'on', is_local: true })).error,
    ).not.toBeNull();
    expect((await eve.db.schema('private').rpc('renumber_column', { target: backlog!.id })).error?.message).toMatch(
      /^Invalid schema: private$/,
    );

    // Eve cannot see the cards, so her move finds nothing to update.
    const before = [await row(a.id), await row(b.id)];
    await expect(board.moveCardBetween(eve.db, b.id, backlog!.id, { above: null, below: a.id })).rejects.toThrow(
      /^move card: not found, or not granted$/,
    );
    expect([await row(a.id), await row(b.id)]).toEqual(before);
    expect(await moves(max, marrow.id)).toEqual([]);
  });

  test('a client that may read but not move reaches the renumber, and is refused it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [backlog] = await board.listColumns(max.db, marrow.id);
    const card = (title: string) => board.createCard(max.db, { workspaceId: marrow.id, title, columnId: backlog!.id });
    const a = await card('A');
    const b = await card('B');
    const c = await card('C');
    // B and C tied: no midpoint fits between them, so a move there must renumber first. A round
    // value, since a position read back over JSON may not be the exact double the row holds.
    const { error } = await max.db.from('cards').update({ position: 1_000_000_000 }).in('id', [b.id, c.id]);
    expect(error).toBeNull();

    const clientId = await registerClient('Claude Code');
    const token = await authorize(clientId, max.db, async () => {
      const granted = await max.db.rpc('set_client_grants', {
        client: clientId,
        client_name: 'Claude Code',
        workspaces: [marrow.id],
        actions: ['read'],
      });
      if (granted.error) throw granted.error;
    });
    const reader = userClient(token);
    const before = await Promise.all([a, b, c].map((x) => row(x.id)));
    const refused = await reader.rpc('move_card_between', {
      moved: a.id,
      target: backlog!.id,
      above: b.id,
      below: c.id,
    });
    expect(refused.error?.message).toContain('may not move cards');
    expect(await Promise.all([a, b, c].map((x) => row(x.id)))).toEqual(before);
  });

  test('a position stays within epoch seconds, so a renumber can never collapse a column', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const a = await board.createCard(max.db, { workspaceId: marrow.id, title: 'A' });
    for (const position of ['-Infinity', '-1e300', 'NaN'])
      expect((await max.db.from('cards').update({ position }).eq('id', a.id)).error?.code).toBe('23514');
  });
});
