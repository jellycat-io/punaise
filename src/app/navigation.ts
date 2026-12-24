import { useSyncExternalStore } from 'react';
import { isPublic, localeOf, prefixed, storedChoice, stripLocale, withLocale, type Locale } from '@/i18n/locale.ts';
import { matchRoute, type Route } from './routes.ts';

// Paths in the app's code are unprefixed (`/privacy`); the functions here add a public page's
// language prefix (`/fr/privacy`) on the way into the history, so a link stays in its language.
// App pages carry no prefix: their language is held here, set at load (src/i18n/locale.ts,
// `entryLocale`), changed in place by the switcher, and, for a reader with no choice picked or stored,
// carried over from the last public page shown.

// Every in-app navigation fires popstate, the app's own included (navigate below).
let navigated = false;
addEventListener('popstate', () => {
  navigated = true;
});

/** Whether this document has moved since it loaded: a page shown now is a navigation's, not the load's. */
export const hasNavigated = (): boolean => navigated;

/** The language of the app pages, until a public page or the switcher changes it. */
let appLocale: Locale = 'en';
const localeListeners = new Set<() => void>();

/**
 * The language picked during this visit: by a switcher, or by an old `/fr` app link. It outlasts a
 * public page in another language, and holds where local storage is blocked.
 */
let picked: Locale | null = null;

/** The app pages' language after a public page in `locale`: a choice made or stored wins. */
const carried = (locale: Locale): Locale => picked ?? storedChoice() ?? locale;

/**
 * Sets the language at load, before anything renders, from the language of the page loaded;
 * `forced` when an old `/fr` app link set it for the visit.
 */
export function startLocale(locale: Locale, { forced = false } = {}): void {
  picked = forced ? locale : null;
  appLocale = isPublic(stripLocale(location.pathname)) ? carried(locale) : locale;
}

/** Records a switcher's choice for this visit, so a public page in another language keeps it. */
export function pickLocale(locale: Locale): void {
  picked = locale;
}

/** Shows the app pages in `locale` in place: the address stays, every reader of the language re-renders. */
export function setAppLocale(locale: Locale): void {
  picked = locale;
  appLocale = locale;
  localeListeners.forEach((listener) => listener());
}

// A public page's address names its language; an app page opened from it keeps that language,
// unless the reader picked or stored one.
addEventListener('popstate', () => {
  if (isPublic(stripLocale(location.pathname))) appLocale = carried(localeOf(location.pathname));
});

const subscribe = (onChange: () => void) => {
  addEventListener('popstate', onChange);
  localeListeners.add(onChange);
  return () => {
    removeEventListener('popstate', onChange);
    localeListeners.delete(onChange);
  };
};

/** Calls `onChange` on every navigation and every in-place language change. */
export const onLocationOrLocale = subscribe;
const snapshot = () => location.pathname + location.search;

export function useRoute(): Route {
  const href = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(href, location.origin);
  return matchRoute(stripLocale(url.pathname), url.search);
}

/** The page's language: a public page's from its path, an app page's as held here. */
export const currentLocale = (): Locale =>
  isPublic(stripLocale(location.pathname)) ? localeOf(location.pathname) : appLocale;

/** The page's language, re-read on every navigation and language switch. */
export const useLocale = (): Locale => useSyncExternalStore(subscribe, currentLocale);

/** The page's path without its language prefix: `/fr/legal` is `/legal`. */
export const currentPath = (): string => stripLocale(location.pathname);

/** An unprefixed in-app path in the page's language, for an `href`. */
export const localized = (path: string): string => withLocale(path, currentLocale());

/**
 * This page's address for a sign-in to come back to: a French app page under `/fr`, so the load
 * that comes back is French for the visit and moves to the unprefixed path.
 */
export const returnAddress = (): string =>
  location.origin + prefixed(currentPath(), currentLocale()) + location.search + location.hash;

const searchSnapshot = () => location.search;

/** The query string, `?` included, re-read on every navigation. */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, searchSnapshot);
}

/** `replace` swaps the current history entry, for a page that is gone and must not come back on Back. */
export function navigate(path: string, { replace = false } = {}): void {
  go(localized(path), replace);
}

/** Moves to `href` as it is, prefix included. */
export function go(href: string, replace = false): void {
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  dispatchEvent(new PopStateEvent('popstate'));
}

/** The history state of an entry pushed from another page: the path it came from. */
type OpenedEntry = { openedFrom: string };

/** Opens `path` from the page at `from` (both unprefixed), remembering `from` in the new entry. */
export function openFrom(from: string, path: string): void {
  history.pushState({ openedFrom: from } satisfies OpenedEntry, '', localized(path));
  dispatchEvent(new PopStateEvent('popstate'));
}

/** Opens a card from its board, remembering the board in the new entry. */
export const openCard = (board: string, card: string): void => openFrom(board, card);

/**
 * How a page that must not come back on Back leaves the history: `back` when its entry was
 * pushed from `to` itself, so the entry behind it is reused instead of copied in front of it;
 * `replace` for a page reached any other way, such as a link. A deleted card leaves for its
 * board this way, and the sign-in page for `/`.
 */
export function exitTo(state: unknown, to: string): 'back' | 'replace' {
  const from = (state as Partial<OpenedEntry> | null)?.openedFrom;
  return from === to ? 'back' : 'replace';
}

/** Set while `leaveCard`'s Back is under way. */
let leaving = false;

/**
 * Takes a deleted or vanished card's entry out of the way and shows `board`, then calls `then`
 * once the route has changed. Returns false, doing nothing, while an earlier call's Back is under way.
 */
export function leaveCard(board: string, then?: () => void): boolean {
  // A second call while Back is under way (the delete, then the board finding the card gone)
  // would go back past the board.
  if (leaving) return false;
  if (exitTo(history.state, board) === 'replace') {
    navigate(board, { replace: true });
    then?.();
    return true;
  }
  leaving = true;
  addEventListener(
    'popstate',
    () => {
      leaving = false;
      then?.();
    },
    { once: true },
  );
  history.back();
  return true;
}
