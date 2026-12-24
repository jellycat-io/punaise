// The board's filter row: a search field, the Filter menu (milestone, priority, blocked, waiting,
// assignee, due, and labels picked in a popover it opens) and the Sort select, then a removable chip
// per filter on, Clear filters, and a filtered milestone's progress. It only reads the URL's view.
import { ArrowDownUp, ListFilter, Tags, X } from 'lucide-react';
import { useCallback, useId, useRef, useState, type RefObject } from 'react';
import { MultiSelect } from '@/components/multi-select';
import { Tip } from '@/components/tip';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Label, MilestoneWithProgress, Profile } from '@/db/board.ts';
import { milestoneDue, progressText } from '@/domain/milestone-words.ts';
import { EMPTY_VIEW, PRIORITY_ORDER, SORTS, type CardView, type DueFilter } from '@/domain/card-filter.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { DUE_LABELS, PRIORITY_LABELS, SORT_LABELS } from '@/domain/card-words.ts';

const ANY = 'any';

/** How a change reaches the URL: `replace` for the keystrokes after a search's first. */
export type ViewChange = (view: CardView, options?: { replace?: boolean }) => void;

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

/** One chip per filter on, each with the view it leaves when removed. */
function chipsOf(view: CardView, labels: Label[], milestones: MilestoneWithProgress[], members: Profile[], me: string) {
  const chips: { key: string; text: string; without: CardView }[] = [];
  if (view.q.trim()) chips.push({ key: 'q', text: `Text: ${view.q.trim()}`, without: { ...view, q: '' } });
  for (const id of view.labels) {
    const name = labels.find((l) => l.id === id)?.name ?? 'a deleted label';
    chips.push({
      key: `label-${id}`,
      text: `Label: ${name}`,
      without: { ...view, labels: view.labels.filter((l) => l !== id) },
    });
  }
  if (view.milestone) {
    const text =
      view.milestone === 'none'
        ? 'No milestone'
        : `Milestone: ${milestones.find((m) => m.id === view.milestone)?.name ?? 'deleted'}`;
    chips.push({ key: 'milestone', text, without: { ...view, milestone: null } });
  }
  for (const p of view.priorities)
    chips.push({
      key: `priority-${p}`,
      text: `Priority: ${PRIORITY_LABELS[p]}`,
      without: { ...view, priorities: view.priorities.filter((x) => x !== p) },
    });
  if (view.blocked) chips.push({ key: 'blocked', text: 'Blocked', without: { ...view, blocked: false } });
  if (view.waiting) chips.push({ key: 'waiting', text: 'Waiting on others', without: { ...view, waiting: false } });
  if (view.assignee) {
    const who =
      view.assignee === 'me' || view.assignee === me
        ? 'me'
        : view.assignee === 'none'
          ? 'nobody'
          : (members.find((m) => m.id === view.assignee)?.display_name ?? 'a former member');
    chips.push({ key: 'assignee', text: `Assigned to ${who}`, without: { ...view, assignee: null } });
  }
  if (view.due)
    chips.push({
      key: 'due',
      text: `Due: ${DUE_LABELS[view.due].replace(/^Due /, '')}`,
      without: { ...view, due: null },
    });
  return chips;
}

export function BoardFilter(props: {
  view: CardView;
  labels: Label[];
  milestones: MilestoneWithProgress[];
  members: Profile[];
  me: string;
  /** The viewer's local date, `YYYY-MM-DD`, for the milestone's due date. */
  today: string;
  /** Whether the workspace has a done column: without one, progress says so. */
  hasDone: boolean;
  onChange: ViewChange;
  searchField: RefObject<HTMLInputElement | null>;
}) {
  const { view, onChange } = props;
  const ids = { search: useId(), sort: useId(), chips: useId(), labels: useId() };
  const [pickingLabels, setPickingLabels] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  // Focus goes to the search inside the labels picker when it opens.
  const labelField = useCallback(() => document.getElementById(ids.labels), [ids.labels]);
  // The first keystroke of a search pushes a history entry; the rest replace it, so Back clears
  // the search in one step. Leaving the field ends the run.
  const typing = useRef(false);
  // The text this field last wrote: a search the URL changed under it (Back) starts a new run.
  const wrote = useRef(view.q);
  const chipRow = useRef<HTMLUListElement>(null);
  const chips = chipsOf(view, props.labels, props.milestones, props.members, props.me);
  const open = props.milestones.filter((m) => m.closed_at === null);
  const closed = props.milestones.filter((m) => m.closed_at !== null);
  const shown = view.milestone ? props.milestones.find((m) => m.id === view.milestone) : undefined;
  const others = props.members.filter((m) => m.id !== props.me);
  const known = new Set(props.labels.map((l) => l.id));
  const picked = view.labels.filter((id) => known.has(id)).length;

  function removeChip(at: number) {
    const chip = chips[at];
    if (!chip) return;
    onChange(chip.without);
    // Focus goes to the chip that takes its place, or the one before, or the search field.
    requestAnimationFrame(() => {
      const left = chipRow.current?.querySelectorAll<HTMLElement>('[data-filter-chip]') ?? [];
      (left[at] ?? left[at - 1] ?? props.searchField.current)?.focus();
    });
  }

  return (
    <div className="space-y-2 px-6 pb-3">
      {/* One row that never wraps: the field takes the room, filter and sort are icons. */}
      <div className="flex items-center gap-2">
        <label htmlFor={ids.search} className="sr-only">
          Filter cards
        </label>
        <Input
          id={ids.search}
          ref={props.searchField}
          type="search"
          placeholder="Filter cards"
          className="min-w-0 flex-1 sm:max-w-64"
          value={view.q}
          autoComplete="off"
          onChange={(e) => {
            onChange({ ...view, q: e.target.value }, { replace: typing.current && view.q === wrote.current });
            typing.current = true;
            wrote.current = e.target.value;
          }}
          onBlur={() => {
            typing.current = false;
          }}
        />
        <DropdownMenu>
          <Tip
            label="Filter"
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={filterButton}
                    variant="outline"
                    size="icon"
                    className="relative shrink-0"
                    aria-label={chips.length ? `Filter, ${chips.length} on` : 'Filter'}
                  />
                }
              />
            }
          >
            <ListFilter aria-hidden="true" />
            {chips.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-medium text-primary-foreground"
              >
                {chips.length}
              </span>
            )}
          </Tip>
          <DropdownMenuContent className="max-h-[min(32rem,var(--available-height))] w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Labels</DropdownMenuLabel>
              {props.labels.length === 0 ? (
                <DropdownMenuItem disabled>No labels yet</DropdownMenuItem>
              ) : (
                // A search over the labels does not fit in a menu, so it opens beside it.
                <DropdownMenuItem onClick={() => setPickingLabels(true)}>
                  <Tags aria-hidden="true" />
                  {picked === 0 ? 'Pick labels…' : `Pick labels (${picked} on)…`}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={view.milestone ?? ANY}
              onValueChange={(value: string) => onChange({ ...view, milestone: value === ANY ? null : value })}
            >
              <DropdownMenuLabel>Milestone</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>Any</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
              {open.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.name}
                </DropdownMenuRadioItem>
              ))}
              {closed.length > 0 && (
                <DropdownMenuLabel className="font-normal text-muted-foreground">Closed</DropdownMenuLabel>
              )}
              {closed.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.name}
                  <span className="sr-only"> (closed)</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Priority</DropdownMenuLabel>
              {PRIORITY_ORDER.toReversed().map((p) => (
                <DropdownMenuCheckboxItem
                  key={p}
                  checked={view.priorities.includes(p)}
                  onCheckedChange={(on) => onChange({ ...view, priorities: toggle(view.priorities, p, on) })}
                >
                  {PRIORITY_LABELS[p]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Blocked</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={view.blocked}
                onCheckedChange={(on) => onChange({ ...view, blocked: on })}
              >
                Blocked only
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={view.waiting}
                onCheckedChange={(on) => onChange({ ...view, waiting: on })}
              >
                Waiting on others
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={view.assignee === props.me ? 'me' : (view.assignee ?? ANY)}
              onValueChange={(value: string) => onChange({ ...view, assignee: value === ANY ? null : value })}
            >
              <DropdownMenuLabel>Assignee</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>Anyone</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="me">Me</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">Nobody</DropdownMenuRadioItem>
              {others.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.display_name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={view.due ?? ANY}
              onValueChange={(value: string) => onChange({ ...view, due: value === ANY ? null : (value as DueFilter) })}
            >
              <DropdownMenuLabel>Due</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>Any time</DropdownMenuRadioItem>
              {(Object.keys(DUE_LABELS) as DueFilter[]).map((d) => (
                <DropdownMenuRadioItem key={d} value={d}>
                  {DUE_LABELS[d]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Popover open={pickingLabels} onOpenChange={setPickingLabels}>
          <PopoverContent anchor={filterButton} align="end" initialFocus={labelField} finalFocus={filterButton}>
            <PopoverHeader>
              <PopoverTitle render={<label htmlFor={ids.labels} />}>Filter by labels</PopoverTitle>
            </PopoverHeader>
            <MultiSelect
              id={ids.labels}
              options={props.labels.map((l) => ({
                value: l.id,
                label: l.name,
                mark: (
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${LABEL_CLASSES[l.color].dot}`} />
                ),
              }))}
              value={view.labels}
              // A deleted label's filter is not an option; it stays until its own chip removes it.
              onChange={(labels) =>
                onChange({ ...view, labels: [...view.labels.filter((id) => !known.has(id)), ...labels] })
              }
              count={(n) => (n === 0 ? 'Any label' : n === 1 ? '1 label on' : `${n} labels on`)}
              placeholder="Search labels"
              empty="No label matches."
            />
          </PopoverContent>
        </Popover>
        <label htmlFor={ids.sort} className="sr-only">
          Sort cards
        </label>
        <Select
          value={view.sort}
          items={SORTS.map((s) => ({ value: s, label: SORT_LABELS[s] }))}
          onValueChange={(value) => {
            if (value && value !== view.sort) onChange({ ...view, sort: value });
          }}
        >
          <Tip
            label={`Sort cards: ${SORT_LABELS[view.sort]}`}
            render={<SelectTrigger id={ids.sort} className="shrink-0 px-2" />}
          >
            <ArrowDownUp aria-hidden="true" />
            <SelectValue className="sr-only" />
          </Tip>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s} value={s}>
                {SORT_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={ids.chips} className="sr-only">
            Filters on
          </h2>
          <ul ref={chipRow} aria-labelledby={ids.chips} className="flex flex-wrap gap-2">
            {chips.map((chip, at) => (
              <li key={chip.key}>
                <Button
                  data-filter-chip
                  variant="secondary"
                  size="sm"
                  aria-label={`Remove filter ${chip.text}`}
                  onClick={() => removeChip(at)}
                >
                  {chip.text}
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange({ ...EMPTY_VIEW, sort: view.sort });
              requestAnimationFrame(() => props.searchField.current?.focus());
            }}
          >
            Clear filters
          </Button>
        </div>
      )}
      {shown && (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{shown.name}</span>
          {shown.closed_at !== null && ' (closed)'}
          {' · '}
          {progressText(shown, props.hasDone)}
          {milestoneDue(shown, props.today) && ` · ${milestoneDue(shown, props.today)}`}
        </p>
      )}
      {view.sort !== 'manual' && (
        <p className="text-sm text-muted-foreground">
          Sorted by {SORT_LABELS[view.sort].toLowerCase()}. Choose Manual to reorder.
        </p>
      )}
    </div>
  );
}
