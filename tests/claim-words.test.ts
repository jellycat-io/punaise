import { describe, expect, test } from 'bun:test';
import { claimText, clockTime, ownWebClaim } from '../src/domain/claim-words.ts';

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
    expect(clockTime('2026-12-23T14:02:00Z', now, 'UTC')).toBe('14:02');
    expect(clockTime('2026-12-24T02:02:00Z', now, 'UTC')).toBe('24 Dec 02:02');
  });

  test('names the holder, the client and the times; the viewer is "you"', () => {
    expect(claimText(claim, 'ana', now, 'UTC')).toBe('Claimed by Max via Claude Code since 14:02, until 18:02');
    expect(claimText({ ...claim, client_name: null }, 'max', now, 'UTC')).toBe(
      'Claimed by you since 14:02, until 18:02',
    );
    expect(claimText({ ...claim, holder: null }, 'ana', now, 'UTC')).toContain('Claimed by a deleted user via');
  });

  test("the viewer's own web claim is the one released without asking", () => {
    expect(ownWebClaim({ ...claim, client_name: null }, 'max')).toBe(true);
    expect(ownWebClaim(claim, 'max')).toBe(false);
    expect(ownWebClaim({ ...claim, client_name: null }, 'ana')).toBe(false);
  });
});
