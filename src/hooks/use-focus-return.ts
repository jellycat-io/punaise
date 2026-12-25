// Focus for the control of a whole-page state (src/components/page-state.tsx, page-failed.tsx).
import { useCallback, useEffect, useRef } from 'react';

/**
 * Focus for a control that goes with its page state: when the state unmounts (the page loaded, the
 * session came back) while the control held focus, focus goes to the page's start, unless the page
 * has put it somewhere itself. A blur toward somewhere else clears it; the control's removal does
 * not, and by the time the state unmounts the control is already out of the page.
 */
export function useFocusReturn() {
  const focused = useRef(false);
  useEffect(
    () => () => {
      if (focused.current)
        requestAnimationFrame(() => {
          if (!document.activeElement || document.activeElement === document.body)
            document.getElementById('main')?.focus();
        });
    },
    [],
  );
  const track = {
    onFocus: () => {
      focused.current = true;
    },
    onBlur: (event: React.FocusEvent) => {
      if (event.relatedTarget) focused.current = false;
    },
  };
  /** The control goes while the state stays: focus goes to the page's start now, if it held it. */
  const returnNow = useCallback(() => {
    if (!focused.current) return;
    focused.current = false;
    document.getElementById('main')?.focus();
  }, []);
  return { returnNow, track };
}
