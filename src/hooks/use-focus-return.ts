// Focus for a control that goes with the failure it retries: a page's (src/components/page-state.tsx,
// page-failed.tsx) or a part of a sheet's.
import { useCallback, useEffect, useRef } from 'react';

const pageStart = () => document.getElementById('main');

/**
 * Focus for a control that goes with its state: when the state unmounts (the page loaded, the
 * session came back) while the control held focus, focus goes to `target`, by default the page's
 * start, unless something other than what contains the target has taken it. A blur toward somewhere
 * else clears it; the control's removal does not, and by the time the state unmounts the control is
 * already out of the page.
 */
export function useFocusReturn(target: () => HTMLElement | null = pageStart) {
  const focused = useRef(false);
  const latest = useRef(target);
  useEffect(() => {
    latest.current = target;
  });
  useEffect(
    () => () => {
      if (focused.current)
        requestAnimationFrame(() => {
          const to = latest.current();
          // A sheet takes the focus itself when the control that held it goes.
          if (!document.activeElement || document.activeElement.contains(to)) to?.focus();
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
  /** The control goes while the state stays: focus goes to the target now, if it held it. */
  const returnNow = useCallback(() => {
    if (!focused.current) return;
    focused.current = false;
    latest.current()?.focus();
  }, []);
  return { returnNow, track };
}
