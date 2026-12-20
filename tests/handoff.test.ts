import { expect, test } from 'bun:test';
import { handoffBody, isHandoff } from '../src/domain/handoff.ts';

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

test('an empty section is left out', () => {
  expect(handoffBody('x', { ...handoff, decided: [] })).not.toContain('Decided');
});

test('only well-formed handoff data is read as a handoff', () => {
  expect(isHandoff(handoff)).toBe(true);
  expect(isHandoff({ ...handoff, next: 3 })).toBe(false);
  expect(isHandoff(null)).toBe(false);
});
