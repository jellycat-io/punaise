// The board's own rules in the database, for a caller that skips the app and the MCP server
// (`bun run test:db`). Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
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
});
