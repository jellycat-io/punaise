// The landing page's demo board: each step's end moves the card on and says the step, the columns
// hold their cards with no gap left behind, the pause button and a mouse hover hold the loop,
// and reduced motion shows the last step with every step listed.
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_STEPS } from '@/domain/landing-demo.ts';
import { DemoBoard } from '@/features/landing/demo-board.tsx';

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

/** The figure's decoration, aria-hidden and so read by place: the board first, then the step strip. */
const decoration = () => screen.getByRole('figure').querySelectorAll<HTMLElement>(':scope > [aria-hidden="true"]');

/**
 * The step strip's one styled segment, the one filling for the current step. CSS animations don't
 * run here, so its end is fired.
 */
const runningSegment = () => decoration()[1]?.querySelector<HTMLElement>('[style]') ?? null;
const endStep = () => fireEvent.animationEnd(runningSegment()!);

/** The moving card in `columns()`: its own marker, so an empty element never passes for it. */
const CARD = '<card>';

/** Each column's name and the cards it holds, top to bottom, as the board lays them out. */
function columns() {
  const board = decoration()[0]!.firstElementChild!;
  return [...board.children].map((col) =>
    [...col.children].map((el) => (el.textContent?.startsWith('Import the gate') ? CARD : el.textContent)),
  );
}

const caption = () => screen.getByRole('figure').querySelector('figcaption')!.textContent;

describe('landing demo board', () => {
  test('each step that ends moves the card on, says the step, and the last loops back to the first', () => {
    render(<DemoBoard />);
    expect(caption()).toBe('The demo, step 1 of 6: Ready: Import the gate address database, 3 criteria.');
    endStep();
    expect(caption()).toContain('step 2 of 6');
    expect(caption()).toContain('Claimed for 4 hours.');
    for (let i = 2; i < DEMO_STEPS.length; i++) endStep();
    expect(caption()).toContain('step 6 of 6');
    endStep();
    expect(caption()).toContain('step 1 of 6');
  });

  test('the card leaves no gap: each column holds exactly its cards at every step', () => {
    render(<DemoBoard />);
    expect(columns()).toEqual([
      ['Ready', CARD, 'Dial from the DHD when the computer is down'],
      ['In progress'],
      ['Done', 'Sound the alarm on an unscheduled off-world activation'],
    ]);
    endStep();
    endStep();
    expect(columns()).toEqual([
      ['Ready', 'Dial from the DHD when the computer is down'],
      ['In progress', CARD],
      ['Done', 'Sound the alarm on an unscheduled off-world activation'],
    ]);
    for (let i = 2; i < DEMO_STEPS.length - 1; i++) endStep();
    expect(columns()).toEqual([
      ['Ready', 'Dial from the DHD when the computer is down'],
      ['In progress'],
      ['Done', 'Sound the alarm on an unscheduled off-world activation', CARD],
    ]);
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

  test('with reduced motion, the board shows the last step and lists every step, with nothing to pause', () => {
    window.matchMedia = ((query: string) => ({
      ...realMatchMedia(query),
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as typeof window.matchMedia;
    render(<DemoBoard />);
    expect(screen.queryByRole('button', { name: 'Pause the demo' })).not.toBeInTheDocument();
    expect(runningSegment()).toBeNull();
    const steps = within(screen.getByRole('figure')).getAllByRole('listitem');
    expect(steps.map((li) => li.textContent)).toContain('PR #198 linked. Checks running.');
    expect(columns()[2]).toEqual(['Done', 'Sound the alarm on an unscheduled off-world activation', CARD]);
  });
});
