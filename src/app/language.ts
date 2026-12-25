// Switching language, and the head's hreflang links for the pages search engines index.
import { useEffect } from 'react';
import { preload } from '@/i18n/i18n.ts';
import { isPublic, LOCALES, storeLocale, withLocale, type Locale } from '@/i18n/locale.ts';
import { currentPath, go, pickLocale, setAppLocale } from './navigation.ts';
import type { Route } from './routes.ts';

/** Each language's name, written in that language. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };

/**
 * Remembers `locale` and shows the page in it. Its catalogues load first, so nothing blanks. An
 * app page switches in place, its address and history untouched. A public page moves to its twin,
 * query and fragment kept, in place of the current entry so Back doesn't flip it back; earlier
 * public entries keep their own language, since the address carries it.
 */
export async function switchLocale(locale: Locale): Promise<void> {
  storeLocale(locale);
  await preload(locale);
  if (!isPublic(currentPath())) return setAppLocale(locale);
  pickLocale(locale);
  go(withLocale(currentPath(), locale) + location.search + location.hash, true);
}

/** The routes search engines index (vercel.json lets them through). */
const INDEXED = new Set<Route['name']>(['home', 'legal', 'privacy', 'doc']);

/** `<link rel="alternate" hreflang>` for an indexed page in each language, plus x-default (English). */
export function useAlternates(route: Route): void {
  const indexed = INDEXED.has(route.name);
  const path = indexed ? currentPath() : null;
  useEffect(() => {
    if (!path) return;
    const links = [...LOCALES.map((l) => [l, l] as const), ['x-default', 'en'] as const].map(([hreflang, l]) => {
      const link = document.createElement('link');
      link.rel = 'alternate';
      link.hreflang = hreflang;
      link.href = location.origin + withLocale(path, l);
      return link;
    });
    document.head.append(...links);
    return () => links.forEach((link) => link.remove());
  }, [path]);
}
