// The command palette's commands as data, and how a query picks them. Each command names what it
// does as an action; the palette carries the action out through the same board functions as the
// rest of the UI.
import {
  DUES,
  EMPTY_VIEW,
  filtering,
  PRIORITY_ORDER,
  SORTS,
  type CardView,
  type FilterPriority,
} from './card-filter.ts';
import { DUE_LABELS, PRIORITY_LABELS, SORT_LABELS } from './card-words.ts';
import { THEME_LABELS, type ThemeChoice } from './theme.ts';

export type { ThemeChoice };

export type CommandAction =
  | { type: 'open-workspace'; workspaceId: string }
  | { type: 'open-card'; workspaceId: string; cardId: string }
  | { type: 'create-card'; title: string }
  | { type: 'move-card'; columnId: string }
  | { type: 'assign-card'; memberId: string | null }
  | { type: 'set-priority'; priority: FilterPriority }
  | { type: 'set-blocked'; blocked: boolean }
  | { type: 'archive-card' }
  | { type: 'claim-card'; claim: boolean }
  | { type: 'confirm-claim'; ask: 'release' | 'take-over' }
  | { type: 'set-view'; view: CardView }
  | { type: 'set-theme'; theme: ThemeChoice }
  | { type: 'open-settings'; workspaceId: string }
  | { type: 'show-shortcuts' }
  | { type: 'open-notifications' };

export type CommandGroup = 'Card' | 'Board' | 'Go to' | 'Filter' | 'App' | 'Cards' | 'Create';

/** The order the groups are listed in before a query. */
const GROUP_ORDER: readonly CommandGroup[] = ['Card', 'Board', 'Go to', 'Filter', 'App'];

export type Command = {
  /** Stable and unique within one list. */
  id: string;
  group: CommandGroup;
  label: string;
  /** More words a query may match, such as "priority" for "Set priority: High". */
  keywords: string[];
  action: CommandAction;
};

type Named = { id: string; name: string };

export type CommandContext = {
  workspaces: Named[];
  theme: ThemeChoice;
  /** The board on screen, if any. */
  board: {
    workspaceId: string;
    owner: boolean;
    columns: Named[];
    members: (Named & { me: boolean })[];
    labels: Named[];
    /** The open milestones, in order. */
    milestones: Named[];
    view: CardView;
    /** The card open on it, if any. */
    card: {
      title: string;
      columnId: string | null;
      assigneeId: string | null;
      priority: FilterPriority;
      blocked: boolean;
      archived: boolean;
      /** Nobody's, the viewer's own web claim, or anyone else's (released or taken over after a confirmation). */
      claim: 'none' | 'mine' | 'other';
    } | null;
  } | null;
};

const toggle = <T>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Every command the context allows, in the order the palette lists them before a query. */
export function buildCommands(context: CommandContext): Command[] {
  const commands: Command[] = [];
  const add = (group: CommandGroup, id: string, label: string, action: CommandAction, keywords: string[] = []) =>
    commands.push({ id, group, label, action, keywords });
  const { board } = context;
  const card = board?.card ?? null;

  if (board && card && !card.archived) {
    for (const column of board.columns)
      if (column.id !== card.columnId)
        add('Card', `move:${column.id}`, `Move to ${column.name}`, { type: 'move-card', columnId: column.id }, [
          'column',
        ]);
    for (const member of board.members)
      if (member.id !== card.assigneeId)
        add(
          'Card',
          `assign:${member.id}`,
          member.me ? `Assign to me (${member.name})` : `Assign to ${member.name}`,
          { type: 'assign-card', memberId: member.id },
          ['assignee'],
        );
    if (card.assigneeId) add('Card', 'unassign', 'Unassign', { type: 'assign-card', memberId: null }, ['assignee']);
    for (const priority of PRIORITY_ORDER)
      if (priority !== card.priority)
        add(
          'Card',
          `priority:${priority}`,
          priority === 'none' ? 'Clear the priority' : `Set priority: ${PRIORITY_LABELS[priority]}`,
          { type: 'set-priority', priority },
          ['priority'],
        );
    add(
      'Card',
      'block',
      card.blocked ? 'Unblock the card' : 'Mark the card blocked',
      { type: 'set-blocked', blocked: !card.blocked },
      ['blocked'],
    );
    if (card.claim === 'none') add('Card', 'claim', 'Claim the card', { type: 'claim-card', claim: true }, ['claim']);
    if (card.claim === 'mine')
      add('Card', 'release', 'Release my claim', { type: 'claim-card', claim: false }, ['claim', 'release']);
    if (card.claim === 'other') {
      add('Card', 'release', 'Release the claim…', { type: 'confirm-claim', ask: 'release' }, ['claim', 'release']);
      add('Card', 'take-over', 'Take over the claim…', { type: 'confirm-claim', ask: 'take-over' }, ['claim']);
    }
    add('Card', 'archive', 'Archive the card', { type: 'archive-card' });
  }

  if (board) {
    const { view } = board;
    const set = (patch: Partial<CardView>): CommandAction => ({ type: 'set-view', view: { ...view, ...patch } });
    const filter = (id: string, name: string, on: boolean, action: CommandAction, keywords: string[]) =>
      add('Filter', id, `${on ? 'Remove filter' : 'Filter'}: ${name}`, action, ['filter', 'show', ...keywords]);
    for (const priority of PRIORITY_ORDER)
      filter(
        `filter-priority:${priority}`,
        PRIORITY_LABELS[priority],
        view.priorities.includes(priority),
        set({ priorities: toggle(view.priorities, priority) }),
        ['priority'],
      );
    filter('filter-blocked', 'Blocked', view.blocked, set({ blocked: !view.blocked }), []);
    filter('filter-waiting', 'Waiting on others', view.waiting, set({ waiting: !view.waiting }), [
      'blocker',
      'dependency',
    ]);
    for (const due of DUES)
      filter(`filter-due:${due}`, DUE_LABELS[due], view.due === due, set({ due: view.due === due ? null : due }), [
        'due',
        'date',
      ]);
    const me = board.members.find((m) => m.me);
    filter(
      'filter-assignee:me',
      'Assigned to me',
      view.assignee === 'me',
      set({ assignee: view.assignee === 'me' ? null : 'me' }),
      ['assignee', 'mine', ...(me ? [me.name] : [])],
    );
    filter(
      'filter-assignee:none',
      'Unassigned',
      view.assignee === 'none',
      set({ assignee: view.assignee === 'none' ? null : 'none' }),
      ['assignee', 'nobody'],
    );
    for (const member of board.members)
      if (!member.me)
        filter(
          `filter-assignee:${member.id}`,
          `Assigned to ${member.name}`,
          view.assignee === member.id,
          set({ assignee: view.assignee === member.id ? null : member.id }),
          ['assignee'],
        );
    for (const label of board.labels)
      filter(
        `filter-label:${label.id}`,
        `Label ${label.name}`,
        view.labels.includes(label.id),
        set({ labels: toggle(view.labels, label.id) }),
        ['label', 'tag'],
      );
    for (const milestone of board.milestones)
      filter(
        `filter-milestone:${milestone.id}`,
        `Milestone ${milestone.name}`,
        view.milestone === milestone.id,
        set({ milestone: view.milestone === milestone.id ? null : milestone.id }),
        ['milestone'],
      );
    if (filtering(view))
      add('Filter', 'clear-filters', 'Clear filters', set({ ...EMPTY_VIEW, sort: view.sort }), [
        'filter',
        'reset',
        'all',
      ]);
    for (const sort of SORTS)
      if (sort !== view.sort)
        add('Board', `sort:${sort}`, `Sort by ${SORT_LABELS[sort].toLowerCase()}`, set({ sort }), ['sort', 'order']);
    if (board.owner)
      add('Board', 'settings', 'Workspace settings', { type: 'open-settings', workspaceId: board.workspaceId }, [
        'labels',
        'rename',
        'repository',
      ]);
  }

  for (const workspace of context.workspaces)
    if (workspace.id !== board?.workspaceId)
      add('Go to', `workspace:${workspace.id}`, workspace.name, { type: 'open-workspace', workspaceId: workspace.id }, [
        'workspace',
        'board',
      ]);

  for (const theme of ['light', 'dark', 'system'] as const)
    if (theme !== context.theme)
      add('App', `theme:${theme}`, `Theme: ${THEME_LABELS[theme]}`, { type: 'set-theme', theme }, [
        'theme',
        'appearance',
        'mode',
      ]);
  add('App', 'notifications', 'Open notifications', { type: 'open-notifications' }, ['bell', 'unread', 'inbox']);
  add('App', 'shortcuts', 'Keyboard shortcuts', { type: 'show-shortcuts' }, ['keys', 'help', 'hotkeys']);
  return commands.toSorted((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
}

/** The command that pins a card titled by the query, on the board on screen: listed last. */
export function createCardCommand(context: CommandContext, query: string): Command | null {
  const title = query.trim();
  if (!context.board || !title) return null;
  return {
    id: 'create-card',
    group: 'Create',
    label: `Create card “${title}”`,
    keywords: [],
    action: { type: 'create-card', title },
  };
}

/** Lower case, accents and other marks dropped, so "resume" finds "Résumé". */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const words = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * How well `query` matches: 3 when the label starts with it, 2 when every query word starts a
 * word of the label or keywords, 1 when every query word appears somewhere in them, 0 otherwise.
 */
export function matchScore(query: string, label: string, keywords: readonly string[] = []): number {
  const q = fold(query).trim();
  if (!q) return 1;
  const terms = words(query);
  if (!terms.length) return fold(label).includes(q) ? 1 : 0;
  if (fold(label).startsWith(q)) return 3;
  const haystack = [label, ...keywords];
  const own = haystack.flatMap(words);
  if (terms.every((t) => own.some((w) => w.startsWith(t)))) return 2;
  const text = haystack.map(fold).join(' ');
  return terms.every((t) => text.includes(t)) ? 1 : 0;
}

/** The commands a query picks, best first; ties keep the list's order. An empty query keeps all. */
export function matchCommands<C extends Pick<Command, 'label' | 'keywords'>>(
  commands: readonly C[],
  query: string,
): C[] {
  return commands
    .map((command, at) => ({ command, at, score: matchScore(query, command.label, command.keywords) }))
    .filter((m) => m.score > 0)
    .toSorted((a, b) => b.score - a.score || a.at - b.at)
    .map((m) => m.command);
}

/** "5 results", "1 result", "No results": what the palette says as the list changes. */
export const resultCount = (n: number) => (n === 0 ? 'No results' : `${n} ${n === 1 ? 'result' : 'results'}`);
