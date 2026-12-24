import { afterAll, beforeEach, expect, test } from 'bun:test';
import { exitTo, leaveCard, openCard } from '../src/app/navigation.ts';

const board = '/w/11111111-2222-3333-4444-555555555555';
const card = `${board}/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee`;

/**
 * A browser history of path entries, enough for the navigation module: push, replace and Back,
 * with Back's popstate fired later, as a browser does.
 */
class FakeHistory {
  entries: { path: string; state: unknown }[] = [{ path: '/', state: null }];
  index = 0;
  pendingBack = false;
  get state() {
    return this.entries[this.index]!.state;
  }
  get path() {
    return this.entries[this.index]!.path;
  }
  pushState(state: unknown, _title: string, path: string) {
    this.entries = [...this.entries.slice(0, this.index + 1), { path, state }];
    this.index++;
  }
  replaceState(state: unknown, _title: string, path: string) {
    this.entries[this.index] = { path, state };
  }
  back() {
    this.pendingBack = true;
  }
  /** The browser finishing a Back: the index moves, then popstate fires. */
  settle() {
    if (!this.pendingBack) return;
    this.pendingBack = false;
    this.index--;
    globalThis.dispatchEvent(new Event('popstate'));
  }
}

const original = { history: globalThis.history, PopStateEvent: globalThis.PopStateEvent };
let fake: FakeHistory;
afterAll(() => Object.assign(globalThis, original));
beforeEach(() => {
  fake = new FakeHistory();
  Object.assign(globalThis, { history: fake, PopStateEvent: Event });
});

test('a card opened from its board leaves by going back to that board entry', () => {
  expect(exitTo({ openedFrom: board }, board)).toBe('back');
});

test('a card reached by a link, or from another board, replaces its own entry', () => {
  expect(exitTo(null, board)).toBe('replace');
  expect(exitTo({}, board)).toBe('replace');
  expect(exitTo({ openedFrom: '/w/66666666-7777-8888-9999-000000000000' }, board)).toBe('replace');
  // The sign-in page, opened from the landing page, goes back to it once signed in.
  expect(exitTo({ openedFrom: '/' }, '/')).toBe('back');
  expect(exitTo(null, '/')).toBe('replace');
});

test('leaving a card opened from the board goes back once, then calls on', () => {
  fake.pushState(null, '', board);
  openCard(board, card);
  let called = 0;
  expect(leaveCard(board, () => called++)).toBe(true);
  // The board finding the card gone before Back lands does not go back a second time.
  expect(leaveCard(board, () => called++)).toBe(false);
  expect(called).toBe(0);
  fake.settle();
  expect(called).toBe(1);
  expect(fake.path).toBe(board);
  expect(fake.entries.map((e) => e.path)).toEqual(['/', board, card]);
  // The guard is released: a later card leaves again.
  openCard(board, card);
  expect(leaveCard(board)).toBe(true);
  fake.settle();
  expect(fake.path).toBe(board);
});

test('leaving a card reached by a link replaces its entry and calls on at once', () => {
  fake.pushState(null, '', card);
  let called = 0;
  expect(leaveCard(board, () => called++)).toBe(true);
  expect(called).toBe(1);
  expect(fake.entries.map((e) => e.path)).toEqual(['/', board]);
  expect(fake.pendingBack).toBe(false);
});
