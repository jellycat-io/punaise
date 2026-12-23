// Card fields against local Supabase (`bun run test:db`): blocked, priority, due date and
// assignee, their stamps and activity rows, who may set them, and what an account deletion leaves.
// Skipped unless PUNAISE_DB=1.
import { afterEach, describe, expect, test } from 'bun:test';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import { cleanUp, grantedClient, join, testUser } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** The card's activity rows after its creation, oldest first. */
async function changes(user: User, cardId: string) {
  const { activity } = await board.readCard(user.db, cardId);
  return activity.filter((a) => a.kind !== 'card.created').map((a) => ({ kind: a.kind, data: a.data }));
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('card fields', () => {
  afterEach(cleanUp);

  test('each field change leaves its own row, and a block keeps the time it started', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it' });
    expect(card).toMatchObject({ priority: 'none', due_on: null, assignee_id: null, blocked_at: null });

    const blocked = await board.updateCard(max.db, card.id, {
      priority: 'high',
      dueOn: '2027-01-08',
      assigneeId: max.id,
      blocked: true,
      blockedReason: 'Waiting on the API key',
    });
    expect(blocked.blocked_at).not.toBeNull();
    expect(Math.abs(Date.parse(blocked.blocked_at!) - Date.now())).toBeLessThan(60_000);

    const reworded = await board.updateCard(max.db, card.id, { blocked: true, blockedReason: 'Waiting on legal' });
    expect(reworded.blocked_at).toBe(blocked.blocked_at);

    const unblocked = await board.updateCard(max.db, card.id, { blocked: false });
    expect(unblocked).toMatchObject({ blocked_at: null, blocked_reason: null });
    await board.updateCard(max.db, card.id, { assigneeId: null, dueOn: null });

    expect(await changes(max, card.id)).toEqual([
      { kind: 'card.blocked', data: { reason: 'Waiting on the API key' } },
      { kind: 'card.priority_changed', data: { from: 'none', to: 'high' } },
      { kind: 'card.due_changed', data: { from: null, to: '2027-01-08' } },
      { kind: 'card.assigned', data: { from: null, to: max.id } },
      { kind: 'card.block_reason_changed', data: { reason: 'Waiting on legal' } },
      { kind: 'card.unblocked', data: {} },
      { kind: 'card.due_changed', data: { from: '2027-01-08', to: null } },
      { kind: 'card.assigned', data: { from: max.id, to: null } },
    ]);
  });

  test('a block reason needs a block, some text and at most 500 characters', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it' });
    await expect(board.updateCard(max.db, card.id, { blockedReason: 'Why' })).rejects.toThrow(
      'only a blocked card has a block reason',
    );
    await expect(board.updateCard(max.db, card.id, { blocked: true, blockedReason: '  ' })).rejects.toThrow(
      'a block reason needs some text',
    );
    await expect(board.updateCard(max.db, card.id, { blocked: false, blockedReason: 'Why' })).rejects.toThrow(
      'give one or the other',
    );
    await expect(
      board.createCard(max.db, { workspaceId: marrow.id, title: 'Both', blocked: false, blockedReason: 'Why' }),
    ).rejects.toThrow('give one or the other');
    await expect(board.updateCard(max.db, card.id, { blocked: true, blockedReason: 'x'.repeat(501) })).rejects.toThrow(
      'at most 500 characters',
    );
  });

  test('the assignee is a member of the card workspace, at creation and after', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await expect(
      board.createCard(max.db, { workspaceId: marrow.id, title: 'For a stranger', assigneeId: ana.id }),
    ).rejects.toThrow('assignee must be a member');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it' });
    await expect(board.updateCard(max.db, card.id, { assigneeId: ana.id })).rejects.toThrow(
      'assignee must be a member',
    );
    await join(marrow.id, ana.id);
    expect((await board.listMembers(max.db, marrow.id)).map((m) => m.id)).toEqual([max.id, ana.id]);
    expect((await board.updateCard(max.db, card.id, { assigneeId: ana.id })).assignee_id).toBe(ana.id);
  });

  test('a card is pinned with its fields in one call, under the create grant', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const [, progress] = await board.listColumns(max.db, marrow.id);
    const creator = await grantedClient(max, marrow.id, ['read', 'create']);
    const card = await board.createCard(creator, {
      workspaceId: marrow.id,
      title: 'From an agent',
      columnId: progress!.id,
      priority: 'urgent',
      dueOn: '2027-02-01',
      assigneeId: max.id,
      blockedReason: 'Needs a decision',
    });
    expect(card).toMatchObject({
      column_id: progress!.id,
      priority: 'urgent',
      due_on: '2027-02-01',
      assignee_id: max.id,
      blocked_reason: 'Needs a decision',
    });
    expect(card.blocked_at).not.toBeNull();
    // Creation is one row: its fields are part of it.
    expect((await board.readCard(max.db, card.id)).activity.map((a) => a.kind)).toEqual(['card.created']);
    // The first column when none is named.
    const first = await board.createCard(creator, { workspaceId: marrow.id, title: 'Anywhere' });
    expect(first.column_id).toBe((await board.listColumns(max.db, marrow.id))[0]!.id);
    // Create alone changes nothing after.
    await expect(board.updateCard(creator, card.id, { priority: 'low' })).rejects.toThrow('not found, or not granted');
  });

  test('card management covers the title, description and every field over MCP', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ship it' });
    const manager = await grantedClient(max, marrow.id, ['read', 'manage_cards']);
    const edited = await board.updateCard(manager, card.id, {
      title: 'Ship it today',
      description: 'With the docs',
      priority: 'medium',
      dueOn: '2027-01-04',
      assigneeId: max.id,
      blocked: true,
    });
    expect(edited).toMatchObject({ title: 'Ship it today', priority: 'medium', assignee_id: max.id });
    const { data } = await max.db
      .from('activity')
      .select('kind, client_name')
      .eq('card_id', card.id)
      .eq('kind', 'card.priority_changed');
    expect(data).toEqual([{ kind: 'card.priority_changed', client_name: 'Claude Code' }]);
    const reader = await grantedClient(max, marrow.id, ['read']);
    await expect(board.updateCard(reader, card.id, { priority: 'low' })).rejects.toThrow('not found, or not granted');
  });

  test('deleting an account unassigns its cards quietly and scrubs its id from the log', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Ana takes it' });
    await board.updateCard(max.db, card.id, { assigneeId: ana.id });
    const assigned = await board.updateCard(max.db, card.id, { priority: 'high' });

    const exported = (await exportMyData(ana.db)) as {
      cards_assigned: unknown[];
      activity: { kind: string; data: unknown }[];
    };
    expect(exported.cards_assigned).toEqual([{ id: card.id, title: 'Ana takes it', workspace_id: marrow.id }]);
    // The assignment Max made names her, so her export carries it.
    expect(exported.activity.filter((a) => a.kind === 'card.assigned').map((a) => a.data)).toEqual([
      { from: null, to: ana.id },
    ]);

    await deleteMyAccount(ana.db);
    const after = await board.readCard(max.db, card.id);
    expect(after.assignee_id).toBeNull();
    expect(after.updated_at).toBe(assigned.updated_at);
    const rows = after.activity.filter((a) => a.kind === 'card.assigned');
    // No row for the foreign key's null, and the old row no longer names her.
    expect(rows.map((a) => a.data)).toEqual([{ from: null, to: null, to_deleted: true }]);
    expect(JSON.stringify(after.activity)).not.toContain(ana.id);
  });

  test('ownership handed to a person is in their export, and their id leaves it when they go', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const bob = await testUser('bob');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    await join(marrow.id, bob.id);
    await deleteMyAccount(max.db);

    const exported = (await exportMyData(ana.db)) as { activity: { kind: string; data: unknown }[] };
    expect(exported.activity.filter((a) => a.kind === 'owner.changed').map((a) => a.data)).toEqual([{ to: ana.id }]);

    await deleteMyAccount(ana.db);
    const { data } = await bob.db.from('activity').select('kind, data').eq('workspace_id', marrow.id).order('id');
    expect(data?.filter((a) => a.kind === 'owner.changed').map((a) => a.data)).toEqual([{ to: null }, { to: bob.id }]);
    expect(JSON.stringify(data)).not.toContain(ana.id);
  });
});
