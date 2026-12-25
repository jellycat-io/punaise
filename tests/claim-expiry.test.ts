// When the board refetches for its claims.
import { describe, expect, test } from 'bun:test';
import { claimWait } from '@/domain/claim-expiry.ts';

const now = Date.parse('2026-12-25T10:00:00.000Z');
// Held on the web, for the 15 minutes before it runs out.
const at = (iso: string, more = {}) => ({
  claimed_at: '2026-12-25T08:00:00.000Z',
  expires_at: iso,
  lease: '00:15:00',
  client_name: null as string | null,
  ...more,
});

describe('claimWait', () => {
  test('no claim, no timer', () => {
    expect(claimWait(undefined, now)).toBe(false);
    expect(claimWait([], now)).toBe(false);
  });
  test('a second after the soonest claim runs out', () => {
    expect(claimWait([at('2026-12-25T10:30:00.000Z'), at('2026-12-25T10:10:00.000Z')], now)).toBe(601_000);
  });
  test("a second after an agent's claim goes quiet, when that comes before any claim runs out", () => {
    // Active at 09:40, so quiet at 10:40, and over at 13:40.
    const agent = at('2026-12-25T13:40:00.000Z', { lease: '04:00:00', client_name: 'Codex' });
    expect(claimWait([agent], now)).toBe(40 * 60_000 + 1000);
    expect(claimWait([agent, at('2026-12-25T10:10:00.000Z')], now)).toBe(601_000);
    // Quiet already: its end is what comes next.
    const later = Date.parse('2026-12-25T10:40:00.000Z');
    expect(claimWait([agent], later)).toBe(3 * 3_600_000 + 1000);
  });
  test('at least 5 s, so a clock ahead of the server never spins', () => {
    expect(claimWait([at('2026-12-25T09:00:00.000Z')], now)).toBe(5000);
  });
  test('never past what a timer can wait', () => {
    expect(claimWait([at('2099-01-01T00:00:00.000Z')], now)).toBe(2 ** 31 - 1);
  });
});
