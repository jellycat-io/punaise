// Switching language, and the head's hreflang links for the pages search engines index.
import { useEffect } from 'react';
import { preload } from '@/i18n/i18n.ts';
import { LOCALES, storeLocale, withLocale, type Locale } from '@/i18n/locale.ts';
import { currentPath, go } from './navigation.ts';
import type { Route } from './routes.ts';

/** Each language's name, written in that language. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };

/**
 * Remembers `locale` and shows the same page in it, query and fragment kept, in place of the
 * current entry so Back doesn't flip it back. Its catalogues load first, so nothing blanks. The
 * entry's state goes: a card opened from its board then leaves by replacing its entry, not by
 * Back, which would land on the board in the other language. Entries from before the switch
 * keep their own language, since the address carries it.
 */
export async function switchLocale(locale: Locale): Promise<void> {
  storeLocale(locale);
  await preload(locale);
  go(withLocale(currentPath(), locale) + location.search + location.hash, true);
}

/** The routes search engines index (vercel.json lets them through). */
const INDEXED = new Set<Route['name']>(['home', 'legal', 'privacy']);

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
