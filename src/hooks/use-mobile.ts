// Whether the window is below md (768 px), read synchronously so the first render already picks
// the sidebar's sheet or rail and nothing swaps after paint.
import { useSyncExternalStore } from 'react';

// The exact complement of Tailwind's `md`, so a fractional width under zoom is always one or the other.
const QUERY = '(width < 48rem)';

const subscribe = (onChange: () => void) => {
  const query = matchMedia(QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(QUERY).matches);
}
