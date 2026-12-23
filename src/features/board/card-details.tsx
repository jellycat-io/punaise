// The card sheet's Details: priority, assignee, milestone, due date, the block with its reason, and
// labels. Each
// field saves on its own (the date and the reason when they lose focus) and says what changed
// through the polite live region, as reorders do, with no toast.
import { Plus, Tags } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  BLOCKED_REASON_MAX,
  LABELS_PER_CARD,
  PRIORITIES,
  setCardLabels,
  updateCard,
  type Card,
  type CardFields,
  type CardLabelRef,
  type Label,
  type Milestone,
  type Profile,
} from '@/db/board.ts';
import { formatDue } from '@/domain/due.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { LabelChip } from './label-chip.tsx';
import { labelsOf } from './labels.ts';
import { NewLabelForm } from './label-form.tsx';
import { cardFieldSave } from './board-bridge.ts';
import { PRIORITY_LABELS } from '@/domain/card-words.ts';

const NOBODY = 'nobody';
const NO_MILESTONE = 'none';
const milestoneLabel = (m: Milestone) => (m.closed_at === null ? m.name : `${m.name} (closed)`);
const FIELD_LABEL = 'text-sm font-medium';

export function CardDetails(props: {
  card: Card & { labels: CardLabelRef[] };
  members: Profile[];
  /** The workspace's label palette. */
  labels: Label[];
  /** The workspace's milestones: the open ones are offered, a closed one only shows when the card has it. */
  milestones: Milestone[];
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
    milestone: useId(),
    due: useId(),
    blocked: useId(),
    reason: useId(),
    labels: useId(),
    cap: useId(),
  };
  const [creating, setCreating] = useState(false);
  // Toggles still saving, by label id: the menu shows them at once and a second toggle reads them.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  // "Create label…" hands focus to the form it opens, not back to the menu's button.
  const toCreate = useRef(false);
  const labelsButton = useRef<HTMLButtonElement>(null);
  const labelName = useRef<HTMLInputElement>(null);
  const [due, setDue] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);

  // Saves run one after the other: a field's save on blur lands before the click that caused the
  // blur (the reason before the unblock, the typed date before Clear).
  const queue = useRef(Promise.resolve());
  function save(patch: CardFields, said: string): Promise<void> {
    return enqueue(() => updateCard(supabase, card.id, patch), said);
  }

  useEffect(() => {
    cardFieldSave.set({ cardId: card.id, save });
    return () => cardFieldSave.set(null);
  });

  function enqueue(change: () => Promise<unknown>, said: string): Promise<void> {
    const run = queue.current.then(() => write(change, said));
    queue.current = run;
    return run;
  }

  async function write(change: () => Promise<unknown>, said: string) {
    try {
      await change();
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
  // A closed milestone takes no new card, but the one this card keeps still shows as its value.
  const offered = props.milestones.filter((m) => m.closed_at === null || m.id === card.milestone_id);
  const chosen = labelsOf(card.labels, props.labels);
  const carries = (id: string) => pending[id] ?? card.labels.some((k) => k.label_id === id);
  const full = props.labels.filter((l) => carries(l.id)).length >= LABELS_PER_CARD;
  function toggle(label: Label, on: boolean) {
    setPending((p) => ({ ...p, [label.id]: on }));
    void enqueue(
      () => setCardLabels(supabase, card.id, on ? { add: [label.id] } : { remove: [label.id] }),
      on ? `Label ${label.name} added.` : `Label ${label.name} removed.`,
    ).then(() =>
      // A later toggle of the same label keeps its own pending value.
      setPending((p) => {
        if (p[label.id] !== on) return p;
        const { [label.id]: _done, ...rest } = p;
        return rest;
      }),
    );
  }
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

        <div className="space-y-1.5">
          <label htmlFor={ids.milestone} className={FIELD_LABEL}>
            Milestone
          </label>
          <Select
            value={card.milestone_id ?? NO_MILESTONE}
            items={[
              { value: NO_MILESTONE, label: 'None' },
              ...offered.map((m) => ({ value: m.id, label: milestoneLabel(m) })),
            ]}
            onValueChange={(value) => {
              if (!value || value === (card.milestone_id ?? NO_MILESTONE)) return;
              const milestone = props.milestones.find((m) => m.id === value);
              void save(
                { milestoneId: milestone ? milestone.id : null },
                milestone ? `Milestone set to ${milestone.name}.` : 'Milestone cleared.',
              );
            }}
          >
            <SelectTrigger id={ids.milestone} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_MILESTONE}>None</SelectItem>
              {offered.map((m) => (
                <SelectItem key={m.id} value={m.id} disabled={m.closed_at !== null}>
                  {milestoneLabel(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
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

        <div className="space-y-1.5 sm:col-span-2">
          <span id={ids.labels} className={`block ${FIELD_LABEL}`}>
            Labels
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {chosen.length === 0 ? (
              <span className="text-sm text-muted-foreground">None</span>
            ) : (
              <ul aria-labelledby={ids.labels} className="contents">
                {chosen.map((l) => (
                  <li key={l.id} className="contents">
                    <LabelChip label={l} />
                  </li>
                ))}
              </ul>
            )}
            <DropdownMenu
              onOpenChange={(open) => {
                if (open) toCreate.current = false;
              }}
            >
              <DropdownMenuTrigger render={<Button ref={labelsButton} variant="outline" size="sm" />}>
                <Tags aria-hidden="true" /> Edit labels
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" finalFocus={() => !toCreate.current}>
                {full && (
                  <DropdownMenuGroup>
                    <DropdownMenuLabel id={ids.cap} className="font-normal text-muted-foreground">
                      A card carries at most {LABELS_PER_CARD} labels.
                    </DropdownMenuLabel>
                  </DropdownMenuGroup>
                )}
                {props.labels.length === 0 ? (
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>No labels yet</DropdownMenuLabel>
                  </DropdownMenuGroup>
                ) : (
                  props.labels.map((l) => (
                    <DropdownMenuCheckboxItem
                      key={l.id}
                      checked={carries(l.id)}
                      // At the cap, a label not on the card waits until one comes off.
                      disabled={full && !carries(l.id)}
                      // The note is not an item, so arrowing never reaches it: each item it explains says it.
                      aria-describedby={full && !carries(l.id) ? ids.cap : undefined}
                      onCheckedChange={(on) => toggle(l, on)}
                    >
                      <LabelChip label={l} />
                    </DropdownMenuCheckboxItem>
                  ))
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={full}
                  onClick={() => {
                    toCreate.current = true;
                    setCreating(true);
                    // The form is in the page once React has rendered it; no animation is waited on.
                    requestAnimationFrame(() => labelName.current?.focus());
                  }}
                >
                  <Plus aria-hidden="true" /> Create label…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Popover open={creating} onOpenChange={setCreating}>
              <PopoverContent anchor={labelsButton} align="start" initialFocus={labelName} finalFocus={labelsButton}>
                <PopoverHeader>
                  <PopoverTitle>Create a label</PopoverTitle>
                </PopoverHeader>
                <NewLabelForm
                  compact
                  workspaceId={card.workspace_id}
                  nameRef={labelName}
                  onCreated={async (label) => {
                    setCreating(false);
                    await enqueue(
                      () => setCardLabels(supabase, card.id, { add: [label.id] }),
                      `Label ${label.name} created and added.`,
                    );
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>
    </section>
  );
}
