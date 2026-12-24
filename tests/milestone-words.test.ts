// How a milestone's progress and due date read.
import { describe, expect, test } from 'bun:test';
import { milestoneDue, progressText } from '../src/domain/milestone-words.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

describe('progressText', () => {
  test('counts done out of total, says when nothing is in it, and when nothing can be done', () => {
    expect(progressText(t, { done: 7, total: 12 }, true)).toBe('7 of 12 done');
    expect(progressText(t, { done: 0, total: 0 }, true)).toBe('No cards yet');
    expect(progressText(t, { done: 0, total: 12 }, false)).toBe('No done column');
  });
});

describe('milestoneDue', () => {
  const today = '2026-12-23';
  test('a date ahead is due, one behind is overdue, unless the milestone is closed', () => {
    expect(milestoneDue(t, { due_on: '2027-01-10', closed_at: null }, today)).toBe('Due 10 Jan 2027');
    expect(milestoneDue(t, { due_on: '2026-12-02', closed_at: null }, today)).toBe('Overdue · 2 Dec');
    expect(milestoneDue(t, { due_on: '2026-12-02', closed_at: '2026-12-20T00:00:00Z' }, today)).toBe('Due 2 Dec');
    expect(milestoneDue(t, { due_on: null, closed_at: null }, today)).toBeNull();
  });
});

test('French progress and due dates', () => {
  expect(progressText(fr, { done: 7, total: 12 }, true)).toBe('Terminées\u00a0: 7 sur 12');
  expect(progressText(fr, { done: 0, total: 0 }, true)).toBe('Aucune carte pour l’instant');
  expect(milestoneDue(fr, { due_on: '2026-12-02', closed_at: null }, '2026-12-23')).toBe('En retard · 2 déc.');
  expect(milestoneDue(fr, { due_on: '2027-01-10', closed_at: null }, '2026-12-23')).toBe('Échéance 10 janv. 2027');
});
