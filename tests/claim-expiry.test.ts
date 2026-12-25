// When the board refetches for its claims.
import { describe, expect, test } from 'bun:test';
import { claimWait } from '@/domain/claim-expiry.ts';

const now = Date.parse('2026-12-25T10:00:00.000Z');
const at = (iso: string) => ({ expires_at: iso });

describe('claimWait', () => {
  test('no claim, no timer', () => {
    expect(claimWait(undefined, now)).toBe(false);
    expect(claimWait([], now)).toBe(false);
  });
  test('a second after the soonest claim runs out', () => {
    expect(claimWait([at('2026-12-25T10:30:00.000Z'), at('2026-12-25T10:10:00.000Z')], now)).toBe(601_000);
  });
  test('at least 5 s, so a clock ahead of the server never spins', () => {
    expect(claimWait([at('2026-12-25T09:00:00.000Z')], now)).toBe(5000);
  });
  test('never past what a timer can wait', () => {
    expect(claimWait([at('2099-01-01T00:00:00.000Z')], now)).toBe(2 ** 31 - 1);
  });
});
