import { describe, expect, test } from 'bun:test';
import { claimText, clockTime, ownWebClaim } from '../src/domain/claim-words.ts';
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

  test("the viewer's own web claim is the one released without asking", () => {
    expect(ownWebClaim({ ...claim, client_name: null }, 'max')).toBe(true);
    expect(ownWebClaim(claim, 'max')).toBe(false);
    expect(ownWebClaim({ ...claim, client_name: null }, 'ana')).toBe(false);
  });
});
