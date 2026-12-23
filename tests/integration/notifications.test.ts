// Notifications against local Supabase (`bun run test:db`): which actions notify whom, read and
// unread, the read state's privacy, MCP refused, export and deletion. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import {
  listNotifications,
  readAllNotifications,
  readCardNotifications,
  readNotifications,
  unreadNotificationCount,
} from '../../src/db/notifications.ts';
import { DB_URL, adminClient, cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** Two members of one workspace: `me` and `other`. */
async function pair() {
  const me = await testUser('me');
  const other = await testUser('other');
  const ws = await board.createWorkspace(me.db, 'Shared');
  await join(ws.id, other.id);
  return { me, other, ws };
}

const kinds = async (user: User) => (await listNotifications(user.db)).map((n) => n.kind);

describe.skipIf(process.env.PUNAISE_DB !== '1')('notifications', () => {
  afterEach(cleanUp);

  test("others' actions on a card I created notify me; my own web actions do not", async () => {
    const { me, other, ws } = await pair();
    const columns = await board.listColumns(me.db, ws.id);
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine', checklist: ['step'] });
    await board.addComment(me.db, card.id, 'my own note');
    await board.updateCard(me.db, card.id, { priority: 'low' });
    expect(await kinds(me)).toEqual([]);

    await board.addComment(other.db, card.id, 'their note');
    await board.moveCard(other.db, card.id, columns[1]!.id);
    await board.updateCard(other.db, card.id, { blocked: true });
    await board.updateCard(other.db, card.id, { blocked: false });
    await board.updateCard(other.db, card.id, { dueOn: '2027-01-05' });
    await board.updateCard(other.db, card.id, { priority: 'high' });
    const [item] = (await board.readCard(other.db, card.id)).checklist;
    await board.updateChecklistItem(other.db, item!.id, { done: true });
    // Not in the rule: an edit, a label, a checklist item added.
    await board.updateCard(other.db, card.id, { title: 'Renamed' });
    await board.addChecklistItem(other.db, card.id, 'another');
    await board.archiveCard(other.db, card.id);

    const list = await listNotifications(me.db);
    expect(list.map((n) => n.kind)).toEqual([
      'card.archived',
      'checklist.item_checked',
      'card.priority_changed',
      'card.due_changed',
      'card.unblocked',
      'card.blocked',
      'card.moved',
      'comment.added',
    ]);
    expect(list.every((n) => n.unread && n.actor_id === other.id && n.workspace_name === 'Shared')).toBe(true);
    expect(list.find((n) => n.kind === 'card.moved')?.column_name).toBe(columns[1]!.name);
    expect(list[0]?.card_title).toBe('Renamed');
    // The actor hears nothing of their own actions on a card that is not theirs.
    expect(await kinds(other)).toEqual([]);
  });

  test('only the tick that completes a checklist notifies, again once it was incomplete', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Steps', checklist: ['a', 'b'] });
    const [a, b] = (await board.readCard(other.db, card.id)).checklist;
    const done = async () =>
      (await listNotifications(me.db)).map((n) => (n.data as { done?: number; total?: number }).total);
    await board.updateChecklistItem(other.db, a!.id, { done: true });
    expect(await done()).toEqual([]);
    await board.updateChecklistItem(other.db, b!.id, { done: true });
    expect(await done()).toEqual([2]);
    const [completed] = await listNotifications(me.db);
    expect(completed!.data).toMatchObject({ completes: true, done: 2, total: 2 });
    // Unticked and ticked again: complete again, so it notifies again.
    await board.updateChecklistItem(other.db, b!.id, { done: false });
    await board.updateChecklistItem(other.db, b!.id, { done: true });
    expect(await done()).toEqual([2, 2]);
    // An item added to the finished list reopens it; its tick completes it once more.
    const c = await board.addChecklistItem(other.db, card.id, 'c');
    expect(await done()).toEqual([2, 2]);
    await board.updateChecklistItem(other.db, c.id, { done: true });
    expect(await done()).toEqual([3, 2, 2]);
    expect(await unreadNotificationCount(me.db)).toBe(3);
  });

  test('meeting every criterion notifies, apart from the checklist; an evidence change does not', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, {
      workspaceId: ws.id,
      title: 'Brief',
      checklist: ['step'],
      criteria: ['Tests pass', 'Docs updated'],
    });
    const [tests, docs] = (await board.readCard(other.db, card.id)).criteria;
    await board.updateChecklistItem(other.db, tests!.id, { done: true, evidence: { note: 'CI 42' } });
    expect(await kinds(me)).toEqual([]);
    await board.updateChecklistItem(other.db, docs!.id, { done: true });
    const [met] = await listNotifications(me.db);
    expect(met?.kind).toBe('checklist.item_checked');
    expect(met?.data).toMatchObject({ kind: 'criterion', completes: true, done: 2, total: 2 });
    await board.updateChecklistItem(other.db, docs!.id, { evidence: { url: 'https://example.com/docs' } });
    expect(await kinds(me)).toEqual(['checklist.item_checked']);
  });

  test('an assignment and a card pinned for me notify me; my own MCP client counts as someone else', async () => {
    const { me, other, ws } = await pair();
    const theirs = await board.createCard(other.db, { workspaceId: ws.id, title: 'Theirs' });
    await board.updateCard(other.db, theirs.id, { assigneeId: me.id });
    await board.createCard(other.db, { workspaceId: ws.id, title: 'For me', assigneeId: me.id });
    // A card I am not involved in says nothing.
    const unrelated = await board.createCard(other.db, { workspaceId: ws.id, title: 'Unrelated' });
    await board.addComment(other.db, unrelated.id, 'not about you');
    expect(await kinds(me)).toEqual(['card.created', 'card.assigned']);

    // A handoff from my own agent, acting under my account, on my card.
    const mine = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    const agent = await grantedClient(me, ws.id);
    await board.addHandoff(agent, mine.id, 'Done with the first part', {
      changed: ['the parser'],
      decided: [],
      links: [],
      next: 'the tests',
    });
    const [handoff] = await listNotifications(me.db);
    expect(handoff).toEqual(
      expect.objectContaining({
        kind: 'comment.added',
        actor_id: me.id,
        client_name: 'Claude Code',
        card_title: 'Mine',
      }),
    );
    expect((handoff!.data as { kind: string }).kind).toBe('handoff');
  });

  test('a deleted card I was assigned keeps its title in the notification', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(other.db, { workspaceId: ws.id, title: 'Doomed', assigneeId: me.id });
    await board.deleteCard(other.db, card.id);
    const [deleted] = await listNotifications(me.db);
    expect(deleted).toEqual(expect.objectContaining({ kind: 'card.deleted', card_id: null, card_title: 'Doomed' }));
  });

  test('claims notify no one: a claim, a takeover, a release and an expiry on my card', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine', assigneeId: me.id });
    expect(await kinds(me)).toEqual([]);
    await board.claimCard(other.db, card.id);
    await board.takeOverClaim(me.db, card.id);
    await board.takeOverClaim(other.db, card.id);
    await board.releaseClaim(other.db, card.id);
    const agent = await grantedClient(other, ws.id, ['read', 'claim']);
    await board.nextCard(agent, ws.id, card.column_id ? { columnId: card.column_id } : {});
    // Removing the holder from the workspace releases the claim, quietly too.
    await board.claimCard(other.db, card.id);
    const db = new SQL(DB_URL);
    try {
      await db`delete from public.memberships where workspace_id = ${ws.id} and user_id = ${other.id}`;
      const released = await db`select 1 from public.activity
        where card_id = ${card.id} and kind = 'card.claim_released' and data->>'reason' = 'left'`;
      expect(released.length).toBe(1);
    } finally {
      await db.close();
    }
    expect(await kinds(me)).toEqual([]);
  });

  test("a card's last blocker closing notifies its assignee and creator, never the actor's own web move; links notify no one", async () => {
    const { me, other, ws } = await pair();
    const [, , , done] = await board.listColumns(me.db, ws.id);
    if (!done) throw new Error('a new workspace has four columns');
    await board.setDoneColumn(me.db, ws.id, done.id);
    const mine = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    const theirs = await board.createCard(other.db, { workspaceId: ws.id, title: 'Theirs', assigneeId: me.id });
    const b1 = await board.createCard(me.db, { workspaceId: ws.id, title: 'B1' });
    const b2 = await board.createCard(me.db, { workspaceId: ws.id, title: 'B2' });
    await board.addDependency(other.db, ws.id, mine.id, b1.id);
    await board.addDependency(other.db, ws.id, theirs.id, b2.id);
    await board.removeDependency(other.db, mine.id, b1.id);
    // Removing the open link readied my card, by someone else: that notifies me. (The card they
    // pinned for me is the older notification; adding and removing links notify no one.)
    expect(await kinds(me)).toEqual(['card.ready', 'card.created']);
    expect(await kinds(other)).toEqual([]);

    // My own web move readies a card I am assigned and they created: it notifies them, not me.
    await board.moveCard(me.db, b2.id, done.id);
    expect(await kinds(me)).toEqual(['card.ready', 'card.created']);
    expect(await kinds(other)).toEqual(['card.ready']);

    // My own client closing a blocker counts as someone else.
    const b3 = await board.createCard(me.db, { workspaceId: ws.id, title: 'B3' });
    await board.addDependency(me.db, ws.id, mine.id, b3.id);
    const agent = await grantedClient(me, ws.id, ['read', 'manage_cards']);
    await board.moveCard(agent, b3.id, done.id);
    // The move of the card I created notifies me too; its ready row is written first.
    expect(await kinds(me)).toEqual(['card.moved', 'card.ready', 'card.ready', 'card.created']);
  });

  test('read and unread: one card, one by one, and all at once', async () => {
    const { me, other, ws } = await pair();
    const a = await board.createCard(me.db, { workspaceId: ws.id, title: 'A' });
    const b = await board.createCard(me.db, { workspaceId: ws.id, title: 'B' });
    await board.addComment(other.db, a.id, 'one');
    await board.addComment(other.db, a.id, 'two');
    await board.addComment(other.db, b.id, 'three');
    expect(await unreadNotificationCount(me.db)).toBe(3);

    await readCardNotifications(me.db, a.id);
    expect(await unreadNotificationCount(me.db)).toBe(1);
    const list = await listNotifications(me.db);
    expect(list.map((n) => [n.card_title, n.unread])).toEqual([
      ['B', true],
      ['A', false],
      ['A', false],
    ]);

    await readNotifications(me.db, [list[0]!.id]);
    expect(await unreadNotificationCount(me.db)).toBe(0);

    await board.addComment(other.db, b.id, 'four');
    const newest = (await listNotifications(me.db))[0]!;
    await board.addComment(other.db, b.id, 'five, after the list loaded');
    await readAllNotifications(me.db, newest.id);
    // What the panel had not listed stays unread.
    expect(await unreadNotificationCount(me.db)).toBe(1);
    // A mark-all never moves the marker back, and the reads it covers are gone.
    await readAllNotifications(me.db, 1);
    const { count } = await adminClient()
      .from('notification_reads')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', me.id);
    expect(count).toBe(0);
    expect(await unreadNotificationCount(me.db)).toBe(1);
  });

  test('pages run newest first, before an id', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Busy' });
    for (let i = 0; i < 3; i++) await board.addComment(other.db, card.id, `note ${i}`);
    const all = await listNotifications(me.db);
    const older = await listNotifications(me.db, all[0]!.id);
    expect(older.map((n) => n.id)).toEqual(all.slice(1).map((n) => n.id));
  });

  test('another member cannot read or change my read state, nor see my notifications', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    await board.addComment(other.db, card.id, 'hello');
    await readAllNotifications(me.db, (await listNotifications(me.db))[0]!.id);
    await board.addComment(other.db, card.id, 'again');
    await readCardNotifications(me.db, card.id);

    const marks = await other.db.from('notification_marks').select('*').eq('user_id', me.id);
    const reads = await other.db.from('notification_reads').select('*').eq('user_id', me.id);
    expect(marks.data).toEqual([]);
    expect(reads.data).toEqual([]);
    const forged = await other.db.from('notification_marks').upsert({ user_id: me.id, read_up_to: 0 });
    expect(forged.error?.message).toContain('row-level security');
    const removed = await other.db.from('notification_reads').delete().eq('user_id', me.id).select();
    expect(removed.data).toEqual([]);
    expect(await unreadNotificationCount(me.db)).toBe(0);
    expect(await kinds(other)).toEqual([]);
  });

  test('a read is only for an activity row I can read, and only my notifications are marked', async () => {
    const { me, other, ws } = await pair();
    const stranger = await testUser('stranger');
    const elsewhere = await board.createWorkspace(stranger.db, 'Elsewhere');
    const theirs = await board.createCard(stranger.db, { workspaceId: elsewhere.id, title: 'Not yours' });
    const [row] = (await board.readCard(stranger.db, theirs.id)).activity;
    // Refused the same way whether the id exists or not: no probing other workspaces' rows.
    const probe = await me.db.from('notification_reads').insert({ activity_id: row!.id });
    const missing = await me.db.from('notification_reads').insert({ activity_id: 2 ** 52 });
    expect(probe.error?.message).toContain('row-level security');
    expect(missing.error?.message).toContain('row-level security');

    const unrelated = await board.createCard(other.db, { workspaceId: ws.id, title: 'Theirs' });
    const [created] = (await board.readCard(me.db, unrelated.id)).activity;
    await readNotifications(me.db, [created!.id, row!.id]);
    const { count } = await adminClient()
      .from('notification_reads')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', me.id);
    expect(count).toBe(0);
  });

  test('an MCP client is refused every notification function and table', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    await board.addComment(other.db, card.id, 'hello');
    const agent = await grantedClient(me, ws.id);
    await expect(listNotifications(agent)).rejects.toThrow('from the web app');
    await expect(unreadNotificationCount(agent)).rejects.toThrow('from the web app');
    await expect(readCardNotifications(agent, card.id)).rejects.toThrow('from the web app');
    await expect(readNotifications(agent, [1])).rejects.toThrow('from the web app');
    await expect(readAllNotifications(agent, 1)).rejects.toThrow('from the web app');
    expect((await agent.from('notification_marks').select('*')).data).toEqual([]);
    expect((await agent.from('notification_reads').select('*')).data).toEqual([]);
    const wrote = await agent.from('notification_marks').insert({ read_up_to: 9 });
    expect(wrote.error?.message).toContain('row-level security');
  });

  test('removing the last open item completes the list; emptying it does not', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Steps', checklist: ['a', 'b', 'c'] });
    const [a, b, c] = (await board.readCard(other.db, card.id)).checklist;
    const notes = async () =>
      (await listNotifications(me.db)).map((n) => `${n.kind} ${(n.data as { total?: number }).total}`);
    await board.updateChecklistItem(other.db, a!.id, { done: true });
    await board.updateChecklistItem(other.db, b!.id, { done: true });
    // A done item removed leaves the list open: nothing.
    await board.removeChecklistItem(other.db, b!.id);
    expect(await notes()).toEqual([]);
    // The last open item removed: a and only a is left, done, so the list is finished.
    await board.removeChecklistItem(other.db, c!.id);
    expect(await notes()).toEqual(['checklist.item_removed 1']);
    const [finished] = await listNotifications(me.db);
    expect(finished!.data).toMatchObject({ completes: true, done: 1, total: 1 });
    // Emptying the list finishes nothing, and an open list emptied neither.
    await board.removeChecklistItem(other.db, a!.id);
    const d = await board.addChecklistItem(other.db, card.id, 'd');
    await board.removeChecklistItem(other.db, d.id);
    expect(await notes()).toEqual(['checklist.item_removed 1']);
  });

  test('reading items marks exactly those, whatever lies between them', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    for (const text of ['one', 'two', 'three']) await board.addComment(other.db, card.id, text);
    const [three, two, one] = await listNotifications(me.db);
    await readNotifications(me.db, [one!.id, three!.id]);
    const after = await listNotifications(me.db);
    expect(after.map((n) => [n.id, n.unread])).toEqual([
      [three!.id, false],
      [two!.id, true],
      [one!.id, false],
    ]);
  });

  test('the export holds my notifications and read state; deleting the account removes them', async () => {
    const { me, other, ws } = await pair();
    const card = await board.createCard(me.db, { workspaceId: ws.id, title: 'Mine' });
    await board.addComment(other.db, card.id, 'one');
    await board.addComment(other.db, card.id, 'two');
    const [two, one] = await listNotifications(me.db);
    await readAllNotifications(me.db, one!.id);
    await readNotifications(me.db, [two!.id]);

    const data = (await exportMyData(me.db)) as {
      notifications: { id: number }[];
      notification_marks: { read_up_to: number }[];
      notification_reads: { activity_id: number }[];
    };
    expect(data.notifications.map((n) => n.id)).toEqual([one!.id, two!.id]);
    expect(data.notification_marks.map((m) => m.read_up_to)).toEqual([one!.id]);
    expect(data.notification_reads.map((r) => r.activity_id)).toEqual([two!.id]);
    // Out of the workspace, its rows leave the export with it.
    await adminClient().from('memberships').delete().eq('workspace_id', ws.id).eq('user_id', me.id);
    expect(((await exportMyData(me.db)) as { notifications: unknown[] }).notifications).toEqual([]);

    await deleteMyAccount(me.db);
    const admin = adminClient();
    const marks = await admin
      .from('notification_marks')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', me.id);
    const reads = await admin
      .from('notification_reads')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', me.id);
    expect([marks.count, reads.count]).toEqual([0, 0]);
    // The activity rows stay in the shared workspace, no longer naming me as the card's author.
    const named = await admin
      .from('activity')
      .select('*', { count: 'exact', head: true })
      .or(`card_creator.eq.${me.id},card_assignee.eq.${me.id}`);
    expect(named.count).toBe(0);
    expect(await board.readCard(other.db, card.id).then((c) => c.comments.length)).toBe(2);
  });
});
