import { X } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ClientBadge } from '@/components/client-badge.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useIsMobile } from '@/hooks/use-mobile.ts';
import {
  addComment,
  COMMENT_MAX,
  DESCRIPTION_MAX,
  editCard,
  type Activity,
  type CardDetail,
  type Column,
  type Comment,
} from '@/db/board.ts';
import { handoffSummary, isHandoff } from '@/domain/handoff.ts';
import { linkLabel } from '@/domain/github-link.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { CardLinks } from './card-links.tsx';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function Who({ name, client }: { name: string | undefined; client: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium">{name ?? 'a deleted user'}</span>
      {client && <ClientBadge name={client} />}
    </span>
  );
}

const ACTIVITY: Record<string, string> = {
  'card.created': 'pinned the card',
  'card.moved': 'moved the card',
  'card.edited': 'edited the card',
  'card.reordered': 'reordered the card',
  'comment.added': 'commented',
  'link.added': 'added the link',
  'link.removed': 'removed the link',
};

const SECTION_HEADING = 'text-xs font-semibold text-muted-foreground uppercase';

/** An unsent comment is kept: Escape in its box does nothing rather than lose the draft. */
const holdsDraft = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement && target.dataset.draft === 'comment' && target.value.trim() !== '';

/** Blurring first runs the description's save-on-blur before the panel goes. */
function blurActive() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * The open card. From `md` up it is a labelled region beside the board; below, a full-width
 * modal sheet over it. Either way it takes focus when it opens, Escape closes it, and the board
 * puts focus back on the card's tile.
 */
export function CardPanel(props: {
  card: CardDetail | null;
  columns: Column[];
  /** The board's move failure, repeated in the sheet, which hides the board. */
  failure: string | null;
  onMove: (columnId: string) => void;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { card } = props;
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const ids = { title: useId(), column: useId(), description: useId(), comment: useId(), error: useId() };

  // Focus goes to the title once the card has loaded, so a screen reader reads the card's name.
  const loaded = card !== null;
  useEffect(() => {
    if (loaded) heading.current?.focus();
  }, [loaded]);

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
      await editCard(supabase, card.id, { description });
      setDescription(null);
      setError(null);
      notifySuccess('Description saved.');
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Beside the board, Escape closes the panel wherever focus is on the page, unless something
  // nearer used it. The sheet handles its own Escape, through the same draft rule.
  // From md up the panel sits beside the board; below, it is a sheet.
  const wide = !useIsMobile();
  const close = useEffectEvent(() => props.onClose());

  // Crossing the breakpoint remounts the panel's content, which drops focus without a blur: the
  // description is saved and focus goes back to the title.
  const layout = useRef(wide);
  const relayout = useEffectEvent(() => {
    void saveDescription();
    heading.current?.focus();
  });
  useEffect(() => {
    if (wide === layout.current) return;
    layout.current = wide;
    relayout();
  }, [wide]);

  useEffect(() => {
    if (!wide) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (holdsDraft(event.target)) return;
      blurActive();
      close();
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [wide]);

  const title = (
    <h2
      id={ids.title}
      aria-busy={!loaded}
      ref={heading}
      tabIndex={-1}
      className="min-w-0 rounded-sm text-base font-semibold break-words outline-none"
    >
      {card?.title ?? 'Loading the card…'}
    </h2>
  );

  const frame = (children: ReactNode) =>
    wide ? (
      <aside aria-labelledby={ids.title} className="flex w-[28rem] shrink-0 flex-col border-l bg-card">
        {children}
      </aside>
    ) : (
      <Sheet
        open
        onOpenChange={(open, details) => {
          if (open) return;
          const key = details.reason === 'escape-key' ? (details.event as KeyboardEvent) : null;
          if (key && (key.isComposing || holdsDraft(key.target))) return details.cancel();
          blurActive();
          props.onClose();
        }}
      >
        <SheetContent
          side="right"
          showCloseButton={false}
          aria-labelledby={ids.title}
          className="gap-0 bg-card text-base text-card-foreground data-[side=right]:w-full data-[side=right]:sm:max-w-none"
          initialFocus={heading}
          // The board returns focus to the card's tile itself, after the route changes.
          finalFocus={false}
        >
          {children}
        </SheetContent>
      </Sheet>
    );

  return frame(
    <>
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        {title}
        <Button variant="ghost" size="icon" aria-label="Close the card" onClick={props.onClose}>
          <X />
        </Button>
      </div>
      {!wide && props.failure && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {props.failure}
        </p>
      )}
      {error && (
        <p id={ids.error} role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {card && (
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <section className="space-y-2">
            <label htmlFor={ids.column} className={SECTION_HEADING}>
              Column
            </label>
            <Select
              value={card.column_id}
              items={props.columns.map((c) => ({ value: c.id, label: c.name }))}
              onValueChange={(columnId) => columnId && props.onMove(columnId)}
            >
              <SelectTrigger id={ids.column} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {props.columns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </section>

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
                data-draft="comment"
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
            <ul className="space-y-1.5 text-sm">
              {card.activity.map((a) => (
                <ActivityItem key={a.id} activity={a} columns={props.columns} />
              ))}
            </ul>
          </section>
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

function ActivityItem({ activity, columns }: { activity: Activity; columns: Column[] }) {
  const data = activity.data as { to?: string; owner?: string; repo?: string; ref?: string };
  const target =
    activity.kind === 'card.moved'
      ? columns.find((c) => c.id === data.to)?.name
      : activity.kind.startsWith('link.') && data.owner && data.repo && data.ref
        ? linkLabel({ owner: data.owner, repo: data.repo, ref: data.ref })
        : undefined;
  return (
    <li className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
      <Who name={activity.actor?.display_name} client={activity.client_name} />
      <span>
        {ACTIVITY[activity.kind] ?? activity.kind}
        {target ? `${activity.kind === 'card.moved' ? ' to' : ''} ${target}` : ''}
      </span>
      <time dateTime={activity.created_at} className="text-xs">
        · {when(activity.created_at)}
      </time>
    </li>
  );
}
