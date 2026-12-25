// When the board looks at its claims again: a renewal writes no activity row, so when the first
// shown claim runs out, or a working agent's goes quiet, the board and the open card refetch.
import { isWorking, lastActive, QUIET_AFTER } from './agent-work.ts';

type ClaimTimes = Parameters<typeof isWorking>[0];

/**
 * Milliseconds until the soonest claim runs out or goes quiet, plus a second; at least 5 s, so a browser clock
 * ahead of the server's refetches until the claim is gone; false with no claim.
 */
export function claimWait(claims: readonly ClaimTimes[] | undefined, now = Date.now()): number | false {
  if (!claims?.length) return false;
  const soonest = Math.min(
    ...claims.map((k) =>
      isWorking(k, now) ? Math.min(lastActive(k) + QUIET_AFTER, Date.parse(k.expires_at)) : Date.parse(k.expires_at),
    ),
  );
  return Math.min(Math.max(soonest - now + 1000, 5000), 2 ** 31 - 1);
}
