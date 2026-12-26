// A workspace's milestones, in a sheet the board header opens: the open ones in order with their
// progress, a form for a new one, then the closed ones. Each row edits its name and due date in
// place, moves up or down (also Alt+Up and Alt+Down on its menu button), closes or reopens, filters
// the board to it, and is deleted behind a confirmation.
import { ArrowDown, ArrowUp, CircleCheck, Ellipsis, ListFilter, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { onToast } from '@/components/ui/sonner';
import {
  countMilestoneUses,
  createMilestone,
  deleteMilestone,
  MILESTONE_NAME_MAX,
  moveMilestoneBetween,
  updateMilestone,
  type Label,
  type MilestoneWithProgress,
} from '@/db/board.ts';
import { atLeast, measuredText, sumCost } from '@/domain/cost.ts';
import { isOverdue } from '@/domain/due.ts';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { madeBefore } from '@/lib/attempt.ts';
import { milestoneDue, progressText } from '@/domain/milestone-words.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { CostsUnread } from './costs-unread.tsx';
import { MilestoneOffer } from './milestone-conversion.tsx';
import { useErrorMessage } from '@/lib/errors.ts';
import { useWorkspaceWrite } from '@/query/board.ts';
import type { Costs, CostsRead } from '@/query/usage.ts';

/**
 * Runs a change, then says `said`, read once the change lands when it is a function; a refusal goes
 * to `onError` (the sheet's own line unless the caller shows it).
 */
type Run = (
  change: () => Promise<unknown>,
  said: string | (() => string),
  onError?: (message: string) => void,
) => Promise<boolean>;

type Props = {
  workspaceId: string;
  milestones: MilestoneWithProgress[];
  /** The workspace's token counts, or that they could not be read. */
  costsRead: CostsRead;
  /** The workspace's labels: those named like milestones are offered for conversion. */
  labels: Label[];
  /** Whether the workspace has a done column: without one, progress says so. */
  hasDone: boolean;
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Filters the board to the milestone and closes the sheet. */
  onShow: (milestoneId: string) => void;
};

export function MilestonesSheet(props: Props) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const { t: tc } = useTranslation('common');
  const headingId = useId();
  const nameId = useId();
  const dueId = useId();
  const [name, setName] = useState('');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { write, pending: busy } = useWorkspaceWrite(props.workspaceId);
  const nameField = useRef<HTMLInputElement>(null);
  const attempts = useAttempt<{ name: string; dueOn: string | null }>();
  const { costs, unread } = props.costsRead;
  const open = props.milestones.filter((m) => m.closed_at === null);
  const closed = props.milestones.filter((m) => m.closed_at !== null);

  /** Runs one change at a time, says it, and redraws; a refusal shows in the sheet, or where asked. */
  const run: Run = async (change, said, onError) => {
    if (busy) return false;
    return write(async () => {
      await change();
      setError(null);
      announceSuccess(typeof said === 'function' ? said() : said);
    }).then(
      () => true,
      (e: unknown) => {
        (onError ?? setError)(sayError(e));
        return false;
      },
    );
  };

  async function create(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setError(t('milestones.needsName'));
    const draft = { name: next, dueOn: due || null };
    const attempt = attempts.take(draft, props.workspaceId);
    let earlier = false;
    const ok = await run(
      async () => {
        const made = await createMilestone(supabase, props.workspaceId, { ...draft, id: attempt.id });
        earlier = madeBefore(draft, attempt.sent, { name: made.name, dueOn: made.due_on });
      },
      () => (earlier ? tc('earlierAdded') : t('milestones.added', { name: next })),
    );
    // A retry that found the first try's milestone leaves it as it is: what was typed since stays
    // in the form, to add as a milestone of its own.
    if (ok && earlier) {
      attempts.settle(props.workspaceId);
      nameField.current?.focus();
    } else if (ok) {
      attempts.settle(props.workspaceId);
      setName('');
      setDue('');
      nameField.current?.focus();
    }
  }

  /** Moves an open milestone one place up or down among the open ones, said with its new place. */
  function shift(m: MilestoneWithProgress, by: 'up' | 'down') {
    const at = open.findIndex((x) => x.id === m.id);
    const to = by === 'up' ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= open.length) return;
    const others = open.filter((x) => x.id !== m.id);
    void run(
      () =>
        moveMilestoneBetween(supabase, m.id, {
          above: others[to - 1]?.id ?? null,
          below: others[to]?.id ?? null,
        }),
      t('milestones.moved', { name: m.name, place: to + 1, count: open.length }),
    ).then(() => requestAnimationFrame(() => menuButtonOf(m.id)?.focus()));
  }

  return (
    <Sheet
      open={props.open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === 'outside-press' && onToast(details.event)) return details.cancel();
        props.onOpenChange(next);
      }}
    >
      <SheetContent side="right" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle id={headingId} tabIndex={-1} className="outline-none">
            {t('milestones.title')}
          </SheetTitle>
          <SheetDescription>{t('milestones.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--toast-reach,0px))]">
          <MilestoneOffer
            workspaceId={props.workspaceId}
            labels={props.labels}
            milestoneCount={props.milestones.length}
            onGone={() => document.getElementById(headingId)?.focus()}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {costs && <BoardCost costs={costs} />}
          {unread && (
            <CostsUnread onRetry={props.costsRead.retry} focusAfter={() => document.getElementById(headingId)} />
          )}
          {open.length === 0 && <p className="text-sm text-muted-foreground">{t('milestones.noneOpen')}</p>}
          <ul className="space-y-2" aria-label={t('milestones.openList')}>
            {open.map((m, at) => (
              <MilestoneRow
                key={m.id}
                milestone={m}
                costs={costs}
                hasDone={props.hasDone}
                today={props.today}
                first={at === 0}
                last={at === open.length - 1}
                run={run}
                onShift={(by) => shift(m, by)}
                onShow={() => props.onShow(m.id)}
                onGone={() => document.getElementById(headingId)?.focus()}
              />
            ))}
          </ul>

          <form className="space-y-2 rounded-lg border border-dashed p-3" onSubmit={(e) => void create(e)}>
            <h3 className="text-sm font-medium">{t('milestones.new')}</h3>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-40 flex-1 space-y-1">
                <label htmlFor={nameId} className="block text-xs text-muted-foreground">
                  {t('milestones.name')}
                </label>
                <Input
                  id={nameId}
                  ref={nameField}
                  value={name}
                  maxLength={MILESTONE_NAME_MAX}
                  autoComplete="off"
                  onChange={(e) => {
                    setName(e.target.value);
                    // Emptied, the field drops its attempt: what is typed next is a new milestone.
                    if (!e.target.value.trim()) attempts.settle(props.workspaceId);
                  }}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={dueId} className="block text-xs text-muted-foreground">
                  <Trans t={t} i18nKey="milestones.due" components={{ sr: <span className="sr-only" /> }} />
                </label>
                <Input id={dueId} type="date" className="w-auto" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
              <Button type="submit">{t('milestones.add')}</Button>
            </div>
          </form>

          {closed.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="text-muted-foreground" />}>
                {t('milestones.closedCount', { count: closed.length })}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-2 space-y-2" aria-label={t('milestones.closedList')}>
                  {closed.map((m) => (
                    <MilestoneRow
                      key={m.id}
                      milestone={m}
                      costs={costs}
                      hasDone={props.hasDone}
                      today={props.today}
                      first
                      last
                      run={run}
                      onShift={() => undefined}
                      onShow={() => props.onShow(m.id)}
                      onGone={() => document.getElementById(headingId)?.focus()}
                    />
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

const menuButtonOf = (id: string) => document.querySelector<HTMLElement>(`[data-milestone-menu="${id}"]`);

/** What every measured card of the workspace cost at least, archived ones included. */
function BoardCost({ costs }: { costs: Costs }) {
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const headingId = useId();
  const cost = sumCost(costs.usage);
  return (
    <section aria-labelledby={headingId} className="space-y-1 rounded-lg border bg-muted/40 p-3 text-xs">
      <h3 id={headingId} className="font-semibold text-muted-foreground uppercase">
        {t('milestones.boardCost')}
      </h3>
      <p className="text-sm font-medium">{atLeast(tw, cost.total)}</p>
      <p className="text-muted-foreground">{measuredText(tw, cost.cards, costs.cards)}</p>
      <p className="text-muted-foreground">{tw('cost.notBill')}</p>
      {cost.unpriced > 0 && <p>{tw('cost.unpriced', { count: cost.unpriced })}</p>}
    </section>
  );
}

function MilestoneCost({ milestone, costs }: { milestone: MilestoneWithProgress; costs: Costs }) {
  const { t: tw } = useTranslation('words');
  const usage = costs.usage.filter((u) => u.milestone_id === milestone.id);
  // `total` leaves out cards archived before they were done, whose counts still show here.
  if (usage.length === 0 && milestone.total === 0) return null;
  if (usage.length === 0) return <p className="text-xs text-muted-foreground">{tw('cost.notMeasured')}</p>;
  const cost = sumCost(usage);
  return (
    <div>
      <p className="font-medium">{atLeast(tw, cost.total)}</p>
      <p className="text-xs text-muted-foreground">
        {measuredText(tw, cost.cards, costs.milestoneCards[milestone.id] ?? cost.cards)}
      </p>
      {cost.unpriced > 0 && <p className="text-xs">{tw('cost.unpriced', { count: cost.unpriced })}</p>}
    </div>
  );
}

function MilestoneRow(props: {
  milestone: MilestoneWithProgress;
  costs: Costs | null;
  hasDone: boolean;
  today: string;
  first: boolean;
  last: boolean;
  run: Run;
  onShift: (by: 'up' | 'down') => void;
  onShow: () => void;
  /** Focus goes elsewhere once the row is deleted. */
  onGone: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const m = props.milestone;
  const closed = m.closed_at !== null;
  const ids = { name: useId(), due: useId(), title: useId() };
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(m.name);
  const [due, setDue] = useState(m.due_on ?? '');
  const [deleting, setDeleting] = useState(false);
  const [uses, setUses] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  // The menu gives focus back to its button, except when the item chosen moves it on.
  const focusMoves = useRef(false);
  const deleted = useRef(false);
  const progress = progressText(tw, m, props.hasDone);
  const dueText = milestoneDue(tw, m, props.today);

  function stopEditing() {
    setEditing(false);
    setRowError(null);
    requestAnimationFrame(() => menuButton.current?.focus());
  }

  async function askDelete() {
    setUses(null);
    setRowError(null);
    setDeleting(true);
    try {
      setUses(await countMilestoneUses(supabase, m.id));
    } catch (e) {
      setRowError(sayError(e));
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setRowError(t('milestones.needsName'));
    const change = {
      ...(next !== m.name ? { name: next } : {}),
      ...((due || null) !== m.due_on ? { dueOn: due || null } : {}),
    };
    if (Object.keys(change).length === 0) return stopEditing();
    if (
      await props.run(() => updateMilestone(supabase, m.id, change), t('milestones.saved', { name: next }), setRowError)
    )
      stopEditing();
  }

  return (
    <li className="space-y-2 rounded-lg border bg-card p-3 text-sm" aria-labelledby={ids.title}>
      {editing ? (
        <form className="space-y-2" onSubmit={(e) => void save(e)}>
          <h4 id={ids.title} className="sr-only">
            {m.name}
          </h4>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1 space-y-1">
              <label htmlFor={ids.name} className="block text-xs text-muted-foreground">
                {t('milestones.name')}
              </label>
              <Input
                id={ids.name}
                autoFocus
                value={name}
                maxLength={MILESTONE_NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  e.stopPropagation();
                  stopEditing();
                }}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={ids.due} className="block text-xs text-muted-foreground">
                <Trans t={t} i18nKey="milestones.due" components={{ sr: <span className="sr-only" /> }} />
              </label>
              <Input id={ids.due} type="date" className="w-auto" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          </div>
          {rowError && (
            <p role="alert" className="text-sm text-destructive">
              {rowError}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              {t('milestones.save')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={stopEditing}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h4 id={ids.title} className="font-medium break-words">
                {m.name}
              </h4>
              {dueText && (
                <p
                  className={`text-xs ${m.due_on !== null && isOverdue(m.due_on, props.today, closed) ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
                >
                  {dueText}
                </p>
              )}
            </div>
            <DropdownMenu
              onOpenChange={(next) => {
                if (next) focusMoves.current = false;
              }}
            >
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={menuButton}
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground"
                    aria-label={t('milestones.actions', { name: m.name })}
                    aria-keyshortcuts={closed ? undefined : 'Alt+ArrowUp Alt+ArrowDown'}
                    data-milestone-menu={m.id}
                    onKeyDown={(event) => {
                      if (closed || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                      event.preventDefault();
                      props.onShift(event.key === 'ArrowUp' ? 'up' : 'down');
                    }}
                  />
                }
              >
                <Ellipsis aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52" finalFocus={() => !focusMoves.current}>
                <DropdownMenuItem
                  onClick={() => {
                    focusMoves.current = true;
                    setName(m.name);
                    setDue(m.due_on ?? '');
                    setRowError(null);
                    setEditing(true);
                  }}
                >
                  <Pencil aria-hidden="true" /> {t('milestones.edit')}
                </DropdownMenuItem>
                {!closed && (
                  <>
                    <DropdownMenuItem disabled={props.first} onClick={() => props.onShift('up')}>
                      <ArrowUp aria-hidden="true" /> {t('milestones.moveUp')}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={props.last} onClick={() => props.onShift('down')}>
                      <ArrowDown aria-hidden="true" /> {t('milestones.moveDown')}
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem
                  onClick={() => {
                    // The row moves to the other list: focus waits on the sheet's heading.
                    focusMoves.current = true;
                    void props
                      .run(
                        () => updateMilestone(supabase, m.id, { closed: !closed }),
                        closed ? t('milestones.reopened', { name: m.name }) : t('milestones.closed', { name: m.name }),
                      )
                      .then(() => requestAnimationFrame(() => menuButtonOf(m.id)?.focus() ?? props.onGone()));
                  }}
                >
                  {closed ? <RotateCcw aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                  {closed ? t('milestones.reopen') : t('milestones.close')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    focusMoves.current = true;
                    void askDelete();
                  }}
                >
                  <Trash2 aria-hidden="true" /> {t('milestones.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Progress
            value={m.total === 0 ? 0 : (m.done / m.total) * 100}
            aria-label={t('milestones.progress', { name: m.name, progress })}
          >
            <span className="text-xs text-muted-foreground" aria-hidden="true">
              {progress}
            </span>
          </Progress>
          {props.costs && <MilestoneCost milestone={m} costs={props.costs} />}
          <Button variant="outline" size="sm" onClick={props.onShow}>
            <ListFilter aria-hidden="true" />{' '}
            <Trans
              t={t}
              i18nKey="milestones.show"
              values={{ name: m.name }}
              components={{ sr: <span className="sr-only" /> }}
            />
          </Button>
        </>
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent finalFocus={() => (deleted.current ? false : menuButton.current)}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{t('milestones.deleteTitle', { name: m.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {uses === null
                ? t('milestones.counting')
                : uses === 0
                  ? t('milestones.noCards')
                  : t('milestones.uses', { count: uses })}{' '}
              {t('milestones.keepNote')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {rowError && (
            <p role="alert" className="text-sm text-destructive">
              {rowError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() =>
                void props
                  .run(() => deleteMilestone(supabase, m.id), t('milestones.deleted', { name: m.name }), setRowError)
                  .then((ok) => {
                    if (!ok) return;
                    deleted.current = true;
                    setDeleting(false);
                    props.onGone();
                  })
              }
            >
              {t('milestones.deleteButton')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
