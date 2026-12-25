// Token counts against local Supabase (`bun run test:db`): who may report on which claim, running
// totals, every way a claim ends, limits, what a read shows, deletion and export, and the races
// between a report, a release and an account's deletion. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { setClientGrants, type GrantAction } from '../../src/db/grants.ts';
import * as usage from '../../src/db/usage.ts';
import {
  DB_URL,
  adminClient,
  cleanUp,
  consentedClient,
  grantedClient,
  join,
  stillWaiting,
  testUser,
  twoSessions,
  userClient,
} from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;
type Row = {
  claim_id: string;
  user_id: string | null;
  client_id: string | null;
  ended_at: Date | null;
  last_reported_at: Date | null;
};

const REPORTER: GrantAction[] = ['read', 'claim', 'manage_cards', 'report_usage'];

const counts = (model: string, input: number, output = 0): usage.ModelUsage => ({
  model,
  input,
  output,
  cache_write_5m: 0,
  cache_write_1h: 0,
  cache_read: 0,
});

/** Runs SQL as the database owner, triggers off: it reads what no API caller may, and moves the clock. */
async function owner<T>(run: (tx: SQL) => Promise<T>): Promise<T> {
  const db = new SQL(DB_URL);
  try {
    return (await db.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      return run(tx);
    })) as T;
  } finally {
    await db.close();
  }
}

const rowsOf = (cardId: string) =>
  owner<Row[]>(
    async (tx) =>
      await tx`select claim_id, user_id, client_id, ended_at, last_reported_at from public.claim_usage
        where card_id = ${cardId} order by started_at`,
  );

/** Puts a live claim's expiry `minutes` in the past. */
const expire = (cardId: string, minutes: number) =>
  owner(async (tx) => {
    await tx`update public.card_claims set expires_at = now() - make_interval(mins => ${minutes}) where card_id = ${cardId}`;
  });

/** Puts an ended claim's end `minutes` in the past. */
const endedAgo = (claimId: string, minutes: number) =>
  owner(async (tx) => {
    await tx`update public.claim_usage set ended_at = now() - make_interval(mins => ${minutes}) where claim_id = ${claimId}`;
  });

/** Whether a report was stored; a refusal here says nothing more, as it must to anyone but the holder. */
async function stored(...args: Parameters<typeof usage.reportUsage>): Promise<boolean> {
  const said = await usage.reportUsage(...args);
  expect(Object.keys(said)).toEqual(['stored']);
  return said.stored;
}

/** A report of `input` tokens on a raw connection. */
const reportOn = (tx: SQL, claimId: string, input: number) =>
  tx`select public.report_usage(${claimId}::uuid, ${[counts('claude-opus-5-6', input)]}::jsonb, true) as said`;

/** A workspace with a card in its ready column, its done column marked, and a client that may report. */
async function measured(user: User) {
  const ws = await board.createWorkspace(user.db, 'Stargate Command');
  const [, ready, , done] = await board.listColumns(user.db, ws.id);
  if (!ready || !done) throw new Error('a new workspace has four columns');
  await board.setReadyColumn(user.db, ws.id, ready.id);
  await board.setDoneColumn(user.db, ws.id, done.id);
  const card = await board.createCard(user.db, { workspaceId: ws.id, title: 'Dial Abydos', columnId: ready.id });
  const { clientId, token } = await consentedClient(user, 'Claude Code', ws.id, REPORTER);
  return { ws, ready, done, card, clientId, agent: userClient(token) };
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('token counts', () => {
  afterEach(cleanUp);

  test('a claim made with the grant takes reports; without it, or on the web, nothing is stored', async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    const claim = await board.claimCard(agent, card.id);
    expect(await usage.claimTakesUsage(agent, claim.id)).toBe(true);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 10, 20)])).toBe(true);
    const [row, ...more] = await usage.listUsage(max.db, ws.id);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      card_id: card.id,
      milestone_id: null,
      model: 'claude-opus-5-6',
      input: 10,
      output: 20,
    });
    await board.releaseClaim(agent, card.id, claim.id);

    const plain = await grantedClient(max, ws.id, ['read', 'claim']);
    const silent = await board.claimCard(plain, card.id);
    expect(await usage.claimTakesUsage(plain, silent.id)).toBe(false);
    expect(await stored(plain, silent.id, [counts('claude-opus-5-6', 99)])).toBe(false);
    await board.releaseClaim(plain, card.id, silent.id);

    const web = await board.claimCard(max.db, card.id);
    expect(await usage.claimTakesUsage(max.db, web.id)).toBe(false);
    expect(await stored(max.db, web.id, [counts('claude-opus-5-6', 99)])).toBe(false);
    expect(await rowsOf(card.id)).toHaveLength(1);
  });

  test('another person, another client and an unknown claim get the same answer, and store nothing', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card, agent } = await measured(max);
    await join(ws.id, ana.id);
    const claim = await board.claimCard(agent, card.id);
    const report = [counts('claude-opus-5-6', 10)];
    const others = [
      await grantedClient(ana, ws.id, REPORTER),
      await grantedClient(max, ws.id, REPORTER),
      max.db,
      userClient(),
    ];
    const [hers, mine, web, anon] = others as [typeof agent, typeof agent, typeof agent, typeof agent];
    expect(await stored(hers, claim.id, report)).toBe(false);
    expect(await stored(mine, claim.id, report)).toBe(false);
    expect(await stored(web, claim.id, report)).toBe(false);
    expect(await stored(agent, crypto.randomUUID(), report)).toBe(false);
    expect(await usage.claimTakesUsage(hers, claim.id)).toBe(false);
    await expect(stored(anon, claim.id, report)).rejects.toThrow('permission denied');
    expect(await usage.listUsage(max.db, ws.id)).toEqual([]);
  });

  test('unticking the grant stops the next report; ticking it counts from the next claim', async () => {
    const max = await testUser('max');
    const { ws, card, agent, clientId } = await measured(max);
    const grant = (actions: GrantAction[]) =>
      setClientGrants(max.db, { clientId, clientName: 'Claude Code', workspaceIds: [ws.id], actions });
    const claim = await board.claimCard(agent, card.id);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 10)])).toBe(true);
    await grant(['read', 'claim']);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 20)])).toBe(false);
    await board.releaseClaim(agent, card.id, claim.id);

    const unticked = await board.claimCard(agent, card.id);
    await grant(REPORTER);
    expect(await stored(agent, unticked.id, [counts('claude-opus-5-6', 20)])).toBe(false);
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([10]);
  });

  test('totals only grow: a repeat, an older or a partly lower report does no harm, and claims add up', async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    const first = await board.claimCard(agent, card.id);
    await stored(agent, first.id, [counts('claude-opus-5-6', 100, 50)]);
    await stored(agent, first.id, [counts('claude-opus-5-6', 100, 50)]);
    await stored(agent, first.id, [counts('claude-opus-5-6', 40, 70), counts('claude-haiku-5-5', 5)]);
    await board.releaseClaim(agent, card.id, first.id);
    const second = await board.claimCard(agent, card.id);
    await stored(agent, second.id, [counts('claude-opus-5-6', 1, 2)]);

    const rows = await usage.listUsage(max.db, ws.id);
    expect(rows.map((r) => [r.model, r.input, r.output])).toEqual([
      ['claude-haiku-5-5', 5, 0],
      ['claude-opus-5-6', 101, 72],
    ]);
  });

  test('a report is refused whole when anything in it is out of bounds, and stores nothing', async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    const claim = await board.claimCard(agent, card.id);
    const good = counts('claude-opus-5-6', 1);
    const { cache_read: _dropped, ...short } = good;
    const bad: unknown[] = [
      [],
      {},
      null,
      'claude',
      [good, good],
      [good, 'claude'],
      [short],
      [counts('Claude Opus', 1)],
      [counts('', 1)],
      [counts('a'.repeat(65), 1)],
      [counts('claude-opus-5-6', -1)],
      [counts('claude-opus-5-6', 1.5)],
      [counts('claude-opus-5-6', 5_000_000_001)],
      [{ ...good, output: '7' }],
      Array.from({ length: 9 }, (_x, i) => counts(`model-${i}`, 1)),
    ];
    for (const report of bad)
      expect([report, await stored(agent, claim.id, report as usage.ModelUsage[])]).toEqual([report, false]);
    expect(await usage.listUsage(max.db, ws.id)).toEqual([]);

    // Eight models in all, over every report: a ninth is refused, the eight still grow.
    const eight = Array.from({ length: 8 }, (_x, i) => counts(`model-${i}`, 5_000_000_000));
    expect(await stored(agent, claim.id, eight)).toBe(true);
    expect(await stored(agent, claim.id, [counts('model-8', 1)])).toBe(false);
    expect(await stored(agent, claim.id, [counts('model-0', 2, 3)])).toBe(true);
    expect((await usage.listUsage(max.db, ws.id)).map((r) => [r.input, r.output])[0]).toEqual([5_000_000_000, 3]);
  });

  test('whatever ends a claim, later totals are refused with the time since, and its last ones taken for ten minutes', async () => {
    const max = await testUser('max');
    const { ws, card, done, ready, agent } = await measured(max);
    const endings: [string, (claimId: string) => Promise<unknown>][] = [
      ['released', (id) => board.releaseClaim(agent, card.id, id)],
      ['released on the web', () => board.releaseClaim(max.db, card.id)],
      ['taken over', () => board.takeOverClaim(max.db, card.id)],
      ['done', () => board.moveCard(agent, card.id, done.id)],
      ['archived', () => board.archiveCard(agent, card.id)],
    ];
    let total = 0;
    for (const [name, end] of endings) {
      const claim = await board.claimCard(agent, card.id);
      const send = (input: number, closing?: boolean) =>
        usage.reportUsage(agent, claim.id, [counts('claude-opus-5-6', input)], closing);
      expect([name, await send(1)]).toEqual([name, { stored: true }]);
      await end(claim.id);
      const late = await send(99);
      expect([name, late.stored]).toEqual([name, false]);
      expect(late.ended_ms_ago).toBeWithin(0, 60_000);
      expect([name, await send(2, true)]).toEqual([name, { stored: true }]);
      await endedAgo(claim.id, 9);
      expect((await send(99)).ended_ms_ago).toBeWithin(9 * 60_000, 10 * 60_000);
      expect([name, await send(3, true)]).toEqual([name, { stored: true }]);
      const row = (await rowsOf(card.id)).find((r) => r.claim_id === claim.id)!;
      // A last count is never later than its claim, so it can't pass for one of the next claim.
      expect([name, row.last_reported_at]).toEqual([name, row.ended_at]);
      await endedAgo(claim.id, 11);
      expect([name, await send(99, true)]).toEqual([name, { stored: false }]);
      expect([name, await send(99)]).toEqual([name, { stored: false }]);
      total += 3;
      if (name === 'taken over') await board.releaseClaim(max.db, card.id);
      if (name === 'done') await board.moveCard(max.db, card.id, ready.id);
    }
    // The archived card keeps its counts, one per claim.
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([total]);
  });

  test('an expired claim ended at its expiry, whether or not its row was swept, and whenever it was', async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    const claim = await board.claimCard(agent, card.id);
    const send = (input: number, closing?: boolean) =>
      usage.reportUsage(agent, claim.id, [counts('claude-opus-5-6', input)], closing);
    await expire(card.id, 9);
    const late = await send(99);
    expect([late.stored, Math.floor(late.ended_ms_ago! / 60_000)]).toEqual([false, 9]);
    expect(await send(1, true)).toEqual({ stored: true });
    await expire(card.id, 11);
    expect(await send(2, true)).toEqual({ stored: false });
    // The next claim's sweep deletes the row: the end it writes is the expiry, not now.
    const next = await board.nextCard(agent, ws.id);
    expect(next?.cardId).toBe(card.id);
    const [old] = await rowsOf(card.id);
    expect(Date.now() - old!.ended_at!.getTime()).toBeGreaterThan(10 * 60_000);
    expect(await send(2, true)).toEqual({ stored: false });
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([1]);
  });

  test('a read shows members the tokens by card and model, and never a person, a client or a claim', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const stranger = await testUser('stranger');
    const { ws, card, agent, clientId } = await measured(max);
    await join(ws.id, ana.id);
    const milestone = await board.createMilestone(max.db, ws.id, { name: 'First mission' });
    await board.updateCard(max.db, card.id, { milestoneId: milestone.id });
    const claim = await board.claimCard(agent, card.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10), counts('claude-haiku-5-5', 3)]);

    const rows = await usage.listUsage(ana.db, ws.id);
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0]!).toSorted()).toEqual([
      'cache_read',
      'cache_write_1h',
      'cache_write_5m',
      'card_id',
      'first_day',
      'input',
      'last_day',
      'last_reported_at',
      'milestone_id',
      'model',
      'output',
    ]);
    expect(rows.map((r) => r.milestone_id)).toEqual([milestone.id, milestone.id]);
    const today = new Date().toISOString().slice(0, 10);
    expect([rows[0]!.first_day, rows[0]!.last_day]).toEqual([today, today]);
    const text = JSON.stringify(rows);
    for (const id of [max.id, clientId, claim.id]) expect(text).not.toContain(id);

    expect(await usage.listUsage(stranger.db, ws.id)).toEqual([]);
    await expect(usage.listUsage(agent, ws.id)).rejects.toThrow('read costs from the web app');
    // The tables have no policy, for the person who reported included.
    for (const db of [max.db, ana.db, agent]) {
      for (const table of ['claim_usage', 'claim_usage_models'] as const) {
        expect((await db.from(table).select()).data).toEqual([]);
        const written = await db.from(table).insert({ claim_id: claim.id } as never);
        expect(written.error?.code).toBe('42501');
        expect((await db.from(table).delete().eq('claim_id', claim.id).select()).data).toEqual([]);
      }
    }
  });

  test("the time of the last count is the card's, the same for every model, whichever claim used it", async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    for (const model of ['claude-opus-5-6', 'claude-haiku-5-5']) {
      const claim = await board.claimCard(agent, card.id);
      await stored(agent, claim.id, [counts(model, 1)]);
      await board.releaseClaim(agent, card.id, claim.id);
    }
    const times = (await rowsOf(card.id)).map((r) => r.last_reported_at!.getTime());
    expect(new Set(times).size).toBe(2);
    const shown = (await usage.listUsage(max.db, ws.id)).map((r) => Date.parse(r.last_reported_at));
    expect(shown).toEqual([Math.max(...times), Math.max(...times)]);
  });

  test('a report writes no activity and does not renew the claim', async () => {
    const max = await testUser('max');
    const { ws, card, agent } = await measured(max);
    const claim = await board.claimCard(agent, card.id);
    const activity = async () =>
      (await max.db.from('activity').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id)).count;
    const before = await activity();
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);
    expect(await activity()).toBe(before);
    expect((await board.listClaims(max.db, ws.id))[0]?.expires_at).toBe(claim.expires_at);
  });

  test("a claim that ended with no report leaves its row only until the person's next claim", async () => {
    const max = await testUser('max');
    const { card, agent } = await measured(max);
    const claims: string[] = [];
    for (const reports of [true, false, false]) {
      const claim = await board.claimCard(agent, card.id);
      if (reports) await stored(agent, claim.id, [counts('claude-opus-5-6', 1)]);
      await board.releaseClaim(agent, card.id, claim.id);
      claims.push(claim.id);
    }
    const [reported, silent, recent] = claims as [string, string, string];
    await endedAgo(reported, 11);
    await endedAgo(silent, 11);
    const next = await board.claimCard(agent, card.id);
    // The recent one may still send its last totals.
    expect((await rowsOf(card.id)).map((r) => r.claim_id)).toEqual([reported, recent, next.id]);
  });

  test('deleting your counts takes yours off every card, and a claim still held stores nothing more', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card, ready, agent } = await measured(max);
    await join(ws.id, ana.id);
    const hers = await board.createCard(max.db, { workspaceId: ws.id, title: 'Lock chevron 7', columnId: ready.id });
    const anas = await grantedClient(ana, ws.id, REPORTER);
    const claim = await board.claimCard(agent, card.id);
    const herClaim = await board.claimCard(anas, hers.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);
    await stored(anas, herClaim.id, [counts('claude-opus-5-6', 7)]);
    expect(await usage.countMyMeasuredCards(max.db)).toBe(1);
    await expect(usage.countMyMeasuredCards(agent)).rejects.toThrow('read costs from the web app');
    await expect(usage.deleteMyUsage(agent)).rejects.toThrow('delete your counts from the web app');

    await usage.deleteMyUsage(max.db);
    expect(await usage.countMyMeasuredCards(max.db)).toBe(0);
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.card_id)).toEqual([hers.id]);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 20)])).toBe(false);
    await board.releaseClaim(agent, card.id, claim.id);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 20)])).toBe(false);
    // The next claim counts again.
    const next = await board.claimCard(agent, card.id);
    expect(await stored(agent, next.id, [counts('claude-opus-5-6', 1)])).toBe(true);
  });

  test('leaving a workspace stops reports at once and keeps the counts, which their person can still delete', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card } = await measured(max);
    await join(ws.id, ana.id);
    const agent = await grantedClient(ana, ws.id, REPORTER);
    const claim = await board.claimCard(agent, card.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);
    // No page removes a member yet, so the admin key does.
    const left = await adminClient().from('memberships').delete().eq('workspace_id', ws.id).eq('user_id', ana.id);
    expect(left.error).toBeNull();

    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 20)])).toBe(false);
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([10]);
    expect(await usage.countMyMeasuredCards(ana.db)).toBe(1);
    await usage.deleteMyUsage(ana.db);
    expect(await usage.listUsage(max.db, ws.id)).toEqual([]);
  });

  test('deleting a card deletes its counts', async () => {
    const max = await testUser('max');
    const { card, agent } = await measured(max);
    const claim = await board.claimCard(agent, card.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);
    await board.deleteCard(max.db, card.id);
    expect(await rowsOf(card.id)).toEqual([]);
    expect(await stored(agent, claim.id, [counts('claude-opus-5-6', 20)])).toBe(false);
  });

  test("deleting an account keeps a shared card's tokens and forgets the person and the client", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card } = await measured(max);
    await join(ws.id, ana.id);
    const agent = await grantedClient(ana, ws.id, REPORTER);
    const claim = await board.claimCard(agent, card.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);

    await deleteMyAccount(ana.db);
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([10]);
    const [row] = await rowsOf(card.id);
    expect(row).toMatchObject({ claim_id: claim.id, user_id: null, client_id: null });
    expect(row!.ended_at).not.toBeNull();
  });

  test("the export holds the person's own counts, with their models, and no one else's", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, card, agent } = await measured(max);
    await join(ws.id, ana.id);
    const claim = await board.claimCard(agent, card.id);
    await stored(agent, claim.id, [counts('claude-opus-5-6', 10)]);

    const mine = (await exportMyData(max.db)) as { token_counts: { claim_id: string; models: unknown[] }[] };
    const { model, ...tokens } = counts('claude-opus-5-6', 10);
    expect(mine.token_counts).toEqual([
      expect.objectContaining({ claim_id: claim.id, card_id: card.id, models: [{ model, ...tokens }] }),
    ]);
    expect(((await exportMyData(ana.db)) as { token_counts: unknown[] }).token_counts).toEqual([]);
  });

  test('a report and a release at once wait for each other, whichever comes first, and the last totals land', async () => {
    const max = await testUser('max');
    const { ws, card, agent, clientId } = await measured(max);
    const { sql, open } = await twoSessions(max, clientId);
    try {
      for (const first of ['report', 'release'] as const) {
        const claim = await board.claimCard(agent, card.id);
        const [a, b] = [await open(), await open()];
        const release = (tx: SQL) => tx`select public.release_claim(${card.id}::uuid, ${claim.id}::uuid)`;
        const [ahead, behind] =
          first === 'report'
            ? [reportOn(a, claim.id, 10), () => release(b)]
            : [release(a), () => reportOn(b, claim.id, 10)];
        const done = [await ahead];
        const waiting = behind();
        // Bun sends a query once it is awaited or executed.
        const running = Promise.resolve(waiting.execute());
        expect(await stillWaiting(running)).toBe(true);
        await a`commit`;
        done.push(await running);
        await b`commit`;
        a.release();
        b.release();
        expect(done[first === 'report' ? 0 : 1]).toEqual([{ said: { stored: true } }]);
        const row = (await rowsOf(card.id)).find((r) => r.claim_id === claim.id);
        expect(row?.ended_at).not.toBeNull();
        expect(row?.last_reported_at).not.toBeNull();
      }
    } finally {
      await sql.close();
    }
    expect((await usage.listUsage(max.db, ws.id)).map((r) => r.input)).toEqual([20]);
  });

  test("a sweep of several claims and a deletion of counts both lock the rows in id order, so they can't deadlock", async () => {
    const max = await testUser('max');
    const { ws, ready, agent } = await measured(max);
    const cards = await Promise.all(
      ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((title) =>
        board.createCard(max.db, { workspaceId: ws.id, title, columnId: ready.id }),
      ),
    );
    const ids: string[] = [];
    for (const c of cards) ids.push((await board.claimCard(agent, c.id)).id);
    await Promise.all(cards.map((c) => expire(c.id, 1)));
    const [lowest, ...others] = ids.toSorted();
    const sql = new SQL(DB_URL, { max: 2 });
    try {
      for (const locker of [() => board.nextCard(agent, ws.id), () => usage.deleteMyUsage(max.db)]) {
        const holder = await sql.reserve();
        await holder`begin`;
        await holder`select 1 from public.claim_usage where claim_id = ${lowest!}::uuid for update`;
        const waiting = locker();
        expect(await stillWaiting(waiting)).toBe(true);
        // Waiting on the lowest id, it holds none of the others yet.
        const free = await sql`select claim_id from public.claim_usage
          where claim_id = any(${others}::uuid[]) for update skip locked`;
        expect(free).toHaveLength(others.length);
        await holder`commit`;
        holder.release();
        await waiting;
      }
    } finally {
      await sql.close();
    }
  });

  test.each(['released', 'just made'])(
    'an account deleted while its claim is %s leaves no person or client behind',
    async (race) => {
      const max = await testUser('max');
      const ana = await testUser('ana');
      const { ws, card } = await measured(max);
      await join(ws.id, ana.id);
      const { clientId, token } = await consentedClient(ana, 'Claude Code', ws.id, REPORTER);
      const held = race === 'released' ? await board.claimCard(userClient(token), card.id) : null;
      const { sql, open } = await twoSessions(ana, clientId);
      try {
        const tx = await open();
        if (held) await tx`select public.release_claim(${card.id}::uuid, ${held.id}::uuid)`;
        else await tx`select public.claim_card(${card.id}::uuid)`;
        const deleting = deleteMyAccount(ana.db);
        await stillWaiting(deleting);
        await tx`commit`;
        tx.release();
        await deleting;
      } finally {
        await sql.close();
      }
      const rows = await rowsOf(card.id);
      expect(rows.map((r) => [r.user_id, r.client_id])).toEqual([[null, null]]);
      expect(rows[0]!.ended_at).not.toBeNull();
    },
  );
});
