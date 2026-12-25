// Prices and costs: what each model's tokens cost, which day's price holds, and how amounts read.
import { describe, expect, test } from 'bun:test';
import type { CardUsage } from '@/db/usage.ts';
import { atLeast, dollars, measuredText, sumCost, tokens } from '@/domain/cost.ts';
import { costOf, MODELS, undated } from '@/domain/prices.ts';
import { tFor } from './i18n-fixture.ts';

const en = tFor('en', 'words');
const fr = tFor('fr', 'words');
const NONE = { input: 0, output: 0, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0 };
const usage = (model: string, counts: Partial<CardUsage> = {}): CardUsage => ({
  ...NONE,
  model,
  card_id: 'k1',
  milestone_id: null,
  first_day: '2026-12-26',
  last_day: '2026-12-27',
  last_reported_at: '2026-12-27T10:00:00Z',
  ...counts,
});
const MILLION = 1_000_000;

describe('prices', () => {
  // Input, cache write 5 min, cache write 1 h, cache read, output: the columns of the public page.
  test.each([
    ['claude-fable-5-2', 8, 10, 16, 0.2, 40],
    ['claude-opus-5-6', 4, 5, 8, 0.2, 20],
    ['claude-opus-5-5', 4, 5, 8, 0.2, 20],
    ['claude-opus-5', 5, 6.25, 10, 0.5, 25],
    ['claude-sonnet-5-6', 2, 2.5, 4, 0.1, 10],
    ['claude-sonnet-5-5', 2, 2.5, 4, 0.1, 10],
    ['claude-sonnet-5', 2, 2.5, 4, 0.2, 10],
    ['claude-haiku-5-5', 0.1, 0.125, 0.2, 0.01, 0.5],
    ['claude-haiku-4-5', 1, 1.25, 2, 0.1, 5],
  ])('%s', (model, input, write5m, write1h, read, output) => {
    const cost = (kind: keyof typeof NONE) => (costOf(usage(model, { [kind]: MILLION })) ?? 0) / 1e9;
    expect([cost('input'), cost('cache_write_5m'), cost('cache_write_1h'), cost('cache_read'), cost('output')]).toEqual(
      [input, write5m, write1h, read, output],
    );
  });

  test('a dated id is its model, and an unknown one has no price', () => {
    expect(undated('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5');
    expect(costOf(usage('claude-haiku-4-5-20251001', { input: MILLION }))).toBe(1e9);
    expect(costOf(usage('claude-nova-6', { input: MILLION }))).toBeNull();
  });

  test('a change of price while the work ran takes the lower one, kind by kind', () => {
    const [now] = MODELS['claude-opus-5-6']!.prices;
    const prices = [
      { ...now, from: '2026-01-01', input: 4, output: 20 },
      { ...now, from: '2026-06-01', input: 2, output: 30 },
      { ...now, from: '2026-09-01', input: 9, output: 9 },
    ];
    const cost = (first_day: string, last_day: string, kind: 'input' | 'output') =>
      costOf(usage('m', { [kind]: MILLION, first_day, last_day }), prices)! / 1e9;
    expect(cost('2026-05-01', '2026-05-31', 'input')).toBe(4);
    expect(cost('2026-05-31', '2026-06-01', 'input')).toBe(2);
    expect(cost('2026-05-31', '2026-06-01', 'output')).toBe(20);
    expect(cost('2026-06-01', '2026-08-31', 'output')).toBe(30);
    expect(cost('2026-08-01', '2026-10-01', 'output')).toBe(9);
    // Before the first price known, that price.
    expect(cost('2025-01-01', '2025-01-02', 'input')).toBe(4);
  });
});

describe('costs', () => {
  test('add up by model over cards and dated ids, the dearest first, unknown models apart', () => {
    const cost = sumCost([
      usage('claude-haiku-4-5', { input: MILLION }),
      usage('claude-nova-6', { input: 900 }),
      usage('claude-haiku-4-5-20251001', { card_id: 'k2', input: MILLION, cache_read: 10 }),
      usage('claude-opus-5-6', { output: MILLION }),
    ]);
    expect(cost.models.map((m) => [m.name, m.cost, m.input])).toEqual([
      ['Opus 5.6', 20e9, 0],
      ['Haiku 4.5', 2e9 + 1000, 2 * MILLION],
      ['claude-nova-6', null, 900],
    ]);
    expect([cost.total, cost.unpriced, cost.cards]).toEqual([22e9 + 1000, 1, 2]);
  });

  test('with no price at all there is no amount', () => {
    const { total } = sumCost([usage('claude-nova-6', { input: 900 })]);
    expect(total).toBeNull();
    expect(atLeast(en, total)).toBe('No price');
    expect(atLeast(fr, total)).toBe('Pas de tarif');
  });
});

describe('words', () => {
  test('an amount is cut to the cent, never rounded up, and keeps a digit under one', () => {
    expect(atLeast(en, 9_419_999_999)).toBe('At least $9.41');
    expect(atLeast(fr, 9_410_000_000)).toBe('Au moins 9,41\u00a0$');
    expect(dollars(en, 1_234_500_000_000)).toBe('$1,234.50');
    expect(dollars(en, 4_900_000)).toBe('$0.004');
    expect(dollars(en, 0)).toBe('$0.00');
  });

  test('tokens are whole up to a million', () => {
    expect([3120, 118_400, 18_600_000, 18_690_000].map((n) => tokens(en, n))).toEqual([
      '3,120',
      '118,400',
      '18.6M',
      '18.6M',
    ]);
    expect([3120, 18_600_000].map((n) => tokens(fr, n))).toEqual(['3\u202f120', '18,6\u00a0M']);
  });

  test('measured cards agree with their number', () => {
    expect([measuredText(en, 2, 8), measuredText(en, 1, 4), measuredText(en, 1, 1)]).toEqual([
      '2 of 8 cards measured',
      '1 of 4 cards measured',
      '1 of 1 card measured',
    ]);
    expect([measuredText(fr, 2, 8), measuredText(fr, 1, 4)]).toEqual([
      '2 cartes mesurées sur 8',
      '1 carte mesurée sur 4',
    ]);
  });
});
