// The board's filter row: a search field, the Filter menu (milestone, priority, blocked, waiting,
// assignee, due, and labels picked in a popover it opens) and the Sort select, then a removable chip
// per filter on, Clear filters, and a filtered milestone's progress. It only reads the URL's view.
import { ArrowDownUp, ListFilter, Tags, X } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useCallback, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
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
import { DUES, EMPTY_VIEW, PRIORITY_ORDER, SORTS, type CardView, type DueFilter } from '@/domain/card-filter.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { dueLabel, priorityLabel, sortLabel } from '@/domain/card-words.ts';

const ANY = 'any';

/** How a change reaches the URL: `replace` for the keystrokes after a search's first. */
export type ViewChange = (view: CardView, options?: { replace?: boolean }) => void;

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

/** One chip per filter on, each with the view it leaves when removed. */
function chipsOf(
  t: TFunction<'board'>,
  tw: TFunction<'words'>,
  view: CardView,
  labels: Label[],
  milestones: MilestoneWithProgress[],
  members: Profile[],
  me: string,
) {
  const chips: { key: string; text: string; without: CardView }[] = [];
  if (view.q.trim())
    chips.push({ key: 'q', text: t('filter.chip.text', { q: view.q.trim() }), without: { ...view, q: '' } });
  for (const id of view.labels) {
    const name = labels.find((l) => l.id === id)?.name ?? t('filter.chip.deletedLabel');
    chips.push({
      key: `label-${id}`,
      text: t('filter.chip.label', { name }),
      without: { ...view, labels: view.labels.filter((l) => l !== id) },
    });
  }
  if (view.milestone) {
    const text =
      view.milestone === 'none'
        ? t('filter.chip.noMilestone')
        : t('filter.chip.milestone', {
            name: milestones.find((m) => m.id === view.milestone)?.name ?? t('filter.chip.deletedMilestone'),
          });
    chips.push({ key: 'milestone', text, without: { ...view, milestone: null } });
  }
  for (const p of view.priorities)
    chips.push({
      key: `priority-${p}`,
      text: t('filter.chip.priority', { priority: priorityLabel(tw, p) }),
      without: { ...view, priorities: view.priorities.filter((x) => x !== p) },
    });
  if (view.blocked) chips.push({ key: 'blocked', text: t('filter.blocked'), without: { ...view, blocked: false } });
  if (view.waiting) chips.push({ key: 'waiting', text: t('filter.waiting'), without: { ...view, waiting: false } });
  if (view.assignee) {
    const who =
      view.assignee === 'me' || view.assignee === me
        ? t('filter.chip.me')
        : view.assignee === 'none'
          ? t('filter.chip.nobody')
          : (members.find((m) => m.id === view.assignee)?.display_name ?? t('filter.chip.formerMember'));
    chips.push({ key: 'assignee', text: t('filter.chip.assigned', { who }), without: { ...view, assignee: null } });
  }
  if (view.due)
    chips.push({
      key: 'due',
      text: t('filter.chip.due', { due: t(`filter.chip.dueValue.${view.due}`) }),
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
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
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
  const chips = chipsOf(t, tw, view, props.labels, props.milestones, props.members, props.me);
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
          {t('filter.search')}
        </label>
        <Input
          id={ids.search}
          ref={props.searchField}
          type="search"
          placeholder={t('filter.search')}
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
            label={t('filter.filter')}
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={filterButton}
                    variant="outline"
                    size="icon"
                    className="relative shrink-0"
                    aria-label={chips.length ? t('filter.filterOn', { count: chips.length }) : t('filter.filter')}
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
              <DropdownMenuLabel>{t('filter.labels')}</DropdownMenuLabel>
              {props.labels.length === 0 ? (
                <DropdownMenuItem disabled>{t('filter.noLabels')}</DropdownMenuItem>
              ) : (
                // A search over the labels does not fit in a menu, so it opens beside it.
                <DropdownMenuItem onClick={() => setPickingLabels(true)}>
                  <Tags aria-hidden="true" />
                  {picked === 0 ? t('filter.pickLabels') : t('filter.pickLabelsOn', { count: picked })}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={view.milestone ?? ANY}
              onValueChange={(value: string) => onChange({ ...view, milestone: value === ANY ? null : value })}
            >
              <DropdownMenuLabel>{t('filter.milestone')}</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>{t('filter.any')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">{t('filter.none')}</DropdownMenuRadioItem>
              {open.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.name}
                </DropdownMenuRadioItem>
              ))}
              {closed.length > 0 && (
                <DropdownMenuLabel className="font-normal text-muted-foreground">
                  {t('filter.closed')}
                </DropdownMenuLabel>
              )}
              {closed.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.name}
                  <span className="sr-only">{t('filter.closedSuffix')}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('filter.priority')}</DropdownMenuLabel>
              {PRIORITY_ORDER.toReversed().map((p) => (
                <DropdownMenuCheckboxItem
                  key={p}
                  checked={view.priorities.includes(p)}
                  onCheckedChange={(on) => onChange({ ...view, priorities: toggle(view.priorities, p, on) })}
                >
                  {priorityLabel(tw, p)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('filter.blocked')}</DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={view.blocked}
                onCheckedChange={(on) => onChange({ ...view, blocked: on })}
              >
                {t('filter.blockedOnly')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                checked={view.waiting}
                onCheckedChange={(on) => onChange({ ...view, waiting: on })}
              >
                {t('filter.waiting')}
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={view.assignee === props.me ? 'me' : (view.assignee ?? ANY)}
              onValueChange={(value: string) => onChange({ ...view, assignee: value === ANY ? null : value })}
            >
              <DropdownMenuLabel>{t('filter.assignee')}</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>{t('filter.anyone')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="me">{t('filter.me')}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="none">{t('filter.nobody')}</DropdownMenuRadioItem>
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
              <DropdownMenuLabel>{t('filter.due')}</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ANY}>{t('filter.anyTime')}</DropdownMenuRadioItem>
              {DUES.map((d) => (
                <DropdownMenuRadioItem key={d} value={d}>
                  {dueLabel(tw, d)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Popover open={pickingLabels} onOpenChange={setPickingLabels}>
          <PopoverContent anchor={filterButton} align="end" initialFocus={labelField} finalFocus={filterButton}>
            <PopoverHeader>
              <PopoverTitle render={<label htmlFor={ids.labels} />}>{t('filter.byLabels')}</PopoverTitle>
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
              count={(n) => (n === 0 ? t('filter.anyLabel') : t('filter.labelsOn', { count: n }))}
              placeholder={t('filter.searchLabels')}
              empty={t('filter.noLabelMatch')}
            />
          </PopoverContent>
        </Popover>
        <label htmlFor={ids.sort} className="sr-only">
          {t('filter.sort')}
        </label>
        <Select
          value={view.sort}
          items={SORTS.map((s) => ({ value: s, label: sortLabel(tw, s) }))}
          onValueChange={(value) => {
            if (value && value !== view.sort) onChange({ ...view, sort: value });
          }}
        >
          <Tip
            label={t('filter.sortTip', { sort: sortLabel(tw, view.sort) })}
            render={<SelectTrigger id={ids.sort} className="shrink-0 px-2" />}
          >
            <ArrowDownUp aria-hidden="true" />
            <SelectValue className="sr-only" />
          </Tip>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s} value={s}>
                {sortLabel(tw, s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={ids.chips} className="sr-only">
            {t('filter.filtersOn')}
          </h2>
          <ul ref={chipRow} aria-labelledby={ids.chips} className="flex flex-wrap gap-2">
            {chips.map((chip, at) => (
              <li key={chip.key}>
                <Button
                  data-filter-chip
                  variant="secondary"
                  size="sm"
                  aria-label={t('filter.removeChip', { chip: chip.text })}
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
            {t('filter.clear')}
          </Button>
        </div>
      )}
      {shown && (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{shown.name}</span>
          {shown.closed_at !== null && t('filter.closedSuffix')}
          {' · '}
          {progressText(tw, shown, props.hasDone)}
          {milestoneDue(tw, shown, props.today) && ` · ${milestoneDue(tw, shown, props.today)}`}
        </p>
      )}
      {view.sort !== 'manual' && (
        <p className="text-sm text-muted-foreground">
          {t('filter.sortedNote', { sort: sortLabel(tw, view.sort).toLowerCase() })}
        </p>
      )}
    </div>
  );
}
