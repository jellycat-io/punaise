// The command palette's commands as data, and how a query picks them. Each command names what it
// does as an action; the palette carries the action out through the same board functions as the
// rest of the UI. The words come from the settings catalogue through the `t` each builder takes.
import type { TFunction } from 'i18next';
import {
  DUES,
  EMPTY_VIEW,
  filtering,
  PRIORITY_ORDER,
  SORTS,
  type CardView,
  type FilterPriority,
} from './card-filter.ts';
import type settings from '../i18n/en/settings.ts';
import { dueLabel, priorityLabel, sortLabel } from './card-words.ts';
import type { ThemeChoice } from './theme.ts';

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
  | { type: 'copy-for-agent'; agent: 'claude' | 'codex' }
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
  /** More words a query may match, such as "priority" for "Set priority: High", in the page's language. */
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

type Settings = TFunction<'settings'>;
type Words = TFunction<'words'>;

/** A command's search words, one catalogue message of words separated by spaces. */
const keywordsOf = (t: Settings, name: keyof typeof settings.commands.keywords): string[] =>
  t(`commands.keywords.${name}`).split(' ').filter(Boolean);

/**
 * Every command the context allows, in the order the palette lists them before a query: `t` says
 * the commands, `cardWords` the priorities, sorts and due filters.
 */
export function buildCommands(context: CommandContext, t: Settings, cardWords: Words): Command[] {
  const commands: Command[] = [];
  const add = (group: CommandGroup, id: string, label: string, action: CommandAction, keywords: string[] = []) =>
    commands.push({ id, group, label, action, keywords });
  const { board } = context;
  const card = board?.card ?? null;

  if (board && card && !card.archived) {
    for (const column of board.columns)
      if (column.id !== card.columnId)
        add(
          'Card',
          `move:${column.id}`,
          t('commands.moveTo', { column: column.name }),
          { type: 'move-card', columnId: column.id },
          keywordsOf(t, 'move'),
        );
    for (const member of board.members)
      if (member.id !== card.assigneeId)
        add(
          'Card',
          `assign:${member.id}`,
          member.me ? t('commands.assignMe', { name: member.name }) : t('commands.assignTo', { name: member.name }),
          { type: 'assign-card', memberId: member.id },
          keywordsOf(t, 'assignee'),
        );
    if (card.assigneeId)
      add(
        'Card',
        'unassign',
        t('commands.unassign'),
        { type: 'assign-card', memberId: null },
        keywordsOf(t, 'assignee'),
      );
    for (const priority of PRIORITY_ORDER)
      if (priority !== card.priority)
        add(
          'Card',
          `priority:${priority}`,
          priority === 'none'
            ? t('commands.clearPriority')
            : t('commands.setPriority', { priority: priorityLabel(cardWords, priority) }),
          { type: 'set-priority', priority },
          keywordsOf(t, 'priority'),
        );
    add(
      'Card',
      'block',
      card.blocked ? t('commands.unblock') : t('commands.block'),
      { type: 'set-blocked', blocked: !card.blocked },
      keywordsOf(t, 'blocked'),
    );
    if (card.claim === 'none')
      add('Card', 'claim', t('commands.claim'), { type: 'claim-card', claim: true }, keywordsOf(t, 'claim'));
    if (card.claim === 'mine')
      add('Card', 'release', t('commands.releaseMine'), { type: 'claim-card', claim: false }, keywordsOf(t, 'release'));
    if (card.claim === 'other') {
      add(
        'Card',
        'release',
        t('commands.releaseOther'),
        { type: 'confirm-claim', ask: 'release' },
        keywordsOf(t, 'release'),
      );
      add(
        'Card',
        'take-over',
        t('commands.takeOver'),
        { type: 'confirm-claim', ask: 'take-over' },
        keywordsOf(t, 'claim'),
      );
    }
    add(
      'Card',
      'copy-claude',
      t('commands.copyClaude'),
      { type: 'copy-for-agent', agent: 'claude' },
      keywordsOf(t, 'agent'),
    );
    add(
      'Card',
      'copy-codex',
      t('commands.copyCodex'),
      { type: 'copy-for-agent', agent: 'codex' },
      keywordsOf(t, 'agent'),
    );
    add('Card', 'archive', t('commands.archive'), { type: 'archive-card' });
  }

  if (board) {
    const { view } = board;
    const set = (patch: Partial<CardView>): CommandAction => ({ type: 'set-view', view: { ...view, ...patch } });
    const filter = (id: string, name: string, on: boolean, action: CommandAction, extra: string[]) =>
      add('Filter', id, on ? t('commands.filterOff', { name }) : t('commands.filterOn', { name }), action, [
        ...keywordsOf(t, 'filter'),
        ...extra,
      ]);
    for (const priority of PRIORITY_ORDER)
      filter(
        `filter-priority:${priority}`,
        priorityLabel(cardWords, priority),
        view.priorities.includes(priority),
        set({ priorities: toggle(view.priorities, priority) }),
        keywordsOf(t, 'priority'),
      );
    filter('filter-blocked', t('commands.blocked'), view.blocked, set({ blocked: !view.blocked }), []);
    filter(
      'filter-waiting',
      t('commands.waiting'),
      view.waiting,
      set({ waiting: !view.waiting }),
      keywordsOf(t, 'waiting'),
    );
    for (const due of DUES)
      filter(
        `filter-due:${due}`,
        dueLabel(cardWords, due),
        view.due === due,
        set({ due: view.due === due ? null : due }),
        keywordsOf(t, 'due'),
      );
    const me = board.members.find((m) => m.me);
    filter(
      'filter-assignee:me',
      t('commands.assignedToMe'),
      view.assignee === 'me',
      set({ assignee: view.assignee === 'me' ? null : 'me' }),
      [...keywordsOf(t, 'mine'), ...(me ? [me.name] : [])],
    );
    filter(
      'filter-assignee:none',
      t('commands.unassigned'),
      view.assignee === 'none',
      set({ assignee: view.assignee === 'none' ? null : 'none' }),
      keywordsOf(t, 'nobody'),
    );
    for (const member of board.members)
      if (!member.me)
        filter(
          `filter-assignee:${member.id}`,
          t('commands.assignedTo', { name: member.name }),
          view.assignee === member.id,
          set({ assignee: view.assignee === member.id ? null : member.id }),
          keywordsOf(t, 'assignee'),
        );
    for (const label of board.labels)
      filter(
        `filter-label:${label.id}`,
        t('commands.label', { name: label.name }),
        view.labels.includes(label.id),
        set({ labels: toggle(view.labels, label.id) }),
        keywordsOf(t, 'label'),
      );
    for (const milestone of board.milestones)
      filter(
        `filter-milestone:${milestone.id}`,
        t('commands.milestone', { name: milestone.name }),
        view.milestone === milestone.id,
        set({ milestone: view.milestone === milestone.id ? null : milestone.id }),
        keywordsOf(t, 'milestone'),
      );
    if (filtering(view))
      add(
        'Filter',
        'clear-filters',
        t('commands.clearFilters'),
        set({ ...EMPTY_VIEW, sort: view.sort }),
        keywordsOf(t, 'clear'),
      );
    for (const sort of SORTS)
      if (sort !== view.sort)
        add(
          'Board',
          `sort:${sort}`,
          t('commands.sortBy', { sort: sortLabel(cardWords, sort).toLowerCase() }),
          set({ sort }),
          keywordsOf(t, 'sort'),
        );
    if (board.owner)
      add(
        'Board',
        'settings',
        t('commands.settings'),
        { type: 'open-settings', workspaceId: board.workspaceId },
        keywordsOf(t, 'settings'),
      );
  }

  for (const workspace of context.workspaces)
    if (workspace.id !== board?.workspaceId)
      add(
        'Go to',
        `workspace:${workspace.id}`,
        workspace.name,
        { type: 'open-workspace', workspaceId: workspace.id },
        keywordsOf(t, 'workspace'),
      );

  for (const theme of ['light', 'dark', 'system'] as const)
    if (theme !== context.theme)
      add('App', `theme:${theme}`, t(`commands.theme.${theme}`), { type: 'set-theme', theme }, keywordsOf(t, 'theme'));
  add(
    'App',
    'notifications',
    t('commands.notifications'),
    { type: 'open-notifications' },
    keywordsOf(t, 'notifications'),
  );
  add('App', 'shortcuts', t('commands.shortcuts'), { type: 'show-shortcuts' }, keywordsOf(t, 'shortcuts'));
  return commands.toSorted((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
}

/** The command that pins a card titled by the query, on the board on screen: listed last. */
export function createCardCommand(context: CommandContext, query: string, t: Settings): Command | null {
  const title = query.trim();
  if (!context.board || !title) return null;
  return {
    id: 'create-card',
    group: 'Create',
    label: t('commands.createCard', { title }),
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
export const resultCount = (n: number, t: Settings): string =>
  n === 0 ? t('commands.noResults') : t('commands.results', { count: n });
