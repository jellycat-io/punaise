// The board's filter row: a search field, the Filter menu (labels, priority, blocked, assignee,
// due) and the Sort select, then a chip for each filter on, each removable, and Clear filters.
// The view lives in the URL; this only reads it and asks for a new one.
import { ListFilter, X } from 'lucide-react';
import { useId, useRef, type RefObject } from 'react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Label, Profile } from '@/db/board.ts';
import { EMPTY_VIEW, PRIORITY_ORDER, SORTS, type CardView, type DueFilter } from '@/domain/card-filter.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { PRIORITY_LABELS } from './priority.ts';
import { SORT_LABELS } from './sort.ts';

const DUE_LABELS: Record<DueFilter, string> = { overdue: 'Overdue', week: 'Due this week', none: 'No due date' };
const ANY = 'any';

/** How a change reaches the URL: `replace` for the keystrokes after a search's first. */
export type ViewChange = (view: CardView, options?: { replace?: boolean }) => void;

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

/** One chip per filter on, each with the view it leaves when removed. */
function chipsOf(view: CardView, labels: Label[], members: Profile[], me: string) {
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
  for (const p of view.priorities)
    chips.push({
      key: `priority-${p}`,
      text: `Priority: ${PRIORITY_LABELS[p]}`,
      without: { ...view, priorities: view.priorities.filter((x) => x !== p) },
    });
  if (view.blocked) chips.push({ key: 'blocked', text: 'Blocked', without: { ...view, blocked: false } });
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
  members: Profile[];
  me: string;
  onChange: ViewChange;
  searchField: RefObject<HTMLInputElement | null>;
}) {
  const { view, onChange } = props;
  const ids = { search: useId(), sort: useId(), chips: useId() };
  // The first keystroke of a search pushes a history entry; the rest replace it, so Back clears
  // the search in one step. Leaving the field ends the run.
  const typing = useRef(false);
  // The text this field last wrote: a search the URL changed under it (Back) starts a new run.
  const wrote = useRef(view.q);
  const chipRow = useRef<HTMLUListElement>(null);
  const chips = chipsOf(view, props.labels, props.members, props.me);
  const others = props.members.filter((m) => m.id !== props.me);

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
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={ids.search} className="sr-only">
          Filter cards
        </label>
        <Input
          id={ids.search}
          ref={props.searchField}
          type="search"
          placeholder="Filter cards"
          className="w-full sm:w-64"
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
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <ListFilter aria-hidden="true" /> Filter
            {chips.length > 0 && (
              <span className="text-muted-foreground">
                <span aria-hidden="true">· </span>
                {chips.length}
                <span className="sr-only"> on</span>
              </span>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-[min(32rem,var(--available-height))] w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Labels</DropdownMenuLabel>
              {props.labels.length === 0 && <DropdownMenuItem disabled>No labels yet</DropdownMenuItem>}
              {props.labels.map((l) => (
                <DropdownMenuCheckboxItem
                  key={l.id}
                  checked={view.labels.includes(l.id)}
                  onCheckedChange={(on) => onChange({ ...view, labels: toggle(view.labels, l.id, on) })}
                >
                  <span aria-hidden="true" className={`size-2 rounded-full ${LABEL_CLASSES[l.color].dot}`} />
                  {l.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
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
          <SelectTrigger id={ids.sort} size="sm" className="w-36">
            <span className="text-muted-foreground" aria-hidden="true">
              Sort:
            </span>
            <SelectValue />
          </SelectTrigger>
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
      {view.sort !== 'manual' && (
        <p className="text-sm text-muted-foreground">
          Sorted by {SORT_LABELS[view.sort].toLowerCase()}. Choose Manual to reorder.
        </p>
      )}
    </div>
  );
}
