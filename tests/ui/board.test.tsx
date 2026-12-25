// The board by keyboard: Alt+Arrow moves a focused tile a step, says where it went and keeps the
// focus on it; a move the database refuses rolls back and says why.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import {
  backend,
  card,
  column,
  detailOf,
  ME,
  release,
  releaseNext,
  releaseReads,
  seed,
  WORKSPACE_ID,
} from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { Board } = await import('@/features/board/board.tsx');
const { Toaster } = await import('@/components/ui/sonner');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');
const { refused } = await import('@/db/refusal.ts');
const { realtimeTrouble } = await import('@/query/realtime.ts');
const { useCardWrite } = await import('@/query/card.ts');
const { refreshBoard } = await import('@/query/board.ts');
const { keys } = await import('@/query/keys.ts');

const backlog = column('Backlog', 1);
const doing = column('Doing', 2);

function renderBoard(cardId: string | null = null, beside: ReactNode = null) {
  render(
    <WithQuery>
      <MeContext value={ME.id}>
        <TooltipProvider>
          <Board workspaceId={WORKSPACE_ID} cardId={cardId} />
          {beside}
        </TooltipProvider>
        <Toaster />
      </MeContext>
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

  test('of queued moves, the refused one alone rolls back and the later ones still land', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    // Taken by the next write to run: the second move's, once the first lands.
    backend.refuseNext = refused('move card', 'notGranted');
    tile('Write docs').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(titlesIn('Backlog')).toEqual(['Fix login']);
    expect(titlesIn('Doing')).toEqual(['Write docs']);
    await act(release);
    expect(await screen.findByText(/not granted/i, { selector: '[role=alert]' })).toBeInTheDocument();
    await waitFor(() => expect(backend.writes).toHaveLength(3));
    await waitFor(() => expect(titlesIn('Backlog')).toEqual(['Write docs', 'Fix login']));
    expect(titlesIn('Doing')).toEqual([]);
    expect(backend.cards.find((c) => c.title === 'Fix login')?.column_id).toBe(backlog.id);
    expect(backend.cards.find((c) => c.title === 'Write docs')?.column_id).toBe(backlog.id);
  });

  test('a refresh asked for before a move, still waiting when it starts, waits for the move', async () => {
    const user = userEvent.setup();
    const client = testQueryClient();
    render(
      <WithQuery client={client}>
        <MeContext value={ME.id}>
          <TooltipProvider>
            <Board workspaceId={WORKSPACE_ID} cardId={null} />
          </TooltipProvider>
        </MeContext>
      </WithQuery>,
    );
    await screen.findByRole('heading', { name: 'Marrow' });
    // A board read is under way, and a refresh (a realtime row, say) is asked for behind it.
    backend.holdWorkspaces = true;
    let running: Promise<void> = Promise.resolve();
    let asked: Promise<void> = Promise.resolve();
    act(() => {
      running = client.refetchQueries({ queryKey: keys.board(WORKSPACE_ID) });
      asked = refreshBoard(client, WORKSPACE_ID);
    });
    const loads = backend.loads;
    // The person moves a card meanwhile; its write is still out. The move cancels the read under
    // way, which ends the refresh's wait while the move is pending: the race this pins.
    backend.holdWrites = true;
    tile('Write docs').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(titlesIn('Doing')).toEqual(['Write docs']);
    await act(async () => {
      releaseReads();
      await running.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    // No read runs while the move is out, so the tile stays where it moved, focus and all.
    expect(backend.loads).toBe(loads);
    expect(titlesIn('Doing')).toEqual(['Write docs']);
    expect(tile('Write docs')).toHaveFocus();
    await act(release);
    await act(() => asked);
    expect(backend.loads).toBeGreaterThan(loads);
    expect(titlesIn('Doing')).toEqual(['Write docs']);
  });

  test('a refused move does not undo a later move of the same card', async () => {
    seed([backlog, doing, column('Done', 3)], [card('Fix login', backlog.id, 1), card('Write docs', backlog.id, 2)]);
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    backend.refuseNext = refused('move card', 'notGranted');
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => expect(tile('Fix login')).toHaveFocus());
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(titlesIn('Done')).toEqual(['Fix login']);
    // The first move is refused while the second still waits: the tile stays where it went.
    await act(releaseNext);
    expect(await screen.findByText(/not granted/i, { selector: '[role=alert]' })).toBeInTheDocument();
    await waitFor(() => expect(backend.writes).toHaveLength(2));
    expect(titlesIn('Done')).toEqual(['Fix login']);
    expect(tile('Fix login')).toHaveFocus();
    await act(release);
    await waitFor(() => expect(backend.cards.find((c) => c.title === 'Fix login')?.column_id).not.toBe(backlog.id));
    expect(titlesIn('Done')).toEqual(['Fix login']);
  });

  test('a move made while the last one is being confirmed holds every refetch until it lands', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    // Another tab's card, and its row, while the move waits: the refresh it asks for is owed.
    backend.cards.push(card('Review', doing.id, 1e12));
    act(() => boardChannel()?.insert('activity', { workspace_id: WORKSPACE_ID }));
    // The next move comes as the refetch confirming the first one starts.
    backend.onLoad = () => fireEvent.keyDown(tile('Fix login'), { key: 'ArrowLeft', altKey: true });
    await act(releaseNext);
    await waitFor(() => expect(backend.onLoad).toBeNull());
    const loads = backend.loads;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(backend.loads).toBe(loads);
    expect(titlesIn('Backlog')).toEqual(['Write docs', 'Fix login']);
    await act(release);
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Review']));
    expect(titlesIn('Backlog')).toEqual(['Write docs', 'Fix login']);
    expect(backend.writes.map((w) => w.args[1])).toEqual([doing.id, backlog.id]);
  });

  test('fast repeated moves land in order, and no refetch draws a tile back meanwhile', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    await waitFor(() => expect(tile('Fix login')).toHaveFocus());
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(titlesIn('Backlog')).toEqual(['Write docs', 'Fix login']);
    await waitFor(() => expect(tile('Fix login')).toHaveFocus());
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    await waitFor(() => expect(tile('Fix login')).toHaveFocus());
    // Another tab's write arrives while the moves wait: a refetch now would read the old board.
    act(() => boardChannel()?.insert('activity', { workspace_id: WORKSPACE_ID }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    expect(backend.writes.map((w) => w.args[1])).toEqual([doing.id]);
    await act(release);
    await waitFor(() => expect(backend.writes.map((w) => w.args[1])).toEqual([doing.id, backlog.id, doing.id]));
    await waitFor(() => expect(backend.cards.find((c) => c.title === 'Fix login')?.column_id).toBe(doing.id));
    expect(titlesIn('Doing')).toEqual(['Fix login']);
    expect(titlesIn('Backlog')).toEqual(['Write docs']);
    expect(tile('Fix login')).toHaveFocus();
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

  test('a row arriving while the last move is being confirmed leaves live updates working', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    // The move's own row, as it comes: while the refetch that confirms the move runs.
    backend.onLoad = () => boardChannel()?.insert('activity', { workspace_id: WORKSPACE_ID });
    tile('Fix login').focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => expect(backend.onLoad).toBeNull());
    await waitFor(() => expect(backend.cards.find((c) => c.title === 'Fix login')?.column_id).toBe(doing.id));
    // Another tab's card, past any position a move gives.
    backend.cards.push(card('Review', doing.id, 1e12));
    act(() => boardChannel()?.insert('activity', { workspace_id: WORKSPACE_ID }));
    await waitFor(() => expect(titlesIn('Doing')).toEqual(['Fix login', 'Review']));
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
        <MeContext value={ME.id}>
          <TooltipProvider>
            <Board workspaceId={WORKSPACE_ID} cardId={null} />
          </TooltipProvider>
        </MeContext>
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

describe('a workspace that went', () => {
  test('a link to it, with a card open, reads as an address that leads nowhere and names no card', async () => {
    const [first] = backend.cards;
    history.replaceState(null, '', `/w/${WORKSPACE_ID}/c/${first?.id}`);
    // The person is no longer a member: the workspace and its cards are out of reach.
    backend.workspaces = [];
    renderBoard(first?.id ?? null);
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByText('That card was deleted, or you can no longer see it.')).not.toBeInTheDocument();
    expect(location.pathname).toBe(`/w/${WORKSPACE_ID}/c/${first?.id}`);
  });

  test('once its board was shown, the page leaves for `/` and says the workspace went, not the card', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    history.replaceState(null, '', `/w/${WORKSPACE_ID}/c/${first.id}`);
    const client = testQueryClient();
    render(
      <WithQuery client={client}>
        <MeContext value={ME.id}>
          <TooltipProvider>
            <Board workspaceId={WORKSPACE_ID} cardId={first.id} />
          </TooltipProvider>
          <Toaster />
        </MeContext>
      </WithQuery>,
    );
    await screen.findByRole('region', { name: /^Backlog/ });
    await screen.findByRole('dialog', { name: first.title });
    // The workspace goes, and its card with it; the card's read answers before the board's.
    backend.workspaces = [];
    backend.details.delete(first.id);
    backend.holdWorkspaces = true;
    let refetched: Promise<void> = Promise.resolve();
    act(() => {
      refetched = client.refetchQueries();
    });
    await waitFor(() => expect(backend.cardLoads).toBeGreaterThan(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    await act(async () => {
      releaseReads();
      await refetched;
    });
    await waitFor(() => expect(location.pathname).toBe('/'));
    expect(await screen.findByText('That workspace was deleted, or you are no longer a member.')).toBeInTheDocument();
    expect(screen.queryByText('That card was deleted, or you can no longer see it.')).not.toBeInTheDocument();
  });
});

describe('a card deleted while open', () => {
  test('a card already gone, opened over a board at rest, leaves and is said at once', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    history.replaceState(null, '', `/w/${WORKSPACE_ID}/c/${first.id}`);
    // No detail: the card reads as gone, deleted or no longer the person's.
    renderBoard(first.id);
    expect(await screen.findByText('That card was deleted, or you can no longer see it.')).toBeInTheDocument();
    expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`);
  });

  test('leaves at once, and is said once the board has answered', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    history.replaceState(null, '', `/w/${WORKSPACE_ID}/c/${first.id}`);
    const client = testQueryClient();
    render(
      <WithQuery client={client}>
        <MeContext value={ME.id}>
          <TooltipProvider>
            <Board workspaceId={WORKSPACE_ID} cardId={first.id} />
          </TooltipProvider>
          <Toaster />
        </MeContext>
      </WithQuery>,
    );
    await screen.findByRole('dialog', { name: first.title });
    backend.details.delete(first.id);
    backend.holdWorkspaces = true;
    let refetched: Promise<void> = Promise.resolve();
    act(() => {
      refetched = client.refetchQueries();
    });
    // The card's read answered: its URL leaves at once, while the board's read is still out.
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText('That card was deleted, or you can no longer see it.')).not.toBeInTheDocument();
    await act(async () => {
      releaseReads();
      await refetched;
    });
    expect(await screen.findByText('That card was deleted, or you can no longer see it.')).toBeInTheDocument();
  });
});

describe('the card sheet', () => {
  test('a palette change shows its refusal in the sheet, even with a later one pending, and a success clears it', async () => {
    const fix = backend.cards.find((c) => c.title === 'Fix login');
    if (!fix) throw new Error('no card');
    backend.details.set(fix.id, detailOf(fix));
    let paletteWrite: ReturnType<typeof useCardWrite>['write'] | null = null;
    function Palette() {
      paletteWrite = useCardWrite(WORKSPACE_ID, fix!.id, { from: 'palette' }).write;
      return null;
    }
    renderBoard(fix.id, <Palette />);
    const sheet = await screen.findByRole('dialog', { name: 'Fix login' });
    const later = Promise.withResolvers<void>();
    await act(async () => {
      void paletteWrite?.(() => Promise.reject(refused('update card', 'notGranted'))).catch(() => undefined);
      void paletteWrite?.(() => later.promise);
    });
    expect(await within(sheet).findByText(/not granted/i, { selector: '[role=alert]' })).toBeInTheDocument();
    await act(async () => later.resolve());
    await waitFor(() => expect(within(sheet).queryByText(/not granted/i)).toBeNull());
  });
});

const backlogAlert = () => within(screen.getByRole('region', { name: /^Backlog/ })).findByRole('alert');

/** Opens Backlog's card form if it is closed, adds `text` to what it holds, and sends it. */
async function pinInBacklog(user: ReturnType<typeof userEvent.setup>, text: string) {
  const backlogRegion = screen.getByRole('region', { name: /^Backlog/ });
  const field = within(backlogRegion).queryByRole('textbox', { name: 'New card in Backlog' });
  if (!field) await user.click(within(backlogRegion).getByRole('button', { name: /^Add a card/ }));
  await user.type(screen.getByRole('textbox', { name: 'New card in Backlog' }), `${text}{Enter}`);
}

describe('an addition whose answer was lost', () => {
  test('sent again, makes one card, and opens it', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    const before = backend.cards.length;
    backend.loseNextAnswer = true;
    await pinInBacklog(user, 'Ship it');
    expect(await backlogAlert()).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'New card in Backlog' })).toHaveValue('Ship it');
    await pinInBacklog(user, '');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1);
    expect(backend.cards).toHaveLength(before + 1);
  });

  test('edited before it is sent again, the card the first try made takes the edit', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinInBacklog(user, 'Ship it');
    await backlogAlert();
    await pinInBacklog(user, ' today');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title.startsWith('Ship it')).map((c) => c.title)).toEqual(['Ship it today']);
  });

  test('a title someone else changed meanwhile stays theirs', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinInBacklog(user, 'Ship it');
    await backlogAlert();
    const made = backend.cards.find((c) => c.title === 'Ship it');
    if (!made) throw new Error('no card');
    made.title = 'Ship it (renamed)';
    await pinInBacklog(user, ' today');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(made.title).toBe('Ship it (renamed)');
    expect(backend.writes.map((w) => w.fn)).not.toContain('updateCard');
  });

  test('a checklist item gets its text back, with its id: sent again, it is added once', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    backend.loseNextAnswer = true;
    await user.type(field, 'Repro{Enter}');
    await waitFor(() => expect(field).toHaveValue('Repro'));
    await user.type(field, '{Enter}');
    await waitFor(() => expect(field).toHaveValue(''));
    await waitFor(() => expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro']));
    const ids = backend.writes.filter((w) => w.fn === 'addChecklistItem').map((w) => w.args[3]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  test('two checklist items in a row are two additions', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    await user.type(field, 'Repro{Enter}');
    await user.type(field, 'Fix{Enter}');
    await waitFor(() => expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro', 'Fix']));
  });

  test('a comment edited before it is sent again stays in the box, the first version being posted', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const box = await screen.findByRole('textbox', { name: 'New comment' });
    backend.loseNextAnswer = true;
    await user.type(box, 'On it');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(backend.details.get(first.id)?.comments).toHaveLength(1));
    await user.type(box, ' now');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    expect(
      await screen.findByText('Your earlier version was posted. This one is still in the box.'),
    ).toBeInTheDocument();
    expect(box).toHaveValue('On it now');
    expect(backend.details.get(first.id)?.comments.map((c) => c.body)).toEqual(['On it']);
    // Posted now, it is a comment of its own.
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() =>
      expect(backend.details.get(first.id)?.comments.map((c) => c.body)).toEqual(['On it', 'On it now']),
    );
    expect(box).toHaveValue('');
  });

  test('a pin after one that was made is a new card', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    await pinInBacklog(user, 'Ship it');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    await pinInBacklog(user, 'Ship it again');
    await waitFor(() => expect(backend.cards.some((c) => c.title === 'Ship it again')).toBe(true));
    expect(backend.cards.some((c) => c.title === 'Ship it')).toBe(true);
  });

  test('a checklist field emptied after a failed add drops its attempt: the next text is a new item', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    backend.loseNextAnswer = true;
    await user.type(field, 'Repro{Enter}');
    await waitFor(() => expect(field).toHaveValue('Repro'));
    // The person empties the field and moves on: what comes next is another item.
    await user.clear(field);
    await user.type(field, 'Fix{Enter}');
    await waitFor(() => expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro', 'Fix']));
  });

  test('a column sent again is added once, and an edit before it renames the one the first try made', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    const before = backend.columns.length;
    await user.click(screen.getByRole('button', { name: 'Add a column' }));
    const box = screen.getByRole('textbox', { name: 'New column name' });
    backend.loseNextAnswer = true;
    await user.type(box, 'QA{Enter}');
    await waitFor(() => expect(backend.columns).toHaveLength(before + 1));
    await waitFor(() => expect(box).toHaveValue('QA'));
    await user.type(box, ' review{Enter}');
    await waitFor(() => expect(backend.columns.map((c) => c.name)).toContain('QA review'));
    expect(backend.columns).toHaveLength(before + 1);
  });
});
