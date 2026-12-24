import { describe, expect, test } from 'bun:test';
import {
  isPaletteKey,
  isShortcutsKey,
  isTypingTarget,
  shortcutSections,
  TYPING,
  type KeyPress,
} from '../src/domain/shortcuts.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'settings');

const press = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

// Matches the way Element.closest would for the element itself, by its own selector text.
const at = (selector: string) => ({ closest: (s: string) => (s.split(', ').includes(selector) ? {} : null) });
const all = (mac: boolean) => shortcutSections(mac, t).flatMap((s) => s.shortcuts);

describe('isPaletteKey', () => {
  test('Cmd+K on a Mac, Ctrl+K elsewhere, either case', () => {
    expect(isPaletteKey(press('k', { metaKey: true }), true)).toBe(true);
    expect(isPaletteKey(press('K', { metaKey: true }), true)).toBe(true);
    expect(isPaletteKey(press('k', { ctrlKey: true }), false)).toBe(true);
  });

  test('not the other platform’s modifier, nor with Alt or Shift, nor K alone', () => {
    expect(isPaletteKey(press('k', { ctrlKey: true }), true)).toBe(false);
    expect(isPaletteKey(press('k', { metaKey: true }), false)).toBe(false);
    expect(isPaletteKey(press('k', { metaKey: true, ctrlKey: true }), true)).toBe(false);
    expect(isPaletteKey(press('k', { metaKey: true, altKey: true }), true)).toBe(false);
    expect(isPaletteKey(press('k', { metaKey: true, shiftKey: true }), true)).toBe(false);
    expect(isPaletteKey(press('k'), true)).toBe(false);
  });
});

describe('isShortcutsKey', () => {
  test('? with whatever Shift the layout needs', () => {
    expect(isShortcutsKey(press('?', { shiftKey: true }))).toBe(true);
    expect(isShortcutsKey(press('?'))).toBe(true);
  });

  test('not with Ctrl, Cmd or Alt, nor the / under it', () => {
    expect(isShortcutsKey(press('?', { ctrlKey: true }))).toBe(false);
    expect(isShortcutsKey(press('?', { metaKey: true }))).toBe(false);
    expect(isShortcutsKey(press('?', { altKey: true }))).toBe(false);
    expect(isShortcutsKey(press('/'))).toBe(false);
  });
});

describe('isTypingTarget', () => {
  test('text fields, editable regions and type-ahead widgets keep their keys', () => {
    for (const s of [
      'textarea',
      'select',
      '[role=textbox]',
      '[role=combobox]',
      '[role=listbox]',
      '[role=menu]',
      '[contenteditable]:not([contenteditable=false])',
    ])
      expect(isTypingTarget(at(s))).toBe(true);
  });

  test('a button, the page or no target does not', () => {
    expect(isTypingTarget(at('button'))).toBe(false);
    expect(isTypingTarget({ closest: () => null })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({})).toBe(false);
  });

  test('a checkbox or a button input is not a text field', () => {
    expect(TYPING).toContain('input:not([type=checkbox],[type=radio],[type=button]');
  });
});

describe('shortcutSections', () => {
  test('lists the palette, the sheet, the card and column moves and Escape', () => {
    const lines = all(true).map((s) => `${s.keys.join('+')} ${s.what}`);
    expect(lines).toEqual(
      expect.arrayContaining([
        '⌘+K Open the command palette',
        '? Show these shortcuts',
        '⌥ Option+↑ Move the card up its column',
        '⌥ Option+→ Move the column right',
        'Esc Close the palette, a sheet, a dialog or a menu',
      ]),
    );
  });

  test('names Ctrl and Alt off a Mac', () => {
    const lines = all(false).map((s) => s.keys.join('+'));
    expect(lines).toContain('Ctrl+K');
    expect(lines).toContain('Alt+←');
  });

  test('says the same shortcuts in French, keys unchanged', () => {
    const fr = shortcutSections(true, tFor('fr', 'settings'));
    const lines = fr.flatMap((s) => s.shortcuts).map((s) => `${s.keys.join('+')} ${s.what}`);
    expect(lines).toContain('⌘+K Ouvrir la palette de commandes');
    expect(lines).toContain('⌥ Option+↑ Monter la carte dans sa colonne');
    expect(fr.map((s) => s.title)).toContain('Partout');
    expect(lines).toHaveLength(all(true).length);
  });

  test('every single-key shortcut is marked, so the setting can name it', () => {
    for (const shortcut of all(true))
      expect(Boolean(shortcut.single)).toBe(shortcut.keys.length === 1 && shortcut.keys[0] === '?');
  });
});
