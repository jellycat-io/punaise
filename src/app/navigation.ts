import { useSyncExternalStore } from 'react';
import { matchRoute, type Route } from './routes.ts';

const subscribe = (onChange: () => void) => {
  addEventListener('popstate', onChange);
  return () => removeEventListener('popstate', onChange);
};
const snapshot = () => location.pathname + location.search;

export function useRoute(): Route {
  const href = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(href, location.origin);
  return matchRoute(url.pathname, url.search);
}

const searchSnapshot = () => location.search;

/** The query string, `?` included, re-read on every navigation. */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, searchSnapshot);
}

/** `replace` swaps the current history entry, for a page that is gone and must not come back on Back. */
export function navigate(path: string, { replace = false } = {}): void {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}

/** The history state of an entry the board pushed to open a card: the board path it came from. */
type CardEntry = { openedFrom: string };

/** Opens a card from its board, remembering the board in the new entry. */
export function openCard(board: string, card: string): void {
  history.pushState({ openedFrom: board } satisfies CardEntry, '', card);
  dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * How a card that must not come back on Back leaves the history: `back` when its entry was
 * pushed from this very board, so the board entry behind it is reused instead of copied in front
 * of it; `replace` for a card reached any other way, such as a link.
 */
export function cardExit(state: unknown, board: string): 'back' | 'replace' {
  const from = (state as Partial<CardEntry> | null)?.openedFrom;
  return from === board ? 'back' : 'replace';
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
  if (cardExit(history.state, board) === 'replace') {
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
