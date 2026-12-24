import { expect, test } from 'bun:test';
import { pickWorkspace } from '../src/app/last-workspace.ts';

const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('a signed-in / opens the workspace last opened while the person still has it', () => {
  expect(pickWorkspace(list, 'b')).toBe('b');
});

test('with none remembered, or one the person lost, / opens the first workspace', () => {
  expect(pickWorkspace(list, null)).toBe('a');
  expect(pickWorkspace(list, 'gone')).toBe('a');
});

test('an account with no workspace gets none', () => {
  expect(pickWorkspace([], 'b')).toBeNull();
});
