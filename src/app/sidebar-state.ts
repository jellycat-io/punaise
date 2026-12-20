// Whether the sidebar is expanded, kept in local storage so it survives a reload; no cookie,
// since only this tab's code reads it (docs/privacy.md).
import { useCallback, useState } from 'react';

const KEY = 'punaise.sidebar';

/** The stored value as open or collapsed; anything else is no choice yet. */
export function parseSidebarState(value: string | null): boolean | null {
  return value === 'expanded' ? true : value === 'collapsed' ? false : null;
}

function stored(fallback: () => boolean): boolean {
  try {
    return parseSidebarState(localStorage.getItem(KEY)) ?? fallback();
  } catch {
    return fallback();
  }
}

/** `fallback` decides when nothing is stored yet. */
export function useSidebarState(fallback: () => boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => stored(fallback));
  const choose = useCallback((next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(KEY, next ? 'expanded' : 'collapsed');
    } catch {
      // The choice still holds for this tab.
    }
  }, []);
  return [open, choose];
}
