// The board's filter row: a search field, the Filter menu (filter-menu.tsx) and the Sort select, then
// a removable chip per filter on, Clear filters, and each filtered milestone's progress. It only
// reads the URL's view.
import { ArrowDownUp, ListFilter, X } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useId, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Tip } from '@/components/tip';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Label, MilestoneWithProgress, Profile } from '@/db/board.ts';
import { milestoneDue, progressText } from '@/domain/milestone-words.ts';
import { EMPTY_VIEW, SORTS, type CardView } from '@/domain/card-filter.ts';
import { priorityLabel, sortLabel } from '@/domain/card-words.ts';
import { useIsNarrow } from '@/hooks/use-mobile.ts';
import { FilterMenu } from './filter-menu.tsx';

/** How a change reaches the URL: `replace` for the keystrokes after a search's first. */
export type ViewChange = (view: CardView, options?: { replace?: boolean }) => void;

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
  for (const id of view.milestones) {
    const name = milestones.find((m) => m.id === id)?.name ?? t('filter.chip.deletedMilestone');
    chips.push({
      key: `milestone-${id}`,
      text: id === 'none' ? t('filter.chip.noMilestone') : t('filter.chip.milestone', { name }),
      without: { ...view, milestones: view.milestones.filter((m) => m !== id) },
    });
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
  const narrow = useIsNarrow();
  const ids = { search: useId(), sort: useId(), chips: useId() };
  // The first keystroke of a search pushes a history entry; the rest replace it, so Back clears
  // the search in one step. Leaving the field ends the run.
  const typing = useRef(false);
  // The text this field last wrote: a search the URL changed under it (Back) starts a new run.
  const wrote = useRef(view.q);
  const chipRow = useRef<HTMLUListElement>(null);
  const chips = chipsOf(t, tw, view, props.labels, props.milestones, props.members, props.me);
  const shown = props.milestones.filter((m) => view.milestones.includes(m.id));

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
        {/* Where a submenu covers the menu, closing it puts a row under the resting pointer, which would
            take the focus from the row that opened it. */}
        <DropdownMenu highlightItemOnHover={!narrow}>
          <Tip
            label={t('filter.filter')}
            render={
              <DropdownMenuTrigger
                render={
                  <Button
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
          <FilterMenu {...props} />
        </DropdownMenu>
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
      {shown.map((m) => (
        <p key={m.id} className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{m.name}</span>
          {m.closed_at !== null && t('filter.closedSuffix')}
          {' · '}
          {progressText(tw, m, props.hasDone)}
          {milestoneDue(tw, m, props.today) && ` · ${milestoneDue(tw, m, props.today)}`}
        </p>
      ))}
      {view.sort !== 'manual' && (
        <p className="text-sm text-muted-foreground">
          {t('filter.sortedNote', { sort: sortLabel(tw, view.sort).toLowerCase() })}
        </p>
      )}
    </div>
  );
}
