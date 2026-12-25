// Retried additions against local Supabase (`bun run test:db`): an addition sent again with its
// first attempt's id returns the row that attempt made and writes nothing more; an id taken by
// someone else's row gets one refusal that says nothing of it. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { BoardError } from '../../src/db/refusal.ts';
import { DB_URL, cleanUp, grantedClient, join, stillWaiting, testUser, twoSessions } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** The workspace's activity rows of `kind`, by anyone. */
async function logged(user: User, workspaceId: string, kind: string): Promise<number> {
  const { count, error } = await user.db
    .from('activity')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('kind', kind);
  if (error) throw error;
  return count ?? 0;
}

const refusalOf = async (attempt: Promise<unknown>) => {
  const error = await attempt.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BoardError);
  return (error as BoardError).refusal?.code;
};

describe.skipIf(process.env.PUNAISE_DB !== '1')('retried additions', () => {
  afterEach(cleanUp);

  test('a card sent twice with one id is one card, one log row, its labels and checklist once', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const label = await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red' });
    const id = crypto.randomUUID();
    const sent = { workspaceId: marrow.id, title: 'Fix login', labelIds: [label.id], checklist: ['Repro'], id };
    const first = await board.createCard(max.db, sent);
    const again = await board.createCard(max.db, { ...sent, title: 'Fix the login' });
    expect(first.id).toBe(id);
    expect(again).toEqual(first);
    const detail = await board.readCard(max.db, id);
    expect(detail.labels.map((l) => l.label_id)).toEqual([label.id]);
    expect(detail.checklist.map((i) => i.body)).toEqual(['Repro']);
    expect(await logged(max, marrow.id, 'card.created')).toBe(1);
  });

  test('a comment, a checklist item and a criterion sent twice are each added once', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Fix login' });
    const commentId = crypto.randomUUID();
    const posted = await board.addComment(max.db, card.id, 'On it', commentId);
    // The second attempt's text differs: the first is what was posted, and it stays.
    expect(await board.addComment(max.db, card.id, 'On it now', commentId)).toEqual(posted);
    const itemId = crypto.randomUUID();
    const item = await board.addChecklistItem(max.db, card.id, 'Repro', null, 'task', itemId);
    expect(await board.addChecklistItem(max.db, card.id, 'Repro', null, 'task', itemId)).toEqual(item);
    const criterionId = crypto.randomUUID();
    await board.addChecklistItem(max.db, card.id, 'Signs in', null, 'criterion', criterionId);
    await board.addChecklistItem(max.db, card.id, 'Signs in', null, 'criterion', criterionId);
    const detail = await board.readCard(max.db, card.id);
    expect(detail.comments.map((c) => c.body)).toEqual(['On it']);
    expect(detail.checklist.map((i) => i.body)).toEqual(['Repro']);
    expect(detail.criteria.map((i) => i.body)).toEqual(['Signs in']);
  });

  test('a workspace, column, label and milestone sent twice are each made once, the second not refused', async () => {
    const max = await testUser('max');
    const workspaceId = crypto.randomUUID();
    const marrow = await board.createWorkspace(max.db, 'Marrow', null, 'en', workspaceId);
    expect(await board.createWorkspace(max.db, 'Marrow', null, 'en', workspaceId)).toEqual(marrow);
    expect((await board.listWorkspaces(max.db)).map((w) => w.id)).toEqual([workspaceId]);

    const columnId = crypto.randomUUID();
    const column = await board.createColumn(max.db, marrow.id, 'Shipped', null, columnId);
    expect(column.created_by).toBe(max.id);
    expect(await board.createColumn(max.db, marrow.id, 'Shipped', null, columnId)).toEqual(column);
    expect(await logged(max, marrow.id, 'column.created')).toBe(1);

    // A label's or milestone's name is unique: a retry is not told the name is taken.
    const labelId = crypto.randomUUID();
    const label = await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red', id: labelId });
    expect(await board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red', id: labelId })).toEqual(label);
    const milestoneId = crypto.randomUUID();
    const milestone = await board.createMilestone(max.db, marrow.id, { name: 'v1', id: milestoneId });
    expect(await board.createMilestone(max.db, marrow.id, { name: 'v1', id: milestoneId })).toEqual(milestone);
    expect((await board.listLabels(max.db, marrow.id)).length).toBe(1);
    expect((await board.listMilestones(max.db, marrow.id)).length).toBe(1);
  });

  test('a retry at a cap returns the row it made, not "full"', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const have = (await board.listColumns(max.db, marrow.id)).length;
    for (let i = have; i < 19; i++) await board.createColumn(max.db, marrow.id, `Column ${i}`);
    const id = crypto.randomUUID();
    const twentieth = await board.createColumn(max.db, marrow.id, 'Twentieth', null, id);
    expect(await board.createColumn(max.db, marrow.id, 'Twentieth', null, id)).toEqual(twentieth);
    expect(await refusalOf(board.createColumn(max.db, marrow.id, 'One more'))).toBe('columnsFull');
  });

  test("an id taken by someone else's row is one refusal, whether or not the caller can see that row", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const anas = await board.createWorkspace(ana.db, 'Ana');
    const hidden = await board.createCard(ana.db, { workspaceId: anas.id, title: 'Hidden' });
    await join(marrow.id, ana.id);
    const seen = await board.createCard(ana.db, { workspaceId: marrow.id, title: 'Seen' });

    const tries = [
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Mine', id: hidden.id }),
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Mine', id: seen.id }),
    ];
    const codes = await Promise.all(tries.map(refusalOf));
    expect(codes).toEqual(['idTaken', 'idTaken']);
    const messages = await Promise.all(
      [hidden.id, seen.id].map((id) =>
        board.createCard(max.db, { workspaceId: marrow.id, title: 'Mine', id }).catch((e: Error) => e.message),
      ),
    );
    expect(messages[0]).toBe(messages[1]);
    // Max's own card in another workspace is not this addition either.
    const elsewhere = await board.createWorkspace(max.db, 'Elsewhere');
    const own = await board.createCard(max.db, { workspaceId: elsewhere.id, title: 'Own' });
    expect(await refusalOf(board.createCard(max.db, { workspaceId: marrow.id, title: 'Own', id: own.id }))).toBe(
      'idTaken',
    );
  });

  test("every addition refuses an id taken by another's row, or by the caller's under another parent", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Fix login' });
    const anas = await board.createWorkspace(ana.db, 'Ana');
    const hers = await board.createCard(ana.db, { workspaceId: anas.id, title: 'Hers' });
    const comment = await board.addComment(ana.db, hers.id, 'Hi');
    const item = await board.addChecklistItem(ana.db, hers.id, 'Repro');
    const [column] = await board.listColumns(ana.db, anas.id);
    const label = await board.createLabel(ana.db, anas.id, { name: 'bug', color: 'red' });
    const milestone = await board.createMilestone(ana.db, anas.id, { name: 'v1' });
    // Max's own comment on another card is not this addition either.
    const other = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Other' });
    const own = await board.addComment(max.db, other.id, 'Mine');
    const codes = await Promise.all(
      [
        board.addComment(max.db, card.id, 'Hi', comment.id),
        board.addComment(max.db, card.id, 'Mine', own.id),
        board.addChecklistItem(max.db, card.id, 'Repro', null, 'task', item.id),
        board.createColumn(max.db, marrow.id, 'Shipped', null, column!.id),
        board.createLabel(max.db, marrow.id, { name: 'bug', color: 'red', id: label.id }),
        board.createMilestone(max.db, marrow.id, { name: 'v1', id: milestone.id }),
        board.createWorkspace(max.db, 'Ana', null, 'en', anas.id),
      ].map(refusalOf),
    );
    expect(codes).toEqual(Array(7).fill('idTaken'));
  });

  test('two attempts at once with one id make one card: the one that waited on the key returns it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const id = crypto.randomUUID();
    const { sql, open } = await twoSessions(max);
    try {
      const first = await open();
      const second = await open();
      const [made] = await first`select (public.create_card(${marrow.id}::uuid, 'Fix login', id => ${id}::uuid)).id`;
      // The second waits on the first's key, then meets it as a unique violation, which it reads
      // as the caller's own card once the first commits.
      const waiting = second`select (public.create_card(${marrow.id}::uuid, 'Fix login', id => ${id}::uuid)).id`;
      expect(await stillWaiting(waiting)).toBe(true);
      await first`commit`;
      const [again] = await waiting;
      await second`commit`;
      first.release();
      second.release();
      expect(made).toEqual({ id });
      expect(again).toEqual({ id });
    } finally {
      await sql.close();
    }
    expect(await logged(max, marrow.id, 'card.created')).toBe(1);
  });

  test("on the web's retry, a dependency or link already there, whoever added it, is what was asked", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Fix login' });
    const blocker = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Auth API' });
    await board.addDependency(ana.db, marrow.id, card.id, blocker.id);
    await board.addDependency(max.db, marrow.id, card.id, blocker.id, { existingCounts: true });
    const link = { kind: 'pr' as const, owner: 'jellycat-io', repo: 'punaise', ref: '12' };
    const added = await board.addLink(ana.db, card.id, link);
    const again = await board.addLink(max.db, card.id, { ...link, owner: 'Jellycat-IO' }, { existingCounts: true });
    expect(again.id).toBe(added.id);
    // One addition logs a row on each of its two cards.
    expect(await logged(max, marrow.id, 'card.dependency_added')).toBe(2);
  });

  test('a claim held on the web by the caller is the claim asked for; one through their agent is not', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Fix login' });
    const claim = await board.claimCardOnWeb(max.db, card.id, max.id);
    expect((await board.claimCardOnWeb(max.db, card.id, max.id)).id).toBe(claim.id);
    // The shared query layer stays as it was for agents: their own claim again is a refusal.
    expect(await refusalOf(board.claimCard(max.db, card.id))).toBe('claimedOnWeb');
    await board.releaseClaim(max.db, card.id);

    const agent = await grantedClient(max, marrow.id, ['read', 'claim']);
    await board.claimCard(agent, card.id);
    expect(await refusalOf(board.claimCardOnWeb(max.db, card.id, max.id))).toBe('claimedThrough');
  });

  test("a column's author is in their export, and goes when their account does", async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const column = await board.createColumn(ana.db, marrow.id, 'Shipped');
    const exported = (await exportMyData(ana.db)) as { columns: { id: string }[] };
    expect(exported.columns.map((c) => c.id)).toEqual([column.id]);
    await deleteMyAccount(ana.db);
    const sql = new SQL(DB_URL);
    try {
      const [row] = await sql`select created_by from public.columns where id = ${column.id}`;
      expect(row).toEqual({ created_by: null });
    } finally {
      await sql.close();
    }
  });
});
