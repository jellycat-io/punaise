// The app's toasts: sonner themed with the popover tokens (src/styles.css), placed once in the
// shell. Sonner's region is set to aria-live="off" and two live regions here speak instead
// (src/lib/notify.ts); a toast pauses while the pointer or keyboard focus is on the stack.
import { CircleCheckIcon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react';
import { Toaster as Sonner, useSonner, type ToasterProps } from 'sonner';
import { useIsMobile } from '@/hooks/use-mobile';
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
      const closing = target?.closest('[data-close], [data-button]')?.closest<HTMLElement>('[data-sonner-toast]');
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

/**
 * While an error waits at the bottom of the window, how far the stack reaches up: as
 * `--toast-reach` from the window's bottom edge, for the sheets that cover the footer, and as
 * `--toast-clearance` from the footer's top, for the board and the pages. They pad their ends by
 * it, so their controls stay clear of the error. A success alone leaves the layout as it is: it is
 * gone in seconds.
 */
function useErrorClearance(bottom: boolean, spread: boolean) {
  const { toasts } = useSonner();
  // The stack as one key: any toast that comes, goes or changes type moves the errors in it.
  const stack = bottom ? toasts.map((t) => `${t.id}:${t.type}`).join(' ') + (spread ? ' spread' : '') : '';
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      const tops = [
        ...document.querySelectorAll(
          '[data-sonner-toast][data-type="error"]:not([data-visible="false"]):not([data-removed="true"])',
        ),
      ].map((t) => t.getBoundingClientRect().top);
      if (!stack || tops.length === 0) {
        root.style.removeProperty('--toast-reach');
        root.style.removeProperty('--toast-clearance');
        return;
      }
      const reach = Math.max(0, Math.ceil(innerHeight - Math.min(...tops)));
      const footer = parseFloat(root.style.getPropertyValue('--footer-height')) || 0;
      root.style.setProperty('--toast-reach', `${reach}px`);
      root.style.setProperty('--toast-clearance', `${Math.max(0, reach - footer)}px`);
    };
    // Every frame while the stack slides into place, then whenever the window changes size.
    const start = performance.now();
    let frame = requestAnimationFrame(function follow(now) {
      measure();
      if (now - start < 1000) frame = requestAnimationFrame(follow);
    });
    addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', measure);
    };
  }, [stack]);
  // Left in place between measures, so the layout does not jump; gone with the toaster.
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty('--toast-reach');
      document.documentElement.style.removeProperty('--toast-clearance');
    },
    [],
  );
}

export function Toaster(props: ToasterProps) {
  const theme = usePageTheme();
  const said = useAnnouncements();
  const { inside, handlers } = useStackFocus();
  // Bottom right from md up, above the footer; below md, at the top, under the header.
  const narrow = useIsMobile();
  useErrorClearance(!narrow, inside);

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
        // Below md: over the header's empty middle from 600 px, under the header below that, so
        // no control is hidden while an error waits to be closed.
        position={narrow ? 'top-center' : 'bottom-right'}
        offset={narrow ? { top: 8 } : { bottom: 'calc(var(--footer-height, 2rem) + 0.75rem)', right: 16 }}
        mobileOffset={{ top: 64 }}
        expand={inside}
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
