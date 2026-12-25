// The landing page's demo board: each step's end moves the card on and says the step, the columns
// hold their cards with no gap left behind, the strip names the agent and its call, the pause
// button and a mouse hover hold the loop, restart goes back to the first step, and reduced motion
// plays nothing and walks the steps by hand.
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_STEPS } from '@/domain/landing-demo.ts';
import { DemoBoard } from '@/features/landing/demo-board.tsx';

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

/** The figure's decoration, aria-hidden and so read by place: the strip and board first, then the step segments. */
const decoration = () => screen.getByRole('figure').querySelectorAll<HTMLElement>(':scope > [aria-hidden="true"]');

/**
 * The step strip's one styled segment, the one filling for the current step. CSS animations don't
 * run here, so its end is fired.
 */
const runningSegment = () => decoration()[1]?.querySelector<HTMLElement>('[style]') ?? null;
const endStep = () => fireEvent.animationEnd(runningSegment()!);

/** The moving card in `columns()`: its own marker, so an empty element never passes for it. */
const CARD = '<card>';

/** The strip above the board: the acting agent and its call. */
const activity = () => decoration()[0]!.children[0]!.textContent;

/** Each column's name and the cards it holds, top to bottom, as the board lays them out. */
function columns() {
  const board = decoration()[0]!.children[1]!;
  return [...board.children].map((col) =>
    [...col.children].map((el) => (el.textContent?.startsWith('Check GDO') ? CARD : el.textContent)),
  );
}

const caption = () => screen.getByRole('figure').querySelector('figcaption')!.textContent;

describe('landing demo board', () => {
  test('each step that ends moves the card on, says the step, and the last loops back to the first', () => {
    render(<DemoBoard />);
    expect(caption()).toBe('Step 1 of 9: Ready: Check GDO codes before the iris opens, 3 criteria.');
    expect(activity()).toBe('No agent yet');
    endStep();
    expect(caption()).toContain('Step 2 of 9');
    expect(caption()).toContain('claims the card for 4 hours.');
    expect(activity()).toBe('Claude Codenext_card');
    for (let i = 2; i < DEMO_STEPS.length; i++) endStep();
    expect(caption()).toContain('Step 9 of 9');
    expect(activity()).toBe('Codexmove_card Done');
    endStep();
    expect(caption()).toContain('Step 1 of 9');
  });

  test('the refused move says so in the strip and leaves the card in In progress', () => {
    render(<DemoBoard />);
    for (let i = 0; i < DEMO_STEPS.findIndex((s) => s.refused); i++) endStep();
    expect(activity()).toBe('Claude Codemove_card DoneRefused');
    expect(caption()).toContain('is refused: one criterion is unmet.');
    expect(columns()[1]).toEqual(['In progress', CARD]);
  });

  test('the card leaves no gap: each column holds exactly its cards at every step', () => {
    render(<DemoBoard />);
    expect(columns()).toEqual([
      ['Ready', CARD, 'Dial from the DHD when the computer is down'],
      ['In progress'],
      ['Done', 'Import the gate address database'],
    ]);
    endStep();
    endStep();
    expect(columns()).toEqual([
      ['Ready', 'Dial from the DHD when the computer is down'],
      ['In progress', CARD],
      ['Done', 'Import the gate address database'],
    ]);
    for (let i = 2; i < DEMO_STEPS.length - 1; i++) endStep();
    expect(columns()).toEqual([
      ['Ready', 'Dial from the DHD when the computer is down'],
      ['In progress'],
      ['Done', 'Import the gate address database', CARD],
    ]);
  });

  test('restart goes back to the first step and plays, even when paused', async () => {
    const user = userEvent.setup();
    render(<DemoBoard />);
    endStep();
    endStep();
    const pause = screen.getByRole('button', { name: 'Pause the demo' });
    pause.focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Restart the demo' }).focus();
    await user.keyboard('{Enter}');
    expect(caption()).toContain('Step 1 of 9');
    expect(pause).toHaveAttribute('aria-pressed', 'false');
    expect(runningSegment()!.style.animationPlayState).toBe('running');
  });

  test('the pause button holds the step and says it is pressed; pressed again, the loop goes on', async () => {
    const user = userEvent.setup();
    render(<DemoBoard />);
    const pause = screen.getByRole('button', { name: 'Pause the demo' });
    expect(pause).toHaveAttribute('aria-pressed', 'false');
    expect(runningSegment()!.style.animationPlayState).toBe('running');
    // By keyboard: a mouse click would also hover the board, which holds it by itself.
    pause.focus();
    await user.keyboard('{Enter}');
    expect(pause).toHaveAttribute('aria-pressed', 'true');
    expect(runningSegment()!.style.animationPlayState).toBe('paused');
    await user.keyboard(' ');
    expect(pause).toHaveAttribute('aria-pressed', 'false');
    expect(runningSegment()!.style.animationPlayState).toBe('running');
  });

  test('a mouse over the board holds it until it leaves; a touch does not', () => {
    render(<DemoBoard />);
    const figure = screen.getByRole('figure');
    fireEvent.pointerEnter(figure, { pointerType: 'touch' });
    expect(runningSegment()!.style.animationPlayState).toBe('running');
    fireEvent.pointerEnter(figure, { pointerType: 'mouse' });
    expect(runningSegment()!.style.animationPlayState).toBe('paused');
    fireEvent.pointerLeave(figure, { pointerType: 'mouse' });
    expect(runningSegment()!.style.animationPlayState).toBe('running');
  });

  test('with reduced motion nothing plays: Previous and Next walk the steps, announced as they change', async () => {
    window.matchMedia = ((query: string) => ({
      ...realMatchMedia(query),
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as typeof window.matchMedia;
    const user = userEvent.setup();
    render(<DemoBoard />);
    expect(screen.queryByRole('button', { name: 'Pause the demo' })).not.toBeInTheDocument();
    expect(runningSegment()).toBeNull();
    const figcaption = screen.getByRole('figure').querySelector('figcaption')!;
    expect(figcaption).toHaveAttribute('aria-live', 'polite');
    const previous = screen.getByRole('button', { name: 'Previous step' });
    const next = screen.getByRole('button', { name: 'Next step' });
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    next.focus();
    for (let i = 1; i < DEMO_STEPS.length; i++) await user.keyboard('{Enter}');
    expect(caption()).toContain('Step 9 of 9');
    expect(columns()[2]).toEqual(['Done', 'Import the gate address database', CARD]);
    // At the end Next stays focused and does nothing, so focus never drops to the page.
    expect(next).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(caption()).toContain('Step 9 of 9');
    expect(next).toHaveFocus();
    previous.focus();
    await user.keyboard('{Enter}');
    expect(caption()).toContain('Step 8 of 9');
  });

  test('turning reduced motion on keeps focus on the button in Pause’s place, now Next', async () => {
    let reduce = false;
    const listeners = new Set<() => void>();
    window.matchMedia = ((query: string) => ({
      ...realMatchMedia(query),
      get matches() {
        return query === '(prefers-reduced-motion: reduce)' && reduce;
      },
      addEventListener: (_: string, listener: () => void) => void listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => void listeners.delete(listener),
    })) as unknown as typeof window.matchMedia;
    render(<DemoBoard />);
    screen.getByRole('button', { name: 'Pause the demo' }).focus();
    reduce = true;
    act(() => listeners.forEach((listener) => listener()));
    expect(screen.getByRole('button', { name: 'Next step' })).toHaveFocus();
  });
});
