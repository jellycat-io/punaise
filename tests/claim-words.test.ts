import { describe, expect, test } from 'bun:test';
import { activeText, claimText, clockTime, ownWebClaim, workText } from '../src/domain/claim-words.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const now = new Date('2026-12-23T15:00:00Z');
const claim = {
  user_id: 'max',
  client_name: 'Claude Code',
  claimed_at: '2026-12-23T14:02:00Z',
  expires_at: '2026-12-23T18:02:00Z',
  holder: { display_name: 'Max' },
};

describe('claim words', () => {
  test('a time today is the clock, another day adds the date', () => {
    expect(clockTime(t, '2026-12-23T14:02:00Z', now, 'UTC')).toBe('14:02');
    expect(clockTime(t, '2026-12-24T02:02:00Z', now, 'UTC')).toBe('24 Dec 02:02');
  });

  test('names the holder, the client and the times; the viewer is "you"', () => {
    expect(claimText(t, claim, 'ana', now, 'UTC')).toBe('Claimed by Max via Claude Code since 14:02, until 18:02');
    expect(claimText(t, { ...claim, client_name: null }, 'max', now, 'UTC')).toBe(
      'Claimed by you since 14:02, until 18:02',
    );
    expect(claimText(t, { ...claim, holder: null }, 'ana', now, 'UTC')).toContain('Claimed by a deleted user via');
  });

  test("the claim leaves out Claude Code's plugin", () => {
    expect(claimText(t, { ...claim, client_name: 'Claude Code (plugin:punaise:punaise)' }, 'ana', now, 'UTC')).toBe(
      'Claimed by Max via Claude Code since 14:02, until 18:02',
    );
  });

  test('French says the claim the same way', () => {
    expect(clockTime(fr, '2026-12-23T14:02:00Z', now, 'UTC')).toBe('14:02');
    expect(clockTime(fr, '2026-12-24T02:02:00Z', now, 'UTC')).toBe('24 déc. à 02:02');
    expect(claimText(fr, { ...claim, expires_at: '2026-12-24T02:02:00Z' }, 'ana', now, 'UTC')).toBe(
      'Prise en charge par Max via Claude Code depuis 14:02, jusqu’à 24 déc. à 02:02',
    );
    expect(claimText(fr, claim, 'ana', now, 'UTC')).toBe(
      'Prise en charge par Max via Claude Code depuis 14:02, jusqu’à 18:02',
    );
    expect(claimText(fr, { ...claim, client_name: null }, 'max', now, 'UTC')).toBe(
      'Prise en charge par vous depuis 14:02, jusqu’à 18:02',
    );
  });

  test("an agent's state and when it was last active, with the date on another day", () => {
    const at = Date.parse('2026-12-23T14:32:00Z');
    const day = new Date('2026-12-24T09:00:00Z');
    expect(workText(t, 'Claude Code (plugin:punaise:punaise)', true)).toBe('Claude Code is working');
    expect(workText(t, 'Codex', false)).toBe('Codex, quiet');
    expect(activeText(t, at, true, now, 'UTC')).toBe('Last active at 14:32');
    expect(activeText(t, at, false, now, 'UTC')).toBe('No activity since 14:32');
    expect(activeText(t, at, true, day, 'UTC')).toBe('Last active on 23 Dec at 14:32');
    expect(activeText(t, at, false, day, 'UTC')).toBe('No activity since 23 Dec at 14:32');
    expect(workText(fr, 'Codex', true)).toBe('Codex travaille');
    expect(workText(fr, 'Codex', false)).toBe('Codex, sans activité');
    expect(activeText(fr, at, true, now, 'UTC')).toBe('Dernière activité à 14:32');
    expect(activeText(fr, at, false, now, 'UTC')).toBe('Aucune activité depuis 14:32');
    expect(activeText(fr, at, true, day, 'UTC')).toBe('Dernière activité le 23 déc. à 14:32');
    expect(activeText(fr, at, false, day, 'UTC')).toBe('Aucune activité depuis le 23 déc. à 14:32');
  });

  test("the viewer's own web claim is the one released without asking", () => {
    expect(ownWebClaim({ ...claim, client_name: null }, 'max')).toBe(true);
    expect(ownWebClaim(claim, 'max')).toBe(false);
    expect(ownWebClaim({ ...claim, client_name: null }, 'ana')).toBe(false);
  });
});
