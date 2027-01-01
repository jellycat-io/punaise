// Renaming, deleting and naming the repository of workspaces against local Supabase (`bun run
// test:db`): only an owner may do any of it, a client only with the grant
// for it and never the delete, which leaves nothing behind.
// Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import { adminClient, cleanUp, DB_URL, grantedClient, join, testUser } from './oauth-fixture.ts';

/** Every table that holds a workspace's rows, by `workspace_id`. */
const TABLES = ['columns', 'cards', 'comments', 'card_links', 'activity', 'memberships', 'mcp_grants'] as const;

/** How many rows each table holds for a workspace, read with the admin key so RLS hides nothing. */
async function rows(workspaceId: string) {
  const admin = adminClient();
  const counts: Record<string, number> = {};
  for (const table of [...TABLES, 'workspaces'] as const) {
    const { count, error } = await admin
      .from(table)
      .select('*', { count: 'exact', head: true })
      .eq(table === 'workspaces' ? 'id' : 'workspace_id', workspaceId);
    if (error) throw error;
    counts[table] = count ?? 0;
  }
  return counts;
}

/** A workspace with a card, a comment, a link and an MCP grant, so every table has a row. */
async function filled(user: Awaited<ReturnType<typeof testUser>>, name: string) {
  const workspace = await board.createWorkspace(user.db, name);
  const card = await board.createCard(user.db, { workspaceId: workspace.id, title: 'A card' });
  await board.addComment(user.db, card.id, 'a comment');
  await board.addLink(user.db, card.id, { kind: 'pr', owner: 'o', repo: 'r', ref: '1' });
  const agent = await grantedClient(user, workspace.id);
  return { workspace, card, agent };
}

/** The workspace's repository changes, as the log holds them, oldest first. */
async function repositoryLog(db: board.Db, workspaceId: string) {
  const { data, error } = await db
    .from('activity')
    .select('actor_id, client_id, data')
    .eq('workspace_id', workspaceId)
    .eq('kind', 'workspace.repository_changed')
    .order('id');
  if (error) throw error;
  return data;
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('workspaces', () => {
  afterEach(cleanUp);

  test('a new workspace gets its default columns in the page’s language, English by default', async () => {
    const max = await testUser('max');
    const names = async (language?: 'en' | 'fr') => {
      const ws = await board.createWorkspace(max.db, `Lang ${language ?? 'none'}`, null, language);
      const columns = await board.listColumns(max.db, ws.id);
      return columns.map((c) => [c.name, c.done, c.ready]);
    };
    expect(await names('fr')).toEqual([
      ['À faire', false, false],
      ['En cours', false, false],
      ['En revue', false, false],
      ['Terminé', false, false],
    ]);
    const english = [
      ['Backlog', false, false],
      ['In progress', false, false],
      ['Review', false, false],
      ['Done', false, false],
    ];
    expect(await names('en')).toEqual(english);
    expect(await names()).toEqual(english);
  });

  test('an owner renames a workspace, and the log says from what to what', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');

    const renamed = await board.renameWorkspace(max.db, marrow.id, 'Marrow 2');
    expect(renamed).toMatchObject({ id: marrow.id, name: 'Marrow 2', created_at: marrow.created_at });
    expect((await board.listWorkspaces(max.db)).map((w) => w.name)).toEqual(['Marrow 2']);
    const { data, error } = await max.db
      .from('activity')
      .select('kind, card_id, actor_id, client_id, data')
      .eq('workspace_id', marrow.id)
      .eq('kind', 'workspace.renamed');
    if (error) throw error;
    expect(data).toEqual([
      {
        kind: 'workspace.renamed',
        card_id: null,
        actor_id: max.id,
        client_id: null,
        data: { from: 'Marrow', to: 'Marrow 2' },
      },
    ]);
  });

  test('a blank or overlong name is refused, and the name stays', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');

    await expect(board.renameWorkspace(max.db, marrow.id, ' \n\t')).rejects.toThrow('a workspace needs a name');
    await expect(board.renameWorkspace(max.db, marrow.id, '')).rejects.toThrow('1 to 80 characters');
    await expect(board.renameWorkspace(max.db, marrow.id, 'x'.repeat(81))).rejects.toThrow('1 to 80 characters');
    expect((await board.listWorkspaces(max.db)).map((w) => w.name)).toEqual(['Marrow']);
  });

  test('a rename changes the name only', async () => {
    const max = await testUser('max');
    const other = await testUser('other');
    const marrow = await board.createWorkspace(max.db, 'Marrow');

    const creator = await max.db.from('workspaces').update({ created_by: other.id }).eq('id', marrow.id);
    expect(creator.error?.message).toContain('keeps its id and its creator');
    // Null too: only the deletion of the creator's profile may clear it.
    const cleared = await max.db.from('workspaces').update({ created_by: null }).eq('id', marrow.id);
    expect(cleared.error?.message).toContain('keeps its id and its creator');
    const backdated = await max.db
      .from('workspaces')
      .update({ created_at: '2000-01-01T00:00:00Z' })
      .eq('id', marrow.id)
      .select()
      .single();
    expect(backdated.data?.created_at).toBe(marrow.created_at);
  });

  test('a member who is not an owner can neither rename nor delete', async () => {
    const owner = await testUser('owner');
    const member = await testUser('member');
    const shared = await board.createWorkspace(owner.db, 'Shared');
    await join(shared.id, member.id);

    await expect(board.renameWorkspace(member.db, shared.id, 'Mine now')).rejects.toThrow(
      'rename workspace: not found, or not granted',
    );
    await expect(board.deleteWorkspace(member.db, shared.id)).rejects.toThrow(
      'delete workspace: not found, or not granted',
    );
    expect((await board.listWorkspaces(owner.db)).map((w) => w.name)).toEqual(['Shared']);
  });

  test('without the grant to manage it, an MCP client can neither rename nor delete, even its owner’s workspace', async () => {
    const max = await testUser('max');
    const { workspace, agent } = await filled(max, 'Marrow');
    const before = await rows(workspace.id);

    await expect(board.renameWorkspace(agent, workspace.id, 'By an agent')).rejects.toThrow(
      'rename workspace: not found, or not granted',
    );
    await expect(board.deleteWorkspace(agent, workspace.id)).rejects.toThrow(
      'delete workspace: not found, or not granted',
    );
    expect(await rows(workspace.id)).toEqual(before);
    expect((await board.listWorkspaces(max.db)).map((w) => w.name)).toEqual(['Marrow']);
  });

  test('an owner deletes a workspace with everything in it, and nothing of another one', async () => {
    const max = await testUser('max');
    const ada = await testUser('ada');
    const doomed = await filled(max, 'Doomed');
    await join(doomed.workspace.id, ada.id);
    const kept = await filled(max, 'Kept');
    const adas = await filled(ada, 'Ada’s');
    const keptBefore = await rows(kept.workspace.id);
    const adasBefore = await rows(adas.workspace.id);
    expect(Object.values(await rows(doomed.workspace.id)).every((n) => n > 0)).toBe(true);

    const deleted = await board.deleteWorkspace(max.db, doomed.workspace.id);
    expect(deleted.id).toBe(doomed.workspace.id);
    expect(Object.values(await rows(doomed.workspace.id)).every((n) => n === 0)).toBe(true);
    // Nothing keyed by the card either: its comments, links and activity went with it.
    for (const table of ['comments', 'card_links', 'activity'] as const) {
      const { count } = await adminClient()
        .from(table)
        .select('*', { count: 'exact', head: true })
        .eq('card_id', doomed.card.id);
      expect(count).toBe(0);
    }
    expect(await rows(kept.workspace.id)).toEqual(keptBefore);
    expect(await rows(adas.workspace.id)).toEqual(adasBefore);
    expect((await board.listWorkspaces(max.db)).map((w) => w.name)).toEqual(['Kept']);
    expect((await board.listWorkspaces(ada.db)).map((w) => w.name)).toEqual(['Ada’s']);
    // The client whose grant went keeps the one it holds on Kept.
    expect((await board.listWorkspaces(kept.agent)).map((w) => w.name)).toEqual(['Kept']);
    expect(await board.listWorkspaces(doomed.agent)).toEqual([]);

    // The export still works and names nothing of the deleted workspace.
    const exported = JSON.stringify(await exportMyData(max.db));
    expect(exported).toContain(kept.workspace.id);
    expect(exported).not.toContain(doomed.workspace.id);
  });

  test('deleting the creator’s account clears the creator of a workspace they shared', async () => {
    const max = await testUser('max');
    const ada = await testUser('ada');
    const shared = await board.createWorkspace(max.db, 'Shared');
    await join(shared.id, ada.id);

    await deleteMyAccount(max.db);
    const { data, error } = await adminClient()
      .from('workspaces')
      .select('name, created_by')
      .eq('id', shared.id)
      .single();
    if (error) throw error;
    expect(data).toEqual({ name: 'Shared', created_by: null });
  });

  describe('the repository', () => {
    test('an owner sets it at creation from a URL, changes it and clears it, each change logged', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow', 'https://github.com/salty-max/marrow.git/');
      expect(marrow.repository).toBe('salty-max/marrow');

      const moved = await board.setWorkspaceRepository(max.db, marrow.id, 'github.com/jellycat-io/marrow');
      expect(moved.repository).toBe('jellycat-io/marrow');
      const cleared = await board.setWorkspaceRepository(max.db, marrow.id, '  ');
      expect(cleared.repository).toBeNull();
      expect(cleared.name).toBe('Marrow');

      const entry = (from: string | null, to: string | null) => ({
        actor_id: max.id,
        client_id: null,
        data: { from, to },
      });
      expect(await repositoryLog(max.db, marrow.id)).toEqual([
        entry(null, 'salty-max/marrow'),
        entry('salty-max/marrow', 'jellycat-io/marrow'),
        entry('jellycat-io/marrow', null),
      ]);
    });

    test('a workspace made without one has none and logs nothing; a rename logs no repository change', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      expect(marrow.repository).toBeNull();
      await board.renameWorkspace(max.db, marrow.id, 'Marrow 2');
      expect(await repositoryLog(max.db, marrow.id)).toEqual([]);
    });

    test('a member who is not an owner cannot set it', async () => {
      const owner = await testUser('owner');
      const member = await testUser('member');
      const shared = await board.createWorkspace(owner.db, 'Shared', 'jellycat-io/punaise');
      await join(shared.id, member.id);

      await expect(board.setWorkspaceRepository(member.db, shared.id, 'member/theirs')).rejects.toThrow(
        'set the repository: not found, or not granted',
      );
      await expect(board.setWorkspaceRepository(member.db, shared.id, null)).rejects.toThrow('not granted');
      expect((await board.listWorkspaces(owner.db))[0]?.repository).toBe('jellycat-io/punaise');
    });

    test('without the grant to manage it, an MCP client cannot set it, but reads it', async () => {
      const max = await testUser('max');
      const { workspace, agent } = await filled(max, 'Marrow');
      await board.setWorkspaceRepository(max.db, workspace.id, 'jellycat-io/punaise');

      await expect(board.setWorkspaceRepository(agent, workspace.id, 'agent/elsewhere')).rejects.toThrow(
        'set the repository: not found, or not granted',
      );
      await expect(board.setWorkspaceRepository(agent, workspace.id, null)).rejects.toThrow('not granted');
      expect((await board.listWorkspaces(agent)).map((w) => w.repository)).toEqual(['jellycat-io/punaise']);
    });

    test('the app refuses what is not a repository before the database sees it', async () => {
      const max = await testUser('max');
      await expect(board.createWorkspace(max.db, 'Marrow', 'https://gitlab.com/a/b')).rejects.toThrow(
        'create workspace: not a GitHub repository',
      );
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      await expect(board.setWorkspaceRepository(max.db, marrow.id, 'a/b/pull/1')).rejects.toThrow(
        'set the repository: not a GitHub repository',
      );
    });

    test('the database refuses a value GitHub would not accept, whoever writes it', async () => {
      const max = await testUser('max');
      const marrow = await board.createWorkspace(max.db, 'Marrow');
      const bad = [
        'no-slash',
        'a/b/c',
        '-owner/repo',
        'own--er/repo',
        `${'a'.repeat(40)}/repo`,
        'owner/..',
        'owner/has space',
        `owner/${'r'.repeat(101)}`,
        'https://github.com/a/b',
        '',
      ];
      for (const value of bad) {
        const { error } = await max.db.from('workspaces').update({ repository: value }).eq('id', marrow.id);
        expect(error?.message).toContain('workspaces_repository_valid');
      }
      // The owner role skips RLS and the app, and still meets the check.
      const db = new SQL(DB_URL);
      try {
        await expect(
          db`update public.workspaces set repository = 'javascript:alert(1)' where id = ${marrow.id}`,
        ).rejects.toThrow('workspaces_repository_valid');
      } finally {
        await db.close();
      }
      expect((await board.listWorkspaces(max.db))[0]?.repository).toBeNull();
    });
  });
});
