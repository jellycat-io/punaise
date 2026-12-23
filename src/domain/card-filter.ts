// A board's filter and sort, the one copy the web and MCP both apply after one fetch, and their
// round trip through the URL's query string. Unknown or malformed values are dropped, never kept.
import { isDueThisWeek, isOverdue } from './due.ts';

export const PRIORITY_ORDER = ['none', 'low', 'medium', 'high', 'urgent'] as const;
export type FilterPriority = (typeof PRIORITY_ORDER)[number];
export const SORTS = ['manual', 'priority', 'due', 'updated'] as const;
export type CardSort = (typeof SORTS)[number];
export const DUES = ['overdue', 'week', 'none'] as const;
export type DueFilter = (typeof DUES)[number];

/** `none` (no milestone) or a milestone's id. */
export type MilestoneFilter = 'none' | (string & {});

/** `me`, `none` (unassigned) or a member's id. */
export type AssigneeFilter = 'me' | 'none' | (string & {});

export type CardView = {
  q: string;
  labels: string[];
  milestone: MilestoneFilter | null;
  assignee: AssigneeFilter | null;
  priorities: FilterPriority[];
  blocked: boolean;
  /** Only cards that wait on an open blocker. */
  waiting: boolean;
  due: DueFilter | null;
  sort: CardSort;
};

export const EMPTY_VIEW: CardView = {
  q: '',
  labels: [],
  milestone: null,
  assignee: null,
  priorities: [],
  blocked: false,
  waiting: false,
  due: null,
  sort: 'manual',
};

/** What filtering reads of a card. */
export type FilterableCard = {
  id: string;
  title: string;
  description: string;
  column_id: string | null;
  position: number;
  priority: FilterPriority;
  due_on: string | null;
  assignee_id: string | null;
  milestone_id: string | null;
  blocked_at: string | null;
  updated_at: string;
  labels: { label_id: string }[];
  /** The card's blockers; absent reads as none. */
  blocked_by?: readonly { open: boolean }[];
};

/** Whether any filter is on; the sort is not a filter. */
export function filtering(view: CardView): boolean {
  return (
    view.q.trim() !== '' ||
    view.labels.length > 0 ||
    view.milestone !== null ||
    view.assignee !== null ||
    view.priorities.length > 0 ||
    view.blocked ||
    view.waiting ||
    view.due !== null
  );
}

export function filterCards<C extends FilterableCard>(
  cards: readonly C[],
  view: CardView,
  context: { me: string; today: string; doneColumn: string | null },
): C[] {
  const q = view.q.trim().toLowerCase();
  return cards.filter((c) => {
    if (q && !c.title.toLowerCase().includes(q) && !c.description.toLowerCase().includes(q)) return false;
    if (view.labels.length && !c.labels.some((l) => view.labels.includes(l.label_id))) return false;
    if (view.milestone === 'none' && c.milestone_id !== null) return false;
    if (view.milestone && view.milestone !== 'none' && c.milestone_id !== view.milestone) return false;
    if (view.assignee === 'me' && c.assignee_id !== context.me) return false;
    if (view.assignee === 'none' && c.assignee_id !== null) return false;
    if (view.assignee && view.assignee !== 'me' && view.assignee !== 'none' && c.assignee_id !== view.assignee)
      return false;
    if (view.priorities.length && !view.priorities.includes(c.priority)) return false;
    if (view.blocked && c.blocked_at === null) return false;
    if (view.waiting && !c.blocked_by?.some((b) => b.open)) return false;
    const done = c.column_id !== null && c.column_id === context.doneColumn;
    if (view.due === 'overdue' && !isOverdue(c.due_on, context.today, done)) return false;
    if (view.due === 'week' && !isDueThisWeek(c.due_on, context.today)) return false;
    if (view.due === 'none' && c.due_on !== null) return false;
    return true;
  });
}

const rank = (p: FilterPriority) => PRIORITY_ORDER.indexOf(p);
const manual = (a: FilterableCard, b: FilterableCard) =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Sorts within whatever it is given (a column's cards); ties fall back to the manual order. */
export function sortCards<C extends FilterableCard>(cards: readonly C[], sort: CardSort): C[] {
  const by: Record<CardSort, (a: C, b: C) => number> = {
    manual,
    priority: (a, b) => rank(b.priority) - rank(a.priority) || manual(a, b),
    due: (a, b) =>
      a.due_on === b.due_on
        ? manual(a, b)
        : a.due_on === null
          ? 1
          : b.due_on === null
            ? -1
            : a.due_on < b.due_on
              ? -1
              : 1,
    updated: (a, b) =>
      a.updated_at === b.updated_at ? manual(a, b) : Date.parse(b.updated_at) - Date.parse(a.updated_at),
  };
  return cards.toSorted(by[sort]);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const list = (value: string | null) =>
  value
    ? [
        ...new Set(
          value
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ]
    : [];
const oneOf = <T extends string>(options: readonly T[], value: string | null): T | null =>
  options.includes(value as T) ? (value as T) : null;

/** The view a query string names; what it does not name, or names wrongly, stays at the default. */
export function parseView(search: string | URLSearchParams): CardView {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const assignee = p.get('assignee');
  const milestone = p.get('milestone');
  return {
    q: p.get('q') ?? '',
    labels: list(p.get('label')).filter((l) => UUID.test(l)),
    milestone: milestone === 'none' || (milestone && UUID.test(milestone)) ? milestone : null,
    assignee: assignee === 'me' || assignee === 'none' || (assignee && UUID.test(assignee)) ? assignee : null,
    priorities: PRIORITY_ORDER.filter((x) => list(p.get('priority')).includes(x)),
    blocked: p.get('blocked') === '1',
    waiting: p.get('waiting') === '1',
    due: oneOf(DUES, p.get('due')),
    sort: oneOf(SORTS, p.get('sort')) ?? 'manual',
  };
}

/** The query string for a view, without `?`: defaults left out, keys in a fixed order. */
export function viewSearch(view: CardView): string {
  const p = new URLSearchParams();
  if (view.q) p.set('q', view.q);
  if (view.labels.length) p.set('label', view.labels.join(','));
  if (view.milestone) p.set('milestone', view.milestone);
  if (view.assignee) p.set('assignee', view.assignee);
  if (view.priorities.length) p.set('priority', PRIORITY_ORDER.filter((x) => view.priorities.includes(x)).join(','));
  if (view.blocked) p.set('blocked', '1');
  if (view.waiting) p.set('waiting', '1');
  if (view.due) p.set('due', view.due);
  if (view.sort !== 'manual') p.set('sort', view.sort);
  // Commas stay readable in a shared link; URLSearchParams would write them as %2C.
  return p.toString().replaceAll('%2C', ',');
}
