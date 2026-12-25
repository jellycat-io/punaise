// Anthropic's public API prices, in dollars per million tokens, to estimate what a card's tokens
// cost at least. Only tokens are stored: an amount is worked out when shown, at the prices of the
// days the work was done, so a new price never changes an old card.
//
// Read on 25 December 2026 at https://platform.claude.com/docs/en/about-claude/pricing. Left out, all
// of which make the estimate lower: fast mode, US-only processing, web searches, and Haiku 5.5's
// higher price above 100,000 tokens.
import type { ModelUsage, TokenCounts } from '@/db/usage.ts';

type Price = Record<keyof TokenCounts, number> & {
  /** The first day this price holds; a model's first entry also covers any day before it. */
  from: string;
};

const price = (
  from: string,
  input: number,
  cache_write_5m: number,
  cache_write_1h: number,
  cache_read: number,
  output: number,
): Price => ({ from, input, output, cache_write_5m, cache_write_1h, cache_read });

/** Each model's prices, oldest first. A price change is a new entry, never an edit. */
export const MODELS: Record<string, { name: string; prices: [Price, ...Price[]] }> = {
  'claude-fable-5-2': { name: 'Fable 5.2', prices: [price('2026-12-25', 8, 10, 16, 0.2, 40)] },
  'claude-opus-5-6': { name: 'Opus 5.6', prices: [price('2026-12-25', 4, 5, 8, 0.2, 20)] },
  'claude-opus-5-5': { name: 'Opus 5.5', prices: [price('2026-12-25', 4, 5, 8, 0.2, 20)] },
  'claude-opus-5': { name: 'Opus 5', prices: [price('2026-12-25', 5, 6.25, 10, 0.5, 25)] },
  'claude-sonnet-5-6': { name: 'Sonnet 5.6', prices: [price('2026-12-25', 2, 2.5, 4, 0.1, 10)] },
  'claude-sonnet-5-5': { name: 'Sonnet 5.5', prices: [price('2026-12-25', 2, 2.5, 4, 0.1, 10)] },
  'claude-sonnet-5': { name: 'Sonnet 5', prices: [price('2026-12-25', 2, 2.5, 4, 0.2, 10)] },
  'claude-haiku-5-5': { name: 'Haiku 5.5', prices: [price('2026-12-25', 0.1, 0.125, 0.2, 0.01, 0.5)] },
  'claude-haiku-4-5': { name: 'Haiku 4.5', prices: [price('2026-12-25', 1, 1.25, 2, 0.1, 5)] },
};

/** A model id without the date of its snapshot: `claude-haiku-4-5-20251001` is `claude-haiku-4-5`. */
export const undated = (model: string): string => model.replace(/-\d{8}$/, '');

const KINDS = ['input', 'output', 'cache_write_5m', 'cache_write_1h', 'cache_read'] as const;

/**
 * What the tokens cost in billionths of a dollar, a whole number so sums stay exact; null for a
 * model with no price. Of the prices in force between the two days, each kind takes the lowest.
 */
export function costOf(
  usage: ModelUsage & { first_day: string; last_day: string },
  prices: readonly Price[] | undefined = MODELS[undated(usage.model)]?.prices,
): number | null {
  if (!prices?.length) return null;
  const first = Math.max(
    0,
    prices.findLastIndex((p) => p.from <= usage.first_day),
  );
  const inForce = prices.filter((p, i) => i === first || (i > first && p.from <= usage.last_day));
  return KINDS.reduce(
    (sum, kind) => sum + usage[kind] * Math.round(Math.min(...inForce.map((p) => p[kind])) * 1000),
    0,
  );
}
