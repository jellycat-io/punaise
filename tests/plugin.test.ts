// What the Claude Code plugin counts, as plain values: which answers start or end a claim, how a
// reply's tokens add up, and what a report carries. Its hooks run in Claude Code: `bun run test:plugin`.
import { describe, expect, test } from 'bun:test';
import {
  asOf,
  CLAIM_TOOLS,
  claimChange,
  closed,
  counted,
  opened,
  putBack,
  remembered,
  report,
  type Moment,
  type Usage,
} from '../plugins/punaise/hooks/counting.ts';
import type { Claim } from '../plugins/punaise/types/index.d.ts';

const OWN = 'mcp__plugin_punaise_punaise__';
const [C1, C2] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] as const;
const claim = (id: string, totals: Claim['totals'] = {}): Claim => ({ id, server: 'plugin_punaise_punaise', totals });
const reply = (model: string, more: Partial<Usage> = {}): Usage => ({
  model,
  input_tokens: 1,
  output_tokens: 2,
  cache_read_input_tokens: 3,
  cache_creation_input_tokens: 10,
  ...more,
});
/** The claim after so many input tokens. */
const of = (input: number) =>
  claim(C1, { m: { input, output: 0, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0 } });

describe('which calls start or end a claim', () => {
  test('a claim starts only with the flag, for the server that answered', () => {
    const said = JSON.stringify({ claim: { id: C1, until: 'x' }, report_usage: true });
    expect(claimChange(`${OWN}claim_card`, {}, said)).toEqual({ opened: claim(C1) });
    expect(claimChange('mcp__claude_ai_Punaise__next_card', {}, said)).toEqual({
      opened: { id: C1, server: 'claude_ai_Punaise', totals: {} },
    });
    expect(claimChange(`${OWN}claim_card`, {}, JSON.stringify({ claim: { id: C1 } }))).toBeNull();
    expect(claimChange(`${OWN}next_card`, {}, JSON.stringify({ card: null, report_usage: true }))).toBeNull();
  });

  test("another server's tool of the same name is never listened to", () => {
    const said = JSON.stringify({ claim: { id: C1 }, report_usage: true });
    expect(CLAIM_TOOLS.test('mcp__trello__claim_card')).toBe(false);
    expect(claimChange('mcp__trello__claim_card', {}, said)).toBeNull();
    expect(CLAIM_TOOLS.test(`${OWN}read_card`)).toBe(false);
    // Nor is a claim id that is no id, which would be kept with the conversation.
    expect(
      claimChange(`${OWN}claim_card`, {}, JSON.stringify({ claim: { id: 'x'.repeat(900) }, report_usage: true })),
    ).toBeNull();
  });

  test('a release, a move to done and an archive end the claim they name', () => {
    expect(claimChange(`${OWN}release_card`, { claim_id: C1 }, '{"released":true}')).toEqual({
      closed: C1,
      server: 'plugin_punaise_punaise',
    });
    expect(claimChange(`${OWN}move_card`, {}, `{"id":"k","claim_released":"${C1}"}`)).toEqual({
      closed: C1,
      server: 'plugin_punaise_punaise',
    });
    expect(claimChange(`${OWN}archive_card`, {}, `{"id":"k","claim_released":"${C1}"}`)).toEqual({
      closed: C1,
      server: 'plugin_punaise_punaise',
    });
    expect(claimChange(`${OWN}move_card`, {}, '{"id":"k"}')).toBeNull();
  });
});

describe('what is counted', () => {
  test('replies add up by model, a cache write counting as five minutes unless it says an hour', () => {
    let claims = [claim(C1)];
    claims = counted(claims, C1, reply('claude-opus-5-6'));
    claims = counted(claims, C1, reply('claude-opus-5-6', { ephemeral_1h_input_tokens: 4 }));
    claims = counted(claims, C1, reply('claude-haiku-5-5'));
    expect(claims[0]?.totals).toEqual({
      'claude-opus-5-6': { input: 2, output: 4, cache_write_5m: 16, cache_write_1h: 4, cache_read: 6 },
      'claude-haiku-5-5': { input: 1, output: 2, cache_write_5m: 10, cache_write_1h: 0, cache_read: 3 },
    });
  });

  test('a claim no longer held, a model name Punaise refuses and a ninth model are left out', () => {
    const held = [claim(C1)];
    expect(counted(held, 'gone', reply('claude-opus-5-6'))).toEqual(held);
    expect(counted(held, C1, reply('arn:aws:bedrock/Claude'))).toEqual(held);
    let claims = held;
    for (let i = 0; i < 9; i++) claims = counted(claims, C1, reply(`model-${i}`));
    expect(Object.keys(claims[0]!.totals)).toHaveLength(8);
    expect(counted(claims, C1, reply('model-0'))[0]?.totals['model-0']?.input).toBe(2);
  });

  test('with two cards held, the last one claimed is last, and the first takes over again once it ends', () => {
    const two = opened([claim(C1)], claim(C2));
    expect(two.map((c) => c.id)).toEqual([C1, C2]);
    expect(closed(two, C2).map((c) => c.id)).toEqual([C1]);
  });

  test('a rewind puts back neither older totals nor a claim that ended', () => {
    const count = { input: 1, output: 5, cache_write_5m: 0, cache_write_1h: 0, cache_read: 2 };
    const older = claim(C1, { 'claude-opus-5-6': count });
    const newer = claim(C1, { 'claude-opus-5-6': { ...count, input: 3, output: 4 }, 'claude-haiku-5-5': count });
    const back = putBack([older, claim(C2)], new Map([[C1, newer]]), new Set([C2]));
    expect(back).toEqual([claim(C1, { 'claude-opus-5-6': { ...count, input: 3 }, 'claude-haiku-5-5': count })]);
    // In a new process nothing is known yet: what the conversation kept comes back as it is.
    expect(putBack([older], new Map(), new Set())).toEqual([older]);
  });

  test('a claim is found as it stood at a moment, up to ten minutes back', () => {
    const minute = 60_000;
    let moments: Moment[] = [];
    for (const at of [1, 2, 9, 13]) moments = remembered(moments, { at: at * minute, claim: of(at) });
    // The first is of no use any more; the second still stands at the start of the ten minutes.
    expect(moments.map((m) => m.at / minute)).toEqual([2, 9, 13]);
    expect(asOf(moments, 12 * minute)).toEqual(of(9));
    expect(asOf(moments, 9 * minute)).toEqual(of(9));
    expect(asOf(moments, 9 * minute - 1)).toEqual(of(2));
    expect(asOf(moments, minute)).toBeUndefined();
  });

  test('a report carries the claim id, model names and counts, and nothing else', () => {
    const [held] = counted([claim(C1)], C1, reply('claude-opus-5-6'));
    expect(report(held!)).toEqual({
      claim_id: C1,
      models: [{ model: 'claude-opus-5-6', input: 1, output: 2, cache_write_5m: 10, cache_write_1h: 0, cache_read: 3 }],
    });
    expect(report(held!, true)).toEqual({ ...report(held!), closing: true });
  });
});
