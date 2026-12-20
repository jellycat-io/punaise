import { Bot, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { addComment, editCard, type Activity, type CardDetail, type Column, type Comment } from '@/db/board.ts';
import { isHandoff } from '@/domain/handoff.ts';
import { supabase } from '@/lib/supabase.ts';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function Who({ name, client }: { name: string | undefined; client: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium">{name ?? 'someone'}</span>
      {client && (
        <Badge variant="outline" className="gap-1 border-agent/40 text-agent" title="Through an authorized MCP client">
          <Bot className="size-3" /> via {client}
        </Badge>
      )}
    </span>
  );
}

const ACTIVITY: Record<string, string> = {
  'card.created': 'pinned the card',
  'card.moved': 'moved the card',
  'card.edited': 'edited the card',
  'comment.added': 'commented',
};

export function CardPanel(props: {
  card: CardDetail | null;
  columns: Column[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { card } = props;
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [description, setDescription] = useState<string | null>(null);

  async function comment(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    try {
      if (!card) return;
      await addComment(supabase, card.id, body.trim());
      setBody('');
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
      await props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <aside className="flex w-[28rem] shrink-0 flex-col border-l bg-card" aria-label="Card">
      <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{card?.column?.name}</p>
          <h2 className="text-base font-semibold break-words">{card?.title ?? '…'}</h2>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={props.onClose}>
          <X />
        </Button>
      </div>
      {error && <p className="px-5 pt-3 text-sm text-destructive">{error}</p>}
      {card && (
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase">Description</h3>
            <Textarea
              value={description ?? card.description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => void saveDescription()}
              placeholder="What this card is about, and where it stands."
              rows={4}
            />
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase">Comments</h3>
            {card.comments.length === 0 && <p className="text-sm text-muted-foreground">No comment yet.</p>}
            <ul className="space-y-3">
              {card.comments.map((c) => (
                <CommentItem key={c.id} comment={c} />
              ))}
            </ul>
            <form className="space-y-2" onSubmit={(e) => void comment(e)}>
              <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment" rows={3} />
              <Button type="submit" size="sm" disabled={!body.trim()}>
                Comment
              </Button>
            </form>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase">Activity</h3>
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
        <span className="text-xs text-muted-foreground">{when(comment.created_at)}</span>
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
                  {items.map((item) => (
                    <li key={item} className="break-words">
                      {/^https?:\/\//.test(item) ? (
                        <a className="underline" href={item} target="_blank" rel="noreferrer">
                          {item}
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
      <span className="text-xs">· {when(activity.created_at)}</span>
    </li>
  );
}
