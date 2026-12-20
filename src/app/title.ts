import { useEffect } from 'react';

/** Sets the tab title, most specific part first: "Fix the save · Marrow · Punaise". */
export function useTitle(...parts: (string | null | undefined)[]): void {
  const title = [...parts.filter(Boolean), 'Punaise'].join(' · ');
  useEffect(() => {
    document.title = title;
  }, [title]);
}
