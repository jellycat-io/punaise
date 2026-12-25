// The landing page's demo: the Stargate card of the screenshots going through the whole loop, from
// Claude Code's claim to its handoff and Codex finishing it. The board in
// src/features/landing/demo-board.tsx shows a step; the caption is its text alternative. The words
// are keys under `demo` in the `landing` catalogue; the tool calls are MCP text, English everywhere.

export type DemoCaption =
  'ready' | 'claimed' | 'started' | 'linked' | 'refused' | 'handoff' | 'resumed' | 'passing' | 'done';

/** The demo card's criteria, `demo.criteria.<key>`, in the card's order. */
export const DEMO_CRITERIA = ['unknown', 'team', 'test'] as const;
export type DemoCriterion = (typeof DEMO_CRITERIA)[number];

export type DemoAgent = 'claude' | 'codex';

export type DemoStep = {
  /** 0 Ready, 1 In progress, 2 Done. */
  column: 0 | 1 | 2;
  /** The client acting at this step, if any. */
  agent: DemoAgent | null;
  /** The client holding the claim. */
  claim: DemoAgent | null;
  /** The call the agent makes, as the MCP tool and its argument. */
  call: string | null;
  /** Whether the database refused the call. */
  refused: boolean;
  /** The criteria met so far. */
  met: readonly DemoCriterion[];
  pr: 'none' | 'running' | 'passing';
  /** Whether a handoff is on the card. */
  handoff: boolean;
  /** Its caption's key, `demo.captions.<key>`. */
  caption: DemoCaption;
};

/** The columns' keys, `demo.columns.<key>`, left to right. */
export const COLUMNS = ['ready', 'inProgress', 'done'] as const;

/** A step: what changes from the one before it. */
const after = (s: Partial<DemoStep> & Pick<DemoStep, 'caption'>, before?: DemoStep): DemoStep => ({
  column: 0,
  agent: null,
  claim: null,
  call: null,
  refused: false,
  met: [],
  pr: 'none',
  handoff: false,
  ...before,
  ...s,
});

const ready = after({ caption: 'ready' });
const claimed = after({ caption: 'claimed', agent: 'claude', claim: 'claude', call: 'next_card' }, ready);
const started = after({ caption: 'started', column: 1, call: 'move_card In progress', met: ['unknown'] }, claimed);
const linked = after({ caption: 'linked', call: 'link_card #214', met: ['unknown', 'test'], pr: 'running' }, started);
const refused = after({ caption: 'refused', call: 'move_card Done', refused: true }, linked);
// The handoff releases the claim, as the handoff skill offers when the work stops there.
const handoff = after(
  { caption: 'handoff', call: 'comment_on_card handoff', refused: false, handoff: true, claim: null },
  refused,
);
const resumed = after({ caption: 'resumed', agent: 'codex', claim: 'codex', call: 'read_card' }, handoff);
const passing = after(
  { caption: 'passing', call: 'update_checklist_item', met: ['unknown', 'test', 'team'], pr: 'passing' },
  resumed,
);
const done = after({ caption: 'done', column: 2, call: 'move_card Done', claim: null }, passing);

export const DEMO_STEPS: readonly DemoStep[] = [
  ready,
  claimed,
  started,
  linked,
  refused,
  handoff,
  resumed,
  passing,
  done,
];

/** How long a step shows, in ms: the refusal and the last step linger, so each can be read. */
export const stepDuration = (index: number): number =>
  index === DEMO_STEPS.length - 1 ? 3600 : DEMO_STEPS[index]?.refused ? 3000 : 2400;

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
