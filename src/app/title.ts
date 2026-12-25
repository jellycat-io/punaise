import { useEffect } from 'react';

/**
 * Sets the tab title, most specific part first: "Fix the save · Marrow · Punaise". `false` first
 * sets nothing: a page showing a page state (src/components/page-state.tsx) lets it name the tab,
 * since a parent's effect runs after its child's and would name it last.
 */
export function useTitle(...parts: (string | null | undefined | false)[]): void {
  const skip = parts[0] === false;
  const title = [...parts.filter(Boolean), 'Punaise'].join(' · ');
  useEffect(() => {
    if (!skip) document.title = title;
  }, [skip, title]);
}
