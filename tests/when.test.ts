import { expect, test } from 'bun:test';
import { ago, clock, day, dayKey, dayMonth, moment } from '../src/domain/when.ts';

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

test('the joins are the app\'s own, the same under any ICU: " at " between date and time, 24-hour', () => {
  expect(moment('2026-12-23T00:05:00Z', 'UTC')).toBe('23 Dec 2026 at 00:05');
  expect(dayMonth('2026-12-03T23:30:00Z', 'UTC')).toBe('3 Dec');
  expect(moment('2026-09-03T14:05:00Z', 'UTC')).toBe('3 Sep 2026 at 14:05');
  expect(clock('2026-12-23T23:30:00Z', 'Europe/Paris')).toBe('00:30');
  expect(dayKey('2026-12-23T23:30:00Z', 'Europe/Paris')).toBe('2026-12-24');
  expect(dayKey('2026-03-05T12:00:00Z', 'UTC')).toBe('2026-03-05');
});
