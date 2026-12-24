// The landing page's demo: one card going through the handoff loop, step by step. The board in
// src/features/landing/demo-board.tsx shows a step; the caption is its text alternative.

export type DemoStep = {
  /** 0 Ready, 1 In progress, 2 Done. */
  column: 0 | 1 | 2;
  claimed: boolean;
  /** How many of the three criteria are met. */
  met: 0 | 1 | 2 | 3;
  pr: 'none' | 'running' | 'passing';
  caption: string;
};

export const COLUMNS = ['Ready', 'In progress', 'Done'] as const;

export const DEMO_CARD = 'Rate limit the MCP endpoint';
export const DEMO_CRITERIA = [
  '429 after 60 calls a minute',
  'A Retry-After header',
  'A test covers the limit',
] as const;

export const DEMO_STEPS: readonly DemoStep[] = [
  { column: 0, claimed: false, met: 0, pr: 'none', caption: 'Ready: Rate limit the MCP endpoint, 3 criteria.' },
  {
    column: 0,
    claimed: true,
    met: 0,
    pr: 'none',
    caption: 'Claude Code calls next_card and gets it. Claimed for 4 hours.',
  },
  {
    column: 1,
    claimed: true,
    met: 1,
    pr: 'none',
    caption: 'move_card to In progress. Criterion 1 met, with a link to the commit.',
  },
  { column: 1, claimed: true, met: 1, pr: 'running', caption: 'PR #42 linked. Checks running.' },
  { column: 1, claimed: true, met: 3, pr: 'passing', caption: 'Checks passing. Criteria 2 and 3 met.' },
  { column: 2, claimed: true, met: 3, pr: 'passing', caption: 'All 3 met, so move_card to Done goes through.' },
];

/** How long a step shows, in ms; the last one lingers before the loop starts again. */
export const stepDuration = (index: number): number => (index === DEMO_STEPS.length - 1 ? 2600 : 1700);

/** The cards that stay put: one waiting in Ready, one already Done. */
export const STILL_CARDS = { ready: 'Import cards from a CSV', done: 'Write the privacy notice' } as const;

export type BoardCard = 'demo' | 'ready' | 'done';

/**
 * What each column holds at a step, top to bottom. The demo card is the top of Ready, the one
 * next_card hands out; move_card puts a card last in its new column.
 */
export function columnCards(step: DemoStep): [BoardCard[], BoardCard[], BoardCard[]] {
  return [
    step.column === 0 ? ['demo', 'ready'] : ['ready'],
    step.column === 1 ? ['demo'] : [],
    step.column === 2 ? ['done', 'demo'] : ['done'],
  ];
}
