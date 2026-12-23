// A workspace's milestones, in a sheet the board header opens: the open ones in order with their
// progress, a form for a new one, then the closed ones. Each row edits its name and due date in
// place, moves up or down (also Alt+Up and Alt+Down on its menu button), closes or reopens, filters
// the board to it, and is deleted behind a confirmation.
import { ArrowDown, ArrowUp, CircleCheck, Ellipsis, ListFilter, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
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
import { milestoneDue, progressText } from '@/domain/milestone-words.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { MilestoneOffer } from './milestone-conversion.tsx';
import { sentence } from '@/lib/utils.ts';

/** A refusal as the sheet shows it: the board query's prefix dropped, as a sentence. */
const refusal = (e: unknown) => sentence((e as Error).message.replace(/^[a-z ]+: /, ''));

/** Runs a change; a refusal goes to `onError` (the sheet's own line unless the caller shows it). */
type Run = (change: () => Promise<unknown>, said: string, onError?: (message: string) => void) => Promise<boolean>;

type Props = {
  workspaceId: string;
  milestones: MilestoneWithProgress[];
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
  onChanged: () => Promise<void>;
};

export function MilestonesSheet(props: Props) {
  const headingId = useId();
  const nameId = useId();
  const dueId = useId();
  const [name, setName] = useState('');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const open = props.milestones.filter((m) => m.closed_at === null);
  const closed = props.milestones.filter((m) => m.closed_at !== null);

  /** Runs one change at a time, says it, and redraws; a refusal shows in the sheet, or where asked. */
  const run: Run = async (change, said, onError) => {
    if (busy) return false;
    setBusy(true);
    try {
      await change();
      setError(null);
      announceSuccess(said);
      await props.onChanged();
      return true;
    } catch (e) {
      (onError ?? setError)(refusal(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function create(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setError('A milestone needs a name.');
    const ok = await run(
      () => createMilestone(supabase, props.workspaceId, { name: next, dueOn: due || null }),
      `Milestone ${next} added.`,
    );
    if (ok) {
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
      `${m.name} moved to ${to + 1} of ${open.length}.`,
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
            Milestones
          </SheetTitle>
          <SheetDescription>Group cards toward a goal. Progress counts the cards in the done column.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--toast-reach,0px))]">
          <MilestoneOffer
            workspaceId={props.workspaceId}
            labels={props.labels}
            milestoneCount={props.milestones.length}
            onConverted={props.onChanged}
            onGone={() => document.getElementById(headingId)?.focus()}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {open.length === 0 && <p className="text-sm text-muted-foreground">No open milestone.</p>}
          <ul className="space-y-2" aria-label="Open milestones">
            {open.map((m, at) => (
              <MilestoneRow
                key={m.id}
                milestone={m}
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
            <h3 className="text-sm font-medium">New milestone</h3>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-40 flex-1 space-y-1">
                <label htmlFor={nameId} className="block text-xs text-muted-foreground">
                  Name
                </label>
                <Input
                  id={nameId}
                  ref={nameField}
                  value={name}
                  maxLength={MILESTONE_NAME_MAX}
                  autoComplete="off"
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={dueId} className="block text-xs text-muted-foreground">
                  Due date <span className="sr-only">(optional)</span>
                </label>
                <Input id={dueId} type="date" className="w-auto" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
              <Button type="submit">Add milestone</Button>
            </div>
          </form>

          {closed.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="text-muted-foreground" />}>
                Closed ({closed.length})
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-2 space-y-2" aria-label="Closed milestones">
                  {closed.map((m) => (
                    <MilestoneRow
                      key={m.id}
                      milestone={m}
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

function MilestoneRow(props: {
  milestone: MilestoneWithProgress;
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
  const progress = progressText(m, props.hasDone);
  const dueText = milestoneDue(m, props.today);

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
      setRowError(refusal(e));
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setRowError('A milestone needs a name.');
    const change = {
      ...(next !== m.name ? { name: next } : {}),
      ...((due || null) !== m.due_on ? { dueOn: due || null } : {}),
    };
    if (Object.keys(change).length === 0) return stopEditing();
    if (await props.run(() => updateMilestone(supabase, m.id, change), `Milestone ${next} saved.`, setRowError))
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
                Name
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
                Due date <span className="sr-only">(optional)</span>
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
              Save
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={stopEditing}>
              Cancel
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
                  className={`text-xs ${dueText.startsWith('Overdue') ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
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
                    aria-label={`Milestone actions, ${m.name}`}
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
                  <Pencil aria-hidden="true" /> Edit name and date
                </DropdownMenuItem>
                {!closed && (
                  <>
                    <DropdownMenuItem disabled={props.first} onClick={() => props.onShift('up')}>
                      <ArrowUp aria-hidden="true" /> Move up
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={props.last} onClick={() => props.onShift('down')}>
                      <ArrowDown aria-hidden="true" /> Move down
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
                        closed ? `${m.name} reopened.` : `${m.name} closed.`,
                      )
                      .then(() => requestAnimationFrame(() => menuButtonOf(m.id)?.focus() ?? props.onGone()));
                  }}
                >
                  {closed ? <RotateCcw aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
                  {closed ? 'Reopen' : 'Close'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    focusMoves.current = true;
                    void askDelete();
                  }}
                >
                  <Trash2 aria-hidden="true" /> Delete…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Progress value={m.total === 0 ? 0 : (m.done / m.total) * 100} aria-label={`${m.name}: ${progress}`}>
            <span className="text-xs text-muted-foreground" aria-hidden="true">
              {progress}
            </span>
          </Progress>
          <Button variant="outline" size="sm" onClick={props.onShow}>
            <ListFilter aria-hidden="true" /> Show on board<span className="sr-only">: {m.name}</span>
          </Button>
        </>
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent finalFocus={() => (deleted.current ? false : menuButton.current)}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Delete “{m.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {uses === null
                ? 'Counting its cards…'
                : uses === 0
                  ? 'No card is in it.'
                  : uses === 1
                    ? 'The 1 card in it loses the milestone and stays where it is.'
                    : `The ${uses} cards in it lose the milestone and stay where they are.`}{' '}
              To keep it in the history instead, close it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {rowError && (
            <p role="alert" className="text-sm text-destructive">
              {rowError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() =>
                void props
                  .run(() => deleteMilestone(supabase, m.id), `Milestone ${m.name} deleted.`, setRowError)
                  .then((ok) => {
                    if (!ok) return;
                    deleted.current = true;
                    setDeleting(false);
                    props.onGone();
                  })
              }
            >
              Delete milestone
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
