import { useSyncExternalStore } from 'react';
import { localeOf, stripLocale, withLocale, type Locale } from '@/i18n/locale.ts';
import { matchRoute, type Route } from './routes.ts';

// Paths in the app's code are unprefixed (`/privacy`); the functions here add the page's
// language prefix (`/fr/privacy`) on the way into the history, so a link stays in its language.

// Every in-app navigation fires popstate, the app's own included (navigate below).
let navigated = false;
addEventListener('popstate', () => {
  navigated = true;
});

/** Whether this document has moved since it loaded: a page shown now is a navigation's, not the load's. */
export const hasNavigated = (): boolean => navigated;

const subscribe = (onChange: () => void) => {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
};
const snapshot = () => location.pathname + location.search;

export function useRoute(): Route {
  const href = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(href, location.origin);
  return matchRoute(stripLocale(url.pathname), url.search);
}

/** The page's language, from its path. */
export const currentLocale = (): Locale => localeOf(location.pathname);

const localeSnapshot = () => localeOf(location.pathname);

/** The page's language, re-read on every navigation. */
export const useLocale = (): Locale => useSyncExternalStore(subscribe, localeSnapshot);

/** The page's path without its language prefix: `/fr/w/…` is `/w/…`. */
export const currentPath = (): string => stripLocale(location.pathname);

/** An unprefixed in-app path in the page's language, for an `href`. */
export const localized = (path: string): string => withLocale(path, currentLocale());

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
