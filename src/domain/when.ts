// Dates as Connections writes them: "3 hours ago", "23 Dec 2026", and the full time for a
// tooltip. English, as the rest of the app's text. Every format names its locale and builds its
// own joins, so the words are the same whatever the browser's locale or ICU version.

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** How long before `now` the time `iso` was, in the largest whole unit: "3 hours ago". */
export function ago(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  for (const [unit, size] of STEPS) {
    if (seconds >= size) return relative.format(-Math.floor(seconds / size), unit);
  }
  return 'just now';
}

/** Short month names, the app's own so no ICU version turns "Sep" into "Sept". */
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formats = new Map<string, Intl.DateTimeFormat>();

/** A date's numbers in a time zone (the viewer's when none is given), the month as its name. */
function parts(iso: string | Date, timeZone?: string) {
  // Keyed by the zone in force, so a viewer whose zone changes gets the new one.
  const key = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    });
    formats.set(key, format);
  }
  const found: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const p of format.formatToParts(new Date(iso))) found[p.type] = p.value;
  const month = Number(found.month);
  return {
    year: found.year ?? '',
    month: MONTHS[month - 1] ?? '',
    monthNumber: String(month).padStart(2, '0'),
    day: String(Number(found.day)),
    dayPadded: String(Number(found.day)).padStart(2, '0'),
    hour: (found.hour ?? '').padStart(2, '0'),
    minute: (found.minute ?? '').padStart(2, '0'),
  };
}

/** A calendar date: "23 Dec 2026". */
export function day(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.day} ${p.month} ${p.year}`;
}

/** A day of the month: "23 Dec". */
export function dayMonth(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.day} ${p.month}`;
}

/** A 24-hour time: "14:05". */
export function clock(iso: string | Date, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** The calendar day as a key, `2026-12-23`, for comparing days. */
export function dayKey(iso: string | Date, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.year}-${p.monthNumber}-${p.dayPadded}`;
}

/** A date and time: "23 Dec 2026 at 12:50". */
export function moment(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.day} ${p.month} ${p.year} at ${p.hour}:${p.minute}`;
}
