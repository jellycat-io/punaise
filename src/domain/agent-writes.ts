// Which cards on the board tint because their agent wrote: only a write from the client and the
// person holding the card's claim counts, and a burst of rows gives one tint.
import { isWorking } from './agent-work.ts';

/** What the tint reads of an activity row. */
export type Write = { card_id: string | null; actor_id: string | null; client_id: string | null };

type HeldClaim = Parameters<typeof isWorking>[0] & { card_id: string; user_id: string; client_id: string | null };

/** The shortest time between two tints of one card: one call can write nine rows. */
export const TINT_GAP = 30_000;

/** Whether `write` is the claim's own agent's, at work on the claim's card. */
const byHolder = (write: Write, claim: HeldClaim, now: number): boolean =>
  claim.client_id !== null &&
  write.card_id === claim.card_id &&
  write.client_id === claim.client_id &&
  write.actor_id === claim.user_id &&
  isWorking(claim, now);

/**
 * The cards that tint now for `writes`, given the claims as they stand after them. `last` holds
 * when each card last tinted: a card under `TINT_GAP` ago drops its writes rather than queue them.
 */
export function cardsToTint(
  writes: readonly Write[],
  claims: readonly HeldClaim[],
  last: ReadonlyMap<string, number>,
  now = Date.now(),
): string[] {
  return claims
    .filter((claim) => now - (last.get(claim.card_id) ?? -Infinity) >= TINT_GAP)
    .filter((claim) => writes.some((write) => byHolder(write, claim, now)))
    .map((claim) => claim.card_id);
}
