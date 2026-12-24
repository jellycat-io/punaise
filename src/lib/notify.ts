// Toasts and what screen readers hear of them. Sonner's own region is silenced (ui/sonner.tsx):
// the Toaster's two live regions say each message once, politely for news and assertively for
// errors, and they stay audible while a modal sheet hides the rest of the page.
import { t as translate } from 'i18next';
import { XIcon } from 'lucide-react';
import { createElement } from 'react';
import { toast } from 'sonner';

export type Politeness = 'polite' | 'assertive';
type Listener = (politeness: Politeness, message: string) => void;

const listeners = new Set<Listener>();

/** Subscribes the Toaster's live regions; returns the unsubscribe. */
export function onAnnounce(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function announce(politeness: Politeness, message: string) {
  for (const listener of listeners) listener(politeness, message);
}

let made = 0;

/**
 * Each toast's own close button, passed as its action so it comes last in the toast, after an
 * Undo passed as its cancel: the order it is read and tabbed in is the order it is seen.
 */
const closeButton = (id: string | number) =>
  createElement(
    'button',
    { type: 'button', 'data-close': '', 'aria-label': translate('notify.close'), onClick: () => toast.dismiss(id) },
    createElement(XIcon, { 'aria-hidden': true }),
  );

/** How long a success stays, unless hovered or focused; one with an action, such as Undo, longer. */
export const SUCCESS_MS = 6000;
const ACTION_MS = 10000;

/** Each success toast's own time, to give back when a hold ends. */
const durations = new Map<string | number, number>();

/** Whether keyboard focus is in the toast stack: a success that arrives then is held too. */
let held = false;

/** Holds every success toast showing (Infinity) or gives it its full time again. */
export function holdSuccesses(hold: boolean) {
  held = hold;
  for (const t of toast.getToasts()) {
    if ('type' in t && t.type === 'success' && typeof t.title === 'string')
      toast.success(t.title, { id: t.id, duration: hold ? Infinity : (durations.get(t.id) ?? SUCCESS_MS) });
  }
}

/**
 * Something worked. `silent` shows the toast without announcing it, for a page whose own
 * `role="status"` already says the same. An `action` is a button in the toast, said aloud with
 * the way to reach it.
 */
export function notifySuccess(
  message: string,
  options: { silent?: boolean; action?: { label: string; onClick: () => void } } = {},
) {
  const { action } = options;
  const duration = action ? ACTION_MS : SUCCESS_MS;
  const id = `toast-${++made}`;
  toast.success(message, {
    id,
    duration: held ? Infinity : duration,
    // Sonner closes a toast by its cancel without calling onDismiss, so the entry goes here.
    ...(action
      ? {
          cancel: {
            label: action.label,
            onClick: () => {
              durations.delete(id);
              action.onClick();
            },
          },
        }
      : {}),
    action: closeButton(id),
    onDismiss: (t) => durations.delete(t.id),
    onAutoClose: (t) => durations.delete(t.id),
  });
  durations.set(id, duration);
  if (!options.silent)
    announce('polite', action ? translate('notify.actionHint', { message, action: action.label }) : message);
}

/** Something worked that the page already shows, such as a card moved by key: said aloud, no toast. */
export function announceSuccess(message: string) {
  announce('polite', message);
}

/**
 * Something failed that the page shows nowhere else. It stays until closed (2.2.1). `id` keeps a
 * repeated failure, such as a refresh that keeps failing, to one toast, said aloud only the first
 * time; `dismissNotice` takes it away once the failure is over.
 */
export function notifyError(message: string, options: { id?: string } = {}) {
  const { id } = options;
  const showing = id !== undefined && toast.getToasts().some((t) => t.id === id);
  const shown = id ?? `toast-${++made}`;
  toast.error(message, { id: shown, duration: Infinity, action: closeButton(shown) });
  if (!showing) announce('assertive', message);
}

/**
 * Takes away the toast shown with this id, if it is still there. Not while keyboard focus is in
 * the stack: the toast may be the one being read, and removing it would drop focus to the page.
 */
export function dismissNotice(id: string) {
  if (!held) toast.dismiss(id);
}
