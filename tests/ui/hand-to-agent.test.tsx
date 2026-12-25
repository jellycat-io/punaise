// Handing the open card to an agent: the sheet's menu and the palette copy the same text, say so,
// and show it selected when the browser refuses the clipboard.
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, card, column, detailOf, ME, seed, WORKSPACE_ID } from './fake-backend.ts';

const { WithQuery } = await import('./query.tsx');
const { Board } = await import('@/features/board/board.tsx');
const { CommandPalette } = await import('@/features/palette/command-palette.tsx');
const { copyRefused } = await import('@/features/board/agent-copy.ts');
const { openOverlay } = await import('@/app/shortcuts.ts');
const { Toaster } = await import('@/components/ui/sonner');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

const backlog = column('Backlog', 1);
let fix = card('Fix login', backlog.id, 1);
const pickup = () => `/punaise:pickup ${location.origin}/w/${WORKSPACE_ID}/c/${fix.id}`;

const sheet = (cardId: string) => (
  <WithQuery>
    <MeContext value={ME.id}>
      <TooltipProvider>
        <Board workspaceId={WORKSPACE_ID} cardId={cardId} />
        <CommandPalette userId={ME.id} />
      </TooltipProvider>
      <Toaster />
    </MeContext>
  </WithQuery>
);
const renderSheet = () => render(sheet(fix.id));

/** The query of a link in the open menu. */
const params = async (name: string) =>
  new URL((await screen.findByRole('menuitem', { name })).getAttribute('href') ?? '').searchParams;

const refuseClipboard = () => spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));
// happy-dom has no execCommand: `allowCommand` gives one that copies, as a browser that allows it.
const commanded: string[] = [];
function allowCommand() {
  document.execCommand = () => {
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { setData: (_: string, text: string) => commanded.push(text) } });
    document.body.dispatchEvent(event);
    return true;
  };
}

beforeEach(() => {
  fix = card('Fix login', backlog.id, 1);
  seed([backlog], [fix]);
  backend.details.set(fix.id, detailOf(fix));
});
afterEach(() => {
  backend.details.clear();
  act(() => copyRefused.set(null));
  Reflect.deleteProperty(document, 'execCommand');
  commanded.length = 0;
});

describe('hand to agent', () => {
  test('copies the pickup command by keyboard, says so and gives focus back to the button', async () => {
    const user = userEvent.setup();
    renderSheet();
    const button = await screen.findByRole('button', { name: 'Hand to agent' });
    act(() => button.focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Copy command' })).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(await navigator.clipboard.readText()).toBe(pickup());
    expect((await screen.findAllByText('Command copied.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(button).toHaveFocus());
  });

  test('the links open a session with the same text; without a repository they name none', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Hand to agent' }));
    const terminal = await screen.findByRole('menuitem', { name: 'Open in the terminal' });
    const claude = new URL(terminal.getAttribute('href') ?? '');
    expect(Object.fromEntries(claude.searchParams)).toEqual({ q: pickup() });
    const app = screen.getByRole('menuitem', { name: 'Open in the app' });
    const codex = new URL(app.getAttribute('href') ?? '');
    expect([...codex.searchParams.keys()]).toEqual(['prompt']);
    expect(codex.searchParams.get('prompt')).toContain(`/c/${fix.id} with the punaise MCP server`);
  });

  test("the links name the workspace's repository", async () => {
    const user = userEvent.setup();
    for (const w of backend.workspaces) w.repository = 'sgc/stargate';
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Hand to agent' }));
    expect((await params('Open in the terminal')).get('repo')).toBe('sgc/stargate');
    expect((await params('Open in the app')).get('originUrl')).toBe('https://github.com/sgc/stargate.git');
  });

  test('a refused clipboard shows the text selected, and closing gives focus back', async () => {
    const user = userEvent.setup();
    const refusal = refuseClipboard();
    try {
      renderSheet();
      const button = await screen.findByRole('button', { name: 'Hand to agent' });
      await user.click(button);
      await user.click(await screen.findByRole('menuitem', { name: 'Copy command' }));
      const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Text for the agent' });
      expect(field).toHaveValue(pickup());
      await waitFor(() => expect(field).toHaveFocus());
      expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(pickup());
      expect(screen.queryByText('Command copied.')).toBeNull();
      // Refused again: it says so, and the text is selected for the keyboard.
      await user.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByText(/^Your browser refused again/)).toBeInTheDocument();
      expect(field).toHaveFocus();
      expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(pickup());
      // Allowed this time: said, the dialog stays and the button keeps the focus.
      allowCommand();
      await user.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByText('Command copied.')).toBeInTheDocument();
      expect(commanded).toEqual([pickup()]);
      expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus();
      await user.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Text for the agent' })).toBeNull());
      await waitFor(() => expect(button).toHaveFocus());
    } finally {
      refusal.mockRestore();
    }
  });

  test('where the old copy command works, a refused clipboard shows no dialog', async () => {
    const user = userEvent.setup();
    const refusal = refuseClipboard();
    allowCommand();
    try {
      renderSheet();
      await user.click(await screen.findByRole('button', { name: 'Hand to agent' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Copy command' }));
      expect((await screen.findAllByText('Command copied.')).length).toBeGreaterThan(0);
      expect(commanded).toEqual([pickup()]);
      expect(screen.queryByRole('textbox', { name: 'Text for the agent' })).toBeNull();
    } finally {
      refusal.mockRestore();
    }
  });

  test('a refusal that comes after its sheet closed never shows on another card', async () => {
    const user = userEvent.setup();
    const other = card('Write docs', backlog.id, 2);
    seed([backlog], [fix, other]);
    backend.details.set(fix.id, detailOf(fix));
    backend.details.set(other.id, detailOf(other));
    const { promise, reject } = Promise.withResolvers<void>();
    const refusal = spyOn(navigator.clipboard, 'writeText').mockReturnValue(promise);
    try {
      const { rerender } = render(sheet(fix.id));
      await user.click(await screen.findByRole('button', { name: 'Hand to agent' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Copy command' }));
      rerender(sheet(other.id));
      await screen.findByRole('dialog', { name: 'Write docs' });
      await act(async () => reject(new Error('refused')));
      expect(copyRefused.get()?.cardId).toBe(fix.id);
      expect(screen.queryByRole('textbox', { name: 'Text for the agent' })).toBeNull();
      // Nor on its own card, opened again later.
      rerender(sheet(fix.id));
      await screen.findByRole('dialog', { name: 'Fix login' });
      await screen.findByRole('button', { name: 'Hand to agent' });
      expect(copyRefused.get()).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Text for the agent' })).toBeNull();
    } finally {
      refusal.mockRestore();
    }
  });

  test('the palette copies it too, on the open card', async () => {
    const user = userEvent.setup();
    renderSheet();
    await screen.findByRole('button', { name: 'Hand to agent' });
    act(() => openOverlay('palette'));
    await user.type(await screen.findByRole('combobox', { name: /command/i }), 'codex');
    await user.click(await screen.findByRole('option', { name: 'Copy the Codex prompt' }));
    expect(await navigator.clipboard.readText()).toContain(`/c/${fix.id} with the punaise MCP server`);
    expect((await screen.findAllByText('Prompt copied.')).length).toBeGreaterThan(0);
  });

  test('a claimed card says who holds it', async () => {
    const user = userEvent.setup();
    backend.details.set(fix.id, {
      ...detailOf(fix),
      claim: {
        card_id: fix.id,
        id: crypto.randomUUID(),
        workspace_id: WORKSPACE_ID,
        user_id: ME.id,
        client_id: crypto.randomUUID(),
        client_name: 'Codex',
        claimed_at: new Date().toISOString(),
        lease: '04:00:00',
        expires_at: new Date(Date.now() + 4 * 3_600_000).toISOString(),
        holder: ME,
      },
    });
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Hand to agent' }));
    expect(await screen.findByRole('menu')).toHaveAccessibleDescription(/^Claimed by you via Codex/);
    expect(screen.getByRole('menuitem', { name: 'Connect your agent' })).toHaveAttribute('href', '/docs/setup');
  });

  test('an archived card has no button', async () => {
    backend.details.set(fix.id, { ...detailOf(fix), archived_at: new Date().toISOString() });
    renderSheet();
    await screen.findByRole('button', { name: /^Restore/ });
    expect(screen.queryByRole('button', { name: 'Hand to agent' })).toBeNull();
  });
});
