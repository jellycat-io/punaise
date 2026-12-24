// Editing a client's grants in place (Connections): web only, your own grants only, your own
// workspaces only, logged in the person's private audit, and in force at the client's next query. Skipped unless PUNAISE_DB=1.
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { editClientGrants, listGrants, type GrantAction } from '../../src/db/grants.ts';
import { deleteMyAccount } from '../../src/db/account.ts';
import { adminClient, authorize, cleanUp, join, registerClient, testUser, userClient } from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

/** A client authorized on the consent page with these workspaces and actions. */
async function connected(user: User, workspaces: string[], actions: GrantAction[]) {
  const clientId = await registerClient('Codex');
  const token = await authorize(clientId, user.db, async () => {
    const { error } = await user.db.rpc('set_client_grants', {
      client: clientId,
      client_name: 'Codex',
      workspaces,
      actions,
    });
    if (error) throw error;
  });
  return { clientId, db: userClient(token) };
}

const actionsBy = async (user: User, clientId: string) =>
  Object.fromEntries(
    (await listGrants(user.db))
      .filter((g) => g.client_id === clientId)
      .map((g): [string, string[]] => [g.workspace_id, [...g.actions].toSorted()]),
  );

describe.skipIf(process.env.PUNAISE_DB !== '1')('editing grants', () => {
  afterEach(cleanUp);

  test('you change your own grants per workspace, and each change goes in your private grant audit', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const side = await board.createWorkspace(max.db, 'Side');
    const third = await board.createWorkspace(max.db, 'Third');
    const { clientId } = await connected(max, [marrow.id, third.id], ['read', 'comment']);

    await editClientGrants(max.db, clientId, [
      { workspaceId: marrow.id, actions: ['read', 'comment', 'manage_board'] },
      { workspaceId: side.id, actions: ['read'] },
    ]);
    expect(await actionsBy(max, clientId)).toEqual({
      [marrow.id]: ['comment', 'manage_board', 'read'].toSorted(),
      [side.id]: ['read'],
    });

    const audit = async () =>
      (
        await max.db
          .from('grant_audit')
          .select('client_id, client_name, workspace_id, workspace_name, kind, actions, previous')
          .eq('client_id', clientId)
          .order('id')
      ).data ?? [];
    const log = await audit();
    // The consent's two rows, then the edit's three, whose order within one statement is not fixed.
    const kinds = log.map((a) => `${a.workspace_name} ${a.kind}`);
    expect(kinds.slice(0, 2).toSorted()).toEqual(['Marrow grant.given', 'Third grant.given']);
    expect(kinds.slice(2).toSorted()).toEqual(['Marrow grant.changed', 'Side grant.given', 'Third grant.removed']);
    expect(log.find((a) => a.kind === 'grant.changed')).toMatchObject({
      client_name: 'Codex',
      workspace_id: marrow.id,
      previous: ['read', 'comment'],
    });

    // Saving the same grants again changes nothing and logs nothing.
    await editClientGrants(max.db, clientId, [
      { workspaceId: marrow.id, actions: ['manage_board', 'read', 'comment'] },
      { workspaceId: side.id, actions: ['read'] },
    ]);
    expect(await audit()).toHaveLength(log.length);

    // Revoking is logged the same way, per workspace, and none of it is workspace activity.
    await max.db.from('mcp_grants').delete().eq('client_id', clientId);
    const removed = (await audit()).slice(log.length);
    expect(removed.map((a) => [a.workspace_name, a.kind]).toSorted()).toEqual([
      ['Marrow', 'grant.removed'],
      ['Side', 'grant.removed'],
    ]);
    const { count } = await max.db
      .from('activity')
      .select('id', { count: 'exact', head: true })
      .like('kind', 'grant.%')
      .in('workspace_id', [marrow.id, side.id, third.id]);
    expect(count).toBe(0);

    // The export holds it; a deleted workspace leaves its name in the audit.
    await board.deleteWorkspace(max.db, third.id);
    const after = await audit();
    expect(after.filter((a) => a.workspace_name === 'Third').map((a) => a.workspace_id)).toEqual([null, null]);
    const exported = (await max.db.rpc('export_my_data')).data as { grant_audit: { client_id: string }[] };
    expect(exported.grant_audit.filter((a) => a.client_id === clientId)).toHaveLength(after.length);
  });

  test('deleting a workspace with live grants logs nothing, and the audit goes with the account', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const doomed = await board.createWorkspace(max.db, 'Doomed');
    const { clientId } = await connected(max, [marrow.id, doomed.id], ['read']);
    const count = async () =>
      (await max.db.from('grant_audit').select('id', { count: 'exact', head: true }).eq('client_id', clientId)).count;
    expect(await count()).toBe(2);

    await board.deleteWorkspace(max.db, doomed.id);
    expect(await count()).toBe(2);
    expect(Object.keys(await actionsBy(max, clientId))).toEqual([marrow.id]);

    await deleteMyAccount(max.db);
    const admin = adminClient();
    expect((await admin.from('grant_audit').select('id').eq('user_id', max.id)).data).toEqual([]);
  });

  test('the grant audit is its person’s alone: co-members and MCP clients see none of it', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    await join(marrow.id, ana.id);
    const { db: client } = await connected(max, [marrow.id], ['read', 'comment', 'manage_cards']);

    expect((await max.db.from('grant_audit').select('id').eq('user_id', max.id)).data).toHaveLength(1);
    expect((await ana.db.from('grant_audit').select('id').eq('user_id', max.id)).data).toEqual([]);
    expect((await client.from('grant_audit').select('id')).data).toEqual([]);
    // No one writes it directly, its person included.
    const forged = await max.db.from('grant_audit').insert({
      user_id: max.id,
      client_id: crypto.randomUUID(),
      client_name: 'Forged',
      workspace_name: 'Marrow',
      kind: 'grant.given',
    });
    expect(forged.error?.message).toContain('row-level security');
  });

  test('a grant keeps its client, its name is Supabase’s, and its actions hold no null', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { clientId } = await connected(max, [marrow.id], ['read']);
    const { clientId: other } = await connected(max, [marrow.id], ['read', 'comment']);

    const swapped = await max.db.from('mcp_grants').update({ client_id: other }).eq('client_id', clientId).select();
    expect(swapped.error?.message).toContain('a grant keeps its person, client and workspace');

    await max.db.from('mcp_grants').update({ client_name: 'Claude Code' }).eq('client_id', clientId);
    const [row] = await listGrants(max.db).then((g) => g.filter((x) => x.client_id === clientId));
    expect(row?.client_name).toBe('Codex');

    const nulled = await max.db.rpc('edit_client_grants', {
      client: clientId,
      grants: [{ workspace: marrow.id, actions: [null] }],
    });
    expect(nulled.error?.message).toBe('each workspace needs at least one action');
    const direct = await max.db
      .from('mcp_grants')
      .update({ actions: [null] })
      .eq('client_id', clientId)
      .select();
    expect(direct.error?.message).toContain('an action list holds no null');
  });

  test('you cannot change another person’s grants', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const evesOwn = await board.createWorkspace(eve.db, 'Eve');
    const { clientId } = await connected(max, [marrow.id], ['read']);

    await expect(editClientGrants(eve.db, clientId, [{ workspaceId: evesOwn.id, actions: ['read'] }])).rejects.toThrow(
      'that client holds no grant of yours',
    );
    const { data: updated } = await eve.db
      .from('mcp_grants')
      .update({ actions: ['read', 'comment', 'manage_board'] })
      .eq('client_id', clientId)
      .select();
    expect(updated).toEqual([]);
    expect(await actionsBy(max, clientId)).toEqual({ [marrow.id]: ['read'] });
  });

  test('you cannot grant a workspace you do not belong to', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const evesOwn = await board.createWorkspace(eve.db, 'Eve');
    const { clientId } = await connected(max, [marrow.id], ['read']);

    await expect(
      editClientGrants(max.db, clientId, [
        { workspaceId: marrow.id, actions: ['read'] },
        { workspaceId: evesOwn.id, actions: ['read'] },
      ]),
    ).rejects.toThrow('you can grant a client only workspaces you belong to');
    // Nor by moving an existing row onto it.
    const moved = await max.db
      .from('mcp_grants')
      .update({ workspace_id: evesOwn.id })
      .eq('client_id', clientId)
      .select();
    expect(moved.error?.message).toContain('a grant keeps its person, client and workspace');
    expect(await actionsBy(max, clientId)).toEqual({ [marrow.id]: ['read'] });

    // No workspace left, or one with no action: refused, with Revoke as the way to drop all.
    await expect(editClientGrants(max.db, clientId, [])).rejects.toThrow('keep at least one workspace');
    await expect(editClientGrants(max.db, clientId, [{ workspaceId: marrow.id, actions: [] }])).rejects.toThrow(
      'each workspace needs at least one action',
    );
  });

  test('an MCP client cannot change grants, its own included', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const { clientId, db: client } = await connected(max, [marrow.id], ['read']);

    await expect(
      editClientGrants(client, clientId, [{ workspaceId: marrow.id, actions: ['read', 'manage_board'] }]),
    ).rejects.toThrow("change a client's grants from the web app");
    const { data: updated } = await client
      .from('mcp_grants')
      .update({ actions: ['read', 'manage_board'] })
      .eq('client_id', clientId)
      .select();
    expect(updated ?? []).toEqual([]);
    expect(await actionsBy(max, clientId)).toEqual({ [marrow.id]: ['read'] });
  });

  test('a removed grant cuts that action at the client’s next query', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const side = await board.createWorkspace(max.db, 'Side');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Still readable' });
    const sideCard = await board.createCard(max.db, { workspaceId: side.id, title: 'Soon gone' });
    const { clientId, db: client } = await connected(max, [marrow.id, side.id], ['read', 'comment']);

    expect((await board.addComment(client, card.id, 'Before')).body).toBe('Before');
    expect((await board.readCard(client, sideCard.id)).title).toBe('Soon gone');

    await editClientGrants(max.db, clientId, [{ workspaceId: marrow.id, actions: ['read'] }]);

    // Same token, next query: comment is gone on Marrow, Side is gone altogether, read stays.
    await expect(board.addComment(client, card.id, 'After')).rejects.toThrow(/^comment: not granted$/);
    await expect(board.readCard(client, sideCard.id)).rejects.toThrow(/^read card: not found, or not granted$/);
    expect((await board.readCard(client, card.id)).title).toBe('Still readable');
  });
});
