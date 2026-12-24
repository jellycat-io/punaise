// Due dates as calendar dates (`YYYY-MM-DD`, no time), judged against a given today: the
// viewer's local date on the web, the caller's or UTC's over MCP. ISO dates compare as strings.
import type { TFunction } from 'i18next';
import { day, dayMonth } from './when.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/** A date's calendar day in local time, as `YYYY-MM-DD`. */
export function localDate(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Whether `value` is a real calendar date written `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/** The Sunday ending `today`'s week, weeks starting on Monday. */
export function weekEnd(today: string): string {
  const at = new Date(`${today}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + ((7 - at.getUTCDay()) % 7));
  return at.toISOString().slice(0, 10);
}

/** Before today; never for a card in the done column. */
export function isOverdue(due: string | null, today: string, inDoneColumn: boolean): boolean {
  return due !== null && !inDoneColumn && due < today;
}

/** From today to the coming Sunday, both included. */
export function isDueThisWeek(due: string | null, today: string): boolean {
  return due !== null && due >= today && due <= weekEnd(today);
}

/** "3 Jan", with the year when it is not today's: "3 Jan 2028". */
export function formatDue(t: TFunction<'words'>, due: string, today: string): string {
  // Noon UTC formatted in UTC: the calendar day as written, whatever the viewer's zone.
  const at = `${due}T12:00:00Z`;
  return due.slice(0, 4) === today.slice(0, 4) ? dayMonth(t, at, 'UTC') : day(t, at, 'UTC');
}
