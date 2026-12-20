import { expect, test } from 'bun:test';
import { addHandoff, BoardError, COMMENT_MAX, type Db } from '../src/db/board.ts';
import { handoffBody, handoffSummary, isHandoff } from '../src/domain/handoff.ts';

const handoff = {
  changed: ['save v3 reader'],
  decided: ['keep v2 files readable'],
  links: ['https://github.com/salty-max/marrow/pull/12'],
  next: 'Fix the roundtrip test',
};

test('a handoff body leads with the summary and ends with the next step', () => {
  const body = handoffBody('Migration runs.', handoff);
  expect(body.startsWith('Migration runs.')).toBe(true);
  expect(body).toContain('**Decided**\n- keep v2 files readable');
  expect(body.endsWith('**Next step**\nFix the roundtrip test')).toBe(true);
});

test('one blank line separates the sections', () => {
  expect(handoffBody('Migration runs.', handoff)).toBe(
    [
      'Migration runs.',
      '**Changed**\n- save v3 reader',
      '**Decided**\n- keep v2 files readable',
      '**Branch / PR**\n- https://github.com/salty-max/marrow/pull/12',
      '**Next step**\nFix the roundtrip test',
    ].join('\n\n'),
  );
});

test('an empty section is left out', () => {
  expect(handoffBody('x', { ...handoff, decided: [] })).not.toContain('Decided');
});

test('a summary comes back whole, blank lines included', () => {
  const summary = 'Migration runs.\n\nThe v2 reader stays.';
  expect(handoffSummary(handoffBody(summary, handoff), handoff)).toBe(summary);
  expect(handoffSummary(handoffBody('x', { ...handoff, links: [] }), { ...handoff, links: [] })).toBe('x');
});

test('a body in another layout keeps its first paragraph as the summary', () => {
  const body = 'Migration runs.\n\n**Changed**\n- save v3 reader\n\n\n**Next step**\nFix the roundtrip test';
  expect(handoffSummary(body, handoff)).toBe('Migration runs.');
});

test('only well-formed handoff data is read as a handoff', () => {
  expect(isHandoff(handoff)).toBe(true);
  expect(isHandoff({ ...handoff, next: 3 })).toBe(false);
  expect(isHandoff(null)).toBe(false);
});

// Stands in for the database: any use of it rejects with this, so a test sees whether the
// limit stopped the handoff first.
const REACHED = 'reached the database';
const db = new Proxy({} as Db, {
  get() {
    throw new Error(REACHED);
  },
});

test('a handoff longer than a comment may be is refused before it reaches the database', async () => {
  const long = { ...handoff, next: 'x'.repeat(COMMENT_MAX) };
  await expect(addHandoff(db, 'card', 'summary', long)).rejects.toBeInstanceOf(BoardError);
});

test('the limit counts code points, as Postgres does', async () => {
  // 15000 code points, 30000 UTF-16 units: under the limit for the database.
  const emoji = { ...handoff, next: '🧷'.repeat(15000) };
  await expect(addHandoff(db, 'card', 'summary', emoji)).rejects.toThrow(REACHED);
});
