// The window's width against two breakpoints, read synchronously so the first render already picks
// its layout and nothing swaps after paint.
import { useSyncExternalStore } from 'react';

/** Whether `query` matches, as a hook. */
function mediaHook(query: string): () => boolean {
  const subscribe = (onChange: () => void) => {
    const list = matchMedia(query);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  };
  return () => useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

// Each is the exact complement of a Tailwind breakpoint, so a fractional width under zoom is always
// one or the other.

/** Below `md` (768 px): the sidebar is a sheet, not a rail. */
export const useIsMobile = mediaHook('(width < 48rem)');

/** Below `sm` (640 px): a submenu has no room beside its menu. */
export const useIsNarrow = mediaHook('(width < 40rem)');
