// The landing page's demo: one card going through the handoff loop, step by step. The board in
// src/features/landing/demo-board.tsx shows a step; the caption is its text alternative. The words
// are keys under `demo` in the `landing` catalogue.

export type DemoCaption = 'ready' | 'claimed' | 'started' | 'linked' | 'passing' | 'done';

export type DemoStep = {
  /** 0 Ready, 1 In progress, 2 Done. */
  column: 0 | 1 | 2;
  claimed: boolean;
  /** How many of the three criteria are met. */
  met: 0 | 1 | 2 | 3;
  pr: 'none' | 'running' | 'passing';
  /** Its caption's key, `demo.captions.<key>`. */
  caption: DemoCaption;
};

/** The columns' keys, `demo.columns.<key>`, left to right. */
export const COLUMNS = ['ready', 'inProgress', 'done'] as const;

/** The demo card's criteria, `demo.criteria.<key>`, in order. */
export const DEMO_CRITERIA = ['limit', 'header', 'test'] as const;

export const DEMO_STEPS: readonly DemoStep[] = [
  { column: 0, claimed: false, met: 0, pr: 'none', caption: 'ready' },
  { column: 0, claimed: true, met: 0, pr: 'none', caption: 'claimed' },
  { column: 1, claimed: true, met: 1, pr: 'none', caption: 'started' },
  { column: 1, claimed: true, met: 1, pr: 'running', caption: 'linked' },
  { column: 1, claimed: true, met: 3, pr: 'passing', caption: 'passing' },
  { column: 2, claimed: true, met: 3, pr: 'passing', caption: 'done' },
];

/** How long a step shows, in ms; the last one lingers before the loop starts again. */
export const stepDuration = (index: number): number => (index === DEMO_STEPS.length - 1 ? 2600 : 1700);

/** A card on the board: the demo card, or one that stays put (`demo.still.<key>`), in Ready or Done. */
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
