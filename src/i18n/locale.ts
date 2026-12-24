// Which language a page is in: the path decides, English unprefixed and French under `/fr`. Pure,
// apart from the stored choice, so the routing and the first-visit move are testable.

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];

/** Local storage key for the language the person picked with a switcher; absent until they do. */
export const LOCALE_KEY = 'punaise.lang';

const PREFIX = /^\/fr(?=[/?#]|$)/;

/** The language of a path: `/fr` and `/fr/...` are French, everything else English. */
export const localeOf = (pathname: string): Locale => (PREFIX.test(pathname) ? 'fr' : 'en');

/** A path without its language prefix: `/fr/legal` is `/legal`, `/fr` is `/`. */
export const stripLocale = (pathname: string): string => pathname.replace(PREFIX, '') || '/';

/** An unprefixed path (query string allowed) in a language: `/legal` in French is `/fr/legal`. */
export function withLocale(path: string, locale: Locale): string {
  const bare = stripLocale(path);
  if (locale === 'en') return bare;
  return bare === '/' || bare.startsWith('/?') || bare.startsWith('/#') ? `/fr${bare.slice(1)}` : `/fr${bare}`;
}

/** The first of the browser's languages Punaise speaks, by primary subtag: `fr-CA` is French. */
export function preferred(languages: readonly string[]): Locale | null {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split('-')[0];
    const found = LOCALES.find((l) => l === primary);
    if (found) return found;
  }
  return null;
}

/**
 * Where a page load at `pathname` belongs: its `/fr` twin when the path is unprefixed and the
 * stored choice is French, or there is none and the browser prefers French; otherwise null, stay.
 * A `/fr` path is never moved, nor anyone who chose English.
 */
export function firstVisitMove(pathname: string, stored: string | null, languages: readonly string[]): string | null {
  if (localeOf(pathname) === 'fr') return null;
  const wanted = stored === 'fr' || stored === 'en' ? stored : preferred(languages);
  return wanted === 'fr' ? withLocale(pathname, 'fr') : null;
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
    // The page's address still carries the choice for this visit.
  }
}
