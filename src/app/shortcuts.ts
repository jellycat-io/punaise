// The command palette's and the shortcuts sheet's open state, shared by the global keys, the
// account menu and the palette itself, and the per-device setting for single-key shortcuts.
import { store } from '@/lib/store.ts';

export type Overlay = 'palette' | 'shortcuts' | null;

/** At most one of the two is open: opening one closes the other. */
export const overlay = store<Overlay>(null);

/** Where focus was when the first of the two opened: both give it back there on closing. */
let opener: HTMLElement | null = null;

/** Opens `which`; `from` stands for where focus was, when that element is about to go (a menu item). */
export function openOverlay(which: Exclude<Overlay, null>, from?: HTMLElement | null) {
  if (overlay.get() === null) opener = from ?? (document.activeElement as HTMLElement | null);
  overlay.set(which);
}

/**
 * Base UI's `finalFocus` for the palette and the sheet: where focus was when they opened, or the
 * main landmark itself when that element is gone or hidden (the mobile sidebar closed, a menu
 * unmounted). Nothing while the other one is open, which holds focus by then.
 */
export function overlayReturn(): HTMLElement | false {
  if (overlay.get() !== null) return false;
  if (opener?.isConnected && opener !== document.body && opener.checkVisibility()) return opener;
  // Focused here: Base UI would move on to the first control inside a container it cannot tab to.
  document.getElementById('main')?.focus({ preventScroll: true });
  return false;
}

/** Stored per device: off is "off", anything else (nothing stored included) is on. */
const KEY = 'punaise.single-key-shortcuts';

function savedSingleKeys(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Whether shortcuts without a modifier, such as `?`, are on (WCAG 2.1.4). */
export const singleKeys = store(savedSingleKeys());

export function setSingleKeys(on: boolean) {
  singleKeys.set(on);
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    // The choice still holds for this tab.
  }
}

/** The event that last closed the palette or the shortcuts sheet. */
let closedBy: Event | undefined;

/** Closes `which` if it is the one open, remembering the event that closed it. */
export function closeOverlay(which: Exclude<Overlay, null>, event?: Event) {
  if (overlay.get() !== which) return;
  closedBy = event;
  overlay.set(null);
}

/**
 * Whether a press, a click outside or an Escape belongs to the palette or the shortcuts sheet, so
 * a sheet open beneath them (the card's) must not close on it too.
 */
export function overlayOwns(event: Event | undefined): boolean {
  return overlay.get() !== null || (event !== undefined && event === closedBy);
}
