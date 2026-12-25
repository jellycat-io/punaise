// When the board looks at its claims again: a renewal writes no activity row, so when the first
// shown claim runs out the board and the open card refetch rather than hide it.

/**
 * Milliseconds until the soonest claim runs out, plus a second; at least 5 s, so a browser clock
 * ahead of the server's refetches until the claim is gone; false with no claim.
 */
export function claimWait(claims: readonly { expires_at: string }[] | undefined, now = Date.now()): number | false {
  if (!claims?.length) return false;
  const soonest = Math.min(...claims.map((k) => Date.parse(k.expires_at)));
  return Math.min(Math.max(soonest - now + 1000, 5000), 2 ** 31 - 1);
}
