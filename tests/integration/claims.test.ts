// Claims and `next_card` against local Supabase (`bun run test:db`): the claim grant, a holder
// refused in words, renewal, release and takeover, expiry, the ready column's rules, the order and
// what is skipped, parallel callers, a member's removal, and what deletes take. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { DB_URL, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

async function log(user: User, workspaceId: string) {
  const { data, error } = await user.db
    .from('activity')
    .select('kind, data, card_id, actor_id, client_name')
    .eq('workspace_id', workspaceId)
    .like('kind', 'card.claim%')
    .order('id');
  if (error) throw error;
  return data;
}

/** Runs SQL as the database owner, triggers off, to put the clock forward on a claim. */
async function expire(cardId: string) {
  const db = new SQL(DB_URL);
  try {
    await db.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update public.card_claims set expires_at = now() - interval '1 minute' where card_id = ${cardId}`;
    });
  } finally {
    await db.close();
  }
}

/** A workspace whose second column is marked ready, and its done column marked. */
async function board4(user: User, name = 'Marrow') {
  const ws = await board.createWorkspace(user.db, name);
  const [backlog, ready, , done] = await board.listColumns(user.db, ws.id);
  if (!backlog || !ready || !done) throw new Error('a new workspace has four columns');
  await board.setReadyColumn(user.db, ws.id, ready.id);
  await board.setDoneColumn(user.db, ws.id, done.id);
  return { ws, backlog, ready, done };
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('claims', () => {
  afterEach(cleanUp);

  test('a claim needs the claim grant; a live one is refused in words, its holder named, never as an RLS error', async () => {
    const max = await testUser('max');
    const { ws, ready } = await board4(max);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });

    const reader = await grantedClient(max, ws.id, ['read', 'comment', 'manage_cards']);
    await expect(board.claimCard(reader, card.id)).rejects.toThrow('you may not claim cards');
    await expect(board.nextCard(reader, ws.id)).rejects.toThrow('needs the read and claim grants');

    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const claim = await board.claimCard(agent, card.id, 30);
    expect(claim).toMatchObject({ card_id: card.id, user_id: max.id, client_name: 'Claude Code', lease: '00:30:00' });
    expect(Date.parse(claim.expires_at) - Date.parse(claim.claimed_at)).toBe(30 * 60_000);

    // The same client again (a second session), and another client: both refused with the holder.
    await expect(board.claimCard(agent, card.id)).rejects.toThrow('already claimed by max through Claude Code');
    const other = await grantedClient(max, ws.id, ['read', 'claim']);
    await expect(board.claimCard(other, card.id)).rejects.toThrow('already claimed by max through Claude Code');
    await expect(board.claimCard(max.db, card.id)).rejects.toThrow('already claimed');
    await expect(board.claimCard(agent, card.id, 5)).rejects.toThrow('15 minutes to 12 hours');

    const [read] = await board.listClaims(reader, ws.id);
    expect(read).toMatchObject({ id: claim.id, holder: { display_name: 'max' } });
    expect((await board.readCard(reader, card.id)).claim?.id).toBe(claim.id);
    expect((await log(max, ws.id)).map((a) => a.kind)).toEqual(['card.claimed']);
  });

  test('the holder renews and releases by the claim id; a stale id or another client is refused; the web releases and takes over', async () => {
    const max = await testUser('max');
    const { ws, ready } = await board4(max);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const other = await grantedClient(max, ws.id, ['read', 'claim']);

    const claim = await board.claimCard(agent, card.id, 30);
    const renewed = await board.renewClaim(agent, card.id, claim.id, 60);
    expect(renewed).toMatchObject({ id: claim.id, claimed_at: claim.claimed_at, lease: '01:00:00' });
    await expect(board.renewClaim(agent, card.id, crypto.randomUUID())).rejects.toThrow(
      'that claim is no longer yours: the card is claimed by max through Claude Code',
    );
    await expect(board.renewClaim(other, card.id, claim.id)).rejects.toThrow('no longer yours');
    await expect(board.releaseClaim(other, card.id, claim.id)).rejects.toThrow('no longer yours');
    await expect(board.releaseClaim(agent, card.id)).rejects.toThrow('name the claim');
    await expect(board.takeOverClaim(agent, card.id)).rejects.toThrow('done on the web');
    // A direct write can't hand the claim on either.
    const { data: moved } = await other.from('card_claims').update({ lease: '1 hour' }).eq('card_id', card.id).select();
    expect(moved).toEqual([]);

    // The web takes over: a new id, the person as the holder, the old holder in the log.
    const taken = await board.takeOverClaim(max.db, card.id);
    expect(taken).toMatchObject({ user_id: max.id, client_id: null });
    expect(taken.id).not.toBe(claim.id);
    await expect(board.releaseClaim(agent, card.id, claim.id)).rejects.toThrow('claimed by max on the web');
    await board.releaseClaim(max.db, card.id);
    expect(await board.listClaims(max.db, ws.id)).toEqual([]);

    const again = await board.claimCard(agent, card.id);
    expect((await board.releaseClaim(agent, card.id, again.id)).id).toBe(again.id);
    await expect(board.releaseClaim(agent, card.id, again.id)).rejects.toThrow('that card has no live claim');

    const kinds = (await log(max, ws.id)).map((a) => [a.kind, a.data.reason ?? null, a.client_name]);
    expect(kinds).toEqual([
      ['card.claimed', null, 'Claude Code'],
      ['card.claim_taken_over', null, null],
      ['card.claim_released', 'released', null],
      ['card.claimed', null, 'Claude Code'],
      ['card.claim_released', 'released', 'Claude Code'],
    ]);
    expect((await log(max, ws.id))[1]?.data.from).toMatchObject({ user_id: max.id, client_name: 'Claude Code' });
  });

  test("an expired claim stops showing at once, and its row is the holder's, written when noticed", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, ready } = await board4(max);
    await join(ws.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const first = await board.claimCard(agent, card.id);
    await expire(card.id);

    expect(await board.listClaims(max.db, ws.id)).toEqual([]);
    expect((await board.readCard(max.db, card.id)).claim).toBeNull();
    const second = await board.claimCard(ana.db, card.id);
    const rows = await log(max, ws.id);
    expect(rows.map((a) => [a.kind, a.actor_id, a.client_name])).toEqual([
      ['card.claimed', max.id, 'Claude Code'],
      ['card.claim_expired', max.id, 'Claude Code'],
      ['card.claimed', ana.id, null],
    ]);
    expect(rows[1]?.data.claim_id).toBe(first.id);
    expect(second.user_id).toBe(ana.id);
  });

  test("the holder's own writes on the card renew the claim; someone else's do not", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, ready } = await board4(max);
    await join(ws.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });
    const agent = await grantedClient(max, ws.id, ['read', 'claim', 'comment']);
    const claim = await board.claimCard(agent, card.id, 60);
    const until = async () => (await board.listClaims(max.db, ws.id))[0]?.expires_at ?? '';

    // Run down by 20 minutes, quietly.
    const db = new SQL(DB_URL);
    try {
      await db.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update public.card_claims set expires_at = expires_at - interval '20 minutes' where card_id = ${card.id}`;
      });
    } finally {
      await db.close();
    }
    const runDown = await until();
    await board.addComment(ana.db, card.id, 'Not the holder');
    expect(await until()).toBe(runDown);
    await board.addComment(agent, card.id, 'The holder');
    const renewed = await until();
    expect(Date.parse(renewed)).toBeGreaterThan(Date.parse(runDown) + 15 * 60_000);
    // A write soon after renews nothing: the claim has not run down by five minutes.
    await board.addComment(agent, card.id, 'Again');
    expect(await until()).toBe(renewed);
    expect((await board.listClaims(max.db, ws.id))[0]?.id).toBe(claim.id);
    expect((await log(max, ws.id)).map((a) => a.kind)).toEqual(['card.claimed']);
  });

  test('a client that loses the claim grant no longer renews its claim by writing', async () => {
    const max = await testUser('max');
    const { ws, ready } = await board4(max);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });
    const agent = await grantedClient(max, ws.id, ['read', 'claim', 'comment']);
    await board.claimCard(agent, card.id, 60);
    const db = new SQL(DB_URL);
    try {
      await db.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update public.card_claims set expires_at = expires_at - interval '20 minutes' where card_id = ${card.id}`;
        await tx`update public.mcp_grants set actions = array['read', 'comment']::public.grant_action[]
                 where user_id = ${max.id} and workspace_id = ${ws.id}`;
      });
    } finally {
      await db.close();
    }
    const runDown = (await board.listClaims(max.db, ws.id))[0]?.expires_at;
    await board.addComment(agent, card.id, 'Still writing');
    expect((await board.listClaims(max.db, ws.id))[0]?.expires_at).toBe(runDown);
  });

  test('claim alone claims a card; an outsider is never told who holds one', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const { ws, ready } = await board4(max);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Work', columnId: ready.id });
    const claimer = await grantedClient(max, ws.id, ['claim']);
    const claim = await board.claimCard(claimer, card.id);
    expect(claim).toMatchObject({ card_id: card.id, user_id: max.id });
    await expect(board.claimCard(claimer, card.id)).rejects.toThrow('already claimed by max through Claude Code');

    const fake = crypto.randomUUID();
    for (const attempt of [
      () => board.renewClaim(eve.db, card.id, fake),
      () => board.releaseClaim(eve.db, card.id, fake),
      () => board.claimCard(eve.db, card.id),
    ]) {
      const error = await attempt().then(
        () => null,
        (e: Error) => e,
      );
      expect(error?.message).toBeDefined();
      expect(error?.message).not.toContain('max');
      expect(error?.message).not.toContain('Claude Code');
    }
  });

  test('done and archive release the claim, said with why; deleting the card logs nothing', async () => {
    const max = await testUser('max');
    const { ws, ready, done } = await board4(max);
    const agent = await grantedClient(max, ws.id, ['read', 'claim', 'manage_cards']);
    const a = await board.createCard(max.db, { workspaceId: ws.id, title: 'A', columnId: ready.id });
    const b = await board.createCard(max.db, { workspaceId: ws.id, title: 'B', columnId: ready.id });
    const c = await board.createCard(max.db, { workspaceId: ws.id, title: 'C', columnId: ready.id });
    for (const card of [a, b, c]) await board.claimCard(agent, card.id);

    await board.moveCard(agent, a.id, done.id);
    await board.archiveCard(max.db, b.id);
    await board.deleteCard(max.db, c.id);
    expect(await board.listClaims(max.db, ws.id)).toEqual([]);
    const released = (await log(max, ws.id)).filter((x) => x.kind === 'card.claim_released');
    expect(released.map((x) => [x.card_id, x.data.reason])).toEqual([
      [a.id, 'done'],
      [b.id, 'archived'],
    ]);
    await expect(board.claimCard(agent, b.id)).rejects.toThrow("an archived card can't be claimed");
  });

  test("next_card's column: named, else marked, else one named Ready, else refused saying how", async () => {
    const max = await testUser('max');
    const ws = await board.createWorkspace(max.db, 'Marrow');
    const [backlog, doing] = await board.listColumns(max.db, ws.id);
    if (!backlog || !doing) throw new Error('a new workspace has four columns');
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    await board.createCard(max.db, { workspaceId: ws.id, title: 'In backlog', columnId: backlog.id });
    await board.createCard(max.db, { workspaceId: ws.id, title: 'In doing', columnId: doing.id });

    await expect(board.nextCard(agent, ws.id)).rejects.toThrow(
      'no ready column: mark one from its column menu, name a column Ready, or pass column',
    );
    await board.renameColumn(max.db, doing.id, '  ready ');
    expect(await board.nextCard(agent, ws.id)).toMatchObject({ columnId: doing.id, columnRule: 'by_name' });
    await board.setReadyColumn(max.db, ws.id, backlog.id);
    expect(await board.nextCard(agent, ws.id)).toMatchObject({ columnId: backlog.id, columnRule: 'marked' });
    expect(await board.nextCard(agent, ws.id, { columnId: doing.id })).toBeNull();

    // A direct write marks it too, and is logged; the ready column is never the done one.
    const { error } = await max.db.from('columns').update({ ready: true }).eq('id', doing.id);
    expect(error?.message).toContain('columns_one_ready');
    await max.db.from('columns').update({ ready: false }).eq('id', backlog.id);
    await max.db.from('columns').update({ ready: true }).eq('id', doing.id);
    await expect(board.setDoneColumn(max.db, ws.id, doing.id)).rejects.toThrow(
      "the ready column can't also be the done column",
    );
    const { data } = await max.db
      .from('activity')
      .select('kind')
      .eq('workspace_id', ws.id)
      .like('kind', 'column.ready%')
      .order('id');
    expect(data?.map((x) => x.kind)).toEqual(['column.ready_set', 'column.ready_cleared', 'column.ready_set']);
    const created = await board.createColumn(max.db, ws.id, 'New');
    expect(created.ready).toBe(false);
  });

  test("next_card takes priority, then due date, then the order, and skips blocked, claimed and others' cards", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, ready } = await board4(max);
    await join(ws.id, ana.id);
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const add = (title: string, fields: board.CardFields = {}) =>
      board.createCard(max.db, { workspaceId: ws.id, title, columnId: ready.id, ...fields });
    await add('Blocked urgent', { priority: 'urgent', blocked: true });
    await add("Ana's urgent", { priority: 'urgent', assigneeId: ana.id });
    const late = await add('High, later', { priority: 'high', dueOn: '2027-03-01' });
    const soon = await add('High, sooner', { priority: 'high', dueOn: '2027-02-01' });
    const undated = await add('High, undated', { priority: 'high' });
    const mine = await add('Low, mine', { priority: 'low', assigneeId: max.id });
    const plain = await add('Low', { priority: 'low' });
    const m1 = await board.createMilestone(max.db, ws.id, { name: 'M1' });
    await board.updateCard(max.db, plain.id, { milestoneId: m1.id });

    expect((await board.nextCard(agent, ws.id, { milestoneId: m1.id }))?.cardId).toBe(plain.id);
    expect((await board.nextCard(agent, ws.id, { mine: true }))?.cardId).toBe(mine.id);
    const order = [];
    for (;;) {
      const next = await board.nextCard(agent, ws.id);
      if (!next) break;
      order.push(next.cardId);
    }
    expect(order).toEqual([soon.id, late.id, undated.id]);
  });

  test('the dependency hook decides which cards are ready', async () => {
    const max = await testUser('max');
    const { ws, ready } = await board4(max);
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const waiting = await board.createCard(max.db, {
      workspaceId: ws.id,
      title: 'Waiting',
      columnId: ready.id,
      priority: 'urgent',
    });
    const free = await board.createCard(max.db, { workspaceId: ws.id, title: 'Free', columnId: ready.id });
    const db = new SQL(DB_URL);
    // The body the migrations gave it, put back afterwards.
    const [{ def }] = await db`select pg_get_functiondef('private.card_ready(uuid)'::regprocedure) as def`;
    try {
      await db.unsafe(`create or replace function private.card_ready(card uuid) returns boolean
        language sql stable set search_path = '' as $$ select card <> '${waiting.id}'::uuid $$`);
      expect((await board.nextCard(agent, ws.id))?.cardId).toBe(free.id);
    } finally {
      await db.unsafe(def);
      await db.close();
    }
  });

  test('fifty parallel next_card calls from one client never get the same card, nor race a claim_card', async () => {
    const max = await testUser('max');
    const { ws, ready } = await board4(max);
    const agent = await grantedClient(max, ws.id, ['read', 'claim']);
    const top = await board.createCard(max.db, {
      workspaceId: ws.id,
      title: 'Top',
      columnId: ready.id,
      priority: 'urgent',
    });
    await Promise.all(
      Array.from({ length: 59 }, (_, i) =>
        board.createCard(max.db, { workspaceId: ws.id, title: `Card ${i}`, columnId: ready.id }),
      ),
    );

    // The person claims the top card while fifty calls race for it and the rest.
    const [direct, ...picked] = await Promise.allSettled([
      board.claimCard(max.db, top.id),
      ...Array.from({ length: 50 }, () => board.nextCard(agent, ws.id)),
    ]);
    expect(picked.filter((p) => p.status === 'rejected')).toEqual([]);
    const ids = picked.flatMap((p) => (p.status === 'fulfilled' && p.value ? [p.value.cardId] : []));
    expect(ids).toHaveLength(50);
    // Either the person got the top card, or a call did and the person was told who holds it.
    if (direct?.status === 'rejected') expect(String(direct.reason)).toContain('already claimed');
    const all = direct?.status === 'fulfilled' ? [...ids, direct.value.card_id] : ids;
    expect(new Set(all).size).toBe(all.length);
    expect((await board.listClaims(max.db, ws.id)).length).toBe(all.length);
  }, 30_000);

  test('a member removed loses their claims there at once, logged as left; their claims elsewhere stay', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board4(max);
    const other = await board4(max, 'Other');
    await join(marrow.ws.id, ana.id);
    await join(other.ws.id, ana.id);
    const card = await board.createCard(max.db, {
      workspaceId: marrow.ws.id,
      title: 'Hers',
      columnId: marrow.ready.id,
    });
    const kept = await board.createCard(max.db, { workspaceId: other.ws.id, title: 'Kept', columnId: other.ready.id });
    const mine = await board.createCard(max.db, {
      workspaceId: marrow.ws.id,
      title: 'Mine',
      columnId: marrow.ready.id,
    });
    const agent = await grantedClient(ana, marrow.ws.id, ['read', 'claim']);
    const viaAgent = await board.claimCard(agent, card.id);
    const elsewhere = await board.claimCard(ana.db, kept.id);
    const maxs = await board.claimCard(max.db, mine.id);
    const stale = await board.createCard(max.db, {
      workspaceId: marrow.ws.id,
      title: 'Stale',
      columnId: marrow.ready.id,
    });
    const ran = await board.claimCard(ana.db, stale.id);
    await expire(stale.id);

    const db = new SQL(DB_URL);
    try {
      await db`delete from public.memberships where workspace_id = ${marrow.ws.id} and user_id = ${ana.id}`;
    } finally {
      await db.close();
    }
    expect((await board.listClaims(max.db, marrow.ws.id)).map((k) => k.id)).toEqual([maxs.id]);
    expect((await board.listClaims(max.db, other.ws.id)).map((k) => k.id)).toEqual([elsewhere.id]);
    const left = (await log(max, marrow.ws.id))
      .filter((a) => a.card_id === card.id || a.card_id === stale.id)
      .slice(-2);
    expect(left).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'card.claim_released',
          card_id: card.id,
          data: expect.objectContaining({
            claim_id: viaAgent.id,
            reason: 'left',
            holder: { user_id: ana.id, client_name: 'Claude Code' },
          }),
        }),
        // An expired claim of hers is logged as its expiry, written as hers, not as left.
        expect.objectContaining({
          kind: 'card.claim_expired',
          card_id: stale.id,
          actor_id: ana.id,
          data: expect.objectContaining({ claim_id: ran.id }),
        }),
      ]),
    );
    // The account still deletes cleanly afterwards, its remaining claim with it.
    await deleteMyAccount(ana.db);
    expect(await board.listClaims(max.db, other.ws.id)).toEqual([]);
  });

  test('a workspace and an account delete take their claims, logging nothing; the export lists them', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const { ws, ready } = await board4(max);
    await join(ws.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: ws.id, title: 'Shared', columnId: ready.id });
    const claim = await board.claimCard(ana.db, card.id);
    await board.takeOverClaim(max.db, card.id);
    await board.releaseClaim(max.db, card.id);
    const mine = await board.claimCard(ana.db, card.id);

    const exported = (await exportMyData(ana.db)) as { claims: { id: string }[]; activity: { kind: string }[] };
    expect(exported.claims.map((k) => k.id)).toEqual([mine.id]);
    expect(exported.activity.map((a) => a.kind)).toContain('card.claim_taken_over');

    const before = (await log(max, ws.id)).length;
    await deleteMyAccount(ana.db);
    expect(await board.listClaims(max.db, ws.id)).toEqual([]);
    const after = await log(max, ws.id);
    expect(after.length).toBe(before);
    expect(after.find((a) => a.kind === 'card.claim_taken_over')?.data.from.user_id).toBeNull();
    expect(after.find((a) => a.data.claim_id === claim.id && a.kind === 'card.claimed')).toBeDefined();

    const own = await board.createWorkspace(max.db, 'Own');
    const [, col] = await board.listColumns(max.db, own.id);
    const solo = await board.createCard(max.db, {
      workspaceId: own.id,
      title: 'Solo',
      ...(col ? { columnId: col.id } : {}),
    });
    await board.claimCard(max.db, solo.id);
    await board.deleteWorkspace(max.db, own.id);
    const db = new SQL(DB_URL);
    try {
      expect((await db`select count(*)::int as n from public.card_claims where workspace_id = ${own.id}`)[0].n).toBe(0);
    } finally {
      await db.close();
    }
  });
});
