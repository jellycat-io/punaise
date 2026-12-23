import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Bone, BoneLines, Loading } from '@/components/loading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { onToast } from '@/components/ui/sonner';
import { closeOverlay, overlay, overlayOwns } from '@/app/shortcuts.ts';
import { Textarea } from '@/components/ui/textarea';
import {
  addComment,
  archiveCard,
  restoreCard,
  COMMENT_MAX,
  DESCRIPTION_MAX,
  updateCard,
  type BoardCard,
  type CardDetail,
  type Column,
  type Comment,
  type Label,
  type Milestone,
  type Profile,
} from '@/db/board.ts';
import { handoffSummary, isHandoff } from '@/domain/handoff.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { when } from './activity-words.ts';
import { CardActivity, Who } from './card-activity.tsx';
import { CardChecklist } from './card-checklist.tsx';
import { CardClaim } from './card-claim.tsx';
import { CardDependencies } from './card-dependencies.tsx';
import { CardDetails } from './card-details.tsx';
import { CardLinks } from './card-links.tsx';
import { DeleteCardDialog } from './delete-card.tsx';

const SECTION_HEADING = 'text-xs font-semibold text-muted-foreground uppercase';

/**
 * Unsent comments, per card, for this tab: closing the card keeps its draft, and the box shows it
 * again when the card reopens.
 */
const drafts = new Map<string, string>();
// The next person on this tab never sees the last one's words.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') drafts.clear();
});

/** Blurring first runs the description's save-on-blur before the panel goes. */
function blurActive() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * The open card: a modal sheet at every width (shadcn's Sheet, Base UI's Dialog). It takes focus
 * when it opens; Escape, a click outside it or its close button closes it, and the board puts
 * focus back on the card's tile. A click on a toast is not a click outside. It slides in and out:
 * the board keeps it mounted while `open` is false, until `onClosed` says the exit has played.
 */
export function CardPanel(props: {
  cardId: string;
  open: boolean;
  card: CardDetail | null;
  columns: Column[];
  /** The workspace's members, for the assignee field. */
  members: Profile[];
  labels: Label[];
  milestones: Milestone[];
  /** Who is looking: a claim of their own reads "you". */
  me: string;
  /** The board's live cards, for the dependency picker. */
  cards: BoardCard[];
  /** A card's board link, in the board's view; and opening it in this sheet. */
  cardHref: (cardId: string) => string;
  onOpenCard: (cardId: string) => void;
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  /** Whether this person may delete the card: its author or a workspace owner (the database decides). */
  canDelete: (card: CardDetail) => boolean;
  /** The board's move failure, repeated in the sheet, which hides the board. */
  failure: string | null;
  /** The board's question before a move into Done, rendered in the sheet so it stacks above it. */
  doneCheck: ReactNode;
  onMove: (columnId: string) => void;
  /** The card's place in its column, counted from 0, while the board shows it. */
  place: { index: number; count: number } | null;
  /** Moves the card one place up or down its column. */
  onShift: (by: 'up' | 'down') => void;
  onChanged: () => Promise<void>;
  onClose: () => void;
  /** The exit animation is over: the board may unmount the panel. */
  onClosed: () => void;
  onArchived: (card: CardDetail) => void;
  onDeleted: (card: CardDetail) => void;
}) {
  // The board stops passing the card when its URL closes; the sheet still shows it as it leaves.
  const [kept, setKept] = useState(props.card);
  if (props.card && props.card !== kept) setKept(props.card);
  const card = props.card ?? kept;
  // Asked of the kept card, so the Delete button stays while the sheet slides out.
  const mayDelete = card ? props.canDelete(card) : false;

  // Base UI plays the enter transition only for a sheet that opens after it mounts, so this one
  // opens a frame later.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [comment, setCommentState] = useState(() => drafts.get(props.cardId) ?? '');
  const [description, setDescription] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // An archived card whose column was deleted: the column the Column field picks for its restore.
  const [restoreTo, setRestoreTo] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const ids = { title: useId(), column: useId(), description: useId(), comment: useId(), error: useId() };

  function setComment(value: string) {
    setCommentState(value);
    if (value.trim()) drafts.set(props.cardId, value);
    else drafts.delete(props.cardId);
  }

  // Focus goes to the title once the card has loaded, so a screen reader reads the card's name;
  // again when the card reopens while still sliding out, which Base UI does not refocus.
  const loaded = card !== null;
  useEffect(() => {
    if (loaded && props.open) heading.current?.focus();
  }, [loaded, props.open]);

  async function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!card || !comment.trim()) return;
    try {
      await addComment(supabase, card.id, comment.trim());
      setComment('');
      setError(null);
      notifySuccess('Comment posted.');
      // The emptied box disables the button that had focus: focus stays in the form instead.
      commentBox.current?.focus();
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveDescription() {
    if (description === null || !card || description === card.description) return setDescription(null);
    try {
      await updateCard(supabase, card.id, { description });
      setDescription(null);
      setError(null);
      notifySuccess('Description saved.');
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // One request at a time: a double click would archive twice and offer two Undos. The button
  // stays enabled, so focus never drops to the page while it waits.
  const [busy, setBusy] = useState(false);

  async function archive() {
    if (!card || busy) return;
    setBusy(true);
    try {
      await archiveCard(supabase, card.id);
      props.onArchived(card);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** An archived card opened by its link or Back: it can come back from here too. */
  async function restore() {
    if (!card || busy) return;
    setBusy(true);
    try {
      if (!card.column_id && !restoreTo) {
        setError('Choose a column to restore this card to, in the Column field.');
        return;
      }
      await restoreCard(supabase, card.id, card.column_id ? undefined : (restoreTo ?? undefined));
      setError(null);
      const column = card.column ?? props.columns.find((c) => c.id === restoreTo);
      notifySuccess(column ? `Restored “${card.title}” to ${column.name}.` : `Restored “${card.title}”.`);
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const title = (
    <h2
      id={ids.title}
      aria-busy={!loaded}
      ref={heading}
      tabIndex={-1}
      className="min-w-0 rounded-sm text-base font-semibold break-words outline-none"
    >
      {card ? card.title : <span className="sr-only">Loading the card</span>}
    </h2>
  );

  const frame = (children: ReactNode) => (
    <Sheet
      open={props.open && mounted}
      onOpenChangeComplete={(open) => !open && props.onClosed()}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === 'escape-key' && (details.event as KeyboardEvent).isComposing) return details.cancel();
        if (details.reason === 'outside-press' && onToast(details.event)) return details.cancel();
        // The palette, the shortcuts sheet or the notifications panel, open above the card, owns its
        // own clicks and Escape. Base UI gives the modal sheet an Escape meant for the panel, a
        // popover, so the sheet closes the panel itself.
        if (overlayOwns(details.event)) {
          if (details.reason === 'escape-key' && overlay.get() === 'notifications')
            closeOverlay('notifications', details.event);
          return details.cancel();
        }
        blurActive();
        props.onClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-labelledby={ids.title}
        className="gap-0 bg-card text-base text-card-foreground data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        initialFocus={heading}
        // The board returns focus to the card's tile itself, after the route changes.
        finalFocus={false}
      >
        {children}
        {props.doneCheck}
      </SheetContent>
    </Sheet>
  );

  return frame(
    <>
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        {title}
        {!card && (
          // Pulled over the row's gap, where the title starts once it arrives.
          <Loading className="mr-auto -ml-3">
            <Bone className="h-6 w-48" />
          </Loading>
        )}
        <Button variant="ghost" size="icon" aria-label="Close the card" onClick={props.onClose}>
          <X />
        </Button>
      </div>
      {props.failure && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {props.failure}
        </p>
      )}
      {error && (
        <p id={ids.error} role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!card && (
        <Loading className="flex-1 space-y-6 overflow-hidden px-5 pt-4">
          {[1, 1, 3, 2].map((lines, i) => (
            <div key={i} className="space-y-2">
              <Bone className="h-3 w-20" />
              {lines === 1 ? <Bone className="h-9 w-full" /> : <BoneLines count={lines} />}
            </div>
          ))}
        </Loading>
      )}
      {card && (
        <div className="flex-1 space-y-6 overflow-y-auto px-5 pt-4 pb-[calc(1rem+var(--toast-reach,0px))]">
          <section className="space-y-2">
            <label htmlFor={ids.column} className={SECTION_HEADING}>
              Column
            </label>
            <Select
              value={card.column_id ?? restoreTo}
              items={props.columns.map((c) => ({ value: c.id, label: c.name }))}
              onValueChange={(columnId) => {
                if (!columnId) return;
                // A card with no column only remembers where its restore will put it.
                if (card.column_id) props.onMove(columnId);
                else setRestoreTo(columnId);
              }}
            >
              <SelectTrigger id={ids.column} className="w-full">
                <SelectValue placeholder="Column deleted: choose one to restore to" />
              </SelectTrigger>
              <SelectContent>
                {props.columns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {props.place && (
              // Disabled at an end but still focusable, so pressing the last step keeps focus here.
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  focusableWhenDisabled
                  disabled={props.place.index === 0}
                  onClick={() => props.onShift('up')}
                >
                  <ArrowUp aria-hidden="true" /> Move up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  focusableWhenDisabled
                  disabled={props.place.index === props.place.count - 1}
                  onClick={() => props.onShift('down')}
                >
                  <ArrowDown aria-hidden="true" /> Move down
                </Button>
              </div>
            )}
          </section>

          <section className="space-y-2" aria-labelledby={`${ids.column}-claim`}>
            <h3 id={`${ids.column}-claim`} className={SECTION_HEADING}>
              Claim
            </h3>
            <CardClaim card={card} me={props.me} onChanged={props.onChanged} onError={setError} />
          </section>

          <CardDependencies
            card={card}
            cards={props.cards}
            columns={props.columns}
            cardHref={props.cardHref}
            onOpen={props.onOpenCard}
            onChanged={props.onChanged}
            onError={setError}
          />

          <section className="space-y-2">
            <label htmlFor={ids.description} className={SECTION_HEADING}>
              Description
            </label>
            <Textarea
              id={ids.description}
              value={description ?? card.description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => void saveDescription()}
              placeholder="What this card is about, and where it stands."
              maxLength={DESCRIPTION_MAX}
              rows={4}
            />
          </section>

          <CardChecklist
            cardId={card.id}
            kind="criterion"
            items={card.criteria}
            onChanged={props.onChanged}
            onError={setError}
          />

          <CardDetails
            card={card}
            members={props.members}
            labels={props.labels}
            milestones={props.milestones}
            today={props.today}
            onChanged={props.onChanged}
            onError={setError}
          />

          <CardChecklist cardId={card.id} items={card.checklist} onChanged={props.onChanged} onError={setError} />

          <CardLinks cardId={card.id} links={card.links} onChanged={props.onChanged} />

          <section className="space-y-3" aria-labelledby={ids.comment}>
            <h3 id={ids.comment} className={SECTION_HEADING}>
              Comments
            </h3>
            {card.comments.length === 0 && <p className="text-sm text-muted-foreground">No comment yet.</p>}
            <ul className="space-y-3">
              {card.comments.map((c) => (
                <CommentItem key={c.id} comment={c} />
              ))}
            </ul>
            <form className="space-y-2" onSubmit={(e) => void submitComment(e)}>
              <Textarea
                ref={commentBox}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                aria-label="New comment"
                aria-describedby={error ? ids.error : undefined}
                placeholder="Write a comment"
                maxLength={COMMENT_MAX}
                rows={3}
              />
              <Button type="submit" size="sm" disabled={!comment.trim()}>
                Comment
              </Button>
            </form>
          </section>

          <section className="space-y-2">
            <h3 className={SECTION_HEADING}>Activity</h3>
            <CardActivity
              activity={card.activity}
              columns={props.columns}
              members={props.members}
              today={props.today}
            />
          </section>

          <section className="flex flex-wrap gap-2 border-t pt-4" aria-label="Card actions">
            {card.archived_at && (
              <p className="w-full text-sm text-muted-foreground">
                Archived {when(card.archived_at)}: it is off the board until restored.
              </p>
            )}
            {/* One button for both, so focus stays on it when a restore turns it back into Archive. */}
            <Button variant="outline" size="sm" onClick={() => void (card.archived_at ? restore() : archive())}>
              {card.archived_at ? (
                <>
                  <ArchiveRestore /> Restore card
                </>
              ) : (
                <>
                  <Archive /> Archive card
                </>
              )}
            </Button>
            {mayDelete && (
              <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
                <Trash2 /> Delete card
              </Button>
            )}
          </section>
          {mayDelete && (
            <DeleteCardDialog
              card={card}
              open={confirming}
              onOpenChange={setConfirming}
              onDeleted={() => props.onDeleted(card)}
            />
          )}
        </div>
      )}
    </>,
  );
}

function CommentItem({ comment }: { comment: Comment }) {
  const handoff = comment.kind === 'handoff' && isHandoff(comment.data) ? comment.data : null;
  const summary = handoff ? handoffSummary(comment.body, handoff) : '';
  return (
    <li className="space-y-1.5 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Who name={comment.author?.display_name} client={comment.client_name} />
        <time dateTime={comment.created_at} className="text-xs text-muted-foreground">
          {when(comment.created_at)}
        </time>
      </div>
      {handoff ? (
        <div className="space-y-2">
          <Badge>Handoff</Badge>
          {summary && <p className="break-words whitespace-pre-wrap">{summary}</p>}
          {(
            [
              ['Changed', handoff.changed],
              ['Decided', handoff.decided],
              ['Branch / PR', handoff.links],
            ] as const
          ).map(([title, items]) =>
            items.length ? (
              <div key={title}>
                <p className="text-xs font-semibold text-muted-foreground">{title}</p>
                <ul className="list-disc pl-5">
                  {items.map((item, i) => (
                    <li key={i} className="break-words">
                      {/^https?:\/\//.test(item) ? (
                        <a className="underline" href={item} target="_blank" rel="noreferrer">
                          {item}
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      ) : (
                        item
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Next step</p>
            <p className="break-words whitespace-pre-wrap">{handoff.next}</p>
          </div>
        </div>
      ) : (
        <p className="break-words whitespace-pre-wrap">{comment.body}</p>
      )}
    </li>
  );
}
