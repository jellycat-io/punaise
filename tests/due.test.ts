import { describe, expect, test } from 'bun:test';
import { formatDue, isDueThisWeek, isIsoDate, isOverdue, localDate, weekEnd } from '../src/domain/due.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

describe('due dates', () => {
  test('a local date is the calendar day where the viewer is', () => {
    expect(localDate(new Date(2026, 0, 3, 23, 59))).toBe('2026-01-03');
    expect(localDate(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  test('only real calendar dates pass', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-1-01')).toBe(false);
    expect(isIsoDate('tomorrow')).toBe(false);
  });

  test('a week runs Monday to Sunday', () => {
    // 2026-12-21 is a Monday, 2026-12-27 a Sunday.
    expect(weekEnd('2026-12-21')).toBe('2026-12-27');
    expect(weekEnd('2026-12-23')).toBe('2026-12-27');
    expect(weekEnd('2026-12-27')).toBe('2026-12-27');
    expect(weekEnd('2026-12-31')).toBe('2027-01-03');
  });

  test('overdue is before today, never in the done column, never without a date', () => {
    expect(isOverdue('2026-12-22', '2026-12-23', false)).toBe(true);
    expect(isOverdue('2026-12-23', '2026-12-23', false)).toBe(false);
    expect(isOverdue('2026-12-22', '2026-12-23', true)).toBe(false);
    expect(isOverdue(null, '2026-12-23', false)).toBe(false);
  });

  test('this week is today to the coming Sunday', () => {
    expect(isDueThisWeek('2026-12-23', '2026-12-23')).toBe(true);
    expect(isDueThisWeek('2026-12-27', '2026-12-23')).toBe(true);
    expect(isDueThisWeek('2026-12-28', '2026-12-23')).toBe(false);
    expect(isDueThisWeek('2026-12-22', '2026-12-23')).toBe(false);
    expect(isDueThisWeek(null, '2026-12-23')).toBe(false);
  });

  test('a due date reads as a day and month, with the year when it is not this one', () => {
    expect(formatDue(t, '2026-01-03', '2026-12-23')).toBe('3 Jan');
    expect(formatDue(t, '2027-01-03', '2026-12-23')).toBe('3 Jan 2027');
    expect(formatDue(fr, '2026-01-03', '2026-12-23')).toBe('3 janv.');
    expect(formatDue(fr, '2027-02-01', '2026-12-23')).toBe('1er févr. 2027');
  });
});
