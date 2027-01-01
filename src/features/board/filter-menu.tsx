// The Filter menu's popup: one row per filter, saying what is on now, each opening a submenu beside
// it. Labels and milestones are searchable. Nothing picked closes the menu. On a narrow screen the
// submenu covers the menu instead, with a way back.
import {
  Ban,
  CalendarDays,
  ChevronLeft,
  ChevronsUp,
  Milestone as MilestoneIcon,
  Tags,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { createContext, use, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuEmpty,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuList,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSearch,
  DropdownMenuSearchInput,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { Label, MilestoneWithProgress, Profile } from '@/db/board.ts';
import { DUES, PRIORITY_ORDER, type CardView, type DueFilter } from '@/domain/card-filter.ts';
import { dueLabel, priorityLabel } from '@/domain/card-words.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { useIsNarrow } from '@/hooks/use-mobile.ts';
import { cn } from '@/lib/utils.ts';

const ANY = 'any';

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

/** The menu's popup, which a submenu covers on a narrow screen. */
const MenuPopup = createContext<RefObject<HTMLDivElement | null>>({ current: null });

/**
 * A filter's row and its submenu. `on` names what is picked: one shows its name, several their
 * count. With `search`, the submenu has a field that filters its items.
 */
function FilterRow(props: {
  icon: LucideIcon;
  name: string;
  on: string[];
  search?: { label: string; empty: string };
  children: ReactNode;
}) {
  const { t } = useTranslation('board');
  const { icon: Icon, name, on, search } = props;
  const menu = use(MenuPopup);
  const narrow = useIsNarrow();
  const [open, setOpen] = useState(false);
  const back = (
    <>
      <ChevronLeft aria-hidden="true" />
      <span>
        <Trans
          t={t}
          i18nKey="filter.back"
          values={{ filter: name }}
          components={{ sr: <span className="sr-only" /> }}
        />
      </span>
    </>
  );
  const row = (
    <DropdownMenuSub open={open} onOpenChange={setOpen}>
      {/* Opened by a press alone where it covers the menu: a passing pointer would hide the other rows. */}
      <DropdownMenuSubTrigger openOnHover={!narrow} className="gap-2 py-1.5 hover:bg-accent">
        <Icon aria-hidden="true" />
        <span className="shrink-0">
          {name}
          {/* Between the name and what is on, as the row is read. */}
          {on.length > 0 && ' '}
        </span>
        {on.length > 0 && (
          <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">
            {on.length === 1 ? on[0] : on.length}
          </span>
        )}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className={cn(
          search ? 'flex flex-col overflow-hidden' : 'overflow-y-auto',
          narrow
            ? 'max-h-(--available-height) min-h-(--anchor-height) w-(--anchor-width)'
            : 'max-h-[min(24rem,var(--available-height))] w-64',
        )}
        {...(narrow
          ? { anchor: menu, side: 'bottom', alignOffset: 0, sideOffset: ({ anchor }) => -anchor.height }
          : {})}
      >
        {search ? (
          <>
            {/* Outside the list, so a search never hides it. The field keeps the focus: by keyboard, Escape goes back. */}
            {narrow && (
              <Button
                variant="ghost"
                size="sm"
                className="mb-1 h-8 w-full shrink-0 justify-start gap-1.5 px-1.5 text-sm font-medium"
                onClick={() => setOpen(false)}
              >
                {back}
              </Button>
            )}
            <div className="shrink-0 p-1 pb-2">
              <DropdownMenuSearchInput aria-label={search.label} placeholder={search.label} />
            </div>
            <DropdownMenuEmpty>{search.empty}</DropdownMenuEmpty>
            <DropdownMenuList>{props.children}</DropdownMenuList>
          </>
        ) : (
          <>
            {narrow && (
              <DropdownMenuItem closeOnClick={false} className="mb-1 h-8 font-medium" onClick={() => setOpen(false)}>
                {back}
              </DropdownMenuItem>
            )}
            {props.children}
          </>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
  return search ? <DropdownMenuSearch>{row}</DropdownMenuSearch> : row;
}

/** One milestone to tick. */
function MilestoneItem(props: { milestone: MilestoneWithProgress; checked: boolean; onTick: (on: boolean) => void }) {
  const { t } = useTranslation('board');
  const { milestone } = props;
  return (
    <DropdownMenuCheckboxItem label={milestone.name} checked={props.checked} onCheckedChange={props.onTick}>
      <span className="min-w-0 wrap-anywhere">
        {milestone.name}
        {milestone.closed_at !== null && <span className="sr-only">{t('filter.closedSuffix')}</span>}
      </span>
    </DropdownMenuCheckboxItem>
  );
}

export function FilterMenu(props: {
  view: CardView;
  labels: Label[];
  milestones: MilestoneWithProgress[];
  members: Profile[];
  me: string;
  onChange: (view: CardView) => void;
}) {
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const { view, onChange, labels, milestones } = props;
  const popup = useRef<HTMLDivElement>(null);
  const open = milestones.filter((m) => m.closed_at === null);
  const closed = milestones.filter((m) => m.closed_at !== null);
  const others = props.members.filter((m) => m.id !== props.me);
  const assignee = view.assignee === props.me ? 'me' : view.assignee;
  const assigneeName =
    assignee === 'me'
      ? t('filter.me')
      : assignee === 'none'
        ? t('filter.nobody')
        : (others.find((m) => m.id === assignee)?.display_name ?? t('filter.chip.formerMember'));
  const milestoneItem = (m: MilestoneWithProgress) => (
    <MilestoneItem
      key={m.id}
      milestone={m}
      checked={view.milestones.includes(m.id)}
      onTick={(on) => onChange({ ...view, milestones: toggle(view.milestones, m.id, on) })}
    />
  );

  return (
    <MenuPopup value={popup}>
      <DropdownMenuContent ref={popup} className="w-64">
        <FilterRow
          icon={Tags}
          name={t('filter.labels')}
          on={view.labels.map((id) => labels.find((l) => l.id === id)?.name ?? t('filter.chip.deletedLabel'))}
          {...(labels.length > 0 && {
            search: { label: t('filter.searchLabels'), empty: t('filter.noLabelMatch') },
          })}
        >
          {labels.length === 0 && <DropdownMenuItem disabled>{t('filter.noLabels')}</DropdownMenuItem>}
          {labels.map((l) => (
            <DropdownMenuCheckboxItem
              key={l.id}
              checked={view.labels.includes(l.id)}
              onCheckedChange={(on) => onChange({ ...view, labels: toggle(view.labels, l.id, on) })}
            >
              <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', LABEL_CLASSES[l.color].dot)} />
              <span className="min-w-0 wrap-anywhere">{l.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </FilterRow>
        <FilterRow
          icon={MilestoneIcon}
          name={t('filter.milestones')}
          on={view.milestones.map((id) =>
            id === 'none'
              ? t('filter.chip.noMilestone')
              : (milestones.find((m) => m.id === id)?.name ?? t('filter.chip.deletedMilestone')),
          )}
          search={{ label: t('filter.searchMilestones'), empty: t('filter.noMilestoneMatch') }}
        >
          <DropdownMenuCheckboxItem
            checked={view.milestones.includes('none')}
            onCheckedChange={(on) => onChange({ ...view, milestones: toggle(view.milestones, 'none', on) })}
          >
            {t('filter.chip.noMilestone')}
          </DropdownMenuCheckboxItem>
          {open.map(milestoneItem)}
          {closed.length > 0 && (
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('filter.closed')}</DropdownMenuLabel>
              {closed.map(milestoneItem)}
            </DropdownMenuGroup>
          )}
        </FilterRow>
        <FilterRow icon={ChevronsUp} name={t('filter.priority')} on={view.priorities.map((p) => priorityLabel(tw, p))}>
          {PRIORITY_ORDER.toReversed().map((p) => (
            <DropdownMenuCheckboxItem
              key={p}
              checked={view.priorities.includes(p)}
              onCheckedChange={(on) => onChange({ ...view, priorities: toggle(view.priorities, p, on) })}
            >
              {priorityLabel(tw, p)}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterRow>
        <FilterRow icon={UserRound} name={t('filter.assignee')} on={assignee ? [assigneeName] : []}>
          <DropdownMenuRadioGroup
            aria-label={t('filter.assignee')}
            value={assignee ?? ANY}
            onValueChange={(value: string) => onChange({ ...view, assignee: value === ANY ? null : value })}
          >
            <DropdownMenuRadioItem value={ANY}>{t('filter.anyone')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="me">{t('filter.me')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="none">{t('filter.nobody')}</DropdownMenuRadioItem>
            {others.map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id}>
                {m.display_name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </FilterRow>
        <FilterRow icon={CalendarDays} name={t('filter.due')} on={view.due ? [dueLabel(tw, view.due)] : []}>
          <DropdownMenuRadioGroup
            aria-label={t('filter.due')}
            value={view.due ?? ANY}
            onValueChange={(value: string) => onChange({ ...view, due: value === ANY ? null : (value as DueFilter) })}
          >
            <DropdownMenuRadioItem value={ANY}>{t('filter.anyTime')}</DropdownMenuRadioItem>
            {DUES.map((d) => (
              <DropdownMenuRadioItem key={d} value={d}>
                {dueLabel(tw, d)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </FilterRow>
        <FilterRow
          icon={Ban}
          name={t('filter.blocked')}
          on={[...(view.blocked ? [t('filter.blockedOnly')] : []), ...(view.waiting ? [t('filter.waiting')] : [])]}
        >
          <DropdownMenuCheckboxItem checked={view.blocked} onCheckedChange={(on) => onChange({ ...view, blocked: on })}>
            {t('filter.blockedOnly')}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={view.waiting} onCheckedChange={(on) => onChange({ ...view, waiting: on })}>
            {t('filter.waiting')}
          </DropdownMenuCheckboxItem>
        </FilterRow>
      </DropdownMenuContent>
    </MenuPopup>
  );
}
