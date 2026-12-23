// The app's keyboard shortcuts: which key press is which, when a single-key shortcut must stay
// quiet, and the list the shortcuts sheet shows.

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
export function shortcutSections(mac: boolean): ShortcutSection[] {
  const command = mac ? '⌘' : 'Ctrl';
  const alt = mac ? '⌥ Option' : 'Alt';
  return [
    {
      title: 'Anywhere',
      shortcuts: [
        { keys: [command, 'K'], what: 'Open the command palette' },
        { keys: ['?'], what: 'Show these shortcuts', single: true },
        { keys: [command, 'B'], what: 'Show or hide the sidebar' },
        { keys: [alt, 'T'], what: 'Go to the notifications' },
        { keys: ['Esc'], what: 'Close the palette, a sheet, a dialog or a menu' },
      ],
    },
    {
      title: 'On a focused card',
      shortcuts: [
        { keys: [alt, '↑'], what: 'Move the card up its column' },
        { keys: [alt, '↓'], what: 'Move the card down its column' },
        { keys: [alt, '←'], what: 'Move the card to the column on the left' },
        { keys: [alt, '→'], what: 'Move the card to the column on the right' },
      ],
    },
    {
      title: 'On a column’s menu button',
      shortcuts: [
        { keys: [alt, '←'], what: 'Move the column left' },
        { keys: [alt, '→'], what: 'Move the column right' },
      ],
    },
    {
      title: 'In the card’s checklist',
      shortcuts: [
        { keys: [alt, '↑'], what: 'Move the item up' },
        { keys: [alt, '↓'], what: 'Move the item down' },
      ],
    },
    {
      title: 'In the command palette',
      shortcuts: [
        { keys: ['↑', '↓'], what: 'Choose a command' },
        { keys: ['Enter'], what: 'Run it' },
      ],
    },
  ];
}
