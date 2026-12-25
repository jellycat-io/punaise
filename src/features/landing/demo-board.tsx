// The hero's small board, playing the Stargate card through the whole loop: Claude Code claims it,
// is refused Done and hands off, then Codex finishes it. A strip above the board names the agent
// and its call; the board and the strip are decoration (aria-hidden), the caption says each step.
// A mouse hover or the pause button stops it (2.2.2); with reduced motion nothing plays on its own
// and the steps are walked with Previous and Next.
import {
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  GitPullRequest,
  MessageSquareText,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  COLUMNS,
  DEMO_CRITERIA,
  DEMO_STEPS,
  columnCards,
  stepDuration,
  type BoardCard,
  type DemoCaption,
  type DemoStep,
} from '@/domain/landing-demo.ts';
import { useReducedMotion } from '@/hooks/use-reduced-motion.ts';
import { cn } from '@/lib/utils.ts';
import { AgentBadge } from './agent-badge.tsx';

/** A step's caption; the tool names and the board's words in it are English inside a French sentence too. */
function Caption({ step }: { step: DemoCaption }) {
  const { t } = useTranslation('landing');
  return <Trans t={t} i18nKey={`demo.captions.${step}`} components={{ en: <span lang="en" /> }} />;
}

const LAST = DEMO_STEPS.length - 1;

/** Who acts and the call they make, large enough to follow without the caption. */
function Activity({ step }: { step: DemoStep }) {
  const { t } = useTranslation('landing');
  return (
    // Two lines reserved below sm and one above, so a longer call never moves the board.
    <div className="col-span-2 flex h-[4.25rem] flex-wrap content-start items-center gap-2 sm:h-8">
      {step.agent ? (
        <AgentBadge agent={step.agent} size="md" />
      ) : (
        <span className="px-1 text-sm text-muted-foreground">{t('demo.waiting')}</span>
      )}
      {step.call && (
        <code lang="en" className="rounded-md bg-muted px-2 py-1 font-mono text-[13px] leading-5 text-foreground">
          {step.call}
        </code>
      )}
      {step.refused && (
        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-1 text-sm font-medium text-destructive">
          <Ban className="size-4" />
          {t('demo.refused')}
        </span>
      )}
    </div>
  );
}

function PrBadge({ pr }: { pr: DemoStep['pr'] }) {
  const { t } = useTranslation('landing');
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
      #214
      <Glyph className="size-3" />
      <span>{passing ? t('demo.checksPassing') : t('demo.checksRunning')}</span>
    </span>
  );
}

function HandoffBadge() {
  const { t } = useTranslation('landing');
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 font-medium text-foreground">
      <MessageSquareText className="size-3" />
      {t('demo.handoff')}
    </span>
  );
}

/** The moving card, the same in both layouts. */
function DemoCard({ step }: { step: DemoStep }) {
  const { t } = useTranslation('landing');
  return (
    <div
      className={cn(
        'rounded-lg border bg-card p-3 text-left shadow-md transition-shadow',
        step.refused ? 'ring-2 ring-destructive' : step.claim && 'ring-2 ring-primary',
      )}
    >
      <p lang="en" className="text-sm leading-snug font-medium">
        {t('demo.card')}
      </p>
      <ul className="mt-2 space-y-1">
        {DEMO_CRITERIA.map((criterion) => {
          const met = step.met.includes(criterion);
          return (
            <li key={criterion} className="flex items-start gap-1.5 text-xs leading-tight text-muted-foreground">
              <span
                className={cn(
                  'mt-px grid size-3.5 shrink-0 place-items-center rounded-[3px] border border-input transition-colors',
                  met && 'border-primary bg-primary text-primary-foreground',
                )}
              >
                {met && <Check className="size-2.5" strokeWidth={3} />}
              </span>
              <span lang="en" className={cn(met && 'text-foreground')}>
                {t(`demo.criteria.${criterion}`)}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5 text-[11px]">
        {/* The claim comes first, so a badge that appears never pushes one already shown. */}
        {step.claim && <AgentBadge agent={step.claim} />}
        <PrBadge pr={step.pr} />
        {step.handoff && <HandoffBadge />}
      </div>
    </div>
  );
}

const STILL_CARD = 'rounded-lg border bg-card p-2.5 text-sm text-muted-foreground';

/**
 * Slides each child marked `data-flip` from where it was laid out before this commit to where it
 * is now (FLIP): the board lays the cards out in plain columns, and a transform carries each one
 * over, so a card that arrives or leaves moves its column's other cards without a jump. Places are
 * layout offsets within the board (its own `relative`), so a running slide or a scroll is not
 * read as a move, and a commit that moves nothing slides nothing.
 */
function useFlip(board: RefObject<HTMLDivElement | null>, still: boolean) {
  const last = useRef(new Map<string, { left: number; top: number }>());
  const measure = useCallback(() => {
    const places = new Map<string, { left: number; top: number }>();
    for (const el of board.current?.querySelectorAll<HTMLElement>('[data-flip]') ?? [])
      // Hidden (the board below md), a card has no place to slide from or to.
      if (el.offsetParent) places.set(el.dataset.flip!, { left: el.offsetLeft, top: el.offsetTop });
    return places;
  }, [board]);
  useLayoutEffect(() => {
    const next = measure();
    // Reduced motion, even when it is turned on mid-loop, moves the cards without a slide and
    // stops one already running.
    for (const el of board.current?.querySelectorAll<HTMLElement>('[data-flip]') ?? []) {
      if (still) {
        for (const slide of el.getAnimations()) slide.cancel();
        continue;
      }
      const place = next.get(el.dataset.flip!);
      const before = place && last.current.get(el.dataset.flip!);
      if (!place || !before) continue;
      const dx = before.left - place.left;
      const dy = before.top - place.top;
      if (dx || dy)
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
          duration: 700,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
    }
    last.current = next;
  });
  // A resize moves every card without a step, so the places are taken again, not slid from.
  useEffect(() => {
    const root = board.current;
    if (!root) return;
    const observer = new ResizeObserver(() => (last.current = measure()));
    observer.observe(root);
    return () => observer.disconnect();
  }, [board, measure]);
}

/** From md up: three columns, the cards stacked from the top of each, sliding when one moves. */
function Columns({ step, still }: { step: DemoStep; still: boolean }) {
  const { t } = useTranslation('landing');
  const board = useRef<HTMLDivElement>(null);
  useFlip(board, still);
  const card = (name: BoardCard) =>
    name === 'demo' ? (
      // Above the still cards while it crosses them.
      <div key="demo" data-flip="demo" className="relative z-10">
        <DemoCard step={step} />
      </div>
    ) : (
      <p key={name} lang="en" data-flip={name} className={STILL_CARD}>
        {t(`demo.still.${name}`)}
      </p>
    );
  return (
    <div ref={board} className="relative grid h-[21rem] grid-cols-3 gap-3 overflow-hidden max-md:hidden">
      {columnCards(step).map((cards, i) => (
        <div key={COLUMNS[i]} className="flex flex-col gap-2 rounded-lg bg-column p-2">
          <p lang="en" className="px-1 text-xs font-semibold text-muted-foreground">
            {t(`demo.columns.${COLUMNS[i]!}`)}
          </p>
          {cards.map(card)}
        </div>
      ))}
    </div>
  );
}

/** Below md: the columns as a rail of names with the card's one marked, above the card itself. */
function Rail({ step }: { step: DemoStep }) {
  const { t } = useTranslation('landing');
  return (
    <div className="h-[15.5rem] md:hidden">
      <div lang="en" className="relative grid grid-cols-3 rounded-full bg-column p-1 text-center text-xs font-semibold">
        <span
          className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-primary transition-transform duration-500 ease-out motion-reduce:transition-none"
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
            {t(`demo.columns.${name}`)}
          </span>
        ))}
      </div>
      <div className="mt-3">
        <DemoCard step={step} />
      </div>
    </div>
  );
}

/**
 * One segment per step: done ones full, the current one filling over its step's time, the rest
 * empty. The filling segment's animation ends the step, so pausing it freezes the bar and the
 * demo together; `run` restarts it when the demo is restarted on the step it already shows.
 * Decoration: the caption says which step it is.
 */
function Steps({
  index,
  run,
  running,
  onStepEnd,
}: {
  index: number;
  run: number;
  running: boolean;
  onStepEnd?: () => void;
}) {
  return (
    <div aria-hidden="true" className="col-span-2 flex gap-1">
      {DEMO_STEPS.map((s, i) => (
        <span key={s.caption} className="h-1 flex-1 overflow-hidden rounded-full bg-border">
          {(i < index || (i === index && !onStepEnd)) && <span className="block h-full bg-primary" />}
          {i === index && onStepEnd && (
            <span
              key={run}
              className="block h-full origin-left bg-primary"
              style={{
                animationName: 'demo-step',
                animationDuration: `${stepDuration(index)}ms`,
                animationTimingFunction: 'linear',
                animationFillMode: 'forwards',
                animationPlayState: running ? 'running' : 'paused',
              }}
              onAnimationEnd={onStepEnd}
            />
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * A ghost icon button under the board. Each of the two slots stays the same button whatever the
 * mode, only its name, glyph and action change, so a focused one keeps focus when reduced motion
 * is turned on or off. At either end of the steps it stays focusable with `aria-disabled`.
 */
function Control({
  label,
  disabled = false,
  pressed,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground aria-disabled:opacity-50"
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onClick()}
    >
      {children}
    </Button>
  );
}

export function DemoBoard() {
  const { t } = useTranslation('landing');
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  const [paused, setPaused] = useState(false);
  // A mouse over the board holds it; the button pauses it for everyone else.
  const [hovered, setHovered] = useState(false);
  const running = !still && !paused && !hovered;

  const step = DEMO_STEPS[index]!;

  // A grid, so the steps, the buttons and the caption sit in one strip under the board while the
  // caption stays the figure's last child, which names it.
  return (
    <figure
      className="grid grid-cols-[auto_1fr] items-start gap-x-2 gap-y-3 rounded-xl border bg-background p-3 shadow-xl"
      onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div aria-hidden="true" className="col-span-2 flex w-full flex-col gap-3">
        <Activity step={step} />
        <Columns step={step} still={still} />
        <Rail step={step} />
      </div>
      <Steps
        index={index}
        run={run}
        running={running}
        {...(still ? {} : { onStepEnd: () => setIndex((i) => (i + 1) % DEMO_STEPS.length) })}
      />
      {/* Pulled left by the icons' inset, so the first glyph lines up with the step segments. */}
      <div className="-ml-1.5 flex">
        {still ? (
          <Control label={t('demo.previous')} disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
            <ChevronLeft />
          </Control>
        ) : (
          <Control
            label={t('demo.restart')}
            onClick={() => {
              setIndex(0);
              setRun((r) => r + 1);
              setPaused(false);
            }}
          >
            <RotateCcw />
          </Control>
        )}
        {still ? (
          <Control label={t('demo.next')} disabled={index === LAST} onClick={() => setIndex((i) => i + 1)}>
            <ChevronRight />
          </Control>
        ) : (
          <Control label={t('demo.pause')} pressed={paused} onClick={() => setPaused((p) => !p)}>
            {/* Paused, it shows Play: the glyph says what pressing it again does. */}
            {paused ? <Play /> : <Pause />}
          </Control>
        )}
      </div>
      {/* Three lines reserved below md, two above, plus the top padding, so a longer caption never
          moves the page. The padding centres the first line on the 28 px buttons. Walked by hand,
          the caption is announced as it changes; playing on its own, it never interrupts. */}
      <figcaption
        className="min-h-16 pt-1 text-sm text-muted-foreground md:min-h-11"
        {...(still ? { 'aria-live': 'polite' as const } : {})}
      >
        <span className="sr-only">{t('demo.position', { step: index + 1, total: DEMO_STEPS.length })} </span>
        <Caption step={step.caption} />
      </figcaption>
    </figure>
  );
}
