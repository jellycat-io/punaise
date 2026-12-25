// An addition's attempts: one id from the first submit until the addition is made, and the
// follow-up update after a retry that returned the row its first attempt made.
import { describe, expect, test } from 'bun:test';
import { attempts, followUp, hasChange } from '../src/lib/attempt.ts';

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
    const done = store.take('B', 'done');
    expect(done.sent).toBe('A');
  });

  test('a held attempt comes back for the next submit', () => {
    const store = attempts<string>();
    const first = store.take('Repro');
    store.settle();
    store.hold(first);
    expect(store.take('Steps')).toEqual(first);
  });
});

describe('followUp', () => {
  test('nothing when the draft is what the first attempt sent', () => {
    const sent = { name: 'Blocked', color: 'red' };
    expect(hasChange(followUp(sent, sent, sent))).toBe(false);
  });

  test('the fields the person changed since the first attempt', () => {
    const first = { name: 'Blocked', color: 'red' };
    expect(followUp({ name: 'Waiting', color: 'red' }, first, first)).toEqual({ name: 'Waiting' });
  });

  test('never a field someone else changed meanwhile: it stays theirs', () => {
    const first = { name: 'Blocked', color: 'red' };
    const stored = { name: 'On hold', color: 'red' };
    expect(followUp({ name: 'Waiting', color: 'blue' }, first, stored)).toEqual({ color: 'blue' });
  });

  test('nothing for a row the retry itself made, with the draft as it is', () => {
    const draft = { name: 'Waiting' };
    expect(hasChange(followUp(draft, { name: 'Blocked' }, draft))).toBe(false);
  });
});
