import { expect, test } from 'bun:test';
import { checksWords, mostUrgent, stateWord, tileStatusWords } from '../src/domain/pr-status.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const counts = (checks: 'passing' | 'failing' | 'running' | 'none' | null, p = 0, f = 0, r = 0) => ({
  checks,
  checks_passed: p,
  checks_failed: f,
  checks_running: r,
});

test('each state has its word', () => {
  expect(['open', 'draft', 'merged', 'closed'].map((s) => stateWord(t, s as 'open'))).toEqual([
    'Open',
    'Draft',
    'Merged',
    'Closed',
  ]);
});

test('checks read as words with their counts, and nothing when none ran', () => {
  expect(checksWords(t, counts('passing', 3))).toBe('Checks passing');
  expect(checksWords(t, counts('failing', 3, 2, 1))).toBe('Checks failing (2)');
  expect(checksWords(t, counts('running', 3, 0, 1))).toBe('Checks running (1 of 4)');
  expect(checksWords(t, counts('none'))).toBeNull();
  expect(checksWords(t, counts(null))).toBeNull();
});

const link = (state: 'open' | 'draft' | 'merged' | 'closed', checks: 'failing' | 'passing' | null = null) => ({
  status: { state, checks },
});

test('the tile shows failing checks first, then open, draft, merged, closed', () => {
  expect(mostUrgent([])).toBeNull();
  expect(mostUrgent([{ status: null }])).toBeNull();
  expect(mostUrgent([link('merged'), link('draft'), { status: null }])).toEqual({ state: 'draft', checks: null });
  expect(mostUrgent([link('open', 'passing'), link('draft', 'failing')])).toEqual({
    state: 'draft',
    checks: 'failing',
  });
  expect(mostUrgent([link('closed'), link('merged')])).toEqual({ state: 'merged', checks: null });
  // A merged pull request's last checks are not urgent any more.
  expect(mostUrgent([link('merged', 'failing'), link('open')])).toEqual({ state: 'open', checks: null });
  expect(tileStatusWords(t, { state: 'open', checks: 'failing' })).toBe('open, checks failing');
  expect(tileStatusWords(t, { state: 'merged', checks: 'failing' })).toBe('merged');
});

test('French states and checks', () => {
  expect(stateWord(fr, 'merged')).toBe('Fusionnée');
  expect(checksWords(fr, counts('running', 3, 0, 1))).toBe('Vérifications en cours (1 sur 4)');
  expect(checksWords(fr, counts('failing', 3, 2, 1))).toBe('Vérifications en échec (2)');
  expect(tileStatusWords(fr, { state: 'open', checks: 'failing' })).toBe('ouverte, vérifications en échec');
});
