import { describe, expect, test } from 'bun:test';
import type { Activity, Column, Profile } from '../src/db/board.ts';
import { describeActivity, sameDay, span, time, when } from '../src/features/board/activity-words.ts';

const activity = (kind: string, data: Record<string, unknown> = {}) => ({ kind, data }) as unknown as Activity;
const columns = [{ id: 'col-doing', name: 'Doing' }] as Column[];
const members = [{ id: 'ana', display_name: 'Ana' }] as Profile[];
const say = (kind: string, data?: Record<string, unknown>) =>
  describeActivity(activity(kind, data), columns, members, '2026-12-23');

const row = (kind: string, data: Record<string, unknown>, actor: string, client: string | null = null) =>
  describeActivity(
    { kind, data, actor_id: actor, client_name: client } as unknown as Activity,
    columns,
    members,
    '2026-12-23',
  );

describe('describeActivity', () => {
  test('a note reads as a comment, a handoff as a handoff', () => {
    expect(say('comment.added', { kind: 'note' })).toBe('commented');
    expect(say('comment.added', { kind: 'handoff' })).toBe('handed off');
  });

  test('a move names the column it went to', () => {
    expect(say('card.moved', { to: 'col-doing' })).toBe('moved the card to Doing');
  });

  test('an assignment names the member, or says it was cleared', () => {
    expect(say('card.assigned', { to: 'ana' })).toBe('assigned the card to Ana');
    expect(say('card.assigned', { to: null })).toBe('unassigned the card');
  });

  test('a milestone names the one set, or the one the card left', () => {
    expect(say('card.milestone_set', { from: null, to: 'm2', name: 'M2' })).toBe('set the milestone to M2');
    expect(say('card.milestone_set', { from: 'm1', to: null, name: 'M1' })).toBe(
      'took the card out of the milestone M1',
    );
  });

  test('a claim says who held it, why it was released, and from whom it was taken', () => {
    expect(say('card.claimed', {})).toBe('claimed the card');
    expect(
      row(
        'card.claim_released',
        { holder: { user_id: 'ana', client_name: 'Codex' }, reason: 'released' },
        'ana',
        'Codex',
      ),
    ).toBe('released the claim');
    expect(
      row('card.claim_released', { holder: { user_id: 'ana', client_name: 'Codex' }, reason: 'released' }, 'max'),
    ).toBe('released the claim held by Ana via Codex');
    expect(
      row('card.claim_released', { holder: { user_id: null, client_name: null }, reason: 'released' }, 'max'),
    ).toBe('released the claim held by a deleted user');
    expect(say('card.claim_released', { reason: 'done' })).toBe('released the claim: the card is done');
    expect(say('card.claim_released', { reason: 'archived' })).toBe('released the claim: the card is archived');
    expect(say('card.claim_released', { reason: 'left' })).toBe('released the claim: its holder left the workspace');
    expect(say('card.claim_taken_over', { from: { user_id: 'ana', client_name: 'Claude Code' } })).toBe(
      'took over the claim from Ana via Claude Code',
    );
    expect(say('card.claim_expired', {})).toBe('held the claim until it expired');
  });

  test('a dependency names the other card from each side, and a ready card says what closed', () => {
    const fix = { other_title: 'Fix login' };
    expect(say('card.dependency_added', { ...fix, role: 'blocked_by' })).toBe('made the card wait on Fix login');
    expect(say('card.dependency_added', { ...fix, role: 'blocks' })).toBe('made Fix login wait on this card');
    expect(say('card.dependency_removed', { ...fix, role: 'blocked_by', reason: 'removed' })).toBe(
      'stopped the card waiting on Fix login',
    );
    expect(say('card.dependency_removed', { ...fix, role: 'blocks', reason: 'deleted' })).toBe(
      'deleted Fix login, which waited on this card',
    );
    const ready = (reason: string) => say('card.ready', { blocker_title: 'Fix login', reason });
    expect(ready('done')).toBe('made the card ready: nothing blocks it anymore, Fix login is done');
    expect(ready('archived')).toBe('made the card ready: nothing blocks it anymore, Fix login is archived');
    expect(ready('removed')).toBe('made the card ready: nothing blocks it anymore, Fix login no longer blocks it');
    expect(ready('deleted')).toBe('made the card ready: nothing blocks it anymore, Fix login was deleted');
  });

  test('a priority names its label, or says it was cleared', () => {
    expect(say('card.priority_changed', { to: 'high' })).toBe('set the priority to High');
    expect(say('card.priority_changed', { to: 'none' })).toBe('cleared the priority');
  });

  test('an unknown kind reads as itself', () => {
    expect(say('card.teleported')).toBe('card.teleported');
  });
});

describe('trace times', () => {
  test('a moment is the day, the month and a 24-hour time, whatever the browser locale', () => {
    expect(when('2026-12-23T14:05:00Z', 'UTC')).toBe('23 Dec at 14:05');
    expect(time('2026-12-23T09:05:00Z', 'UTC')).toBe('09:05');
    expect(sameDay('2026-12-23T23:30:00Z', '2026-12-24T00:30:00Z', 'UTC')).toBe(false);
    expect(sameDay('2026-12-23T23:30:00Z', '2026-12-24T00:30:00Z', 'Asia/Tokyo')).toBe(true);
  });
});

describe('span', () => {
  test('one moment reads once', () => {
    expect(span('2026-12-23T10:00:00Z', '2026-12-23T10:00:00Z')).not.toContain(' to ');
  });

  test('a span reads from one moment to the other', () => {
    expect(span('2026-12-23T10:00:00Z', '2026-12-23T10:30:00Z')).toContain(' to ');
  });
});
