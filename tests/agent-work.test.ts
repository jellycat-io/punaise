import { describe, expect, test } from 'bun:test';
import { fresher, isWorking, lastActive, QUIET_AFTER } from '../src/domain/agent-work.ts';

const claim = {
  client_name: 'Claude Code' as string | null,
  claimed_at: '2026-12-25T08:00:00Z',
  expires_at: '2026-12-25T14:00:00Z',
  lease: '04:00:00',
};
const ten = Date.parse('2026-12-25T10:00:00Z');

describe('agent work', () => {
  test("the last activity is the lease's start, whatever its length", () => {
    expect(lastActive(claim)).toBe(ten);
    expect(lastActive({ ...claim, expires_at: '2026-12-25T10:15:00Z', lease: '00:15:00' })).toBe(ten);
    expect(lastActive({ ...claim, expires_at: '2026-12-25T22:00:00Z', lease: '12:00:00' })).toBe(ten);
    expect(lastActive({ ...claim, expires_at: '2026-12-25T10:15:00.500Z', lease: '00:15:00.5' })).toBe(ten);
  });

  test("a lease that isn't a time falls back to when the card was claimed", () => {
    expect(lastActive({ ...claim, lease: '1 mon -30 days +04:00:00' })).toBe(Date.parse(claim.claimed_at));
  });

  test('working for 60 minutes after it, then quiet', () => {
    expect(isWorking(claim, ten)).toBe(true);
    expect(isWorking(claim, ten + QUIET_AFTER - 1)).toBe(true);
    expect(isWorking(claim, ten + QUIET_AFTER)).toBe(false);
    expect(QUIET_AFTER).toBe(3_600_000);
  });

  test('of two reads of a claim, the later lease wins, whatever its length', () => {
    const renewed = { ...claim, expires_at: '2026-12-25T11:15:00Z', lease: '00:15:00' };
    expect(fresher(claim, renewed)).toBe(renewed);
    expect(fresher(renewed, claim)).toBe(renewed);
    expect(fresher(claim, { ...claim })).toBe(claim);
  });

  test('a claim made on the web is never a working agent', () => {
    expect(isWorking({ ...claim, client_name: null }, ten)).toBe(false);
  });
});
