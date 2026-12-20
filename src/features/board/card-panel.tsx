import { Bot, X } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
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
import { isHandoff } from '@/domain/handoff.ts';
import { supabase } from '@/lib/supabase.ts';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function Who({ name, client }: { name: string | undefined; client: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium">{name ?? 'a deleted user'}</span>
      {client && (
        <Badge variant="outline" className="gap-1 border-agent/40 text-agent" title="Through an authorized MCP client">
          <Bot className="size-3" aria-hidden="true" /> via {client}
        </Badge>
      )}
    </span>
  );
}

const ACTIVITY: Record<string, string> = {
  'card.created': 'pinned the card',
  'card.moved': 'moved the card',
  'card.edited': 'edited the card',
  'card.reordered': 'reordered the card',
  'comment.added': 'commented',
};

const SECTION_HEADING = 'text-xs font-semibold text-muted-foreground uppercase';

/**
 * The open card, as a labelled region beside the board. It takes focus when it opens and
 * Escape closes it; the board puts focus back on the card's tile.
 */
export function CardPanel(props: {
  card: CardDetail | null;
  columns: Column[];
  onMove: (columnId: string) => void;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { card } = props;
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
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
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Escape closes the panel wherever focus is on the page, unless something nearer used it.
  const close = useEffectEvent(() => props.onClose());
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      // An unsent comment is kept: Escape in its box does nothing rather than lose the draft.
      const target = event.target;
      if (target instanceof HTMLTextAreaElement && target.dataset.draft === 'comment' && target.value.trim()) return;
      // Blurring first runs the description's save-on-blur before the panel goes.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      close();
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, []);

  return (
    <aside
      aria-labelledby={ids.title}
      className="flex shrink-0 flex-col border-l bg-card max-sm:fixed max-sm:inset-0 max-sm:z-10 sm:w-[28rem]"
    >
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <h2
          id={ids.title}
          aria-busy={!loaded}
          ref={heading}
          tabIndex={-1}
          className="min-w-0 rounded-sm text-base font-semibold break-words outline-none"
        >
          {card?.title ?? 'Loading the card…'}
        </h2>
        <Button variant="ghost" size="icon" aria-label="Close the card" onClick={props.onClose}>
          <X />
        </Button>
      </div>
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
            <NativeSelect id={ids.column} value={card.column_id} onChange={(e) => props.onMove(e.target.value)}>
              {props.columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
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
    </aside>
  );
}

function CommentItem({ comment }: { comment: Comment }) {
  const handoff = comment.kind === 'handoff' && isHandoff(comment.data) ? comment.data : null;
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
          <p className="whitespace-pre-wrap">{comment.body.split('\n\n')[0]}</p>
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
            <p>{handoff.next}</p>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap">{comment.body}</p>
      )}
    </li>
  );
}

function ActivityItem({ activity, columns }: { activity: Activity; columns: Column[] }) {
  const to = (activity.data as { to?: string }).to;
  const target = activity.kind === 'card.moved' ? columns.find((c) => c.id === to)?.name : undefined;
  return (
    <li className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
      <Who name={activity.actor?.display_name} client={activity.client_name} />
      <span>
        {ACTIVITY[activity.kind] ?? activity.kind}
        {target ? ` to ${target}` : ''}
      </span>
      <time dateTime={activity.created_at} className="text-xs">
        · {when(activity.created_at)}
      </time>
    </li>
  );
}
