// The hero's small board, playing one card through the handoff loop. The board is decoration
// (aria-hidden); the caption under it says each step. A mouse hover or the pause button stops
// it (2.2.2); reduced motion shows the last step, with every step listed.
import { Bot, Check, CircleCheck, CircleDashed, GitPullRequest, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { COLUMNS, DEMO_CARD, DEMO_CRITERIA, DEMO_STEPS, type DemoStep, stepDuration } from '@/domain/landing-demo.ts';
import { useReducedMotion } from '@/hooks/use-reduced-motion.ts';
import { cn } from '@/lib/utils.ts';

const LAST = DEMO_STEPS.length - 1;

function PrBadge({ pr }: { pr: DemoStep['pr'] }) {
  if (pr === 'none') return null;
  const passing = pr === 'passing';
  const Glyph = passing ? CircleCheck : CircleDashed;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium transition-colors',
        passing ? 'bg-label-green-tint text-label-green' : 'bg-label-yellow-tint text-label-yellow',
      )}
    >
      <GitPullRequest className="size-3" />
      #42
      <Glyph className="size-3" />
      <span>{passing ? 'Checks passing' : 'Checks running'}</span>
    </span>
  );
}

function ClaimBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-client-claude px-1.5 py-0.5 font-medium text-client-claude-foreground">
      <Bot className="size-3" />
      Claude Code
    </span>
  );
}

/** The moving card, the same in both layouts. */
function DemoCard({ step }: { step: DemoStep }) {
  return (
    <div
      className={cn(
        'rounded-lg border bg-card p-3 text-left shadow-md transition-shadow',
        step.claimed && 'ring-2 ring-primary',
      )}
    >
      <p className="text-sm leading-snug font-medium">{DEMO_CARD}</p>
      <ul className="mt-2 space-y-1">
        {DEMO_CRITERIA.map((criterion, i) => (
          <li key={criterion} className="flex items-start gap-1.5 text-xs leading-tight text-muted-foreground">
            <span
              className={cn(
                'mt-px grid size-3.5 shrink-0 place-items-center rounded-[3px] border border-input transition-colors',
                i < step.met && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {i < step.met && <Check className="size-2.5" strokeWidth={3} />}
            </span>
            <span className={cn(i < step.met && 'text-foreground')}>{criterion}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5 text-[11px]">
        {/* The claim comes before the PR, so a badge that appears never pushes one already shown. */}
        {step.claimed && <ClaimBadge />}
        <PrBadge pr={step.pr} />
      </div>
    </div>
  );
}

/** A still card's place in the three-column board: its column's left edge, inset, and its width. */
const at = (column: number) => ({
  left: `calc(${column} * (100% + 0.75rem) / 3 + 0.5rem)`,
  width: 'calc((100% - 1.5rem) / 3 - 1rem)',
});

/** The moving card's column, as a shift of a board-wide layer: a transform is not a layout shift. */
const shift = (column: number) => ({ transform: `translateX(calc(${column} * (100% + 0.75rem) / 3))` });

/** From md up: three columns, two still cards, and the moving card placed by its column. */
function Columns({ step }: { step: DemoStep }) {
  return (
    <div className="relative grid h-72 grid-cols-3 gap-3 overflow-hidden max-md:hidden">
      {COLUMNS.map((name) => (
        <div key={name} className="rounded-lg bg-column p-2">
          <p className="px-1 text-xs font-semibold text-muted-foreground">{name}</p>
        </div>
      ))}
      <p className="absolute bottom-2 rounded-lg border bg-card p-2.5 text-sm text-muted-foreground" style={at(0)}>
        Import cards from a CSV
      </p>
      <p className="absolute bottom-2 rounded-lg border bg-card p-2.5 text-sm text-muted-foreground" style={at(2)}>
        Write the privacy notice
      </p>
      <div className="absolute inset-x-0 top-8 transition-transform duration-700 ease-out" style={shift(step.column)}>
        <div className="absolute top-0" style={at(0)}>
          <DemoCard step={step} />
        </div>
      </div>
    </div>
  );
}

/** Below md: the columns as a rail of names with the card's one marked, above the card itself. */
function Rail({ step }: { step: DemoStep }) {
  return (
    <div className="h-64 md:hidden">
      <div className="relative grid grid-cols-3 rounded-full bg-column p-1 text-center text-xs font-semibold">
        <span
          className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-primary transition-transform duration-500 ease-out"
          style={{ transform: `translateX(${step.column * 100}%)` }}
        />
        {COLUMNS.map((name, i) => (
          <span
            key={name}
            className={cn(
              'relative py-1.5 transition-colors',
              i === step.column ? 'text-primary-foreground' : 'text-muted-foreground',
            )}
          >
            {name}
          </span>
        ))}
      </div>
      <div className="mt-3">
        <DemoCard step={step} />
      </div>
    </div>
  );
}

export function DemoBoard() {
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // A mouse over the board holds it; the button pauses it for everyone else.
  const [hovered, setHovered] = useState(false);
  const running = !still && !paused && !hovered;

  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setIndex((i) => (i + 1) % DEMO_STEPS.length), stepDuration(index));
    return () => clearTimeout(id);
  }, [running, index]);

  const step = DEMO_STEPS[still ? LAST : index]!;

  // A grid, so the button and the caption sit side by side while the caption stays the figure's
  // last child, which names it.
  return (
    <figure
      className="grid grid-cols-[auto_1fr] items-start gap-x-3 rounded-xl border bg-background p-3 shadow-xl"
      onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div aria-hidden="true" className="col-span-2 mb-3">
        <Columns step={step} />
        <Rail step={step} />
      </div>
      {!still && (
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Pause the demo"
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
        >
          {/* Paused, it shows Play: the glyph says what pressing it again does. */}
          {paused ? <Play /> : <Pause />}
        </Button>
      )}
      {/* Three lines reserved below md, two above: a longer caption never moves the page. */}
      <figcaption className={cn('min-h-15 text-sm text-muted-foreground md:min-h-10', still && 'col-span-2')}>
        {still ? (
          <ol className="list-decimal space-y-0.5 pl-5">
            {DEMO_STEPS.map((s) => (
              <li key={s.caption}>{s.caption}</li>
            ))}
          </ol>
        ) : (
          <>
            <span className="sr-only">
              The demo, step {index + 1} of {DEMO_STEPS.length}:{' '}
            </span>
            {step.caption}
          </>
        )}
      </figcaption>
    </figure>
  );
}
