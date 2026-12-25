// What cards cost at least, added up from their token counts, and how amounts and counts read in
// each language.
import type { TFunction } from 'i18next';
import type { CardUsage, TokenCounts } from '@/db/usage.ts';
import { costOf, MODELS, undated } from './prices.ts';

type Words = TFunction<'words'>;

export type ModelCost = TokenCounts & {
  /** "Opus 5.6", or the id of a model with no price. */
  name: string;
  /** In billionths of a dollar; null for a model with no price. */
  cost: number | null;
};

export type Cost = {
  /** Every priced model's cost, in billionths of a dollar; null when none has a price. */
  total: number | null;
  /** The dearest first, then those with no price. */
  models: ModelCost[];
  /** How many models have no price. */
  unpriced: number;
  /** How many cards carry counts. */
  cards: number;
};

/** The cost of `usage`'s cards, model by model. */
export function sumCost(usage: readonly CardUsage[]): Cost {
  const byModel = new Map<string, ModelCost>();
  for (const u of usage) {
    const id = undated(u.model);
    const cost = costOf(u);
    const m = byModel.get(id);
    byModel.set(id, {
      name: MODELS[id]?.name ?? id,
      cost: cost === null ? null : (m?.cost ?? 0) + cost,
      input: (m?.input ?? 0) + u.input,
      output: (m?.output ?? 0) + u.output,
      cache_write_5m: (m?.cache_write_5m ?? 0) + u.cache_write_5m,
      cache_write_1h: (m?.cache_write_1h ?? 0) + u.cache_write_1h,
      cache_read: (m?.cache_read ?? 0) + u.cache_read,
    });
  }
  const models = [...byModel.values()].toSorted(
    (a, b) => (b.cost ?? -1) - (a.cost ?? -1) || a.name.localeCompare(b.name),
  );
  const priced = models.flatMap((m) => (m.cost === null ? [] : [m.cost]));
  return {
    total: priced.length ? priced.reduce((a, b) => a + b, 0) : null,
    models,
    unpriced: models.length - priced.length,
    cards: new Set(usage.map((u) => u.card_id)).size,
  };
}

/**
 * An amount in dollars, "$9.41" or "9,41 $", cut to the cent and never rounded up, since it reads
 * "at least"; under a cent it keeps its first digit: "$0.004".
 */
export function dollars(t: Words, billionths: number): string {
  const cents = Math.floor(billionths / 1e7);
  const format = (value: number, options: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(t('dateLocale'), {
      style: 'currency',
      currency: 'USD',
      currencyDisplay: 'narrowSymbol',
      ...options,
    }).format(value);
  if (cents > 0 || billionths <= 0) return format(cents / 100, {});
  const unit = 10 ** Math.floor(Math.log10(billionths));
  return format((Math.floor(billionths / unit) * unit) / 1e9, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 9,
  });
}

/** A count of tokens: "118,400", and "18.6M" from a million on, cut down like the amounts. */
export const tokens = (t: Words, count: number): string =>
  new Intl.NumberFormat(
    t('dateLocale'),
    count < 1_000_000 ? {} : { notation: 'compact', maximumFractionDigits: 1, roundingMode: 'floor' },
  ).format(count);

/** "At least $9.41", or that no model has a price. */
export const atLeast = (t: Words, total: number | null): string =>
  total === null ? t('cost.noPrice') : t('cost.atLeast', { amount: dollars(t, total) });

/** "2 of 8 cards measured". */
export const measuredText = (t: Words, measured: number, total: number): string =>
  total === 1 ? t('cost.onlyCard') : t('cost.measured', { count: measured, total });
