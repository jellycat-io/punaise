import { expect, test } from 'bun:test';
import { parseSidebarState } from '../src/app/sidebar-state.ts';

test('a stored sidebar state reads as open or collapsed', () => {
  expect(parseSidebarState('expanded')).toBe(true);
  expect(parseSidebarState('collapsed')).toBe(false);
});

test('anything else is no choice yet', () => {
  for (const value of [null, '', 'true', 'Expanded', 'open']) expect(parseSidebarState(value)).toBeNull();
});
