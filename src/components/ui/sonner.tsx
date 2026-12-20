// The app's toasts: sonner themed with the popover tokens (src/styles.css), placed once in the
// shell. Sonner's region is set to aria-live="off" and two live regions here speak instead
// (src/lib/notify.ts); a toast pauses while the pointer or keyboard focus is on the stack.
import { CircleCheckIcon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { holdSuccesses, onAnnounce, type Politeness } from '@/lib/notify.ts';

type Theme = 'light' | 'dark';
const pageTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

/** The theme the page shows now, following the .dark class the theme control sets. */
function usePageTheme(): Theme {
  const [theme, setTheme] = useState(pageTheme);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(pageTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

/**
 * The text of the two live regions. A message empties its region first, so the same message twice
 * in a row is said twice; messages that come within that pause are said together.
 */
function useAnnouncements() {
  const [said, setSaid] = useState<Record<Politeness, string>>({ polite: '', assertive: '' });
  useEffect(() => {
    const pending: Record<Politeness, string[]> = { polite: [], assertive: [] };
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const unsubscribe = onAnnounce((politeness, message) => {
      pending[politeness].push(message);
      if (pending[politeness].length > 1) return;
      setSaid((s) => ({ ...s, [politeness]: '' }));
      const timer = setTimeout(() => {
        timers.delete(timer);
        const text = pending[politeness].join(' ');
        pending[politeness] = [];
        setSaid((s) => ({ ...s, [politeness]: text }));
      }, 100);
      timers.add(timer);
    });
    return () => {
      unsubscribe();
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);
  return said;
}

/**
 * Keyboard use of the stack. Sonner pauses on hover and on its hotkey but not on Tab focus, and
 * spreads the stack only then: while focus is inside, every success toast is held and the stack
 * is spread, so each toast that takes focus is seen. Closing the toast that has focus, by its
 * close button or its action, would drop it to the page: it goes to the next toast, or back to
 * where it was before entering the stack.
 */
function useStackFocus() {
  const before = useRef<HTMLElement | null>(null);
  const [inside, setInside] = useState(false);
  const handlers = {
    onFocus: (event: FocusEvent<HTMLDivElement>) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      before.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
      setInside(true);
      holdSuccesses(true);
    },
    onBlur: (event: FocusEvent<HTMLDivElement>) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      setInside(false);
      holdSuccesses(false);
    },
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      const target = event.target instanceof Element ? event.target : null;
      // The close button, or an action button, which closes its toast too.
      const closing = target
        ?.closest('[data-close-button], [data-button]')
        ?.closest<HTMLElement>('[data-sonner-toast]');
      // A pointer that closes a toast without focusing it leaves focus where it was.
      if (!closing?.contains(document.activeElement)) return;
      const next = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-sonner-toast]')].find(
        (t) => t !== closing && t.dataset.removed !== 'true',
      );
      const back = before.current?.isConnected ? before.current : document.getElementById('main');
      (next ?? back)?.focus({ preventScroll: true });
    },
  };
  return { inside, handlers };
}

/** Sonner's section is a polite live region with no prop to change it; it would say every toast
 * a second time, and politely even for errors. React leaves the unchanged prop alone after this. */
const silence = (section: HTMLElement | null) => section?.setAttribute('aria-live', 'off');

/** Whether an event happened on a toast: a sheet treats it as no click outside, so it stays open. */
export const onToast = (event: Event) =>
  event.target instanceof Element && !!event.target.closest('[data-sonner-toaster]');

export function Toaster(props: ToasterProps) {
  const theme = usePageTheme();
  const said = useAnnouncements();
  const { inside, handlers } = useStackFocus();

  return (
    <div {...handlers}>
      <p role="status" aria-live="polite" className="sr-only">
        {said.polite}
      </p>
      <p role="alert" aria-live="assertive" className="sr-only">
        {said.assertive}
      </p>
      <Sonner
        ref={silence}
        theme={theme}
        // Over the header's empty middle from 600 px up; below, under the header, above the
        // board's first card, so no control is hidden while an error waits to be closed.
        position="top-center"
        offset={{ top: 8 }}
        mobileOffset={{ top: 64 }}
        expand={inside}
        closeButton
        toastOptions={{ closeButtonAriaLabel: 'Close the notification' }}
        customAriaLabel="Notifications (Alt+T)"
        icons={{
          success: <CircleCheckIcon className="size-4 text-primary" />,
          error: <OctagonXIcon className="size-4 text-destructive" />,
        }}
        style={
          {
            '--normal-bg': 'var(--popover)',
            '--normal-text': 'var(--popover-foreground)',
            '--normal-border': 'var(--border)',
            '--border-radius': 'var(--radius)',
          } as CSSProperties
        }
        {...props}
      />
    </div>
  );
}
