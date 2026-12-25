// An addition's attempts: one id from the first submit until the addition is made, and whether a
// retry found the row its first try made before the draft changed.
import { describe, expect, test } from 'bun:test';
import { attempts, madeBefore } from '../src/lib/attempt.ts';

describe('attempts', () => {
  test('a retry, or a second submit while the first is out, has the first id and what it sent', () => {
    const store = attempts<string>();
    const first = store.take('Fix login');
    expect(store.take('Fix the login')).toEqual(first);
    expect(first.sent).toBe('Fix login');
  });

  test('the next addition has a new id once one is made', () => {
    const store = attempts<string>();
    const first = store.take('Fix login');
    store.settle();
    expect(store.take('Fix login').id).not.toBe(first.id);
  });

  test('each draft has its own', () => {
    const store = attempts<string>();
    expect(store.take('A', 'backlog').id).not.toBe(store.take('A', 'done').id);
    store.settle('backlog');
    expect(store.take('B', 'done').sent).toBe('A');
  });

  test('a held attempt comes back for the next submit', () => {
    const store = attempts<string>();
    const first = store.take('Repro');
    store.settle();
    store.hold(first);
    expect(store.take('Steps')).toEqual(first);
  });

  test('cleared, none is held', () => {
    const store = attempts<string>();
    const first = store.take('Repro', 'a');
    store.clear();
    expect(store.take('Repro', 'a').id).not.toBe(first.id);
  });
});

describe('madeBefore', () => {
  const sent = { name: 'Blocked', color: 'red' };

  test('no: the draft is what the first try sent, whoever changed the row since', () => {
    expect(madeBefore(sent, sent, sent)).toBe(false);
    expect(madeBefore(sent, sent, { name: 'On hold', color: 'red' })).toBe(false);
  });

  test('yes: the draft changed since, in any field, and the row is not it', () => {
    expect(madeBefore({ name: 'Waiting', color: 'red' }, sent, sent)).toBe(true);
    expect(madeBefore({ name: 'Blocked', color: 'blue' }, sent, sent)).toBe(true);
  });

  test('no: the row is the draft, the first try having made nothing', () => {
    const draft = { name: 'Waiting', color: 'red' };
    expect(madeBefore(draft, sent, draft)).toBe(false);
  });
});
