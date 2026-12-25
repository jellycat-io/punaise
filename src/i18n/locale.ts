// Which language a page is in. The public pages (home, sign-in, legal, privacy, docs) carry it in the
// path, English unprefixed and French under `/fr`; app pages carry none and follow the stored
// choice, else the browser. Pure, apart from the stored choice, so the routing is testable.

import { DOC_SLUGS, docPath } from '@/features/docs/slugs.ts';

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];

/** Local storage key for the language the person picked with a switcher; absent until they do. */
export const LOCALE_KEY = 'punaise.lang';

const PREFIX = /^\/fr(?=[/?#]|$)/;

/** The pages with a French twin under `/fr`; every other path has no language prefix. */
const PUBLIC_PATHS = new Set(['/', '/sign-in', '/legal', '/privacy', ...DOC_SLUGS.map(docPath)]);

/** Whether an unprefixed path (query string allowed) is a public page. */
export const isPublic = (path: string): boolean =>
  PUBLIC_PATHS.has(path.replace(/[?#].*$/, '').replace(/(.)\/+$/, '$1'));

/** The language a path's prefix names: `/fr` and `/fr/...` are French, everything else English. */
export const localeOf = (pathname: string): Locale => (PREFIX.test(pathname) ? 'fr' : 'en');

/** A path without its language prefix: `/fr/legal` is `/legal`, `/fr` is `/`. */
export const stripLocale = (pathname: string): string => pathname.replace(PREFIX, '') || '/';

/** An unprefixed path (query string allowed) in a language, whether or not it is public. */
export function prefixed(path: string, locale: Locale): string {
  const bare = stripLocale(path);
  if (locale === 'en') return bare;
  return bare === '/' || bare.startsWith('/?') || bare.startsWith('/#') ? `/fr${bare.slice(1)}` : `/fr${bare}`;
}

/** A path's address in a language: a public page's twin (`/legal` in French is `/fr/legal`), an app page as it is. */
export const withLocale = (path: string, locale: Locale): string =>
  isPublic(stripLocale(path)) ? prefixed(path, locale) : stripLocale(path);

/** The first of the browser's languages Punaise speaks, by primary subtag: `fr-CA` is French. */
export function preferred(languages: readonly string[]): Locale | null {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split('-')[0];
    const found = LOCALES.find((l) => l === primary);
    if (found) return found;
  }
  return null;
}

/** The language a reader wants: the stored choice, else the browser's, else English. */
export function wanted(stored: string | null, languages: readonly string[]): Locale {
  return stored === 'fr' || stored === 'en' ? stored : (preferred(languages) ?? 'en');
}

/**
 * Where a page load at `pathname` belongs, and its language. A `/fr` public page stays French. A
 * `/fr` app path (an old link) moves to its unprefixed path, French for this visit (`forced`). An
 * unprefixed public page moves to its `/fr` twin for a reader who wants French. An app path stays,
 * in the language the reader wants. `path` is null when the address stays.
 */
export function entryLocale(
  pathname: string,
  stored: string | null,
  languages: readonly string[],
): { path: string | null; locale: Locale; forced: boolean } {
  const bare = stripLocale(pathname);
  if (localeOf(pathname) === 'fr') {
    return isPublic(bare) ? { path: null, locale: 'fr', forced: false } : { path: bare, locale: 'fr', forced: true };
  }
  const locale = wanted(stored, languages);
  if (!isPublic(bare)) return { path: null, locale, forced: false };
  return locale === 'fr'
    ? { path: prefixed(pathname, 'fr'), locale, forced: false }
    : { path: null, locale: 'en', forced: false };
}

/** The language the reader picked with a switcher, if any. */
export function storedChoice(): Locale | null {
  const stored = storedLocale();
  return stored === 'fr' || stored === 'en' ? stored : null;
}

export function storedLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    // The page keeps the choice for this visit.
  }
}
