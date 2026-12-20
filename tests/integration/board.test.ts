// The board's own rules in the database, for a caller that skips the app and the MCP server
// (`bun run test:db`). Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { githubUrl, isBranch } from '../../src/domain/github-link.ts';
import { DB_URL, cleanUp, testUser } from './oauth-fixture.ts';

describe.skipIf(process.env.PUNAISE_DB !== '1')('board rules', () => {
  afterEach(cleanUp);

  test('text a person reads cannot be blank, even written directly', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Real' });

    const comment = await max.db.rpc('add_comment', { card: card.id, body: ' \n\t' });
    expect(comment.error?.message).toContain('comments_body_not_blank');
    const title = await max.db.from('cards').update({ title: '\n ' }).eq('id', card.id);
    expect(title.error?.message).toContain('cards_title_not_blank');
    const workspace = await max.db.from('workspaces').insert({ name: '\t' });
    expect(workspace.error?.message).toContain('workspaces_name_not_blank');
    // Columns have no write policy for users, so only the owner role can try.
    const db = new SQL(DB_URL);
    try {
      await expect(db`update public.columns set name = ' ' where workspace_id = ${marrow.id}`).rejects.toThrow(
        'columns_name_not_blank',
      );
    } finally {
      await db.close();
    }
  });

  test('the app says what was blank, not which constraint refused it', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Real' });

    await expect(board.addComment(max.db, card.id, ' \n\t')).rejects.toThrow('comment: a comment needs some text');
    await expect(board.editCard(max.db, card.id, { title: ' ' })).rejects.toThrow('edit card: a card needs a title');
    await expect(board.createWorkspace(max.db, ' ')).rejects.toThrow('create workspace: a workspace needs a name');
    expect((await board.readCard(max.db, card.id)).title).toBe('Real');
  });

  test('a card link holds only GitHub parts, whoever writes it, and its URL is rebuilt from them', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Linked' });
    const link = (owner: string, repo: string, kind: 'issue' | 'pr' | 'branch' | 'commit' | 'number', ref: string) =>
      max.db.rpc('add_card_link', { card: card.id, owner, repo, kind, ref });

    expect((await link('evil.test', 'r', 'pr', '1')).error?.message).toContain('card_links_owner_valid');
    expect((await link('o', 'r/../../x', 'pr', '1')).error?.message).toContain('card_links_repo_valid');
    expect((await link('o', 'r', 'pr', '1?x=javascript:')).error?.message).toContain('card_links_ref_valid');
    expect((await link('o', 'r', 'commit', 'zzzzzzz')).error?.message).toContain('card_links_ref_valid');
    expect((await link('o', 'r', 'branch', 'a..b')).error?.message).toContain('card_links_ref_valid');
    const raw = await max.db.from('card_links').insert({
      card_id: card.id,
      workspace_id: marrow.id,
      owner: 'o',
      repo: 'r',
      kind: 'pr',
      ref: '1',
      url: 'javascript:alert(1)',
    } as never);
    expect(raw.error?.message).toContain('url');

    // The owner role skips RLS but not the checks.
    const db = new SQL(DB_URL);
    try {
      await expect(
        db`insert into public.card_links (card_id, workspace_id, owner, repo, kind, ref)
           values (${card.id}, ${marrow.id}, ${'evil.test/x'}, ${'r'}, 'issue', '1')`,
      ).rejects.toThrow('card_links_owner_valid');
    } finally {
      await db.close();
    }

    const branch = { owner: 'o', repo: 'r', kind: 'branch' as const, ref: "feat/é#x!'()%" };
    const added = await board.addLink(max.db, card.id, branch);
    expect(added.url).toBe(githubUrl(branch));
    expect(added.workspace_id).toBe(marrow.id);
    expect(added.created_by).toBe(max.id);
    await expect(board.addLink(max.db, card.id, branch)).rejects.toThrow('add link: this link is already on the card');

    // Where JavaScript and Postgres count or classify characters differently, both layers agree.
    expect(isBranch('a\u0085b')).toBe(false);
    expect((await link('o', 'r', 'branch', 'a\u0085b')).error?.message).toContain('card_links_ref_valid');
    const astral = { ...branch, ref: '😀'.repeat(255) };
    expect(isBranch(astral.ref)).toBe(true);
    expect((await board.addLink(max.db, card.id, astral)).url).toBe(githubUrl(astral));
    expect(isBranch('😀'.repeat(256))).toBe(false);
    expect((await link('o', 'r', 'branch', '😀'.repeat(256))).error?.message).toContain('card_links_ref_valid');
  });

  test('the web adds and removes links, each logged, and a workspace goes with its links', async () => {
    const max = await testUser('max');
    const marrow = await board.createWorkspace(max.db, 'Marrow');
    const card = await board.createCard(max.db, { workspaceId: marrow.id, title: 'Linked' });
    const added = await board.addLink(max.db, card.id, { owner: 'o', repo: 'r', kind: 'issue', ref: '3' });
    expect((await board.listCards(max.db, marrow.id))[0]?.links).toEqual([{ kind: 'issue', ref: '3' }]);
    await board.removeLink(max.db, added.id);

    const seen = await board.readCard(max.db, card.id);
    expect(seen.links).toEqual([]);
    expect(seen.activity.map((a) => [a.kind, a.client_id])).toEqual([
      ['card.created', null],
      ['link.added', null],
      ['link.removed', null],
    ]);

    await board.addLink(max.db, card.id, { owner: 'o', repo: 'r', kind: 'issue', ref: '4' });
    const exported = (await max.db.rpc('export_my_data')).data as { card_links: { ref: string }[] };
    expect(exported.card_links.map((l) => l.ref)).toEqual(['4']);
    expect((await max.db.from('workspaces').delete().eq('id', marrow.id)).error).toBeNull();
  });
});
