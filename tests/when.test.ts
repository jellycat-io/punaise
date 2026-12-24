import { expect, test } from 'bun:test';
import { ago, clock, day, dayKey, dayMonth, moment } from '../src/domain/when.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const NOW = new Date('2026-12-23T12:00:00Z');
const before = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();

test('a time is said in its largest whole unit', () => {
  expect(ago(t, before(20), NOW)).toBe('just now');
  expect(ago(t, before(60), NOW)).toBe('1 minute ago');
  expect(ago(t, before(59 * 60), NOW)).toBe('59 minutes ago');
  expect(ago(t, before(3 * 3600 + 1800), NOW)).toBe('3 hours ago');
  expect(ago(t, before(24 * 3600), NOW)).toBe('1 day ago');
  expect(ago(t, before(3 * 24 * 3600), NOW)).toBe('3 days ago');
  expect(ago(t, before(14 * 24 * 3600), NOW)).toBe('14 days ago');
  expect(ago(t, before(65 * 24 * 3600), NOW)).toBe('2 months ago');
  expect(ago(t, before(400 * 24 * 3600), NOW)).toBe('1 year ago');
});

test('a time a little ahead of the clock is just now', () => {
  expect(ago(t, before(-30), NOW)).toBe('just now');
});

test('dates are day, short month and year', () => {
  expect(day(t, '2026-12-23T11:00:00Z', 'UTC')).toBe('23 Dec 2026');
  expect(moment(t, '2026-12-23T11:05:00Z', 'UTC')).toBe('23 Dec 2026 at 11:05');
});

test('the joins are the app\'s own, the same under any ICU: " at " between date and time, 24-hour', () => {
  expect(moment(t, '2026-12-23T00:05:00Z', 'UTC')).toBe('23 Dec 2026 at 00:05');
  expect(dayMonth(t, '2026-12-03T23:30:00Z', 'UTC')).toBe('3 Dec');
  expect(moment(t, '2026-09-03T14:05:00Z', 'UTC')).toBe('3 Sep 2026 at 14:05');
  expect(clock('2026-12-23T23:30:00Z', 'Europe/Paris')).toBe('00:30');
  expect(dayKey('2026-12-23T23:30:00Z', 'Europe/Paris')).toBe('2026-12-24');
  expect(dayKey('2026-03-05T12:00:00Z', 'UTC')).toBe('2026-03-05');
});

test('French says the same times in its own words', () => {
  expect(ago(fr, before(20), NOW)).toBe('à l’instant');
  expect(ago(fr, before(60), NOW)).toBe('il y a 1 minute');
  expect(ago(fr, before(3 * 3600 + 1800), NOW)).toBe('il y a 3 heures');
  expect(ago(fr, before(24 * 3600), NOW)).toBe('il y a 1 jour');
  expect(ago(fr, before(65 * 24 * 3600), NOW)).toBe('il y a 2 mois');
  expect(ago(fr, before(400 * 24 * 3600), NOW)).toBe('il y a 1 an');
});

test('French dates: its own short months, the first of the month as "1er", " à " before the time', () => {
  expect(day(fr, '2026-12-23T11:00:00Z', 'UTC')).toBe('23 déc. 2026');
  expect(day(fr, '2026-12-01T11:00:00Z', 'UTC')).toBe('1er déc. 2026');
  expect(moment(fr, '2026-12-23T12:50:00Z', 'UTC')).toBe('23 déc. 2026 à 12:50');
  expect(dayMonth(fr, '2026-09-03T14:05:00Z', 'UTC')).toBe('3 sept.');
  const months = Array.from({ length: 12 }, (_, i) =>
    dayMonth(fr, `2026-${String(i + 1).padStart(2, '0')}-15T12:00:00Z`, 'UTC'),
  );
  expect(months).toEqual(
    ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'].map(
      (m) => `15 ${m}`,
    ),
  );
});
