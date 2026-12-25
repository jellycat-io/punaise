// The board by keyboard: Alt+Arrow moves a focused tile a step, says where it went and keeps the
// focus on it; a move the database refuses rolls back and says why.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, card, column, seed, WORKSPACE_ID } from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { Board } = await import('@/features/board/board.tsx');
const { Toaster } = await import('@/components/ui/sonner');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { WorkspacesContext } = await import('@/app/workspaces.ts');
const { refused } = await import('@/db/refusal.ts');
const { realtimeTrouble } = await import('@/query/realtime.ts');

const backlog = column('Backlog', 1);
const doing = column('Doing', 2);

function renderBoard() {
  render(
    <WithQuery>
      <WorkspacesContext value={{ workspaces: backend.workspaces, error: null, reload: async () => {} }}>
        <TooltipProvider>
          <Board workspaceId={WORKSPACE_ID} cardId={null} />
        </TooltipProvider>
        <Toaster />
      </WorkspacesContext>
    </WithQuery>,
  );
}

/** The titles of a column's tiles, top to bottom. */
const titlesIn = (name: string) =>
  within(screen.getByRole('region', { name: new RegExp(`^${name}`) }))
    .queryAllByRole('listitem')
    .map((li) => li.textContent);

const tile = (title: string) => screen.getByRole('button', { name: title });

beforeEach(() => {
  seed([backlog, doing], [card('Fix login', backlog.id, 1), card('Write docs', backlog.id, 2)]);
});

describe('board keyboard moves', () => {
  test('Alt+ArrowUp moves a tile up its column, says its new place and keeps the focus', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    tile('Write docs').focus();
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(titlesIn('Backlog')).toEqual(['Write docs', 'Fix login']);
    expect(await screen.findByText('“Write docs” moved to 1 of 2 in Backlog.')).toBeInTheDocument();
    await waitFor(() => expect(tile('Write docs')).toHaveFocus());
    expect(backend.writes.map((w) => w.fn)).toEqual(['moveCardBetween']);
  });

  test('Alt+ArrowRight moves a tile to the end of the next column, focus following it', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    expect(titlesIn('Backlog')).toEqual(['Write docs']);
    expect(await screen.findByText('“Fix login” moved to Doing, 1 of 1.')).toBeInTheDocument();
    await waitFor(() => expect(tile('Fix login')).toHaveFocus());
  });

  test('at the edge, nothing moves and the reason is said', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(titlesIn('Backlog')).toEqual(['Fix login', 'Write docs']);
    expect(backend.writes).toEqual([]);
    expect(await screen.findByText(/already first in Backlog/)).toBeInTheDocument();
    expect(await screen.findByText(/already in the first column/)).toBeInTheDocument();
  });

  test('a move the database refuses rolls back and shows the refusal', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.refuseNext = refused('move card', 'notGranted');
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(await screen.findByText(/not granted/i, { selector: '[role=alert]' })).toBeInTheDocument();
    await waitFor(() => expect(titlesIn('Backlog')).toEqual(['Fix login', 'Write docs']));
    expect(titlesIn('Doing')).toEqual([]);
  });
});

const boardChannel = () => [...channels.values()].find((c) => c.name.startsWith(`activity:${WORKSPACE_ID}`));

describe('board realtime', () => {
  test('an activity row refetches the board', async () => {
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.cards.push(card('Ship it', doing.id, 1));
    act(() => boardChannel()?.insert('activity', { workspace_id: WORKSPACE_ID }));
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
  });

  test('a channel that fails is in trouble until it is back, then the board resyncs', async () => {
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    act(() => boardChannel()?.report('CHANNEL_ERROR'));
    expect(realtimeTrouble.get().size).toBe(1);
    // Written while the channel was down: no row arrives for it.
    backend.cards.push(card('Ship it', doing.id, 1));
    act(() => boardChannel()?.report('SUBSCRIBED'));
    expect(realtimeTrouble.get().size).toBe(0);
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
  });

  test('a channel the server closed is replaced, and the board resyncs once the new one is in', async () => {
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    const first = boardChannel();
    act(() => first?.report('CLOSED'));
    expect(realtimeTrouble.get().size).toBe(1);
    backend.cards.push(card('Ship it', doing.id, 1));
    // Reopened after Supabase's first reconnect step, a second.
    await waitFor(() => expect(boardChannel()).not.toBe(first), { timeout: 3000 });
    act(() => boardChannel()?.report('SUBSCRIBED'));
    expect(realtimeTrouble.get().size).toBe(0);
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Ship it']));
  });

  test('a board that goes leaves no channel in trouble, even when its channel was', async () => {
    const { unmount } = render(
      <WithQuery>
        <WorkspacesContext value={{ workspaces: backend.workspaces, error: null, reload: async () => {} }}>
          <TooltipProvider>
            <Board workspaceId={WORKSPACE_ID} cardId={null} />
          </TooltipProvider>
        </WorkspacesContext>
      </WithQuery>,
    );
    await screen.findByRole('heading', { name: 'Marrow' });
    act(() => boardChannel()?.report('CHANNEL_ERROR'));
    unmount();
    // The CLOSED the removal reports comes after the board has gone.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(realtimeTrouble.get().size).toBe(0);
  });
});
