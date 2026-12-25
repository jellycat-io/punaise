// Whether the agent holding a claim is at work, from the claim alone: every sign of life from its
// client (claiming, renewing, a write on the card) restarts the claim's lease, so the lease's start
// is the last one. A write restarts it only once it has run five minutes, so it can lag by that much.

/** How long after its last sign of life an agent still counts as working. */
export const QUIET_AFTER = 60 * 60_000;

type ClaimTimes = { claimed_at: string; expires_at: string; lease: string };

/** When the claim's holder last did something on its card, in milliseconds. */
export function lastActive(claim: ClaimTimes): number {
  // PostgreSQL writes an interval under a day as HH:MM:SS; the database bounds a lease to 12 hours.
  const lease = /^(\d+):(\d\d):(\d\d(?:\.\d+)?)$/.exec(claim.lease);
  if (!lease) return Date.parse(claim.claimed_at);
  const [hours, minutes, seconds] = lease.slice(1).map(Number) as [number, number, number];
  return Date.parse(claim.expires_at) - ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

/** Whether an agent's claim shows it at work; a person's claim on the web never does. */
export const isWorking = (claim: ClaimTimes & { client_name: string | null }, now = Date.now()): boolean =>
  claim.client_name !== null && now - lastActive(claim) < QUIET_AFTER;

/** Of two reads of the same claim, the later one: a lease only ever restarts. `a` when they match. */
export const fresher = <T extends ClaimTimes>(a: T, b: T): T => (lastActive(b) > lastActive(a) ? b : a);
