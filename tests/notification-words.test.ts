import { describe, expect, test } from 'bun:test';
import type { Json } from '../src/db/database.types.ts';
import { bellName, notificationPhrase, shownCount } from '../src/features/notifications/notification-words.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const today = '2026-12-23';
const say = (kind: string, data: Record<string, unknown> = {}, column_name: string | null = null) =>
  notificationPhrase(t, { kind, data: data as Json, column_name }, today);

describe('notificationPhrase', () => {
  test('a handoff and a note read apart', () => {
    expect(say('comment.added', { kind: 'handoff' })).toEqual({ before: 'handed off', after: '' });
    expect(say('comment.added', { kind: 'note' })).toEqual({ before: 'commented on', after: '' });
  });

  test('a move names its column when it still exists', () => {
    expect(say('card.moved', {}, 'Doing')).toEqual({ before: 'moved', after: 'to Doing' });
    expect(say('card.moved')).toEqual({ before: 'moved', after: '' });
  });

  test('a field change names its new value, or says it was cleared', () => {
    expect(say('card.priority_changed', { to: 'urgent' }).after).toBe('to Urgent');
    expect(say('card.priority_changed', { to: 'none' }).before).toBe('cleared the priority of');
    expect(say('card.due_changed', { to: null }).before).toBe('cleared the due date of');
    expect(say('card.due_changed', { to: '2027-01-05' }).after).toMatch(/^to /);
  });

  test('a card made ready says nothing blocks it anymore', () => {
    expect(say('card.ready', { reason: 'done' })).toEqual({
      before: 'made',
      after: 'ready: nothing blocks it anymore',
    });
  });

  test('a finished checklist gives its count', () => {
    const done = say('checklist.item_checked', { body: 'write tests', completes: true, done: 8, total: 8 });
    expect(done).toEqual({ before: 'finished the checklist on', after: '(8/8)' });
    const removed = say('checklist.item_removed', { body: 'drop it', completes: true, done: 3, total: 3 });
    expect(removed).toEqual({ before: 'finished the checklist on', after: '(3/3)' });
  });

  test('meeting every criterion reads apart from a finished checklist', () => {
    const met = say('checklist.item_checked', { kind: 'criterion', completes: true, done: 2, total: 2 });
    expect(met).toEqual({ before: 'met every criterion on', after: '(2/2)' });
  });

  test('a move into done with criteria unmet says how many', () => {
    expect(say('card.moved', { criteria_unmet: 1, criteria_total: 3 }, 'Done')).toEqual({
      before: 'moved',
      after: 'to Done with 1 of 3 criteria unmet',
    });
    expect(say('card.moved', { criteria_unmet: 0, criteria_total: 3 }, 'Done')).toEqual({
      before: 'moved',
      after: 'to Done',
    });
  });
});

describe('the bell', () => {
  test('its name carries the count, past the cap in words', () => {
    expect(bellName(t, null)).toBe('Notifications');
    expect(bellName(t, 0)).toBe('Notifications');
    expect(bellName(t, 3)).toBe('Notifications, 3 unread');
    expect(bellName(t, 100)).toBe('Notifications, more than 99 unread');
    expect([shownCount(7), shownCount(99), shownCount(100)]).toEqual(['7', '99', '99+']);
  });
});

const dire = (kind: string, data: Record<string, unknown> = {}, column_name: string | null = null) =>
  notificationPhrase(fr, { kind, data: data as Json, column_name }, today);

describe('French', () => {
  test('the words around the title', () => {
    expect(dire('card.moved', {}, 'Doing')).toEqual({ before: 'a déplacé', after: 'vers Doing' });
    expect(dire('card.blocked')).toEqual({ before: 'a marqué', after: 'comme bloquée' });
    expect(dire('card.due_changed', { to: '2027-01-05' }).after).toBe('au 5 janv. 2027');
  });

  test('the bell', () => {
    expect(bellName(fr, null)).toBe('Notifications');
    expect(bellName(fr, 1)).toBe('Notifications, 1 non lue');
    expect(bellName(fr, 3)).toBe('Notifications, 3 non lues');
    expect(bellName(fr, 100)).toBe('Notifications, plus de 99 non lues');
  });
});
