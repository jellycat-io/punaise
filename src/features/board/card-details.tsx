// The card sheet's properties: label-left rows for priority, assignee, milestone, due date and
// labels, and the block with its reason, which sits with the dependencies. Each field saves on its
// own (the date and the reason when they lose focus) and says what changed through the polite live
// region, as reorders do, with no toast. Every save is a write of the card, in its one order (card-saver.ts).
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import { MultiSelect } from '@/components/multi-select';
import { Tip } from '@/components/tip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  BLOCKED_REASON_MAX,
  LABELS_PER_CARD,
  PRIORITIES,
  setCardLabels,
  type Card,
  type CardLabelRef,
  type Label,
  type Milestone,
  type Profile,
} from '@/db/board.ts';
import { formatDue } from '@/domain/due.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { supabase } from '@/lib/supabase.ts';
import { NewLabelForm } from './label-form.tsx';
import type { CardSaver } from './card-saver.ts';
import { priorityLabel } from '@/domain/card-words.ts';

const NOBODY = 'nobody';
const NO_MILESTONE = 'none';

/** One property: its name on the left, its control on the right. */
export function PropertyRow(props: { label: ReactNode; htmlFor?: string; top?: boolean; children: ReactNode }) {
  const nameId = useId();
  // A row whose controls have no single field names them as a group instead.
  const name = props.htmlFor ? (
    <label htmlFor={props.htmlFor} className="text-sm text-muted-foreground">
      {props.label}
    </label>
  ) : (
    <span id={nameId} className="text-sm text-muted-foreground">
      {props.label}
    </span>
  );
  return (
    <div
      role={props.htmlFor ? undefined : 'group'}
      aria-labelledby={props.htmlFor ? undefined : nameId}
      className={`grid grid-cols-[5rem_minmax(0,1fr)] gap-x-2 ${props.top ? 'items-start [&>:first-child]:pt-1' : 'items-center'}`}
    >
      {name}
      <div className="min-w-0">{props.children}</div>
    </div>
  );
}

export function CardDetails(props: {
  card: Card & { labels: CardLabelRef[] };
  members: Profile[];
  /** The workspace's label palette. */
  labels: Label[];
  /** The workspace's milestones: the open ones are offered, a closed one only shows when the card has it. */
  milestones: Milestone[];
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  saver: CardSaver;
  /** The database's refusal, shown by the sheet; null clears it. */
  onError: (message: string | null) => void;
}) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { card, saver } = props;
  const { save, enqueue } = saver;
  const milestoneLabel = (m: Milestone) =>
    m.closed_at === null ? m.name : t('details.milestoneClosed', { name: m.name });
  const ids = {
    priority: useId(),
    assignee: useId(),
    milestone: useId(),
    due: useId(),
    labels: useId(),
    cap: useId(),
  };
  const [creating, setCreating] = useState(false);
  // Toggles still saving, by label id: the picker shows them at once and a second toggle reads them.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const labelsButton = useRef<HTMLButtonElement>(null);
  const labelName = useRef<HTMLInputElement>(null);
  const [due, setDue] = useState<string | null>(null);

  /** `partial`: the field holds part of a date, which the browser reports as no date at all. */
  async function saveDue(partial: boolean) {
    if (due === null && !partial) return;
    setDue(null);
    if (partial) return props.onError(t('details.dueWhole'));
    const next = due || null;
    if (next === card.due_on) return;
    await save(
      { dueOn: next },
      next ? t('details.dueSet', { date: formatDue(tw, next, props.today) }) : t('details.dueCleared'),
    );
  }

  const people = props.members.map((m) => ({ value: m.id, label: m.display_name }));
  // A closed milestone takes no new card, but the one this card keeps still shows as its value.
  const offered = props.milestones.filter((m) => m.closed_at === null || m.id === card.milestone_id);
  const carries = (id: string) => pending[id] ?? card.labels.some((k) => k.label_id === id);
  const full = props.labels.filter((l) => carries(l.id)).length >= LABELS_PER_CARD;
  function toggle(label: Label, on: boolean) {
    setPending((p) => ({ ...p, [label.id]: on }));
    void enqueue(
      () => setCardLabels(supabase, card.id, on ? { add: [label.id] } : { remove: [label.id] }),
      t(on ? 'details.labelAdded' : 'details.labelRemoved', { name: label.name }),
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
    <>
      <PropertyRow label={t('details.priority')} htmlFor={ids.priority}>
        <Select
          value={card.priority}
          items={PRIORITIES.map((p) => ({ value: p, label: priorityLabel(tw, p) }))}
          onValueChange={(value) => {
            if (!value || value === card.priority) return;
            void save({ priority: value }, t('details.prioritySet', { priority: priorityLabel(tw, value) }));
          }}
        >
          <SelectTrigger id={ids.priority} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p}>
                {priorityLabel(tw, p)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PropertyRow>

      <PropertyRow label={t('details.assignee')} htmlFor={ids.assignee}>
        <Select
          value={card.assignee_id ?? NOBODY}
          items={[{ value: NOBODY, label: t('details.nobody') }, ...people]}
          onValueChange={(value) => {
            if (!value || value === (card.assignee_id ?? NOBODY)) return;
            const member = props.members.find((m) => m.id === value);
            void save(
              { assigneeId: member ? member.id : null },
              member ? t('details.assigned', { name: member.display_name }) : t('details.unassigned'),
            );
          }}
        >
          <SelectTrigger id={ids.assignee} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOBODY}>{t('details.nobody')}</SelectItem>
            {props.members.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <MemberAvatar size="sm" name={m.display_name} avatarUrl={m.avatar_url} />
                {m.display_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PropertyRow>

      <PropertyRow label={t('details.milestone')} htmlFor={ids.milestone}>
        <Select
          value={card.milestone_id ?? NO_MILESTONE}
          items={[
            { value: NO_MILESTONE, label: t('details.noMilestone') },
            ...offered.map((m) => ({ value: m.id, label: milestoneLabel(m) })),
          ]}
          onValueChange={(value) => {
            if (!value || value === (card.milestone_id ?? NO_MILESTONE)) return;
            const milestone = props.milestones.find((m) => m.id === value);
            void save(
              { milestoneId: milestone ? milestone.id : null },
              milestone ? t('details.milestoneSet', { name: milestone.name }) : t('details.milestoneCleared'),
            );
          }}
        >
          <SelectTrigger id={ids.milestone} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_MILESTONE}>{t('details.noMilestone')}</SelectItem>
            {offered.map((m) => (
              <SelectItem key={m.id} value={m.id} disabled={m.closed_at !== null}>
                {milestoneLabel(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PropertyRow>

      <PropertyRow label={t('details.due')} htmlFor={ids.due}>
        <div className="flex items-center gap-1">
          <Input
            id={ids.due}
            type="date"
            className="h-7 min-w-0 flex-1 text-sm"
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
            <Tip
              label={t('details.clearDue')}
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('details.clearDue')}
                  onClick={() => {
                    setDue(null);
                    void save({ dueOn: null }, t('details.dueCleared'));
                  }}
                />
              }
            >
              <X aria-hidden="true" />
            </Tip>
          )}
        </div>
      </PropertyRow>

      <PropertyRow label={t('details.labels')} htmlFor={ids.labels} top>
        <div className="space-y-1.5">
          <MultiSelect
            id={ids.labels}
            options={props.labels.map((l) => ({
              value: l.id,
              label: l.name,
              mark: (
                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${LABEL_CLASSES[l.color].dot}`} />
              ),
              // At the cap, a label not on the card waits until one comes off.
              disabled: full && !carries(l.id),
            }))}
            value={props.labels.filter((l) => carries(l.id)).map((l) => l.id)}
            onChange={(next) => {
              for (const l of props.labels) {
                const on = next.includes(l.id);
                if (on !== carries(l.id)) toggle(l, on);
              }
            }}
            count={(n) => (n === 0 ? t('details.labelsNone') : t('details.labelsCount', { count: n }))}
            placeholder={t('details.searchLabels')}
            empty={props.labels.length === 0 ? t('details.noLabels') : t('details.noLabelMatch')}
            describedBy={full ? ids.cap : undefined}
            disabledBy={ids.cap}
          />
          {full && (
            <p id={ids.cap} className="text-sm text-muted-foreground">
              {t('details.labelsCap', { max: LABELS_PER_CARD })}
            </p>
          )}
          <Button ref={labelsButton} variant="outline" size="sm" disabled={full} onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" /> {t('details.newLabel')}
          </Button>
          <Popover open={creating} onOpenChange={setCreating}>
            <PopoverContent
              anchor={labelsButton}
              align="start"
              initialFocus={labelName}
              // Back to the labels field: the new label may fill the card, which disables "New label".
              finalFocus={() => document.getElementById(ids.labels)}
            >
              <PopoverHeader>
                <PopoverTitle>{t('details.createLabel')}</PopoverTitle>
              </PopoverHeader>
              <NewLabelForm
                compact
                workspaceId={card.workspace_id}
                nameRef={labelName}
                onCreated={async (label) => {
                  setCreating(false);
                  await enqueue(
                    () => setCardLabels(supabase, card.id, { add: [label.id] }),
                    t('details.labelCreated', { name: label.name }),
                  );
                }}
              />
            </PopoverContent>
          </Popover>
        </div>
      </PropertyRow>
    </>
  );
}

/** The card's own block: Blocked, and why while it is, shown with the dependencies. */
export function CardBlock({ card, saver }: { card: Card; saver: CardSaver }) {
  const { t } = useTranslation('card');
  const ids = { blocked: useId(), reason: useId() };
  const [reason, setReason] = useState<string | null>(null);

  async function saveReason() {
    if (reason === null) return;
    const next = reason.trim() || null;
    setReason(null);
    if (next === card.blocked_reason) return;
    await saver.save({ blockedReason: next }, next ? t('block.reasonSaved') : t('block.reasonCleared'));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Checkbox
          id={ids.blocked}
          // Base UI puts the id on its hidden input, so the label names the checkbox by id.
          aria-labelledby={`${ids.blocked}-label`}
          checked={card.blocked_at !== null}
          onCheckedChange={(checked) =>
            void saver.save({ blocked: checked }, checked ? t('block.marked') : t('block.unblocked'))
          }
        />
        <label id={`${ids.blocked}-label`} htmlFor={ids.blocked} className="text-sm font-medium">
          {t('block.blocked')}
        </label>
      </div>
      {card.blocked_at !== null && (
        <div className="space-y-1.5">
          <label htmlFor={ids.reason} className="text-sm font-medium">
            <Trans
              t={t}
              i18nKey="block.why"
              components={{ muted: <span className="font-normal text-muted-foreground" /> }}
            />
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
  );
}
