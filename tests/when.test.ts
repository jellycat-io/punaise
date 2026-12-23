import { expect, test } from 'bun:test';
import { ago, day, moment } from '../src/domain/when.ts';

const NOW = new Date('2026-12-23T12:00:00Z');
const before = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();

test('a time is said in its largest whole unit', () => {
  expect(ago(before(20), NOW)).toBe('just now');
  expect(ago(before(60), NOW)).toBe('1 minute ago');
  expect(ago(before(59 * 60), NOW)).toBe('59 minutes ago');
  expect(ago(before(3 * 3600 + 1800), NOW)).toBe('3 hours ago');
  expect(ago(before(24 * 3600), NOW)).toBe('yesterday');
  expect(ago(before(3 * 24 * 3600), NOW)).toBe('3 days ago');
  expect(ago(before(14 * 24 * 3600), NOW)).toBe('2 weeks ago');
  expect(ago(before(65 * 24 * 3600), NOW)).toBe('2 months ago');
  expect(ago(before(400 * 24 * 3600), NOW)).toBe('last year');
});

test('a time a little ahead of the clock is just now', () => {
  expect(ago(before(-30), NOW)).toBe('just now');
});

test('dates are day, short month and year', () => {
  expect(day('2026-12-23T11:00:00Z', 'UTC')).toBe('23 Dec 2026');
  expect(moment('2026-12-23T11:05:00Z', 'UTC')).toBe('23 Dec 2026 at 11:05');
});
