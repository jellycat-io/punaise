// What the plugin counts: the claims this session holds and each one's running token totals, by model.
// Pure functions over plain values; register.ts connects them to Claude Code.

import type { Claim, Count } from '../types/index.d.ts';

/** The part of Claude Code's per-reply usage that is read. */
export type Usage = {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  ephemeral_1h_input_tokens?: number;
};

/**
 * The tools that start or end a claim, on a server named for Punaise: the plugin's own, one the
 * person added, or claude.ai's connector. Counts go nowhere else, whatever a tool's answer says.
 */
export const CLAIM_TOOLS = /^mcp__(.*punaise.*)__(claim_card|next_card|release_card|move_card|archive_card)$/i;

// Punaise refuses a report whole for a name out of this form or a ninth model.
const MODEL = /^[a-z0-9.-]{1,64}$/;
const MODELS_MAX = 8;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What a claim tool's answer changes: a claim that takes counts starts, or one of that server's ends. */
export function claimChange(
  tool: string,
  input: Record<string, unknown>,
  answer: string,
): { opened: Claim } | { closed: string; server: string } | null {
  const [, server, name] = CLAIM_TOOLS.exec(tool) ?? [];
  if (server === undefined) return null;
  const said = JSON.parse(answer) as {
    claim?: { id: string } | null;
    report_usage?: boolean;
    released?: boolean;
    claim_released?: string;
  };
  if (name === 'claim_card' || name === 'next_card')
    return said.report_usage === true && said.claim && UUID.test(said.claim.id)
      ? { opened: { id: said.claim.id, server, totals: {} } }
      : null;
  const id = name === 'release_card' ? said.released && input.claim_id : said.claim_released;
  return typeof id === 'string' ? { closed: id, server } : null;
}

/** The claims with one more, last: the last one is the one that counts. */
export const opened = (claims: readonly Claim[], claim: Claim): Claim[] => [
  ...claims.filter((c) => c.id !== claim.id),
  claim,
];

export const closed = (claims: readonly Claim[], id: string): Claim[] => claims.filter((c) => c.id !== id);

/** The claims with one reply's tokens added to claim `id`, if it is still held. */
export function counted(claims: readonly Claim[], id: string, usage: Usage): Claim[] {
  return claims.map((claim) => {
    const before = claim.totals[usage.model];
    if (claim.id !== id || !MODEL.test(usage.model)) return claim;
    if (!before && Object.keys(claim.totals).length >= MODELS_MAX) return claim;
    // A cache write whose lifetime is not given counts as five minutes, the cheaper one.
    const hour = usage.ephemeral_1h_input_tokens ?? 0;
    const total: Count = {
      input: (before?.input ?? 0) + usage.input_tokens,
      output: (before?.output ?? 0) + usage.output_tokens,
      cache_write_5m: (before?.cache_write_5m ?? 0) + usage.cache_creation_input_tokens - hour,
      cache_write_1h: (before?.cache_write_1h ?? 0) + hour,
      cache_read: (before?.cache_read ?? 0) + usage.cache_read_input_tokens,
    };
    return { ...claim, totals: { ...claim.totals, [usage.model]: total } };
  });
}

/** The larger of two running totals of one claim, count by count. */
function larger(a: Claim, b: Claim): Claim {
  const totals = { ...a.totals };
  for (const [model, theirs] of Object.entries(b.totals)) {
    const ours = totals[model];
    totals[model] = ours
      ? {
          input: Math.max(ours.input, theirs.input),
          output: Math.max(ours.output, theirs.output),
          cache_write_5m: Math.max(ours.cache_write_5m, theirs.cache_write_5m),
          cache_write_1h: Math.max(ours.cache_write_1h, theirs.cache_write_1h),
          cache_read: Math.max(ours.cache_read, theirs.cache_read),
        }
      : theirs;
  }
  return { ...a, totals };
}

/** The claims an older point of the conversation held, less the ended ones, none with less than it counted. */
export const putBack = (
  claims: readonly Claim[],
  latest: ReadonlyMap<string, Claim>,
  ended: ReadonlySet<string>,
): Claim[] => claims.filter((c) => !ended.has(c.id)).map((c) => larger(c, latest.get(c.id) ?? c));

/** A claim as it stood at a moment, by this machine's clock. */
export type Moment = { at: number; claim: Claim };

/** How long Punaise takes the last totals of a claim that ended. */
const LAST_TAKEN_MS = 10 * 60_000;

/** A claim's moments with one more, less those too old for Punaise to take. */
export const remembered = (moments: readonly Moment[], moment: Moment): Moment[] => [
  // The newest of the old ones stays: it still stands at the start of the ten minutes.
  ...moments.filter((_, i) => (moments[i + 1] ?? moment).at > moment.at - LAST_TAKEN_MS),
  moment,
];

/** The claim as it stood at `at`; undefined when nothing that old is remembered. */
export const asOf = (moments: readonly Moment[], at: number): Claim | undefined =>
  moments.findLast((m) => m.at <= at)?.claim;

/**
 * What `report_usage` is sent for a claim: its id, model names and counts, and whether these are the
 * totals of a claim that ended, nothing else.
 */
export const report = (claim: Claim, isClosing = false) => ({
  claim_id: claim.id,
  models: Object.entries(claim.totals).map(([model, count]) => ({ model, ...count })),
  ...(isClosing ? { closing: true } : {}),
});
