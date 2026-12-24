// The app's keyboard shortcuts: which key press is which, when a single-key shortcut must stay
// quiet, and the list the shortcuts sheet shows, its words from the settings catalogue.
import type { TFunction } from 'i18next';

/** What matching reads of a key press. */
export type KeyPress = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

/** Cmd+K on a Mac, Ctrl+K elsewhere: a Mac's Ctrl+K deletes to the end of the line in a field. */
export function isPaletteKey(event: KeyPress, mac: boolean): boolean {
  const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
}

/**
 * `?` alone opens the shortcuts sheet. Matched by the character, so it works on any keyboard
 * layout; Shift is whatever the layout needs to type it.
 */
export function isShortcutsKey(event: KeyPress): boolean {
  return event.key === '?' && !event.metaKey && !event.ctrlKey && !event.altKey;
}

/**
 * Where a single key belongs to the control under it: a text field, an editable region, or a
 * widget that types ahead (a select, a menu, a list box). Shortcuts without a modifier stay quiet
 * there.
 */
export const TYPING =
  'input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=range],[type=color],[type=file]), textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=combobox], [role=listbox], [role=menu], [role=searchbox], [role=spinbutton], [role=slider]';

/** Whether a single-key shortcut must leave this key press to `target`. */
export function isTypingTarget(target: { closest?: (selector: string) => unknown } | null): boolean {
  return Boolean(target?.closest?.(TYPING));
}

export type Shortcut = {
  /** Each key in order, as the sheet shows it. */
  keys: string[];
  what: string;
  /** A single key, which the setting turns off. */
  single?: boolean;
};

export type ShortcutSection = { title: string; shortcuts: Shortcut[] };

/** Every shortcut, as the sheet lists them. `?` is listed even when off, marked as such. */
export function shortcutSections(mac: boolean, t: TFunction<'settings'>): ShortcutSection[] {
  const command = mac ? '⌘' : 'Ctrl';
  const alt = mac ? '⌥ Option' : 'Alt';
  return [
    {
      title: t('shortcuts.anywhere.title'),
      shortcuts: [
        { keys: [command, 'K'], what: t('shortcuts.anywhere.palette') },
        { keys: ['?'], what: t('shortcuts.anywhere.sheet'), single: true },
        { keys: [command, 'B'], what: t('shortcuts.anywhere.sidebar') },
        { keys: [alt, 'T'], what: t('shortcuts.anywhere.notifications') },
        { keys: ['Esc'], what: t('shortcuts.anywhere.close') },
      ],
    },
    {
      title: t('shortcuts.card.title'),
      shortcuts: [
        { keys: [alt, '↑'], what: t('shortcuts.card.up') },
        { keys: [alt, '↓'], what: t('shortcuts.card.down') },
        { keys: [alt, '←'], what: t('shortcuts.card.left') },
        { keys: [alt, '→'], what: t('shortcuts.card.right') },
      ],
    },
    {
      title: t('shortcuts.column.title'),
      shortcuts: [
        { keys: [alt, '←'], what: t('shortcuts.column.left') },
        { keys: [alt, '→'], what: t('shortcuts.column.right') },
      ],
    },
    {
      title: t('shortcuts.checklist.title'),
      shortcuts: [
        { keys: [alt, '↑'], what: t('shortcuts.checklist.up') },
        { keys: [alt, '↓'], what: t('shortcuts.checklist.down') },
      ],
    },
    {
      title: t('shortcuts.palette.title'),
      shortcuts: [
        { keys: ['↑', '↓'], what: t('shortcuts.palette.choose') },
        { keys: ['Enter'], what: t('shortcuts.palette.run') },
      ],
    },
  ];
}
