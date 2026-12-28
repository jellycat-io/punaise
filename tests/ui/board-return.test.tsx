// A board left and come back to: it shows at once as it was, and is read again, since nothing
// listened to it meanwhile. A move still being saved holds that read back, the open card and the
// focus stay, and what an agent wrote meanwhile raises no tint. A board opened reads once more
// when rows start to reach the page, for what was written before they did.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { backend, card, column, detailOf, ME, release, releaseReads, seed, WORKSPACE_ID } from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { Board } = await import('@/features/board/board.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

const OTHER_ID = '00000000-0000-4000-8000-0000000000b2';
const backlog = column('Backlog', 1);
const doing = column('Doing', 2);
const otherColumn = column('Ideas', 3, { workspace_id: OTHER_ID });

/** The app on a page: a workspace's board, or one with no board (null). */
function open(first: string | null, cardId: string | null = null) {
  const client = testQueryClient();
  const at = (workspaceId: string | null, openCard: string | null) => (
    <StrictMode>
      <WithQuery client={client}>
        <MeContext value={ME.id}>
          <TooltipProvider>
            {workspaceId ? <Board workspaceId={workspaceId} cardId={openCard} /> : <h1>Settings</h1>}
          </TooltipProvider>
        </MeContext>
      </WithQuery>
    </StrictMode>
  );
  const { rerender } = render(at(first, cardId));
  return {
    client,
    go: (workspaceId: string | null, openCard: string | null = null) => rerender(at(workspaceId, openCard)),
  };
}

const channel = (workspaceId = WORKSPACE_ID) =>
  [...channels.values()].findLast((c) => c.name.startsWith(`activity:${workspaceId}`));

/** Rows reach the page, and what that reads has answered. */
async function join(client: ReturnType<typeof testQueryClient>, workspaceId = WORKSPACE_ID) {
  act(() => channel(workspaceId)?.join());
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  await waitFor(() => expect(client.isFetching()).toBe(0));
}

const board = (name: string) => screen.findByRole('heading', { name, level: 1 });
const titlesIn = (name: string) =>
  within(screen.getByRole('region', { name: new RegExp(`^${name}`) }))
    .queryAllByRole('listitem')
    .map((li) => li.textContent);

beforeEach(() => {
  channels.clear();
  const idea = { ...card('Idea', otherColumn.id, 1), workspace_id: OTHER_ID };
  seed([backlog, doing, otherColumn], [card('Fix login', backlog.id, 1), card('Write docs', backlog.id, 2), idea]);
  backend.workspaces.push({ ...backend.workspaces[0]!, id: OTHER_ID, name: 'Second' });
});

describe('a board come back to', () => {
  // The channel never joins on the way back: the read owes nothing to it.
  for (const [through, elsewhere] of [
    ["another workspace's board", OTHER_ID],
    ['a page with no board', null],
  ] as const)
    test(`shows what changed while the person was on ${through}`, async () => {
      const { client, go } = open(WORKSPACE_ID);
      await board('Marrow');
      await join(client);
      go(elsewhere);
      await (elsewhere ? board('Second') : screen.findByRole('heading', { name: 'Settings' }));
      backend.cards.push(card('Ship it', doing.id, 1));
      backend.holdReads = true;
      go(WORKSPACE_ID);
      // As it was, at once; as it is, once read.
      await board('Marrow');
      expect(titlesIn('Doing')).toEqual([]);
      act(() => releaseReads());
      await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
    });

  test('catches up on a loss it left before its channel was back', async () => {
    const { client, go } = open(WORKSPACE_ID);
    await board('Marrow');
    await join(client);
    act(() => channel()?.report('CHANNEL_ERROR'));
    backend.cards.push(card('Ship it', doing.id, 1));
    go(OTHER_ID);
    await board('Second');
    await join(client, OTHER_ID);
    go(WORKSPACE_ID);
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
  });

  test('left while a read of it was answering, is read again once rows reach the page', async () => {
    const { client, go } = open(WORKSPACE_ID);
    await board('Marrow');
    await join(client);
    // Answered as the board was before the change, after the person has left.
    const { loads } = backend;
    backend.holdReads = true;
    act(() => channel()?.insert('activity', { workspace_id: WORKSPACE_ID }));
    await waitFor(() => expect(backend.loads).toBe(loads + 1));
    go(OTHER_ID);
    act(() => releaseReads());
    await board('Second');
    await waitFor(() => expect(client.isFetching()).toBe(0));
    backend.cards.push(card('Ship it', doing.id, 1));
    go(WORKSPACE_ID);
    await join(client);
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
  });

  test('a card of it read before is read again when opened', async () => {
    const fix = backend.cards[0]!;
    backend.details.set(fix.id, detailOf(fix));
    const { client, go } = open(WORKSPACE_ID, fix.id);
    await screen.findByRole('dialog', { name: 'Fix login' });
    await join(client);
    go(OTHER_ID);
    await board('Second');
    fix.title = 'Fix the login';
    backend.details.set(fix.id, detailOf(fix));
    go(WORKSPACE_ID, fix.id);
    expect(await screen.findByRole('dialog', { name: 'Fix the login' })).toBeInTheDocument();
  });

  test('waits for a move still being saved, and never draws its tile back', async () => {
    const { client, go } = open(WORKSPACE_ID);
    await board('Marrow');
    await join(client);
    backend.holdWrites = true;
    fireEvent.keyDown(screen.getByRole('button', { name: 'Fix login' }), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Fix login']));
    await waitFor(() => expect(backend.writes).toHaveLength(1));
    go(OTHER_ID);
    await board('Second');
    const { loads } = backend;
    go(WORKSPACE_ID);
    await board('Marrow');
    await join(client);
    expect(backend.loads).toBe(loads);
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    backend.cards.push(card('Ship it', doing.id, 1e12));
    await act(() => release());
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Fix login', 'Ship it']));
  });

  test('keeps the focus through its read, and tints nothing for what an agent wrote meanwhile', async () => {
    const { client, go } = open(WORKSPACE_ID);
    await board('Marrow');
    await join(client);
    go(OTHER_ID);
    await board('Second');
    const fix = backend.cards[0]!;
    backend.claims = [
      {
        id: crypto.randomUUID(),
        card_id: fix.id,
        workspace_id: WORKSPACE_ID,
        user_id: ME.id,
        client_id: crypto.randomUUID(),
        client_name: 'Codex',
        claimed_at: new Date().toISOString(),
        lease: '04:00:00',
        expires_at: new Date(Date.now() + 4 * 3_600_000).toISOString(),
        holder: ME,
      },
    ];
    backend.holdReads = true;
    go(WORKSPACE_ID);
    await board('Marrow');
    const tile = screen.getByRole('button', { name: 'Write docs' });
    act(() => tile.focus());
    act(() => releaseReads());
    await join(client);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fix login' })).toHaveAccessibleDescription(/Codex is working/),
    );
    expect(tile).toHaveFocus();
    expect(document.querySelector('.agent-tint')).toBeNull();
  });
});

describe('a board opened', () => {
  test('is read once, and once more when rows start to reach the page', async () => {
    const { client } = open(WORKSPACE_ID);
    await board('Marrow');
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(backend.loads).toBe(1);
    // Joined, and not yet fed: the server says so apart, seconds later on a cold start.
    act(() => channel()?.report('SUBSCRIBED'));
    backend.cards.push(card('Ship it', doing.id, 1));
    act(() => channel()?.system('ok'));
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
    expect(backend.loads).toBe(2);
  });
});
