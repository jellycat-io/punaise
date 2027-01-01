// Additions whose answer was lost on the way: sent again they add nothing twice; edited in between,
// the first try's row stays as it is and the edit stays in its field, said so; and an attempt never
// outlives its draft, its workspace or its person.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, card, column, detailOf, ME, release, seed, WORKSPACE_ID } from './fake-backend.ts';
import { auth, emitAuth } from './fake-supabase.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { Board } = await import('@/features/board/board.tsx');
const { NewLabelForm } = await import('@/features/board/label-form.tsx');
const { NewWorkspaceForm } = await import('@/features/workspaces/new-workspace-form.tsx');
const { Toaster } = await import('@/components/ui/sonner');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');
const { CommandPalette } = await import('@/features/palette/command-palette.tsx');
const { openOverlay } = await import('@/app/shortcuts.ts');

// Said in its toast and in the polite region at once, so it is found as one or more.
const EARLIER = 'Your earlier version was added. This one is still in the field.';
const PALETTE = 'Type a command or search…';
const SIDE = '00000000-0000-4000-8000-0000000000a2';
const backlog = column('Backlog', 1);
const inbox = column('Inbox', 1, { id: '00000000-0000-4000-8000-000000000201', workspace_id: SIDE });

type User = ReturnType<typeof userEvent.setup>;

const app = (children: React.ReactNode) => (
  <WithQuery>
    <MeContext value={ME.id}>
      <TooltipProvider>
        {children}
        <Toaster />
      </TooltipProvider>
    </MeContext>
  </WithQuery>
);

const labelForm = (workspaceId: string) => app(<NewLabelForm workspaceId={workspaceId} onCreated={() => {}} />);

/**
 * The board of `workspaceId`, with the command palette beside it when `palette` is set; `show` puts
 * another workspace's board in its place, as the app does.
 */
function renderBoard(cardId: string | null = null, workspaceId = WORKSPACE_ID, palette = false) {
  const beside = palette ? <CommandPalette userId={ME.id} /> : null;
  const view = render(
    app(
      <>
        <Board workspaceId={workspaceId} cardId={cardId} />
        {beside}
      </>,
    ),
  );
  return {
    show: async (next: string, name: string) => {
      view.rerender(
        app(
          <>
            <Board workspaceId={next} cardId={null} />
            {beside}
          </>,
        ),
      );
      await screen.findByRole('heading', { name });
    },
  };
}

/** Replaces what `field` holds with `text` without emptying it first, then sends it. */
async function replaceAndSend(user: User, field: HTMLElement, text: string) {
  if ((field as HTMLInputElement).value) await user.tripleClick(field);
  await user.keyboard(`${text}{Enter}`);
}

/** Opens the palette, types `title` and chooses its Create card command. */
async function pinFromPalette(user: User, title: string) {
  act(() => openOverlay('palette'));
  await user.type(await screen.findByPlaceholderText(PALETTE), title);
  await user.click(await screen.findByRole('option', { name: `Create card “${title}”` }));
  await waitFor(() => expect(screen.queryByPlaceholderText(PALETTE)).toBeNull());
}

/** Marrow's column names, in the order they were made. */
const mine = () => backend.columns.filter((c) => c.workspace_id === WORKSPACE_ID).map((c) => c.name);

const backlogAlert = () => within(screen.getByRole('region', { name: /^Backlog/ })).findByRole('alert');

/** Opens Backlog's card form if it is closed, adds `text` to what it holds, and sends it. */
async function pinInBacklog(user: User, text: string) {
  const backlogRegion = screen.getByRole('region', { name: /^Backlog/ });
  const field = within(backlogRegion).queryByRole('textbox', { name: 'New card in Backlog' });
  if (!field) await user.click(within(backlogRegion).getByRole('button', { name: /^Add a card/ }));
  await user.type(screen.getByRole('textbox', { name: 'New card in Backlog' }), `${text}{Enter}`);
}

beforeEach(() => {
  seed([backlog, inbox], [card('Fix login', backlog.id, 1)]);
  backend.workspaces.push({
    id: SIDE,
    name: 'Side',
    created_by: ME.id,
    created_at: '2026-12-24T10:00:00.000Z',
    repository: null,
    client_id: null,
    client_name: null,
  });
});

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

  test('edited before it is sent again, the first card stays, the edit stays in the field, said so', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinInBacklog(user, 'Ship it');
    await backlogAlert();
    // Sent by the button this time: focus comes back to the field all the same.
    await user.type(screen.getByRole('textbox', { name: 'New card in Backlog' }), ' today');
    await user.click(screen.getByRole('button', { name: 'Pin card' }));
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    const field = screen.getByRole('textbox', { name: 'New card in Backlog' });
    expect(field).toHaveValue('Ship it today');
    expect(field).toHaveFocus();
    expect(location.pathname).not.toMatch(/\/c\//);
    expect(backend.writes.map((w) => w.fn)).not.toContain('updateCard');
    // Sent once more, it is a card of its own.
    await pinInBacklog(user, '');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title.startsWith('Ship it')).map((c) => c.title)).toEqual([
      'Ship it',
      'Ship it today',
    ]);
  });

  test('sent again unchanged, it is the first card, whoever renamed it meanwhile', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinInBacklog(user, 'Ship it');
    await backlogAlert();
    const made = backend.cards.find((c) => c.title === 'Ship it');
    if (!made) throw new Error('no card');
    made.title = 'Ship it (renamed)';
    await pinInBacklog(user, '');
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}/c/${made.id}`));
    expect(backend.cards.filter((c) => c.title.startsWith('Ship it'))).toHaveLength(1);
    expect(screen.queryByText(EARLIER)).toBeNull();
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
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    expect(box).toHaveFocus();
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

  test('a checklist item that comes back while focus is elsewhere leaves focus where it is', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    backend.holdWrites = true;
    backend.loseNextAnswer = true;
    await user.type(field, 'Repro{Enter}');
    const box = screen.getByRole('textbox', { name: 'New comment' });
    act(() => box.focus());
    await act(() => release());
    await waitFor(() => expect(field).toHaveValue('Repro'));
    expect(box).toHaveFocus();
  });

  test('an edited checklist item whose first try is found while the field holds other text is not said kept', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    backend.loseNextAnswer = true;
    await user.type(field, 'Repro{Enter}');
    await waitFor(() => expect(field).toHaveValue('Repro'));
    backend.holdWrites = true;
    await user.type(field, ' steps{Enter}');
    await user.type(field, 'Next');
    await act(() => release());
    await waitFor(() => expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro']));
    expect(field).toHaveValue('Next');
    // Said once the sheet has redrawn: the first try's item, added, and no claim that the edit is kept.
    expect(await screen.findByText(/^Repro added/)).toBeInTheDocument();
    expect(screen.queryByText(EARLIER)).toBeNull();
  });

  test('a column sent again is added once; edited before, the first stays and the edit stays in the field', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    await user.click(screen.getByRole('button', { name: 'Add a column' }));
    const box = screen.getByRole('textbox', { name: 'New column name' });
    backend.loseNextAnswer = true;
    await user.type(box, 'QA{Enter}');
    await waitFor(() => expect(mine()).toEqual(['Backlog', 'QA']));
    await waitFor(() => expect(box).toHaveValue('QA'));
    await user.type(box, ' review');
    await user.click(screen.getByRole('button', { name: 'Add column' }));
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    expect(box).toHaveValue('QA review');
    expect(box).toHaveFocus();
    expect(mine()).toEqual(['Backlog', 'QA']);
    await user.type(box, '{Enter}');
    await waitFor(() => expect(mine()).toEqual(['Backlog', 'QA', 'QA review']));
  });

  test('a checklist item edited before it is sent again: the first stays, the edit comes back to the field', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const user = userEvent.setup();
    renderBoard(first.id);
    const field = await screen.findByRole('textbox', { name: 'Add a checklist item' });
    backend.loseNextAnswer = true;
    await user.type(field, 'Repro{Enter}');
    await waitFor(() => expect(field).toHaveValue('Repro'));
    await user.type(field, ' steps{Enter}');
    await waitFor(() => expect(field).toHaveValue('Repro steps'));
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro']);
    await user.type(field, '{Enter}');
    await waitFor(() =>
      expect(backend.details.get(first.id)?.checklist.map((i) => i.body)).toEqual(['Repro', 'Repro steps']),
    );
  });
});

describe('an attempt stays with its workspace', () => {
  test('a column held in one workspace is not sent in the next', async () => {
    const user = userEvent.setup();
    const { show } = renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    await user.click(screen.getByRole('button', { name: 'Add a column' }));
    backend.loseNextAnswer = true;
    await user.type(screen.getByRole('textbox', { name: 'New column name' }), 'QA{Enter}');
    await waitFor(() => expect(backend.columns.map((c) => c.name)).toContain('QA'));
    await show(SIDE, 'Side');
    const opener = screen.queryByRole('button', { name: 'Add a column' });
    if (opener) await user.click(opener);
    await replaceAndSend(user, screen.getByRole('textbox', { name: 'New column name' }), 'Ops');
    await waitFor(() =>
      expect(backend.columns.filter((c) => c.workspace_id === SIDE).map((c) => c.name)).toEqual(['Inbox', 'Ops']),
    );
  });

  test('a milestone held in one workspace is not sent in the next', async () => {
    const user = userEvent.setup();
    const { show } = renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    await user.click(screen.getByRole('button', { name: 'Milestones' }));
    backend.loseNextAnswer = true;
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Beta{Enter}');
    await waitFor(() => expect(backend.milestones.map((m) => m.name)).toEqual(['Beta']));
    await user.keyboard('{Escape}');
    await show(SIDE, 'Side');
    await user.click(screen.getByRole('button', { name: 'Milestones' }));
    await replaceAndSend(user, await screen.findByRole('textbox', { name: 'Name' }), 'Launch');
    await waitFor(() =>
      expect(backend.milestones.filter((m) => m.workspace_id === SIDE).map((m) => m.name)).toEqual(['Launch']),
    );
  });

  test('a palette pin held in one workspace is not sent in the next, the title being the same', async () => {
    const user = userEvent.setup();
    const { show } = renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1));
    await show(SIDE, 'Side');
    await pinFromPalette(user, 'Ship it');
    await waitFor(() =>
      expect(backend.cards.filter((c) => c.workspace_id === SIDE).map((c) => c.title)).toEqual(['Ship it']),
    );
  });

  test('a label form given another workspace starts a new label', async () => {
    const user = userEvent.setup();
    const view = render(labelForm(WORKSPACE_ID));
    backend.loseNextAnswer = true;
    await user.type(screen.getByRole('textbox', { name: 'Label name' }), 'bug{Enter}');
    await waitFor(() => expect(backend.labels).toHaveLength(1));
    view.rerender(labelForm(SIDE));
    await replaceAndSend(user, screen.getByRole('textbox', { name: 'Label name' }), 'chore');
    await waitFor(() =>
      expect(backend.labels.filter((l) => l.workspace_id === SIDE).map((l) => l.name)).toEqual(['chore']),
    );
  });
});

describe('a palette pin whose answer was lost', () => {
  test('pinned again at the next opening, it is the first card', async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1));
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1);
  });

  test('pinned again later, after an opening that did something else, it is a card of its own', async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1));
    // An opening closed with no command ends the retry too.
    act(() => openOverlay('palette'));
    await screen.findByPlaceholderText(PALETTE);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByPlaceholderText(PALETTE)).toBeNull());
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(2));
  });
});

describe('a palette pin whose answer is slow or lost, continued', () => {
  test('another command at the next opening ends the retry: a later pin of that title is a card of its own', async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1));
    act(() => openOverlay('palette'));
    await user.type(await screen.findByPlaceholderText(PALETTE), 'Theme: Dark');
    await user.click(await screen.findByRole('option', { name: 'Theme: Dark' }));
    await waitFor(() => expect(screen.queryByPlaceholderText(PALETTE)).toBeNull());
    await pinFromPalette(user, 'Ship it');
    await waitFor(() => expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(2));
  });

  test('pinned again while the first is still out, it is the first card', async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Ship it');
    await pinFromPalette(user, 'Ship it');
    await act(() => release());
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title === 'Ship it')).toHaveLength(1);
  });
});

describe('palette pins across boards and answers', () => {
  test('a retry on a board holds only that board: an attempt left there by another title is not sent', async () => {
    const user = userEvent.setup();
    const { show } = renderBoard(null, SIDE, true);
    await screen.findByRole('heading', { name: 'Side' });
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Y');
    await waitFor(() => expect(backend.cards.some((c) => c.title === 'Y')).toBe(true));
    await show(WORKSPACE_ID, 'Marrow');
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'X');
    await waitFor(() => expect(backend.cards.some((c) => c.title === 'X')).toBe(true));
    await show(SIDE, 'Side');
    await pinFromPalette(user, 'X');
    await waitFor(() =>
      expect(backend.cards.filter((c) => c.workspace_id === SIDE).map((c) => c.title)).toEqual(['Y', 'X']),
    );
  });

  test("a slow pin's answer leaves the next pin's attempt held: retried, that one is one card", async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    await pinFromPalette(user, 'X');
    backend.loseNextAnswer = true;
    await pinFromPalette(user, 'Y');
    await act(() => release());
    await waitFor(() => expect(backend.cards.some((c) => c.title === 'Y')).toBe(true));
    await pinFromPalette(user, 'Y');
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    expect(backend.cards.filter((c) => c.title === 'Y')).toHaveLength(1);
  });

  test('two answers for one attempt say the card once', async () => {
    const user = userEvent.setup();
    renderBoard(null, WORKSPACE_ID, true);
    await screen.findByRole('heading', { name: 'Marrow' });
    backend.holdWrites = true;
    await pinFromPalette(user, 'Ship it');
    await pinFromPalette(user, 'Ship it');
    await act(() => release());
    await waitFor(() => expect(location.pathname).toMatch(/\/c\//));
    await waitFor(() => expect(backend.writes.filter((w) => w.fn === 'createCard')).toHaveLength(2));
    expect(await screen.findAllByText(/^Pinned/)).toHaveLength(1);
  });
});

describe('an attempt stays with its person', () => {
  test('a comment held at sign-out is not sent for whoever signs in next', async () => {
    const [first] = backend.cards;
    if (!first) throw new Error('no card');
    backend.details.set(first.id, detailOf(first));
    const me = auth.session;
    const user = userEvent.setup();
    renderBoard(first.id);
    const box = await screen.findByRole('textbox', { name: 'New comment' });
    backend.loseNextAnswer = true;
    await user.type(box, 'On it');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(backend.details.get(first.id)?.comments).toHaveLength(1));
    act(() => emitAuth('SIGNED_OUT', null));
    act(() => emitAuth('SIGNED_IN', me));
    if ((box as HTMLTextAreaElement).value) await user.tripleClick(box);
    await user.keyboard('Hello');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(backend.details.get(first.id)?.comments.map((c) => c.body)).toEqual(['On it', 'Hello']));
  });
});

describe('the label, milestone and workspace forms sent again', () => {
  test('a label sent again is made once; edited in between, the first stays and the form keeps the edit', async () => {
    const user = userEvent.setup();
    render(labelForm(WORKSPACE_ID));
    const name = screen.getByRole('textbox', { name: 'Label name' });
    backend.loseNextAnswer = true;
    await user.type(name, 'bug{Enter}');
    await waitFor(() => expect(backend.labels).toHaveLength(1));
    expect(name).toHaveValue('bug');
    await user.type(name, 's');
    await user.click(screen.getByRole('button', { name: 'Create label' }));
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    expect(name).toHaveValue('bugs');
    expect(name).toHaveFocus();
    expect(backend.labels.map((l) => l.name)).toEqual(['bug']);
    await user.type(name, '{Enter}');
    await waitFor(() => expect(backend.labels.map((l) => l.name)).toEqual(['bug', 'bugs']));
  });

  test('a milestone sent again is made once; edited in between, the first stays and the form keeps the edit', async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByRole('heading', { name: 'Marrow' });
    await user.click(screen.getByRole('button', { name: 'Milestones' }));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    backend.loseNextAnswer = true;
    await user.type(name, 'Beta{Enter}');
    await waitFor(() => expect(backend.milestones).toHaveLength(1));
    expect(name).toHaveValue('Beta');
    await user.type(name, ' 2{Enter}');
    await waitFor(() => expect(name).toHaveFocus());
    await waitFor(() => expect(within(document.body).getAllByText(EARLIER)).not.toHaveLength(0));
    expect(name).toHaveValue('Beta 2');
    expect(backend.milestones.map((m) => m.name)).toEqual(['Beta']);
    await user.type(name, '{Enter}');
    await waitFor(() => expect(backend.milestones.map((m) => m.name)).toEqual(['Beta', 'Beta 2']));
  });

  test('a workspace sent again is made once; edited in between, the first stays and the form keeps the edit', async () => {
    const user = userEvent.setup();
    render(app(<NewWorkspaceForm />));
    const before = backend.workspaces.length;
    const name = screen.getByRole('textbox', { name: 'Name' });
    backend.loseNextAnswer = true;
    await user.type(name, 'Lab{Enter}');
    await waitFor(() => expect(backend.workspaces).toHaveLength(before + 1));
    expect(name).toHaveValue('Lab');
    await user.type(name, ' notes');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findAllByText(EARLIER)).not.toHaveLength(0);
    expect(name).toHaveValue('Lab notes');
    expect(name).toHaveFocus();
    expect(backend.workspaces.map((w) => w.name).slice(before)).toEqual(['Lab']);
    await user.type(name, '{Enter}');
    await waitFor(() => expect(location.pathname).toMatch(/^\/w\//));
    expect(backend.workspaces.map((w) => w.name).slice(before)).toEqual(['Lab', 'Lab notes']);
  });
});
