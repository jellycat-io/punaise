// The sign that an agent is at work, on the tile and in the sheet: it goes quiet as time passes, by
// the board's check each minute or when the page shows again, with nothing new from the server.
// The tile's tint, in turn, follows the agent's own writes as their rows arrive.
import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Claim } from '@/db/board.ts';
import { backend, card, column, detailOf, ME, release, releaseReads, seed, WORKSPACE_ID } from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { Board } = await import('@/features/board/board.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

const backlog = column('Backlog', 1);
let fix = card('Fix login', backlog.id, 1);
const MINUTE = 60_000;
const start = Date.now();

/** A four-hour claim, its holder last active `minutes` ago. */
const claimed = (clientName: string | null, minutes: number): Claim => ({
  id: crypto.randomUUID(),
  card_id: fix.id,
  workspace_id: WORKSPACE_ID,
  user_id: ME.id,
  client_id: clientName && crypto.randomUUID(),
  client_name: clientName,
  claimed_at: new Date(start - 180 * MINUTE).toISOString(),
  lease: '04:00:00',
  expires_at: new Date(start + (240 - minutes) * MINUTE).toISOString(),
  holder: ME,
});

/** The board, with the claim on its card, and the sheet open or not, on its own read of the claim. */
function renderBoard(claim: Claim, sheet = false, read = claim) {
  const client = testQueryClient();
  backend.claims = [claim];
  backend.details.set(fix.id, { ...detailOf(fix), claim: read });
  const board = (open: boolean) => (
    <WithQuery client={client}>
      <MeContext value={ME.id}>
        <TooltipProvider>
          <Board workspaceId={WORKSPACE_ID} cardId={open ? fix.id : null} />
        </TooltipProvider>
      </MeContext>
    </WithQuery>
  );
  const { rerender } = render(board(sheet));
  return { client, show: (open: boolean) => rerender(board(open)) };
}
/** The tile's description, which the open sheet hides from a query by role. */
const details = () => document.getElementById(`${fix.id}-details`)?.textContent;
const tile = () => screen.findByRole('button', { name: 'Fix login' });

let ticks: ReturnType<typeof spyOn<typeof globalThis, 'setInterval'>>;
beforeEach(() => {
  fix = card('Fix login', backlog.id, 1);
  seed([backlog], [fix]);
  setSystemTime(new Date(start));
  ticks = spyOn(globalThis, 'setInterval');
});
afterEach(() => {
  ticks.mockRestore();
  setSystemTime();
});

/** Runs every one-minute check the page has set. */
const minuteTick = () =>
  act(() => {
    for (const [check, delay] of ticks.mock.calls) if (delay === MINUTE) (check as () => void)();
  });

describe('agent at work', () => {
  test('goes quiet by itself at 60 minutes, with no event', async () => {
    renderBoard(claimed('Claude Code (plugin:punaise:punaise)', 30));
    expect(await tile()).toHaveAccessibleDescription(/Claude Code is working/);
    const { loads } = backend;
    setSystemTime(new Date(start + 29 * MINUTE));
    minuteTick();
    expect(await tile()).toHaveAccessibleDescription(/Claude Code is working/);
    setSystemTime(new Date(start + 30 * MINUTE));
    minuteTick();
    expect(await tile()).toHaveAccessibleDescription(/Claude Code, quiet/);
    expect(backend.loads).toBe(loads);
  });

  test("neither the minute's check nor a refetch draws the sheet's dot again, so its ring doesn't pulse again", async () => {
    const seen = claimed('Codex', 30);
    const { client } = renderBoard(seen, true);
    const shown = await screen.findByRole('dialog', { name: 'Fix login' });
    await within(shown).findByText('Codex is working');
    const ring = () => shown.querySelector('[class*="animate-ping"]');
    const first = ring();
    expect(!!first).toBe(true);
    setSystemTime(new Date(start + 10 * MINUTE));
    minuteTick();
    expect(ring() === first).toBe(true);
    // The agent wrote: another load, with the claim renewed.
    backend.claims = [{ ...seen, expires_at: new Date(start + 250 * MINUTE).toISOString() }];
    const { loads } = backend;
    await act(() => client.refetchQueries());
    expect(backend.loads).toBeGreaterThan(loads);
    expect(ring() === first).toBe(true);
  });

  test('goes quiet when the page shows again, whatever its timers did while the computer slept', async () => {
    renderBoard(claimed('Codex', 5));
    expect(await tile()).toHaveAccessibleDescription(/Codex is working/);
    setSystemTime(new Date(start + 120 * MINUTE));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await tile()).toHaveAccessibleDescription(/Codex, quiet/);
  });

  for (const later of ['board', 'card'] as const)
    test(`the tile and the sheet both show the later read, the ${later}'s`, async () => {
      const old = claimed('Codex', 90);
      const renewed = { ...old, expires_at: new Date(start + 230 * MINUTE).toISOString() };
      renderBoard(later === 'board' ? renewed : old, true, later === 'board' ? old : renewed);
      const sheet = within(await screen.findByRole('dialog', { name: 'Fix login' }));
      expect(await sheet.findByText('Codex is working')).toBeInTheDocument();
      expect(sheet.getByText(/^Last active /)).toBeInTheDocument();
      expect(details()).toContain('Codex is working');
      setSystemTime(new Date(start + 60 * MINUTE));
      minuteTick();
      await waitFor(() => expect(sheet.queryByText('Codex, quiet') !== null).toBe(true));
      expect(sheet.getByText(/^No activity since /)).toBeInTheDocument();
      expect(details()).toContain('Codex, quiet');
    });

  test("the tile keeps the card's later read once the sheet closes, and the leaving sheet its lines", async () => {
    const old = claimed('Codex', 90);
    const renewed = { ...old, expires_at: new Date(start + 230 * MINUTE).toISOString() };
    const { show } = renderBoard(old, true, renewed);
    const sheet = within(await screen.findByRole('dialog', { name: 'Fix login' }));
    expect(await sheet.findByText('Codex is working')).toBeInTheDocument();
    show(false);
    // The sheet, if it still slides out, says what it said.
    const leaving = document.querySelector('[role="dialog"]');
    if (leaving) expect(leaving.textContent).toContain('Codex is working');
    await waitFor(() => expect(document.querySelector('[role="dialog"]') === null).toBe(true));
    expect(await tile()).toHaveAccessibleDescription(/Codex is working/);
  });

  test('a load that brings the same claims back sets the timer for what comes next', async () => {
    // Recorded by hand: Testing Library takes a spied setTimeout for fake timers.
    const real = globalThis.setTimeout;
    const timers: { run: () => void; wait: number | undefined }[] = [];
    globalThis.setTimeout = Object.assign((run: () => void, wait?: number) => {
      timers.push({ run, wait });
      return real(run, wait);
    }, real) as typeof setTimeout;
    try {
      // Quiet in five seconds, over three hours later.
      renderBoard(claimed('Codex', 60 - 5 / 60));
      expect(await tile()).toHaveAccessibleDescription(/Codex is working/);
      const quiet = timers.find(({ wait }) => wait === 6000);
      expect(quiet === undefined).toBe(false);
      setSystemTime(new Date(start + 6000));
      act(() => quiet?.run());
      await waitFor(() => expect(timers.some(({ wait }) => wait === 180 * MINUTE)).toBe(true));
    } finally {
      globalThis.setTimeout = real;
    }
  });

  test('a claim made on the web shows no such sign', async () => {
    renderBoard(claimed(null, 5), true);
    const sheet = within(await screen.findByRole('dialog', { name: 'Fix login' }));
    expect(await sheet.findByText(/^Claimed by you since/)).toBeInTheDocument();
    expect(sheet.queryByText(/working|quiet|active|activity since/) === null).toBe(true);
  });
});

/** The tile itself, whose edge and tint are decoration: its words say the same. */
const face = async () => (await tile()).closest('li')!;
const EDGE = /inset-shadow-/;
const tint = () => document.querySelector('.agent-tint');
/** An activity row on the card, by the claim's agent unless `by` says otherwise, as Realtime sends it. */
const row = (claim: Claim, by: object = {}) => ({
  workspace_id: WORKSPACE_ID,
  card_id: claim.card_id,
  actor_id: claim.user_id,
  client_id: claim.client_id,
  ...by,
});
const channel = () => [...channels.values()].find((c) => c.name.startsWith(`activity:${WORKSPACE_ID}`));
/** Delivers the rows, then waits for the board to have read again and drawn. */
async function arrive(...rows: object[]) {
  const { loads } = backend;
  act(() => rows.forEach((r) => channel()?.insert('activity', r as Record<string, unknown>)));
  await waitFor(() => expect(backend.loads).toBeGreaterThan(loads));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

describe("a working agent's tile", () => {
  test('has the edge while the agent works, with its dot at rest, and loses it when it goes quiet', async () => {
    renderBoard(claimed('Codex', 30));
    expect((await face()).className).toMatch(EDGE);
    expect((await face()).querySelector('[class*="animate-ping"]') === null).toBe(true);
    setSystemTime(new Date(start + 30 * MINUTE));
    minuteTick();
    expect((await face()).className).not.toMatch(EDGE);
  });

  test("has none for a person's claim, nor with no claim at all", async () => {
    renderBoard(claimed(null, 5));
    expect((await face()).className).not.toMatch(EDGE);
    backend.claims = [];
    await arrive({ workspace_id: WORKSPACE_ID });
    expect((await face()).className).not.toMatch(EDGE);
  });

  test('keeps the edge on the tile being dragged', async () => {
    renderBoard(claimed('Codex', 5));
    const data = { setData: () => undefined, setDragImage: () => undefined, effectAllowed: '' };
    fireEvent.dragStart(await face(), { dataTransfer: data });
    await waitFor(() => expect(document.querySelectorAll('[class*="rotate-1"]')).toHaveLength(1));
    expect(document.querySelector('[class*="rotate-1"]')?.className).toMatch(EDGE);
  });

  test('tints when the agent claims the card, once the board shows the claim, then clears', async () => {
    const claim = claimed('Codex', 0);
    renderBoard(claim);
    backend.claims = [];
    await arrive({ workspace_id: WORKSPACE_ID });
    expect((await face()).className).not.toMatch(EDGE);
    backend.claims = [claim];
    backend.holdReads = true;
    await arrive(row(claim));
    expect(tint() === null).toBe(true);
    act(() => releaseReads());
    await waitFor(() => expect(tint() === null).toBe(false));
    expect((await face()).className).toMatch(EDGE);
    await waitFor(() => expect(tint() === null).toBe(true), { timeout: 4000 });
  });

  test("a move started while the row's refetch runs delays the tint, and does not lose it", async () => {
    const claim = claimed('Codex', 0);
    const other = card('Write docs', backlog.id, 2);
    backend.cards.push(other);
    renderBoard(claim);
    backend.claims = [];
    await arrive({ workspace_id: WORKSPACE_ID });
    expect((await face()).className).not.toMatch(EDGE);
    backend.claims = [claim];
    backend.holdReads = true;
    await arrive(row(claim));
    backend.holdWrites = true;
    const moved = screen.getByRole('button', { name: 'Write docs' });
    fireEvent.keyDown(moved, { key: 'ArrowUp', altKey: true });
    await waitFor(() => expect(backend.writes.map((w) => w.fn)).toEqual(['moveCardBetween']));
    await act(async () => releaseReads());
    expect(tint() === null).toBe(true);
    await act(() => release());
    await waitFor(() => expect(tint() === null).toBe(false));
    expect((await face()).className).toMatch(EDGE);
  });

  test('does not tint as the board loads, nor when a lost connection is back', async () => {
    renderBoard(claimed('Codex', 5));
    await tile();
    expect(tint() === null).toBe(true);
    const { loads } = backend;
    act(() => channel()?.report('CHANNEL_ERROR'));
    act(() => channel()?.report('SUBSCRIBED'));
    await waitFor(() => expect(backend.loads).toBeGreaterThan(loads));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(tint() === null).toBe(true);
  });

  test("does not tint for the person's own edit, nor for another client's", async () => {
    const claim = claimed('Codex', 5);
    renderBoard(claim);
    await tile();
    await arrive(row(claim, { client_id: null }), row(claim, { client_id: crypto.randomUUID() }));
    expect(tint() === null).toBe(true);
    // The same rows' agent does tint it.
    await arrive(row(claim));
    expect(tint() === null).toBe(false);
  });

  test('tints once for a burst, and again only after thirty seconds', async () => {
    const claim = claimed('Codex', 5);
    renderBoard(claim);
    await tile();
    await arrive(...Array.from({ length: 9 }, () => row(claim)));
    expect(document.querySelectorAll('.agent-tint')).toHaveLength(1);
    await waitFor(() => expect(tint() === null).toBe(true), { timeout: 4000 });
    setSystemTime(new Date(start + 29_000));
    await arrive(row(claim));
    expect(tint() === null).toBe(true);
    setSystemTime(new Date(start + 31_000));
    await arrive(row(claim));
    expect(tint() === null).toBe(false);
  });
});
