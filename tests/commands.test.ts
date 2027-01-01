import { describe, expect, test } from 'bun:test';
import { EMPTY_VIEW } from '../src/domain/card-filter.ts';
import {
  buildCommands,
  createCardCommand,
  fold,
  matchCommands,
  matchScore,
  resultCount,
  type CommandContext,
} from '../src/domain/commands.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'settings');
const words = tFor('en', 'words');
const fr = tFor('fr', 'settings');
const frWords = tFor('fr', 'words');

const card = {
  title: 'Fix the login',
  columnId: 'todo',
  assigneeId: null,
  priority: 'none' as const,
  blocked: false,
  archived: false,
  claim: 'none' as 'none' | 'mine' | 'other',
};
const board: NonNullable<CommandContext['board']> = {
  workspaceId: 'ws1',
  owner: true,
  columns: [
    { id: 'todo', name: 'To do' },
    { id: 'doing', name: 'Doing' },
  ],
  members: [
    { id: 'ana', name: 'Ana', me: true },
    { id: 'ben', name: 'Ben', me: false },
  ],
  labels: [{ id: 'l1', name: 'Bug' }],
  milestones: [{ id: 'm1', name: 'M1' }],
  view: EMPTY_VIEW,
  card: null,
};
const context = (patch: Partial<CommandContext> = {}): CommandContext => ({
  workspaces: [
    { id: 'ws1', name: 'Marrow' },
    { id: 'ws2', name: 'Punaise' },
  ],
  theme: 'system',
  board: null,
  ...patch,
});
const build = (c: CommandContext) => buildCommands(c, t, words);
const ids = (c: CommandContext) => build(c).map((x) => x.id);
const byId = (c: CommandContext, id: string) => build(c).find((x) => x.id === id);

/** The command for milestone `m1`, from a board filtered by `milestones`. */
const fromMilestones = (milestones: string[]) =>
  byId(context({ board: { ...board, view: { ...EMPTY_VIEW, milestones } } }), 'filter-milestone:m1')?.action;

describe('buildCommands', () => {
  test('off a board: workspaces, themes, notifications and the shortcuts, nothing for a board or card', () => {
    expect(ids(context())).toEqual([
      'workspace:ws1',
      'workspace:ws2',
      'theme:light',
      'theme:dark',
      'notifications',
      'shortcuts',
    ]);
  });

  test('groups come in order: the card, the board, workspaces, filters, the app', () => {
    const groups = build(context({ board: { ...board, card } })).map((c) => c.group);
    expect([...new Set(groups)]).toEqual(['Card', 'Board', 'Go to', 'Filter', 'App']);
  });

  test('ids are unique', () => {
    const all = ids(context({ board: { ...board, card } }));
    expect(new Set(all).size).toBe(all.length);
  });

  test('on a board, the current workspace is not offered as a jump', () => {
    expect(ids(context({ board }))).not.toContain('workspace:ws1');
    expect(ids(context({ board }))).toContain('workspace:ws2');
  });

  test('the theme in use is not offered', () => {
    expect(ids(context({ theme: 'dark' }))).toEqual(expect.arrayContaining(['theme:light', 'theme:system']));
    expect(ids(context({ theme: 'dark' }))).not.toContain('theme:dark');
  });

  test('card commands need an open card, and skip what it already is', () => {
    expect(ids(context({ board })).some((id) => id.startsWith('move:'))).toBe(false);
    const open = ids(context({ board: { ...board, card } }));
    expect(open).toContain('move:doing');
    expect(open).not.toContain('move:todo');
    expect(open).not.toContain('priority:none');
    expect(open).toContain('priority:urgent');
    expect(open).not.toContain('unassign');
    expect(open).toEqual(
      expect.arrayContaining(['assign:ana', 'assign:ben', 'block', 'copy-claude', 'copy-codex', 'archive']),
    );
  });

  test('an assigned, blocked card offers unassign and unblock', () => {
    const c = context({ board: { ...board, card: { ...card, assigneeId: 'ana', blocked: true } } });
    expect(ids(c)).toContain('unassign');
    expect(ids(c)).not.toContain('assign:ana');
    expect(byId(c, 'block')).toMatchObject({
      label: 'Unblock the card',
      action: { type: 'set-blocked', blocked: false },
    });
    expect(byId(c, 'assign:ben')?.action).toEqual({ type: 'assign-card', memberId: 'ben' });
  });

  test("an unclaimed card offers Claim, an own web claim Release, anyone else's claim neither", () => {
    expect(byId(context({ board: { ...board, card } }), 'claim')?.action).toEqual({ type: 'claim-card', claim: true });
    const mine = ids(context({ board: { ...board, card: { ...card, claim: 'mine' } } }));
    expect(mine).toContain('release');
    expect(mine).not.toContain('claim');
    const other = ids(context({ board: { ...board, card: { ...card, claim: 'other' } } }));
    expect(other).not.toContain('claim');
    expect(byId(context({ board: { ...board, card: { ...card, claim: 'other' } } }), 'take-over')?.action).toEqual({
      type: 'confirm-claim',
      ask: 'take-over',
    });
    expect(byId(context({ board: { ...board, card: { ...card, claim: 'other' } } }), 'release')?.label).toBe(
      'Release the claim…',
    );
  });

  test('an archived card offers no card command', () => {
    const c = context({ board: { ...board, card: { ...card, archived: true } } });
    expect(build(c).some((x) => x.group === 'Card')).toBe(false);
  });

  test('me is named as me', () => {
    expect(byId(context({ board: { ...board, card } }), 'assign:ana')?.label).toBe('Assign to me (Ana)');
  });

  test('a filter command turns its filter on, and off once it is on', () => {
    const on = byId(context({ board }), 'filter-priority:high');
    expect(on).toMatchObject({ label: 'Filter: High', action: { type: 'set-view', view: { priorities: ['high'] } } });
    const filtered = { ...board, view: { ...EMPTY_VIEW, priorities: ['high' as const, 'low' as const] } };
    const off = byId(context({ board: filtered }), 'filter-priority:high');
    expect(off).toMatchObject({ label: 'Remove filter: High', action: { view: { priorities: ['low'] } } });
  });

  test('a milestone command adds to the picked ones, or takes its own away', () => {
    expect(fromMilestones(['none', 'm2'])).toMatchObject({ view: { milestones: ['none', 'm2', 'm1'] } });
    expect(fromMilestones(['m1', 'none'])).toMatchObject({ view: { milestones: ['none'] } });
  });

  test('label, assignee and due filters carry the right view', () => {
    const c = context({ board });
    expect(byId(c, 'filter-label:l1')?.action).toMatchObject({ view: { labels: ['l1'] } });
    expect(byId(c, 'filter-milestone:m1')?.action).toMatchObject({ view: { milestones: ['m1'] } });
    expect(byId(c, 'filter-assignee:me')?.action).toMatchObject({ view: { assignee: 'me' } });
    expect(byId(c, 'filter-assignee:ben')?.action).toMatchObject({ view: { assignee: 'ben' } });
    expect(ids(c)).not.toContain('filter-assignee:ana');
    expect(byId(c, 'filter-due:overdue')?.action).toMatchObject({ view: { due: 'overdue' } });
  });

  test('clear filters shows only while a filter is on, and keeps the sort', () => {
    expect(ids(context({ board }))).not.toContain('clear-filters');
    const view = { ...EMPTY_VIEW, q: 'x', blocked: true, sort: 'due' as const };
    expect(byId(context({ board: { ...board, view } }), 'clear-filters')?.action).toEqual({
      type: 'set-view',
      view: { ...EMPTY_VIEW, sort: 'due' },
    });
  });

  test('sorts other than the current one, keeping the filters', () => {
    const view = { ...EMPTY_VIEW, blocked: true };
    const c = context({ board: { ...board, view } });
    expect(ids(c)).not.toContain('sort:manual');
    expect(byId(c, 'sort:priority')).toMatchObject({
      label: 'Sort by priority',
      action: { view: { blocked: true, sort: 'priority' } },
    });
  });

  test('workspace settings only for its owner', () => {
    expect(ids(context({ board }))).toContain('settings');
    expect(ids(context({ board: { ...board, owner: false } }))).not.toContain('settings');
  });
});

describe('createCardCommand', () => {
  test('pins a card titled by the query, trimmed, on a board only', () => {
    expect(createCardCommand(context({ board }), '  Write docs ', t)).toMatchObject({
      label: 'Create card “Write docs”',
      group: 'Create',
      action: { type: 'create-card', title: 'Write docs' },
    });
    expect(createCardCommand(context(), 'Write docs', t)).toBeNull();
    expect(createCardCommand(context({ board }), '   ', t)).toBeNull();
  });
});

describe('matching', () => {
  test('fold drops case and accents', () => {
    expect(fold('Résumé ÉTÉ')).toBe('resume ete');
  });

  test('a label that starts with the query ranks first, then word starts, then anywhere', () => {
    expect(matchScore('mov', 'Move to Doing')).toBe(3);
    expect(matchScore('doing', 'Move to Doing')).toBe(2);
    expect(matchScore('oin', 'Move to Doing')).toBe(1);
    expect(matchScore('xyz', 'Move to Doing')).toBe(0);
  });

  test('every word must match, in any order, keywords included', () => {
    expect(matchScore('high prio', 'Set priority: High')).toBe(2);
    expect(matchScore('urgent filter', 'Filter: Urgent', ['filter', 'priority'])).toBe(2);
    expect(matchScore('urgent bug', 'Filter: Urgent')).toBe(0);
    expect(matchScore('column', 'Move to Doing', ['column'])).toBe(2);
  });

  test('an empty query matches everything, a query of symbols matches as text', () => {
    expect(matchScore('  ', 'Anything')).toBe(1);
    expect(matchScore('“', 'Create card “x”')).toBe(1);
    expect(matchScore('#', 'Create card')).toBe(0);
  });

  test('matchCommands ranks best first and keeps the list order on ties', () => {
    const list = [
      { label: 'Filter: High', keywords: ['priority'] },
      { label: 'Set priority: High', keywords: [] },
      { label: 'Highlight', keywords: [] },
      { label: 'Theme: Dark', keywords: [] },
    ];
    expect(matchCommands(list, 'high').map((c) => c.label)).toEqual([
      'Highlight',
      'Filter: High',
      'Set priority: High',
    ]);
    expect(matchCommands(list, '')).toEqual(list);
  });

  test('a card search by accentless text finds the accented title', () => {
    expect(matchCommands([{ label: 'Réunion de lancement', keywords: [] }], 'reunion')).toHaveLength(1);
  });
});

test('resultCount says none, one or many', () => {
  expect(resultCount(0, t)).toBe('No results');
  expect(resultCount(1, t)).toBe('1 result');
  expect(resultCount(12, t)).toBe('12 results');
  expect(resultCount(0, fr)).toBe('Aucun résultat');
  expect(resultCount(1, fr)).toBe('1 résultat');
  expect(resultCount(12, fr)).toBe('12 résultats');
});

const frBuild = (c: CommandContext) => buildCommands(c, fr, frWords);
const frById = (c: CommandContext, id: string) => frBuild(c).find((x) => x.id === id);

describe('in French', () => {
  test('labels are French, names kept as typed', () => {
    const c = context({ board: { ...board, card } });
    expect(frById(c, 'move:doing')?.label).toBe('Déplacer vers Doing');
    expect(frById(c, 'assign:ana')?.label).toBe('M’assigner (Ana)');
    expect(frById(c, 'claim')?.label).toBe('Prendre en charge la carte');
    expect(frById(c, 'theme:dark')?.label).toBe('Thème\u00a0: sombre');
    expect(frById(context({ board }), 'filter-label:l1')?.label).toBe('Filtrer\u00a0: Étiquette Bug');
  });

  test('the same ids and groups as in English', () => {
    const c = context({ board: { ...board, card } });
    expect(frBuild(c).map((x) => [x.id, x.group])).toEqual(build(c).map((x) => [x.id, x.group]));
  });

  test('French keywords find a command, accents or not', () => {
    const move = frById(context({ board: { ...board, card } }), 'move:doing');
    expect(matchCommands(move ? [move] : [], 'colonne')).toHaveLength(1);
    const due = frById(context({ board }), 'filter-due:overdue');
    expect(matchCommands(due ? [due] : [], 'echeance')).toHaveLength(1);
  });

  test('the create command quotes the title in guillemets', () => {
    expect(createCardCommand(context({ board }), 'Écrire', fr)?.label).toBe('Créer la carte «\u00a0Écrire\u00a0»');
  });
});
