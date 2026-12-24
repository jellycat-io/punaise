// Card dependencies against local Supabase (`bun run test:db`): the grants, the links refused
// (self, another workspace, archived, the cap, a loop, two adds racing into one), `next_card`
// skipping a waiting card, the ready row and its races, and what deletes take. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** A workspace with its ready and done columns marked. */
async function marrow(user: User, name = 'Marrow') {
  const ws = await board.createWorkspace(user.db, name);
  const [backlog, ready, review, done] = await board.listColumns(user.db, ws.id);
  if (!backlog || !ready || !review || !done) throw new Error('a new workspace has four columns');
  await board.setReadyColumn(user.db, ws.id, ready.id);
  await board.setDoneColumn(user.db, ws.id, done.id);
  const card = (title: string, columnId = ready.id) =>
    board.createCard(user.db, { workspaceId: ws.id, title, columnId });
  return { ws, backlog, ready, review, done, card };
}

async function dependencyLog(user: User, workspaceId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data, card_id, actor_id, client_name')
    .eq('workspace_id', workspaceId)
    .in('kind', ['card.dependency_added', 'card.dependency_removed', 'card.ready'])
    .order('id');
  if (error) throw error;
  return data;
}

/**
 * Rows grouped by card, each card's in the order written. One statement that touches several
 * links writes them in the order Postgres meets those rows, which is not fixed across cards; the
 * Trace reads one card at a time, where the order is.
 */
const byCard = <T extends { card_id: string | null }>(rows: readonly T[]) =>
  Object.fromEntries(Object.entries(Object.groupBy(rows, (r) => r.card_id ?? 'none')));

const readyRows = async (user: User, workspaceId: string) =>
  (await dependencyLog(user, workspaceId)).filter((a) => a.kind === 'card.ready');

/**
 * Two raw connections acting as `user` on the web (RLS, triggers and `auth.uid()` as PostgREST
 * sets them), so a test decides how two transactions interleave.
 */
async function twoSessions(user: User) {
  const sql = new SQL(DB_URL, { max: 2 });
  const open = async () => {
    const tx = await sql.reserve();
    await tx`begin`;
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: user.id, role: 'authenticated' })}, true)`;
    await tx`set local role authenticated`;
    return tx;
  };
  return { sql, open };
}

/** An `explain` result as text. */
const planText = (rows: unknown) => (rows as { 'QUERY PLAN': string }[]).map((r) => r['QUERY PLAN']).join('\n');

/** Whether a promise is still pending after `ms`: it waits on a lock. */
const stillWaiting = (p: Promise<unknown>, ms = 300) =>
  Promise.race([
    p.then(
      () => false,
      () => false,
    ),
    new Promise<boolean>((r) => setTimeout(() => r(true), ms)),
  ]);

describe.skipIf(process.env.PUNAISE_DB !== '1')('dependencies', () => {
  afterEach(cleanUp);

  test('adding and removing needs manage_cards; reading needs read; both cards show the link and its state', async () => {
    const max = await testUser('max');
    const { ws, done, card } = await marrow(max);
    const waiter = await card('Ship it');
    const blocker = await card('Fix login');

    const commenter = await grantedClient(max, ws.id, ['read', 'comment']);
    await expect(board.addDependency(commenter, ws.id, waiter.id, blocker.id)).rejects.toThrow(
      'you may not manage cards',
    );

    // Adding asks nothing back, so card management alone does; removing finds the row by reading it.
    const blind = await grantedClient(max, ws.id, ['manage_cards']);
    await board.addDependency(blind, ws.id, waiter.id, blocker.id);
    expect(await board.listDependencies(blind, ws.id)).toEqual([]);
    const agent = await grantedClient(max, ws.id, ['read', 'manage_cards']);

    const read = await board.readCard(commenter, waiter.id);
    expect(read.blocked_by).toEqual([{ id: blocker.id, title: 'Fix login', open: true, archived: false }]);
    expect((await board.readCard(commenter, blocker.id)).blocks).toEqual([
      { id: waiter.id, title: 'Ship it', open: true, archived: false },
    ]);
    const listed = await board.listCards(commenter, ws.id);
    expect(listed.find((c) => c.id === waiter.id)?.blocked_by.map((b) => b.open)).toEqual([true]);

    await board.moveCard(max.db, blocker.id, done.id);
    expect((await board.readCard(max.db, waiter.id)).blocked_by[0]?.open).toBe(false);

    await expect(board.removeDependency(commenter, waiter.id, blocker.id)).rejects.toThrow(
      /^remove dependency: it does not wait on that card, or not granted$/,
    );
    await board.removeDependency(agent, waiter.id, blocker.id);
    await expect(board.removeDependency(agent, waiter.id, blocker.id)).rejects.toThrow('does not wait on that card');
    expect((await board.readCard(max.db, waiter.id)).blocked_by).toEqual([]);

    const log = await dependencyLog(max, ws.id);
    expect(log.map((a) => [a.kind, a.card_id, (a.data as { role?: string }).role])).toEqual([
      ['card.dependency_added', waiter.id, 'blocked_by'],
      ['card.dependency_added', blocker.id, 'blocks'],
      ['card.ready', waiter.id, undefined],
      ['card.dependency_removed', waiter.id, 'blocked_by'],
      ['card.dependency_removed', blocker.id, 'blocks'],
    ]);
    expect(log[0]).toMatchObject({
      actor_id: max.id,
      client_name: 'Claude Code',
      data: { other_id: blocker.id, other_title: 'Fix login' },
    });
    expect(log[3]?.data).toMatchObject({ reason: 'removed', other_title: 'Fix login' });
  });

  test('a card never waits on itself, on another workspace, on an archived card, twice, or on more than 20', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max);
    const other = await marrow(max, 'Elsewhere');
    const a = await card('A');
    const b = await card('B');
    const far = await other.card('Far');

    await expect(board.addDependency(max.db, ws.id, a.id, a.id)).rejects.toThrow("can't wait on itself");
    await expect(board.addDependency(max.db, ws.id, a.id, far.id)).rejects.toThrow('same workspace');
    // A card that does not exist reads the same as one in another workspace.
    await expect(board.addDependency(max.db, ws.id, a.id, crypto.randomUUID())).rejects.toThrow('same workspace');

    await board.addDependency(max.db, ws.id, a.id, b.id);
    await expect(board.addDependency(max.db, ws.id, a.id, b.id)).rejects.toThrow('already waits on that card');

    const gone = await card('Gone');
    await board.archiveCard(max.db, gone.id);
    await expect(board.addDependency(max.db, ws.id, a.id, gone.id)).rejects.toThrow("archived card can't");
    await expect(board.addDependency(max.db, ws.id, gone.id, b.id)).rejects.toThrow("archived card can't");

    const many = await Promise.all(Array.from({ length: 19 }, (_, i) => card(`Blocker ${i}`)));
    for (const m of many) await board.addDependency(max.db, ws.id, a.id, m.id);
    const last = await card('One too many');
    await expect(board.addDependency(max.db, ws.id, a.id, last.id)).rejects.toThrow('at most 20 cards');
  });

  test('a loop of two or three is refused, naming both cards', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max);
    const a = await card('A');
    const b = await card('B');
    const c = await card('C');
    await board.addDependency(max.db, ws.id, a.id, b.id);
    await expect(board.addDependency(max.db, ws.id, b.id, a.id)).rejects.toThrow(
      '"A" already waits on "B", directly or through other cards',
    );
    await board.addDependency(max.db, ws.id, b.id, c.id);
    await expect(board.addDependency(max.db, ws.id, c.id, a.id)).rejects.toThrow('"A" already waits on "C"');
    // A diamond is no loop.
    await board.addDependency(max.db, ws.id, a.id, c.id);
    // A client that may not read the cards is not told their titles.
    const blind = await grantedClient(max, ws.id, ['manage_cards']);
    await expect(board.addDependency(blind, ws.id, c.id, b.id)).rejects.toThrow(
      'that would close a loop: the blocker already waits on the card',
    );
  });

  test('two adds that would close a loop together: the second waits for the first, then is refused', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max);
    const a = await card('A');
    const b = await card('B');
    const { sql, open } = await twoSessions(max);
    try {
      const one = await open();
      const two = await open();
      await one`insert into public.card_dependencies (card_id, blocker_id, workspace_id) values (${a.id}, ${b.id}, ${ws.id})`;
      const second = two`insert into public.card_dependencies (card_id, blocker_id, workspace_id) values (${b.id}, ${a.id}, ${ws.id})`;
      const settled = second.then(
        () => 'added',
        (e: Error) => e.message,
      );
      expect(await stillWaiting(second)).toBe(true);
      await one`commit`;
      expect(await settled).toContain('already waits on');
      await two`rollback`;
      one.release();
      two.release();
    } finally {
      await sql.close();
    }
    expect((await board.listDependencies(max.db, ws.id)).map((d) => [d.card_id, d.blocker_id])).toEqual([[a.id, b.id]]);
  });

  test('fifty pairs of opposite adds in parallel: exactly one of each pair lands', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max);
    const pairs = await Promise.all(
      Array.from({ length: 50 }, async (_, i) => [await card(`A${i}`), await card(`B${i}`)]),
    );
    const results = await Promise.all(
      pairs.map(([a, b]) =>
        Promise.allSettled([
          board.addDependency(max.db, ws.id, a!.id, b!.id),
          board.addDependency(max.db, ws.id, b!.id, a!.id),
        ]),
      ),
    );
    for (const pair of results) {
      expect(pair.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const refused = pair.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(String(refused.reason)).toContain('already waits on');
    }
    expect(await board.listDependencies(max.db, ws.id)).toHaveLength(50);
  }, 30_000);

  test('outside read committed, an add is refused', async () => {
    const max = await testUser('max');
    const { ws, card } = await marrow(max);
    const a = await card('A');
    const b = await card('B');
    const { sql, open } = await twoSessions(max);
    try {
      const tx = await open();
      await tx`rollback`;
      await tx`begin isolation level repeatable read`;
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: max.id, role: 'authenticated' })}, true)`;
      await tx`set local role authenticated`;
      await expect(
        tx`insert into public.card_dependencies (card_id, blocker_id, workspace_id) values (${a.id}, ${b.id}, ${ws.id})`,
      ).rejects.toThrow('read committed');
      await tx`rollback`;
      tx.release();
    } finally {
      await sql.close();
    }
  });

  test('next_card skips a waiting card, takes it once its blocker is done or archived, and skips it again on restore', async () => {
    const max = await testUser('max');
    const { ws, backlog, done, card } = await marrow(max);
    const waiter = await card('Waiter');
    await board.updateCard(max.db, waiter.id, { priority: 'urgent' });
    const plain = await card('Plain');
    const blocker = await card('Blocker', backlog.id);
    await board.addDependency(max.db, ws.id, waiter.id, blocker.id);

    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const first = await board.nextCard(agent, ws.id);
    expect(first?.cardId).toBe(plain.id);
    expect(await board.nextCard(agent, ws.id)).toBeNull();

    await board.moveCard(max.db, blocker.id, done.id);
    const second = await board.nextCard(agent, ws.id);
    expect(second?.cardId).toBe(waiter.id);
    await board.releaseClaim(agent, waiter.id, second!.claimId);

    await board.moveCard(max.db, blocker.id, backlog.id);
    expect(await board.nextCard(agent, ws.id)).toBeNull();

    await board.archiveCard(max.db, blocker.id);
    const third = await board.nextCard(agent, ws.id);
    expect(third?.cardId).toBe(waiter.id);
    await board.releaseClaim(agent, waiter.id, third!.claimId);

    await board.restoreCard(max.db, blocker.id, backlog.id);
    expect(await board.nextCard(agent, ws.id)).toBeNull();

    // The ready rows: one for done, one for archived; none for the reopenings.
    expect((await readyRows(max, ws.id)).map((a) => (a.data as { reason: string }).reason)).toEqual([
      'done',
      'archived',
    ]);
  });

  test('the ready row: per reason, only for the last open blocker, never on an archived or done waiter, nor for the done column changing', async () => {
    const max = await testUser('max');
    const { ws, backlog, review, done, card } = await marrow(max);
    const w = await card('Waiter');
    const b1 = await card('B1', backlog.id);
    const b2 = await card('B2', backlog.id);
    await board.addDependency(max.db, ws.id, w.id, b1.id);
    await board.addDependency(max.db, ws.id, w.id, b2.id);

    await board.moveCard(max.db, b1.id, done.id);
    expect(await readyRows(max, ws.id)).toEqual([]);
    // A closed link removed readies nothing; the open one removed does.
    await board.removeDependency(max.db, w.id, b1.id);
    expect(await readyRows(max, ws.id)).toEqual([]);
    await board.removeDependency(max.db, w.id, b2.id);
    expect((await readyRows(max, ws.id)).map((a) => [a.card_id, a.data])).toEqual([
      [w.id, { blocker_id: b2.id, blocker_title: 'B2', reason: 'removed' }],
    ]);

    // A waiter archived or already done gets no row.
    const archived = await card('Archived waiter');
    const doneWaiter = await card('Done waiter');
    const b3 = await card('B3', backlog.id);
    await board.addDependency(max.db, ws.id, archived.id, b3.id);
    await board.addDependency(max.db, ws.id, doneWaiter.id, b3.id);
    await board.archiveCard(max.db, archived.id);
    await board.moveCard(max.db, doneWaiter.id, done.id);
    await board.moveCard(max.db, b3.id, done.id);
    expect(await readyRows(max, ws.id)).toHaveLength(1);

    // Moving the done mark readies and re-blocks silently.
    const w2 = await card('Waiter 2');
    const b4 = await card('B4', review.id);
    await board.addDependency(max.db, ws.id, w2.id, b4.id);
    await board.setDoneColumn(max.db, ws.id, review.id);
    expect((await board.readCard(max.db, w2.id)).blocked_by[0]?.open).toBe(false);
    await board.setDoneColumn(max.db, ws.id, done.id);
    expect(await readyRows(max, ws.id)).toHaveLength(1);
  });

  test('two blockers closing at once write exactly one ready row: the second waits for the first', async () => {
    const max = await testUser('max');
    const { ws, backlog, done, card } = await marrow(max);
    const w = await card('Waiter');
    const b = await card('B', backlog.id);
    const c = await card('C', backlog.id);
    await board.addDependency(max.db, ws.id, w.id, b.id);
    await board.addDependency(max.db, ws.id, w.id, c.id);
    const { sql, open } = await twoSessions(max);
    try {
      const one = await open();
      const two = await open();
      await one`update public.cards set column_id = ${done.id} where id = ${b.id}`;
      const second = two`update public.cards set column_id = ${done.id} where id = ${c.id}`;
      expect(await stillWaiting(second)).toBe(true);
      await one`commit`;
      await second;
      await two`commit`;
      one.release();
      two.release();
    } finally {
      await sql.close();
    }
    expect((await readyRows(max, ws.id)).map((a) => (a.data as { blocker_id: string }).blocker_id)).toEqual([c.id]);
  });

  test('fifty waiters with two blockers each, closed in parallel: one ready row per waiter, no deadlock', async () => {
    const max = await testUser('max');
    const { ws, backlog, done, card } = await marrow(max);
    const sets = await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        const [w, b, c] = [await card(`W${i}`), await card(`B${i}`, backlog.id), await card(`C${i}`, backlog.id)];
        await board.addDependency(max.db, ws.id, w.id, b.id);
        await board.addDependency(max.db, ws.id, w.id, c.id);
        return { w, b, c };
      }),
    );
    await Promise.all(
      sets.flatMap(({ b, c }) => [board.moveCard(max.db, b.id, done.id), board.moveCard(max.db, c.id, done.id)]),
    );
    const rows = await readyRows(max, ws.id);
    expect(rows).toHaveLength(50);
    expect(new Set(rows.map((r) => r.card_id)).size).toBe(50);
  }, 30_000);

  test('a fan-out (two blockers, two waiters) and moves out of Done into a waiter column, in parallel, fifty times: no deadlock', async () => {
    const max = await testUser('max');
    const { ws, backlog, ready, done, card } = await marrow(max);
    for (let round = 0; round < 50; round++) {
      const [w1, w2] = [await card(`W1-${round}`), await card(`W2-${round}`)];
      const [b, c] = [await card(`B-${round}`, backlog.id), await card(`C-${round}`, backlog.id)];
      const leaving = await card(`Leaving-${round}`, done.id);
      for (const w of [w1, w2]) for (const x of [b, c]) await board.addDependency(max.db, ws.id, w.id, x.id);
      const moves = await Promise.allSettled([
        board.moveCardBetween(max.db, b.id, done.id, { above: null, below: null }),
        board.moveCardBetween(max.db, c.id, done.id, { above: null, below: null }),
        board.moveCardBetween(max.db, leaving.id, ready.id, { above: null, below: null }),
      ]);
      expect(
        moves.filter((m) => m.status === 'rejected').map((m) => String((m as PromiseRejectedResult).reason)),
      ).toEqual([]);
    }
    expect(await readyRows(max, ws.id)).toHaveLength(100);
  }, 30_000);

  test('deleting a blocker leaves rows on the card that stays, readies it, and writes nothing on the card going', async () => {
    const max = await testUser('max');
    const { ws, backlog, card } = await marrow(max);
    const w = await card('Waiter');
    const b = await card('Blocker', backlog.id);
    const other = await card('Other', backlog.id);
    await board.addDependency(max.db, ws.id, w.id, b.id);
    await board.addDependency(max.db, ws.id, b.id, other.id);
    // The delete runs in one transaction as the owner, the way PostgREST runs it. A row written on
    // the card going would vanish with it, so the transaction's own insert count, which still counts
    // it, must equal the rows left; other writers to the database touch neither. The count is the
    // backend's, so the delete runs first on a fresh connection.
    const { sql, open } = await twoSessions(max);
    let written: { kind: string; card_id: string | null }[];
    try {
      const tx = await open();
      try {
        await tx`delete from public.cards where id = ${b.id}`;
        await tx`reset role`;
        written = await tx`
          select kind, card_id from public.activity where xmin = pg_current_xact_id()::xid order by id`;
        const [{ inserted }] = await tx`
          select n_tup_ins as inserted from pg_stat_xact_user_tables
          where schemaname = 'public' and relname = 'activity'`;
        expect(Number(inserted)).toBe(written.length);
        await tx`commit`;
      } finally {
        tx.release();
      }
    } finally {
      await sql.close();
    }
    // The card's own row comes last; the links' rows before it, in order within each card.
    expect(written.at(-1)).toEqual({ kind: 'card.deleted', card_id: null });
    expect(byCard(written.slice(0, -1).map((a) => ({ kind: a.kind, card_id: a.card_id })))).toEqual({
      [w.id]: [
        { kind: 'card.dependency_removed', card_id: w.id },
        { kind: 'card.ready', card_id: w.id },
      ],
      [other.id]: [{ kind: 'card.dependency_removed', card_id: other.id }],
    });

    // The deleted card's own rows went with it: of the four "added" rows, two stay.
    const log = (await dependencyLog(max, ws.id)).slice(2);
    expect(byCard(log.map((a) => ({ kind: a.kind, card_id: a.card_id, data: a.data })))).toEqual({
      [w.id]: [
        {
          kind: 'card.dependency_removed',
          card_id: w.id,
          data: { role: 'blocked_by', other_id: b.id, other_title: 'Blocker', reason: 'deleted' },
        },
        {
          kind: 'card.ready',
          card_id: w.id,
          data: { blocker_id: b.id, blocker_title: 'Blocker', reason: 'deleted' },
        },
      ],
      [other.id]: [
        {
          kind: 'card.dependency_removed',
          card_id: other.id,
          data: { role: 'blocks', other_id: b.id, other_title: 'Blocker', reason: 'deleted' },
        },
      ],
    });
    expect(await board.listDependencies(max.db, ws.id)).toEqual([]);
  });

  test("a workspace's and an account's deletion log nothing; the export holds the person's links", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card } = await marrow(max);
    await join(ws.id, ana.id);
    const a = await card('A');
    const b = await card('B');
    await board.addDependency(ana.db, ws.id, a.id, b.id);

    const exported = (await exportMyData(ana.db)) as { dependencies: { card_id: string; blocker_id: string }[] };
    expect(exported.dependencies).toMatchObject([{ card_id: a.id, blocker_id: b.id }]);

    await deleteMyAccount(ana.db);
    const [left] = await board.listDependencies(max.db, ws.id);
    expect(left).toMatchObject({ card_id: a.id, created_by: null });

    const before = (await dependencyLog(max, ws.id)).length;
    expect(before).toBe(2);
    await board.deleteWorkspace(max.db, ws.id);
    const sql = new SQL(DB_URL);
    try {
      const [{ count }] =
        await sql`select count(*)::int as count from public.card_dependencies where workspace_id = ${ws.id}`;
      expect(count).toBe(0);
    } finally {
      await sql.close();
    }
  });

  test('card_ready costs one index range scan per candidate (explain analyze, on a seeded board)', async () => {
    const max = await testUser('max');
    const { ws, backlog, card } = await marrow(max);
    const blockers = await Promise.all(Array.from({ length: 20 }, (_, i) => card(`B${i}`, backlog.id)));
    const waiters = await Promise.all(Array.from({ length: 200 }, (_, i) => card(`W${i}`)));
    for (const [i, w] of waiters.entries()) {
      for (const b of blockers.slice(0, (i % 5) + 1)) await board.addDependency(max.db, ws.id, w.id, b.id);
    }
    const sql = new SQL(DB_URL);
    try {
      const plan = await sql.begin(async (tx) => {
        // Fresh statistics for the rows just seeded: the plan from current counts, not stale ones.
        await tx`analyze public.cards, public.card_dependencies`;
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: max.id, role: 'authenticated' })}, true)`;
        await tx`set local role authenticated`;
        // The function as next_card calls it over the board, then its body for one candidate (what
        // each call runs), to see the plan inside it.
        const called = await tx.unsafe(
          `explain (analyze, format text) select c.id from public.cards c
           where c.workspace_id = $1 and c.archived_at is null and private.card_ready(c.id)`,
          [ws.id],
        );
        const inline = await tx.unsafe(
          `explain (analyze, format text)
           select not exists (select 1 from public.card_dependency_state s where s.card_id = $1 and s.open)`,
          [waiters[0]!.id],
        );
        return { called, inline };
      });
      const ms = Number(/Execution Time: ([\d.]+) ms/.exec(planText(plan.called))?.[1]);
      console.log(`card_ready over ${waiters.length + blockers.length} cards: ${ms} ms\n${planText(plan.called)}`);
      console.log(`its body for one candidate:\n${planText(plan.inline)}`);
      // The timing is logged, not asserted: a loaded machine would make it flake.
      // The board query calls the function per row, and each call is one range scan of the links.
      expect(planText(plan.called)).toContain('private.card_ready(id)');
      expect(planText(plan.inline)).toContain('card_dependencies_pkey');
      expect(Number.isFinite(ms)).toBe(true);
    } finally {
      await sql.close();
    }
  });
});
