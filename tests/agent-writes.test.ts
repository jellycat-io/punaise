// Which cards tint for a batch of activity rows: the claim holder's own writes, one tint at a time.
import { describe, expect, test } from 'bun:test';
import { QUIET_AFTER } from '../src/domain/agent-work.ts';
import { cardsToTint, TINT_GAP, type Write } from '../src/domain/agent-writes.ts';

const now = Date.parse('2026-12-26T12:00:00Z');
/** Codex holds the card for Max, last active now, on a four-hour lease. */
const claim = {
  card_id: 'dial',
  user_id: 'max',
  client_id: 'codex' as string | null,
  client_name: 'Codex' as string | null,
  claimed_at: '2026-12-26T10:00:00Z',
  lease: '04:00:00',
  expires_at: '2026-12-26T16:00:00Z',
};
const write: Write = { card_id: 'dial', actor_id: 'max', client_id: 'codex' };
const never = new Map<string, number>();

describe('whose write tints a card', () => {
  test("the holding agent's", () => {
    expect(cardsToTint([write], [claim], never, now)).toEqual(['dial']);
  });

  for (const [who, other] of [
    ['the person on the web', { client_id: null }],
    ['another client of the same person', { client_id: 'claude' }],
    ['the same client for someone else', { actor_id: 'sam' }],
    ['the agent, on another card', { card_id: 'iris' }],
    ['the agent, on no card', { card_id: null }],
  ] as const)
    test(`not one by ${who}`, () => {
      expect(cardsToTint([{ ...write, ...other }], [claim], never, now)).toEqual([]);
    });

  test("not one on a person's own claim, whose client is as empty as their writes'", () => {
    const web = { ...claim, client_id: null, client_name: null };
    expect(cardsToTint([{ ...write, client_id: null }], [web], never, now)).toEqual([]);
  });

  test('not one on a card no longer claimed, or whose agent has gone quiet', () => {
    expect(cardsToTint([write], [], never, now)).toEqual([]);
    expect(cardsToTint([write], [claim], never, now + QUIET_AFTER)).toEqual([]);
  });
});

describe('a burst of writes', () => {
  test('nine rows of one call give one tint', () => {
    expect(
      cardsToTint(
        Array.from({ length: 9 }, () => write),
        [claim],
        never,
        now,
      ),
    ).toEqual(['dial']);
  });

  test('a card tints again only once the gap has passed, each card by its own', () => {
    const last = new Map([['dial', now]]);
    const iris = { ...claim, card_id: 'iris' };
    const both = [write, { ...write, card_id: 'iris' }];
    expect(cardsToTint(both, [claim, iris], last, now + TINT_GAP - 1)).toEqual(['iris']);
    expect(cardsToTint(both, [claim, iris], last, now + TINT_GAP)).toEqual(['dial', 'iris']);
  });
});
