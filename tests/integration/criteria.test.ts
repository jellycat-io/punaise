// Acceptance criteria against local Supabase (`bun run test:db`): the grants, the caps per kind, the
// order per kind, the evidence rules, `update_card`'s list matched by text, the done check and its
// override, the progress view under RLS, and no deadlock with moves. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** A workspace with its done column marked, and a card in Backlog. */
async function marrow(user: User, criteria: string[] = [], checklist: string[] = []) {
  const ws = await board.createWorkspace(user.db, 'Marrow');
  const [backlog, , review, done] = await board.listColumns(user.db, ws.id);
  if (!backlog || !review || !done) throw new Error('a new workspace has four columns');
  await board.setDoneColumn(user.db, ws.id, done.id);
  const card = await board.createCard(user.db, {
    workspaceId: ws.id,
    title: 'Fix login',
    columnId: backlog.id,
    criteria,
    checklist,
  });
  return { ws, backlog, review, done, card };
}

const texts = (items: board.ChecklistItem[]) => items.map((i) => i.body);
const criteriaOf = async (user: User, cardId: string) => (await board.readCard(user.db, cardId)).criteria;

async function log(user: User, cardId: string, prefix = 'checklist.') {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data')
    .eq('card_id', cardId)
    .like('kind', `${prefix}%`)
    .order('id');
  if (error) throw error;
  return data as { kind: string; data: Record<string, unknown> }[];
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('acceptance criteria', () => {
  afterEach(cleanUp);

  test('written at creation, read apart from the checklist, each kind in its own order', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, [' Tests pass ', 'Docs updated'], ['Write code']);
    const read = await board.readCard(max.db, card.id);
    expect(texts(read.criteria)).toEqual(['Tests pass', 'Docs updated']);
    expect(texts(read.checklist)).toEqual(['Write code']);
    expect(read.checklist[0]?.kind).toBe('task');

    const extra = await board.addChecklistItem(max.db, card.id, 'Reviewed', null, 'criterion');
    const task = await board.addChecklistItem(max.db, card.id, 'Ship');
    const [tests, docs] = read.criteria;
    // Moved first among the criteria while tasks sit on the same card.
    await board.moveChecklistItemBetween(max.db, extra.id, { above: null, below: null });
    expect(texts(await criteriaOf(max, card.id))).toEqual(['Reviewed', 'Tests pass', 'Docs updated']);
    await board.moveChecklistItemBetween(max.db, extra.id, { above: docs!.id, below: null });
    expect(texts(await criteriaOf(max, card.id))).toEqual(['Tests pass', 'Docs updated', 'Reviewed']);
    expect(texts((await board.readCard(max.db, card.id)).checklist)).toEqual(['Write code', 'Ship']);
    // A neighbour of the other kind is refused.
    await expect(board.moveChecklistItemBetween(max.db, task.id, { above: tests!.id, below: null })).rejects.toThrow(
      'not in this list',
    );
    await expect(board.addChecklistItem(max.db, card.id, 'X', tests!.id)).rejects.toThrow('not in this list');

    const [listed] = await board.listCards(max.db, card.workspace_id);
    expect(listed?.checklist).toEqual([{ done: 0, total: 2, criteria_met: 0, criteria_total: 3 }]);
    expect((await log(max, card.id)).find((r) => r.kind === 'checklist.item_moved')?.data.kind).toBe('criterion');
  });

  test('the grants follow the checklist: read reads, create writes at creation only, manage_cards the rest', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max, ['Tests pass']);
    const [criterion] = await criteriaOf(max, card.id);
    const reader = await grantedClient(max, ws.id, ['read']);
    expect(texts(await criteriaOf({ ...max, db: reader }, card.id))).toEqual(['Tests pass']);
    await expect(board.updateChecklistItem(reader, criterion!.id, { done: true })).rejects.toThrow(
      /^update checklist item: not found, or not granted$/,
    );

    const creator = await grantedClient(max, ws.id, ['read', 'create']);
    const made = await board.createCard(creator, { workspaceId: ws.id, title: 'Made', criteria: ['One'] });
    expect(texts(await criteriaOf(max, made.id))).toEqual(['One']);
    await expect(board.addChecklistItem(creator, card.id, 'Two', null, 'criterion')).rejects.toThrow(
      /^add criterion: not granted$/,
    );
    // A lesser grant changes nothing of the list, not even the removals RLS would skip quietly.
    await expect(board.updateCard(creator, card.id, {}, {}, ['Other'])).rejects.toThrow(
      'you may not manage cards in this workspace',
    );
    expect(texts(await criteriaOf(max, card.id))).toEqual(['Tests pass']);

    const agent = await grantedClient(max, ws.id, ['read', 'manage_cards']);
    await board.updateChecklistItem(agent, criterion!.id, { done: true, evidence: { note: 'CI green' } });
    const member = await testUser('ana');
    await join(ws.id, member.id);
    await board.addChecklistItem(member.db, card.id, 'Reviewed', null, 'criterion');
    expect(texts(await criteriaOf(max, card.id))).toEqual(['Tests pass', 'Reviewed']);
  });

  test('at most 20 criteria, apart from the 100 tasks', async () => {
    const max = await testUser('max');
    const twenty = Array.from({ length: 20 }, (_, i) => `C${i}`);
    const { card } = await marrow(max, twenty, ['task']);
    await expect(board.addChecklistItem(max.db, card.id, 'C20', null, 'criterion')).rejects.toThrow(
      'at most 20 acceptance criteria',
    );
    await board.addChecklistItem(max.db, card.id, 'another task');
    const ws = card.workspace_id;
    await expect(
      board.createCard(max.db, { workspaceId: ws, title: 'Too many', criteria: [...twenty, 'C20'] }),
    ).rejects.toThrow('at most 20 acceptance criteria');
    // Replacing twenty with twenty others removes before it adds.
    const others = twenty.map((t) => `${t}!`);
    await board.updateCard(max.db, card.id, {}, {}, others);
    expect(texts(await criteriaOf(max, card.id))).toEqual(others);
  });

  test('evidence: on a met criterion only, logged with the tick, changed apart, cleared by unticking', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['Tests pass'], ['Write code']);
    const read = await board.readCard(max.db, card.id);
    const criterion = read.criteria[0]!;
    const task = read.checklist[0]!;
    await expect(board.updateChecklistItem(max.db, criterion.id, { evidence: { note: 'early' } })).rejects.toThrow(
      'tick the criterion to give its evidence',
    );
    await expect(
      board.updateChecklistItem(max.db, task.id, { done: true, evidence: { note: 'not a criterion' } }),
    ).rejects.toThrow('only an acceptance criterion takes evidence');
    await expect(
      board.updateChecklistItem(max.db, criterion.id, { done: true, evidence: { url: 'http://example.com' } }),
    ).rejects.toThrow('an evidence link is an https URL');
    expect((await criteriaOf(max, card.id))[0]?.done_at).toBeNull();

    const url = 'https://github.com/jellycat-io/punaise/pull/12';
    const met = await board.updateChecklistItem(max.db, criterion.id, { done: true, evidence: { note: 'CI 42', url } });
    expect([met.evidence_note, met.evidence_url]).toEqual(['CI 42', url]);
    await board.updateChecklistItem(max.db, criterion.id, { evidence: { note: 'CI 43' } });
    const changed = (await criteriaOf(max, card.id))[0]!;
    expect([changed.evidence_note, changed.evidence_url]).toEqual(['CI 43', null]);
    const unticked = await board.updateChecklistItem(max.db, criterion.id, { done: false });
    expect([unticked.evidence_note, unticked.evidence_url]).toEqual([null, null]);

    const rows = (await log(max, card.id)).filter((r) => r.data.kind === 'criterion');
    expect(rows.map((r) => r.kind)).toEqual([
      'checklist.item_added',
      'checklist.item_checked',
      'checklist.evidence_changed',
      'checklist.item_unchecked',
    ]);
    expect(rows[1]?.data).toMatchObject({ evidence_note: 'CI 42', evidence_url: url, completes: true, total: 1 });
    expect(rows[2]?.data).toMatchObject({ from: { note: 'CI 42', url }, to: { note: 'CI 43', url: null } });

    // The kind never changes.
    const { error } = await max.db.from('checklist_items').update({ kind: 'task' }).eq('id', criterion.id);
    expect(error?.message).toContain('text, done mark, evidence and place only');
  });

  test('meeting the last criterion and finishing the checklist complete apart', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['Tests pass'], ['Write code']);
    const read = await board.readCard(max.db, card.id);
    await board.updateChecklistItem(max.db, read.criteria[0]!.id, { done: true });
    await board.updateChecklistItem(max.db, read.checklist[0]!.id, { done: true });
    const checked = (await log(max, card.id)).filter((r) => r.kind === 'checklist.item_checked');
    expect(checked.map((r) => [r.data.kind, r.data.completes, r.data.total])).toEqual([
      ['criterion', true, 1],
      ['task', true, 1],
    ]);
  });

  test("update_card's criteria: kept by text with their tick, removed, added, ordered; restating writes nothing", async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['A', 'B', 'C']);
    const [, b] = await criteriaOf(max, card.id);
    await board.updateChecklistItem(max.db, b!.id, { done: true, evidence: { note: 'done' } });
    await board.updateCard(max.db, card.id, {}, {}, ['C', ' B ', 'D']);
    const after = await criteriaOf(max, card.id);
    expect(texts(after)).toEqual(['C', 'B', 'D']);
    expect(after[1]).toMatchObject({ id: b!.id, evidence_note: 'done' });
    expect(after[1]?.done_at).not.toBeNull();

    const before = (await log(max, card.id)).length;
    await board.updateCard(max.db, card.id, {}, {}, ['C', 'B', 'D']);
    expect((await log(max, card.id)).length).toBe(before);

    await expect(board.updateCard(max.db, card.id, {}, {}, ['X', 'X'])).rejects.toThrow(
      'each acceptance criterion appears once',
    );
    // Duplicates added one by one collapse to the first.
    await board.addChecklistItem(max.db, card.id, 'C', null, 'criterion');
    await board.updateCard(max.db, card.id, {}, {}, ['C']);
    const [only] = await criteriaOf(max, card.id);
    expect((await criteriaOf(max, card.id)).length).toBe(1);
    expect(only?.id).toBe(after[0]?.id);
    await board.updateCard(max.db, card.id, {}, {}, []);
    expect(await criteriaOf(max, card.id)).toEqual([]);
  });

  test('a reorder logs one move per criterion whose place among the kept ones changed', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['A', 'B', 'C']);
    const before = (await log(max, card.id)).length;
    await board.updateCard(max.db, card.id, {}, {}, ['B', 'A', 'C']);
    const rows = (await log(max, card.id)).slice(before);
    expect(rows.map((r) => r.kind)).toEqual(['checklist.item_moved', 'checklist.item_moved']);
  });

  test('into Done with unmet criteria: refused to MCP, forced with a record, passed on the web with one', async () => {
    const max = await testUser('max');
    const { ws, backlog, review, done, card } = await marrow(max, ['Tests pass', 'Docs updated']);
    const agent = await grantedClient(max, ws.id, ['read', 'manage_cards']);
    await expect(board.moveCard(agent, card.id, done.id)).rejects.toThrow(
      '2 of 2 acceptance criteria are unmet; tick them with evidence, or move the card with force to override',
    );
    await expect(board.moveCardBetween(agent, card.id, done.id, { above: null, below: null })).rejects.toThrow(
      '2 of 2 acceptance criteria are unmet',
    );
    // Other columns are not checked.
    await board.moveCard(agent, card.id, review.id);
    await board.moveCardBetween(agent, card.id, done.id, { above: null, below: null }, { force: true });
    // The setting lasts for that move only: the next move back in is refused again.
    await board.moveCard(max.db, card.id, backlog.id);
    await expect(board.moveCard(agent, card.id, done.id)).rejects.toThrow('acceptance criteria are unmet');
    // The web moves with the record.
    await board.moveCard(max.db, card.id, done.id);
    const [tests] = await criteriaOf(max, card.id);
    await board.updateChecklistItem(max.db, tests!.id, { done: true });
    await board.moveCard(max.db, card.id, backlog.id);
    await expect(board.moveCard(agent, card.id, done.id)).rejects.toThrow(
      '1 of 2 acceptance criteria is unmet; tick it with evidence, or move the card with force to override',
    );
    const [, docs] = await criteriaOf(max, card.id);
    await board.updateChecklistItem(max.db, docs!.id, { done: true });
    await board.moveCard(agent, card.id, done.id);

    const moves = (await log(max, card.id, 'card.moved')).filter((r) => r.data.to === done.id);
    expect(moves.map((r) => [r.data.criteria_unmet ?? null, r.data.criteria_total ?? null])).toEqual([
      [2, 2],
      [2, 2],
      [null, null],
    ]);
    // A card with no criteria moves freely and records nothing.
    const plain = await board.createCard(max.db, { workspaceId: ws.id, title: 'Plain', columnId: backlog.id });
    await board.moveCard(agent, plain.id, done.id);
    const [plainMove] = await log(max, plain.id, 'card.moved');
    expect(plainMove?.data).toEqual({ from: backlog.id, to: done.id });
  });

  test('a direct PostgREST update with an MCP token meets the check too', async () => {
    const max = await testUser('max');
    const { ws, done, card } = await marrow(max, ['Tests pass']);
    const agent = await grantedClient(max, ws.id, ['read', 'manage_cards']);
    const { error } = await agent.from('cards').update({ column_id: done.id }).eq('id', card.id);
    expect(error?.message).toContain('1 of 1 acceptance criteria is unmet');
  });

  test('checklist_progress stays security invoker: a non-member reads no row', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['Tests pass']);
    const eve = await testUser('eve');
    const { data, error } = await eve.db.from('checklist_progress').select('*').eq('card_id', card.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
    const sql = new SQL(DB_URL);
    try {
      const [view] = await sql`select reloptions from pg_class where oid = 'public.checklist_progress'::regclass`;
      expect(view.reloptions).toContain('security_invoker=true');
    } finally {
      await sql.close();
    }
  });

  test('a move into Done races adds, ticks, removals and restated lists, fifty times: no deadlock', async () => {
    const max = await testUser('max');
    const { ws, backlog, done } = await marrow(max);
    for (let round = 0; round < 50; round++) {
      const card = await board.createCard(max.db, {
        workspaceId: ws.id,
        title: `R${round}`,
        columnId: backlog.id,
        criteria: ['A', 'B'],
      });
      const [a, b] = await criteriaOf(max, card.id);
      const runs = await Promise.allSettled([
        board.moveCardBetween(max.db, card.id, done.id, { above: null, below: null }),
        board.addChecklistItem(max.db, card.id, `C${round}`, null, 'criterion'),
        board.updateChecklistItem(max.db, a!.id, { done: true }),
        board.removeChecklistItem(max.db, b!.id),
        board.updateCard(max.db, card.id, {}, {}, ['D', 'A']),
      ]);
      const failures = runs
        .filter((r) => r.status === 'rejected')
        .map((r) => String((r as PromiseRejectedResult).reason));
      // The restated list and the removal may find the other's row gone; a deadlock is never one.
      expect(failures.filter((f) => /deadlock/i.test(f))).toEqual([]);
    }
  }, 30_000);

  test('rewording a criterion races a tick on another, fifty times: no deadlock', async () => {
    const max = await testUser('max');
    const { ws, backlog } = await marrow(max);
    for (let round = 0; round < 50; round++) {
      const card = await board.createCard(max.db, {
        workspaceId: ws.id,
        title: `R${round}`,
        columnId: backlog.id,
        criteria: ['A', 'B', 'C'],
      });
      const [a, , c] = await criteriaOf(max, card.id);
      const runs = await Promise.allSettled([
        board.updateCard(max.db, card.id, {}, {}, ['B2', 'A', 'C']),
        board.updateChecklistItem(max.db, a!.id, { done: true }),
        board.updateChecklistItem(max.db, c!.id, { done: true }),
      ]);
      expect(
        runs.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason)),
      ).toEqual([]);
      expect(texts(await criteriaOf(max, card.id))).toEqual(['B2', 'A', 'C']);
    }
  }, 30_000);

  test('a renumber of the criteria leaves the tasks where they are', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['A', 'B'], ['one', 'two']);
    const tasksBefore = (await board.readCard(max.db, card.id)).checklist.map((i) => [i.id, i.position]);
    const [a, b] = await criteriaOf(max, card.id);
    const moving = await board.addChecklistItem(max.db, card.id, 'M', null, 'criterion');
    // Each move halves the gap after A, until no room is left and the criteria are renumbered.
    for (let i = 0; i < 60; i++) {
      if (i % 2 === 0) await board.moveChecklistItemBetween(max.db, moving.id, { above: a!.id, below: b!.id });
      else await board.moveChecklistItemBetween(max.db, b!.id, { above: a!.id, below: moving.id });
    }
    const positions = (await criteriaOf(max, card.id)).map((i) => i.position);
    // Halved sixty times with no renumber, the gap would be below 2^-50; after one it is wide again.
    expect(Math.min(...positions.slice(1).map((p, i) => p - positions[i]!))).toBeGreaterThan(2 ** -20);
    expect(texts(await criteriaOf(max, card.id))).toEqual(['A', 'B', 'M']);
    const tasksAfter = (await board.readCard(max.db, card.id)).checklist.map((i) => [i.id, i.position]);
    expect(tasksAfter).toEqual(tasksBefore);
  });

  test('evidence with an untick, on a task, a blank text and an untrimmed body', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['Tests pass'], ['Write code']);
    const read = await board.readCard(max.db, card.id);
    const criterion = read.criteria[0]!;
    await board.updateChecklistItem(max.db, criterion.id, { done: true, evidence: { note: 'CI 42' } });
    await expect(
      board.updateChecklistItem(max.db, criterion.id, { done: false, evidence: { note: 'CI 43' } }),
    ).rejects.toThrow('tick the criterion to give its evidence');
    // The same through PostgREST, past board.ts: refused, not dropped.
    const { error } = await max.db
      .from('checklist_items')
      .update({ done_at: null, evidence_note: 'CI 43' })
      .eq('id', criterion.id);
    expect(error?.message).toContain('tick the criterion to give its evidence');
    expect((await criteriaOf(max, card.id))[0]?.evidence_note).toBe('CI 42');

    await expect(board.updateChecklistItem(max.db, read.checklist[0]!.id, { evidence: { note: 'x' } })).rejects.toThrow(
      'only an acceptance criterion takes evidence',
    );
    const raw = await max.db.rpc('update_card', { card: card.id, criteria: ['A', null as unknown as string] });
    expect(raw.error?.message).toContain('an acceptance criterion needs text');

    // A body stored with spaces through PostgREST is trimmed, so the list still matches it.
    await max.db.rpc('add_checklist_item', { card: card.id, body: ' Docs updated ', kind: 'criterion' });
    const before = await criteriaOf(max, card.id);
    expect(texts(before)).toEqual(['Tests pass', 'Docs updated']);
    await board.updateCard(max.db, card.id, {}, {}, ['Tests pass', 'Docs updated']);
    expect((await criteriaOf(max, card.id)).map((i) => i.id)).toEqual(before.map((i) => i.id));
  });

  test('the export carries criteria with their evidence', async () => {
    const max = await testUser('max');
    const { card } = await marrow(max, ['Tests pass']);
    const [c] = await criteriaOf(max, card.id);
    await board.updateChecklistItem(max.db, c!.id, { done: true, evidence: { url: 'https://example.com/run/1' } });
    const data = (await exportMyData(max.db)) as { checklist_items: Record<string, unknown>[] };
    expect(data.checklist_items.find((i) => i.id === c!.id)).toMatchObject({
      kind: 'criterion',
      evidence_url: 'https://example.com/run/1',
    });
  });
});
