// The board's filter and sort, and the view's round trip through the query string.
import { describe, expect, test } from 'bun:test';
import {
  EMPTY_VIEW,
  filterCards,
  filtering,
  parseView,
  sortCards,
  viewSearch,
  type CardView,
  type FilterableCard,
} from '../src/domain/card-filter.ts';

const ME = '00000000-0000-4000-8000-000000000001';
const ANA = '00000000-0000-4000-8000-000000000002';
const BUG = '00000000-0000-4000-8000-0000000000b1';
const UI = '00000000-0000-4000-8000-0000000000b2';
const DONE = '00000000-0000-4000-8000-0000000000d0';
const TODO = '00000000-0000-4000-8000-0000000000c0';
const M1 = '00000000-0000-4000-8000-0000000000e1';
const M2 = '00000000-0000-4000-8000-0000000000e2';
const today = '2026-12-23'; // a Wednesday: the week runs to Sunday 27

let n = 0;
function card(over: Partial<FilterableCard>): FilterableCard {
  n += 1;
  return {
    id: `card-${String(n).padStart(2, '0')}`,
    title: `Card ${n}`,
    description: '',
    column_id: TODO,
    position: n,
    priority: 'none',
    due_on: null,
    assignee_id: null,
    milestone_id: null,
    blocked_at: null,
    updated_at: '2026-12-01T00:00:00Z',
    labels: [],
    ...over,
  };
}

const view = (over: Partial<CardView>): CardView => ({ ...EMPTY_VIEW, ...over });
const ids = (cards: FilterableCard[]) => cards.map((c) => c.title);
const run = (cards: FilterableCard[], over: Partial<CardView>) =>
  ids(filterCards(cards, view(over), { me: ME, today, doneColumn: DONE }));

describe('filterCards', () => {
  test('text matches the title or the description, case ignored', () => {
    const cards = [card({ title: 'Fix Login' }), card({ title: 'Other', description: 'the LOGIN page' }), card({})];
    expect(run(cards, { q: '  login ' })).toEqual(['Fix Login', 'Other']);
  });

  test('milestones match any chosen one, and none matches cards without one', () => {
    const cards = [
      card({ title: 'one', milestone_id: M1 }),
      card({ title: 'two', milestone_id: M2 }),
      card({ title: 'bare' }),
    ];
    expect(run(cards, { milestones: [M1] })).toEqual(['one']);
    expect(run(cards, { milestones: [M1, M2] })).toEqual(['one', 'two']);
    expect(run(cards, { milestones: ['none'] })).toEqual(['bare']);
    expect(run(cards, { milestones: ['none', M2] })).toEqual(['two', 'bare']);
    expect(filtering(view({ milestones: [M2] }))).toBe(true);
  });

  test('labels match any chosen one', () => {
    const cards = [
      card({ title: 'bug', labels: [{ label_id: BUG }] }),
      card({ title: 'ui', labels: [{ label_id: UI }] }),
      card({ title: 'bare' }),
    ];
    expect(run(cards, { labels: [BUG, UI] })).toEqual(['bug', 'ui']);
    expect(run(cards, { labels: [UI] })).toEqual(['ui']);
  });

  test('assignee is me, nobody or a member', () => {
    const cards = [
      card({ title: 'mine', assignee_id: ME }),
      card({ title: 'hers', assignee_id: ANA }),
      card({ title: 'nobody' }),
    ];
    expect(run(cards, { assignee: 'me' })).toEqual(['mine']);
    expect(run(cards, { assignee: 'none' })).toEqual(['nobody']);
    expect(run(cards, { assignee: ANA })).toEqual(['hers']);
  });

  test('priority matches any chosen one; blocked keeps blocked cards only', () => {
    const cards = [
      card({ title: 'high', priority: 'high' }),
      card({ title: 'urgent', priority: 'urgent', blocked_at: '2026-12-20T00:00:00Z' }),
      card({ title: 'none' }),
    ];
    expect(run(cards, { priorities: ['high', 'urgent'] })).toEqual(['high', 'urgent']);
    expect(run(cards, { blocked: true })).toEqual(['urgent']);
  });

  test('waiting keeps cards with an open blocker only', () => {
    const cards = [
      card({ title: 'waits', blocked_by: [{ open: false }, { open: true }] }),
      card({ title: 'all closed', blocked_by: [{ open: false }] }),
      card({ title: 'none', blocked_by: [] }),
      card({ title: 'unknown' }),
    ];
    expect(run(cards, { waiting: true })).toEqual(['waits']);
    expect(filtering(view({ waiting: true }))).toBe(true);
  });

  test('due: overdue outside the done column, this week to Sunday, or none', () => {
    const cards = [
      card({ title: 'late', due_on: '2026-12-22' }),
      card({ title: 'late but done', due_on: '2026-12-01', column_id: DONE }),
      card({ title: 'today', due_on: today }),
      card({ title: 'sunday', due_on: '2026-12-27' }),
      card({ title: 'monday', due_on: '2026-12-28' }),
      card({ title: 'undated' }),
    ];
    expect(run(cards, { due: 'overdue' })).toEqual(['late']);
    expect(run(cards, { due: 'week' })).toEqual(['today', 'sunday']);
    expect(run(cards, { due: 'none' })).toEqual(['undated']);
  });

  test('filters combine, and the sort is not one', () => {
    const cards = [
      card({ title: 'match', priority: 'high', assignee_id: ME }),
      card({ title: 'wrong person', priority: 'high', assignee_id: ANA }),
    ];
    expect(run(cards, { priorities: ['high'], assignee: 'me' })).toEqual(['match']);
    expect(filtering(view({ sort: 'priority' }))).toBe(false);
    expect(filtering(view({ q: ' ' }))).toBe(false);
    expect(filtering(view({ blocked: true }))).toBe(true);
  });
});

describe('sortCards', () => {
  const a = card({
    title: 'a',
    position: 1,
    priority: 'low',
    due_on: '2026-12-30',
    updated_at: '2026-12-02T00:00:00Z',
  });
  const b = card({ title: 'b', position: 2, priority: 'urgent', due_on: null, updated_at: '2026-12-05T00:00:00Z' });
  const c = card({
    title: 'c',
    position: 3,
    priority: 'low',
    due_on: '2026-12-24',
    updated_at: '2026-12-02T00:00:00Z',
  });
  const d = card({ title: 'd', position: 4, priority: 'none', due_on: null, updated_at: '2026-12-01T00:00:00Z' });
  const cards = [d, c, b, a];

  test('manual is position, then id', () => {
    expect(ids(sortCards(cards, 'manual'))).toEqual(['a', 'b', 'c', 'd']);
  });
  test('priority is urgent first, then manual', () => {
    expect(ids(sortCards(cards, 'priority'))).toEqual(['b', 'a', 'c', 'd']);
  });
  test('due is soonest first, none last, then manual', () => {
    expect(ids(sortCards(cards, 'due'))).toEqual(['c', 'a', 'b', 'd']);
  });
  test('updated is latest first, then manual', () => {
    expect(ids(sortCards(cards, 'updated'))).toEqual(['b', 'a', 'c', 'd']);
  });
  test('the input is left as it is', () => {
    sortCards(cards, 'priority');
    expect(ids(cards)).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('the query string', () => {
  test('a view survives the round trip, with commas left readable', () => {
    const full = view({
      q: 'login & signup',
      labels: [BUG, UI],
      milestones: ['none', M1],
      assignee: 'me',
      priorities: ['urgent', 'high'],
      blocked: true,
      waiting: true,
      due: 'overdue',
      sort: 'priority',
    });
    const search = viewSearch(full);
    expect(search).toBe(
      `q=login+%26+signup&label=${BUG},${UI}&milestone=none,${M1}&assignee=me&priority=high,urgent&blocked=1&waiting=1&due=overdue&sort=priority`,
    );
    expect(parseView(search)).toEqual({ ...full, priorities: ['high', 'urgent'] });
    expect(parseView(`?${search}`)).toEqual(parseView(search));
  });

  test('the default view is the empty string', () => {
    expect(viewSearch(EMPTY_VIEW)).toBe('');
    expect(parseView('')).toEqual(EMPTY_VIEW);
  });

  test('unknown and malformed values are dropped', () => {
    expect(
      parseView(
        `label=${BUG},nope,${BUG}&milestone=M1&assignee=someone&priority=high,extreme&blocked=yes&waiting=true&due=soon&sort=random&other=1`,
      ),
    ).toEqual(view({ labels: [BUG], priorities: ['high'] }));
    expect(parseView(`assignee=${ANA}`).assignee).toBe(ANA);
    expect(parseView('assignee=none').assignee).toBe('none');
    expect(parseView(`milestone=${M1},nope,none,${M1}`).milestones).toEqual([M1, 'none']);
  });

  test('a link that names one milestone keeps working, and writes back the same', () => {
    for (const milestone of [M1, 'none']) {
      expect(parseView(`milestone=${milestone}`)).toEqual(view({ milestones: [milestone] }));
      expect(viewSearch(view({ milestones: [milestone] }))).toBe(`milestone=${milestone}`);
    }
  });
});
