// Acceptance criteria as the board reads them: the unmet ones, when a move into Done asks, the
// words, the evidence link's label.
import { describe, expect, test } from 'bun:test';
import { criteriaWords, evidenceLabel, isEvidenceUrl, unmetCriteria, unmetOnDone } from '../src/domain/criteria.ts';

describe('unmetCriteria', () => {
  test('keeps the unticked ones in order', () => {
    const items = [
      { id: 'a', done_at: null },
      { id: 'b', done_at: '2026-12-23T10:00:00Z' },
      { id: 'c', done_at: null },
    ];
    expect(unmetCriteria(items).map((i) => i.id)).toEqual(['a', 'c']);
    expect(unmetCriteria([])).toEqual([]);
  });
});

describe('criteriaWords', () => {
  test('says met out of total', () => {
    expect(criteriaWords(2, 5)).toBe('2 of 5 met');
    expect(criteriaWords(0, 1)).toBe('0 of 1 met');
  });
});

describe('isEvidenceUrl', () => {
  test('https only, with no space, at most 2048 characters', () => {
    expect(isEvidenceUrl('https://github.com/a/b/pull/1')).toBe(true);
    expect(isEvidenceUrl('http://example.com')).toBe(false);
    expect(isEvidenceUrl('javascript:alert(1)')).toBe(false);
    expect(isEvidenceUrl('https://exa mple.com')).toBe(false);
    expect(isEvidenceUrl('https://')).toBe(false);
    expect(isEvidenceUrl(`https://example.com/${'a'.repeat(2048)}`)).toBe(false);
  });
});

describe('evidenceLabel', () => {
  test('a pull request and a commit as GitHub writes them', () => {
    expect(evidenceLabel('https://github.com/jellycat-io/punaise/pull/12/files')).toBe('jellycat-io/punaise#12');
    expect(evidenceLabel('https://github.com/jellycat-io/punaise/commit/0123456789abcdef')).toBe(
      'jellycat-io/punaise@0123456',
    );
  });

  test('any other link as host and path, shortened', () => {
    expect(evidenceLabel('https://ci.example.com/runs/42?x=1')).toBe('ci.example.com/runs/42');
    expect(evidenceLabel('https://example.com/')).toBe('example.com');
    const long = evidenceLabel(`https://example.com/${'a'.repeat(80)}`);
    expect(long.length).toBe(48);
    expect(long.endsWith('…')).toBe(true);
  });
});

const done = { id: 'col-done', done: true };
const card = (column_id: string, criteria_met: number, criteria_total: number) => ({
  column_id,
  checklist: [{ criteria_met, criteria_total }],
});

describe('unmetOnDone', () => {
  test('asks only on a move into the done column with a criterion unmet', () => {
    expect(unmetOnDone(card('col-doing', 1, 3), done)).toEqual({ met: 1, total: 3 });
    expect(unmetOnDone(card('col-doing', 3, 3), done)).toBeNull();
    expect(unmetOnDone(card('col-doing', 0, 0), done)).toBeNull();
  });

  test('never asks for another column, a card already there, or a card with no progress row', () => {
    expect(unmetOnDone(card('col-doing', 1, 3), { id: 'col-review', done: false })).toBeNull();
    expect(unmetOnDone(card('col-done', 1, 3), done)).toBeNull();
    expect(unmetOnDone({ column_id: 'col-doing', checklist: [] }, done)).toBeNull();
  });
});
