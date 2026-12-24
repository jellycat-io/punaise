import { expect, test } from 'bun:test';
import { checksWords, mostUrgent, stateWord, tileStatusWords } from '../src/domain/pr-status.ts';

const counts = (checks: 'passing' | 'failing' | 'running' | 'none' | null, p = 0, f = 0, r = 0) => ({
  checks,
  checks_passed: p,
  checks_failed: f,
  checks_running: r,
});

test('each state has its word', () => {
  expect(['open', 'draft', 'merged', 'closed'].map((s) => stateWord(s as 'open'))).toEqual([
    'Open',
    'Draft',
    'Merged',
    'Closed',
  ]);
});

test('checks read as words with their counts, and nothing when none ran', () => {
  expect(checksWords(counts('passing', 3))).toBe('Checks passing');
  expect(checksWords(counts('failing', 3, 2, 1))).toBe('Checks failing (2)');
  expect(checksWords(counts('running', 3, 0, 1))).toBe('Checks running (1 of 4)');
  expect(checksWords(counts('none'))).toBeNull();
  expect(checksWords(counts(null))).toBeNull();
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
  expect(tileStatusWords({ state: 'open', checks: 'failing' })).toBe('open, checks failing');
  expect(tileStatusWords({ state: 'merged', checks: 'failing' })).toBe('merged');
});
