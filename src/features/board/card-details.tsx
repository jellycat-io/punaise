// The card sheet's Details: priority, assignee, due date and the block with its reason. Each
// field saves on its own (the date and the reason when they lose focus) and says what changed
// through the polite live region, as reorders do, with no toast.
import { useId, useRef, useState } from 'react';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { BLOCKED_REASON_MAX, PRIORITIES, updateCard, type Card, type CardFields, type Profile } from '@/db/board.ts';
import { formatDue } from '@/domain/due.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { PRIORITY_LABELS } from './priority.ts';

const NOBODY = 'nobody';
const FIELD_LABEL = 'text-sm font-medium';

export function CardDetails(props: {
  card: Card;
  members: Profile[];
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  onChanged: () => Promise<void>;
  /** The database's refusal, shown by the sheet; null clears it. */
  onError: (message: string | null) => void;
}) {
  const { card } = props;
  const ids = {
    heading: useId(),
    priority: useId(),
    assignee: useId(),
    due: useId(),
    blocked: useId(),
    reason: useId(),
  };
  const [due, setDue] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);

  // Saves run one after the other: a field's save on blur lands before the click that caused the
  // blur (the reason before the unblock, the typed date before Clear).
  const queue = useRef(Promise.resolve());
  function save(patch: CardFields, said: string): Promise<void> {
    const run = queue.current.then(() => write(patch, said));
    queue.current = run;
    return run;
  }

  async function write(patch: CardFields, said: string) {
    try {
      await updateCard(supabase, card.id, patch);
      props.onError(null);
      announceSuccess(said);
      await props.onChanged();
    } catch (e) {
      props.onError((e as Error).message);
    }
  }

  /** `partial`: the field holds part of a date, which the browser reports as no date at all. */
  async function saveDue(partial: boolean) {
    if (due === null && !partial) return;
    setDue(null);
    if (partial) return props.onError('Choose a whole date, or use Clear to remove it.');
    const next = due || null;
    if (next === card.due_on) return;
    await save({ dueOn: next }, next ? `Due date set to ${formatDue(next, props.today)}.` : 'Due date cleared.');
  }

  async function saveReason() {
    if (reason === null) return;
    const next = reason.trim() || null;
    setReason(null);
    if (next === card.blocked_reason) return;
    await save({ blockedReason: next }, next ? 'Block reason saved.' : 'Block reason cleared.');
  }

  const people = props.members.map((m) => ({ value: m.id, label: m.display_name }));
  return (
    <section className="space-y-3" aria-labelledby={ids.heading}>
      <h3 id={ids.heading} className="text-xs font-semibold text-muted-foreground uppercase">
        Details
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={ids.priority} className={FIELD_LABEL}>
            Priority
          </label>
          <Select
            value={card.priority}
            items={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))}
            onValueChange={(value) => {
              if (!value || value === card.priority) return;
              void save({ priority: value }, `Priority set to ${PRIORITY_LABELS[value]}.`);
            }}
          >
            <SelectTrigger id={ids.priority} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={ids.assignee} className={FIELD_LABEL}>
            Assignee
          </label>
          <Select
            value={card.assignee_id ?? NOBODY}
            items={[{ value: NOBODY, label: 'Nobody' }, ...people]}
            onValueChange={(value) => {
              if (!value || value === (card.assignee_id ?? NOBODY)) return;
              const member = props.members.find((m) => m.id === value);
              void save(
                { assigneeId: member ? member.id : null },
                member ? `Assigned to ${member.display_name}.` : 'Unassigned.',
              );
            }}
          >
            <SelectTrigger id={ids.assignee} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>Nobody</SelectItem>
              {props.members.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  <MemberAvatar size="sm" name={m.display_name} avatarUrl={m.avatar_url} />
                  {m.display_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor={ids.due} className={FIELD_LABEL}>
            Due date
          </label>
          <div className="flex gap-2">
            <Input
              id={ids.due}
              type="date"
              className="w-auto"
              value={due ?? card.due_on ?? ''}
              onChange={(e) => setDue(e.target.value)}
              onBlur={(e) => void saveDue(e.currentTarget.validity.badInput)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void saveDue(e.currentTarget.validity.badInput);
              }}
            />
            {card.due_on && (
              <Button
                variant="outline"
                onClick={() => {
                  setDue(null);
                  void save({ dueOn: null }, 'Due date cleared.');
                }}
              >
                Clear<span className="sr-only"> the due date</span>
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2 sm:col-span-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={ids.blocked}
              // Base UI puts the id on its hidden input, so the label names the checkbox by id.
              aria-labelledby={`${ids.blocked}-label`}
              checked={card.blocked_at !== null}
              onCheckedChange={(checked) =>
                void save({ blocked: checked }, checked ? 'Card marked blocked.' : 'Card unblocked.')
              }
            />
            <label id={`${ids.blocked}-label`} htmlFor={ids.blocked} className={FIELD_LABEL}>
              Blocked
            </label>
          </div>
          {card.blocked_at !== null && (
            <div className="space-y-1.5">
              <label htmlFor={ids.reason} className={FIELD_LABEL}>
                Why it is blocked <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Textarea
                id={ids.reason}
                value={reason ?? card.blocked_reason ?? ''}
                onChange={(e) => setReason(e.target.value)}
                onBlur={() => void saveReason()}
                maxLength={BLOCKED_REASON_MAX}
                rows={2}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
