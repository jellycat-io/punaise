import { describe, expect, test } from 'bun:test';
import type { Activity, Column, Profile } from '../src/db/board.ts';
import { describeActivity, sameDay, span, time, when } from '../src/features/board/activity-words.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const activity = (kind: string, data: Record<string, unknown> = {}) => ({ kind, data }) as unknown as Activity;
const columns = [{ id: 'col-doing', name: 'Doing' }] as Column[];
const members = [{ id: 'ana', display_name: 'Ana' }] as Profile[];
const say = (kind: string, data?: Record<string, unknown>) =>
  describeActivity(t, activity(kind, data), columns, members, '2026-12-23');

const row = (kind: string, data: Record<string, unknown>, actor: string, client: string | null = null) =>
  describeActivity(
    t,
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

  test('a move names the column it went to, and the criteria it left unmet', () => {
    expect(say('card.moved', { to: 'col-doing' })).toBe('moved the card to Doing');
    expect(say('card.moved', { to: 'col-doing', criteria_unmet: 2, criteria_total: 3 })).toBe(
      'moved the card to Doing with 2 of 3 criteria unmet',
    );
    expect(say('card.moved', { to: 'col-gone', criteria_unmet: 2, criteria_total: 3 })).toBe(
      'moved the card with 2 of 3 criteria unmet',
    );
  });

  test('a criterion reads apart from a checklist item, a row with no kind as an item', () => {
    const c = { kind: 'criterion', body: 'Login works' };
    expect(say('checklist.item_added', c)).toBe('added the criterion Login works');
    expect(say('checklist.item_added', { body: 'Login works' })).toBe('added the checklist item Login works');
    expect(say('checklist.item_unchecked', c)).toBe('marked the criterion Login works unmet');
    expect(say('checklist.item_moved', c)).toBe('reordered the criteria');
    expect(say('checklist.item_edited', { ...c, to: 'Login works by link' })).toBe(
      'changed a criterion to Login works by link',
    );
    expect(
      say('checklist.item_checked', {
        ...c,
        evidence_note: 'tested',
        evidence_url: 'https://github.com/o/r/pull/12',
        completes: true,
        total: 2,
      }),
    ).toBe('met the criterion Login works: tested (o/r#12), so every criterion is met (2/2)');
  });

  test('evidence reads as given, changed or cleared', () => {
    const c = { kind: 'criterion', body: 'Login works' };
    const none = { note: null, url: null };
    expect(say('checklist.evidence_changed', { ...c, from: none, to: { note: 'tested', url: null } })).toBe(
      'gave evidence for Login works: tested',
    );
    expect(
      say('checklist.evidence_changed', {
        ...c,
        from: { note: 'tested', url: null },
        to: { note: 'retested', url: null },
      }),
    ).toBe('changed the evidence for Login works: retested');
    expect(say('checklist.evidence_changed', { ...c, from: { note: 'tested', url: null }, to: none })).toBe(
      'cleared the evidence for Login works',
    );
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
    expect(when(t, '2026-12-23T14:05:00Z', 'UTC')).toBe('23 Dec at 14:05');
    expect(time('2026-12-23T09:05:00Z', 'UTC')).toBe('09:05');
    expect(sameDay('2026-12-23T23:30:00Z', '2026-12-24T00:30:00Z', 'UTC')).toBe(false);
    expect(sameDay('2026-12-23T23:30:00Z', '2026-12-24T00:30:00Z', 'Asia/Tokyo')).toBe(true);
  });
});

describe('span', () => {
  test('one moment reads once', () => {
    expect(span(t, '2026-12-23T10:00:00Z', '2026-12-23T10:00:00Z')).not.toContain(' to ');
  });

  test('a span reads from one moment to the other', () => {
    expect(span(t, '2026-12-23T10:00:00Z', '2026-12-23T10:30:00Z')).toContain(' to ');
  });
});

const dire = (kind: string, data?: Record<string, unknown>) =>
  describeActivity(fr, activity(kind, data), columns, members, '2026-12-23');

describe('describeActivity in French', () => {
  test('a row reads as what the actor did', () => {
    expect(dire('card.moved', { to: 'col-doing' })).toBe('a déplacé la carte vers Doing');
    expect(dire('card.moved', { to: 'col-doing', criteria_unmet: 2, criteria_total: 3 })).toBe(
      'a déplacé la carte vers Doing avec des critères non remplis (2 sur 3)',
    );
    expect(dire('link.added', { owner: 'o', repo: 'r', ref: '12' })).toBe('a ajouté le lien o/r#12');
    expect(dire('card.priority_changed', { to: 'high' })).toBe('a mis la priorité à Haute');
    expect(dire('card.due_changed', { to: '2027-01-01' })).toBe('a fixé l’échéance au 1er janv. 2027');
    expect(dire('card.claim_released', { reason: 'done' })).toBe(
      'a libéré la prise en charge\u00a0: la carte est terminée',
    );
    expect(
      dire('checklist.item_checked', {
        kind: 'criterion',
        body: 'Connexion',
        evidence_note: 'testé',
        completes: true,
        total: 2,
      }),
    ).toBe('a rempli le critère Connexion\u00a0: testé, tous les critères sont donc remplis (2/2)');
    expect(dire('card.ready', { reason: 'archived' })).toBe(
      'a rendu la carte prête\u00a0: plus rien ne la bloque, sa dernière carte bloquante est archivée',
    );
  });

  test('times use the French months and " à "', () => {
    expect(when(fr, '2026-12-23T14:05:00Z', 'UTC')).toBe('23 déc. à 14:05');
  });
});
