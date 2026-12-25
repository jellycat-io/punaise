// The hero's small board, playing one card through the handoff loop. The board is decoration
// (aria-hidden); the caption under it says each step. A mouse hover or the pause button stops
// it (2.2.2); reduced motion shows the last step, with every step listed.
import { Bot, Check, CircleCheck, CircleDashed, GitPullRequest, Pause, Play } from 'lucide-react';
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

/** A step's caption; the tool names in it are English inside a French sentence too. */
function Caption({ step }: { step: DemoCaption }) {
  const { t } = useTranslation('landing');
  return <Trans t={t} i18nKey={`demo.captions.${step}`} components={{ en: <span lang="en" /> }} />;
}

const LAST = DEMO_STEPS.length - 1;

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
      #198
      <Glyph className="size-3" />
      <span>{passing ? t('demo.checksPassing') : t('demo.checksRunning')}</span>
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
  const { t } = useTranslation('landing');
  return (
    <div
      className={cn(
        'rounded-lg border bg-card p-3 text-left shadow-md transition-shadow',
        step.claimed && 'ring-2 ring-primary',
      )}
    >
      <p lang="en" className="text-sm leading-snug font-medium">
        {t('demo.card')}
      </p>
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
            <span lang="en" className={cn(i < step.met && 'text-foreground')}>
              {t(`demo.criteria.${criterion}`)}
            </span>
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
    <div ref={board} className="relative grid h-[22rem] grid-cols-3 gap-3 overflow-hidden max-md:hidden">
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
    <div className="h-64 md:hidden">
      <div lang="en" className="relative grid grid-cols-3 rounded-full bg-column p-1 text-center text-xs font-semibold">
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
 * demo together. Decoration: the caption says which step it is.
 */
function Steps({ index, running, onStepEnd }: { index: number; running: boolean; onStepEnd: () => void }) {
  return (
    <div aria-hidden="true" className="col-span-2 flex gap-1">
      {DEMO_STEPS.map((s, i) => (
        <span key={s.caption} className="h-1 flex-1 overflow-hidden rounded-full bg-border">
          {i < index && <span className="block h-full bg-primary" />}
          {i === index && (
            <span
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

export function DemoBoard() {
  const { t } = useTranslation('landing');
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // A mouse over the board holds it; the button pauses it for everyone else.
  const [hovered, setHovered] = useState(false);
  const running = !still && !paused && !hovered;

  const step = DEMO_STEPS[still ? LAST : index]!;

  // A grid, so the steps, the button and the caption sit in one strip under the board while the
  // caption stays the figure's last child, which names it.
  return (
    <figure
      className="grid grid-cols-[auto_1fr] items-start gap-x-2 gap-y-3 rounded-xl border bg-background p-3 shadow-xl"
      onPointerEnter={(event) => event.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div aria-hidden="true" className="col-span-2">
        <Columns step={step} still={still} />
        <Rail step={step} />
      </div>
      {!still && (
        <>
          <Steps index={index} running={running} onStepEnd={() => setIndex((i) => (i + 1) % DEMO_STEPS.length)} />
          <Button
            variant="ghost"
            size="icon-sm"
            // Pulled left by the icon's inset, so the glyph lines up with the step segments.
            className="-ml-1.5 text-muted-foreground"
            aria-label={t('demo.pause')}
            aria-pressed={paused}
            onClick={() => setPaused((p) => !p)}
          >
            {/* Paused, it shows Play: the glyph says what pressing it again does. */}
            {paused ? <Play /> : <Pause />}
          </Button>
        </>
      )}
      {/* Three lines reserved below md, two above, plus the top padding, so a longer caption never
          moves the page. The padding centres the first line on the 28 px button. */}
      <figcaption className={cn('min-h-16 pt-1 text-sm text-muted-foreground md:min-h-11', still && 'col-span-2 pt-0')}>
        {still ? (
          <ol className="list-decimal space-y-0.5 pl-5">
            {DEMO_STEPS.map((s) => (
              <li key={s.caption}>
                <Caption step={s.caption} />
              </li>
            ))}
          </ol>
        ) : (
          <>
            <span className="sr-only">{t('demo.position', { step: index + 1, total: DEMO_STEPS.length })} </span>
            <Caption step={step.caption} />
          </>
        )}
      </figcaption>
    </figure>
  );
}
