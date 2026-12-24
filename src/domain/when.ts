// Dates as the app writes them: "3 hours ago", "23 Dec 2026", and the full time for a tooltip.
// date-fns formats them in the catalogue's language (`dateLocale`) with the catalogue's patterns,
// never the browser's locale; a given `timeZone` formats there, else in the viewer's zone.
import { tz } from '@date-fns/tz';
import { format, formatDistanceStrict, type Locale } from 'date-fns';
import { enGB } from 'date-fns/locale/en-GB';
import { fr } from 'date-fns/locale/fr';
import type { TFunction } from 'i18next';

type Words = TFunction<'words'>;

const LOCALES: Record<string, Locale> = { en: enGB, fr };

/** The date-fns locale of the catalogue `t` reads. */
export const dateLocale = (t: Words): Locale => LOCALES[t('dateLocale')] ?? enGB;

/** Formats `date` with a pattern, in the catalogue's language and in `timeZone` when given. */
function formatIn(t: Words, date: string | Date, pattern: string, timeZone?: string): string {
  return format(new Date(date), pattern, { locale: dateLocale(t), ...(timeZone ? { in: tz(timeZone) } : {}) });
}

/** How long before `now` the time `iso` was, in the largest whole unit: "3 hours ago". */
export function ago(t: Words, iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (now.getTime() - then.getTime() < 60_000) return t('ago.justNow');
  return formatDistanceStrict(then, now, { addSuffix: true, locale: dateLocale(t), roundingMethod: 'floor' });
}

/** A calendar date: "23 Dec 2026". */
export const day = (t: Words, iso: string | Date, timeZone?: string): string =>
  formatIn(t, iso, t('format.day'), timeZone);

/** A day of the month: "23 Dec". */
export const dayMonth = (t: Words, iso: string | Date, timeZone?: string): string =>
  formatIn(t, iso, t('format.dayMonth'), timeZone);

/** A 24-hour time: "14:05". */
export const clock = (iso: string | Date, timeZone?: string): string =>
  format(new Date(iso), 'HH:mm', timeZone ? { in: tz(timeZone) } : {});

/** The calendar day as a key, `2026-12-23`, for comparing days. */
export const dayKey = (iso: string | Date, timeZone?: string): string =>
  format(new Date(iso), 'yyyy-MM-dd', timeZone ? { in: tz(timeZone) } : {});

/** A date and time: "23 Dec 2026 at 12:50". */
export const moment = (t: Words, iso: string, timeZone?: string): string =>
  t('date.at', { date: day(t, iso, timeZone), time: clock(iso, timeZone) });

/** A day of the month and time: "23 Dec at 14:05". */
export const dayMonthTime = (t: Words, iso: string, timeZone?: string): string =>
  t('date.at', { date: dayMonth(t, iso, timeZone), time: clock(iso, timeZone) });
