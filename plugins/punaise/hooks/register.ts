// Counts the tokens this session uses while it holds a Punaise card, and sends the running totals to
// the server that made the claim. Only for a claim that server answered with `report_usage: true`,
// which Punaise does on the person's own tick in Connections. Every failure is dropped: a count that
// is late or lost makes a card's cost lower, and must never delay or change one of Claude's calls.
import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register } from 'claude-code';
import type { Claim } from '../types/index.d.ts';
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
} from './counting.ts';

/** While Claude works, one round of reports at most every minute: Punaise limits requests by address. */
const EVERY_MS = 60_000;

/** The longest a turn's end waits for its report, in a run no app shows. */
const LAST_WAIT_MS = 3000;

// Kept with the conversation, so resuming and a compaction carry it. The shape is changed with the
// type: a value an earlier version stored is then dropped.
const held = atom({ plugin: 'punaise', key: 'claims' } as const, [], { shape: 'claims-1' });

/** This process's own memory of each claim, which a rewind of the conversation does not undo. */
const latest = new Map<string, Claim>();
/** How each claim stood after each reply of the last minutes: a claim can end without this session. */
const moments = new Map<string, Moment[]>();
/** The claims that ended, and the last totals of those that Punaise does not have yet. */
const ended = new Set<string>();
const ending = new Map<string, Claim>();
/** The totals last taken by Punaise, by claim: a claim whose totals differ has something to send. */
const taken = new Map<string, string>();
let sentAt = 0;
let isPlanned = false;

const change = async ($: EngineInterface, to: (claims: Claim[]) => Claim[]) => {
  const claims = await update($, held, to, { lasts: 'transcript' });
  for (const claim of claims) latest.set(claim.id, claim);
  return claims;
};

async function send($: EngineInterface, claim: Claim): Promise<void> {
  const isClosing = ending.get(claim.id) === claim;
  const body = report(claim, isClosing);
  const totals = JSON.stringify(body.models);
  // An answer to older totals leaves the last ones of a claim that ended still to send.
  const settle = () => {
    if (ending.get(claim.id) === claim) ending.delete(claim.id);
  };
  if (body.models.length === 0 || taken.get(claim.id) === totals) {
    settle();
    return;
  }
  try {
    const now = await $.clock.now();
    const { content, isError } = await $.mcp.call(claim.server, 'report_usage', body, { asApp: true });
    if (isError || content[0]?.type !== 'text') return;
    const said = JSON.parse(content[0].text ?? '{}') as { stored?: boolean; ended_ms_ago?: number };
    if (said.stored === undefined) return;
    if (said.stored) taken.set(claim.id, totals);
    settle();
    // Already ended here: its last totals are on their way, or sent.
    if (said.stored || ended.has(claim.id)) return;
    // Refused for good: the box was unticked, or the claim ended elsewhere. The totals just sent may
    // then hold work done since, and those it ended with go instead. The time is taken from before the
    // call, so the wait for its answer can only leave work out.
    ended.add(claim.id);
    await change($, (claims) => closed(claims, claim.id));
    const last =
      said.ended_ms_ago === undefined ? undefined : asOf(moments.get(claim.id) ?? [], now - said.ended_ms_ago);
    if (last) {
      ending.set(claim.id, last);
      await send($, last);
    }
  } catch {
    // The next round sends these totals again, or larger ones.
  }
}

/** Sends every claim whose totals Punaise does not have yet. */
async function sendAll($: EngineInterface): Promise<void> {
  try {
    sentAt = await $.clock.now();
    const claims = await read($, held);
    await Promise.all([...ending.values(), ...claims.filter((c) => !ended.has(c.id))].map((c) => send($, c)));
  } catch {
    // Not sent.
  }
}

/** A round now when the last is a minute old, else one when it will be. */
async function sendInTurn($: EngineInterface): Promise<void> {
  const now = await $.clock.now();
  const wait = sentAt + EVERY_MS - now;
  if (wait <= 0) {
    // Before anything is awaited, so replies arriving together start one round.
    sentAt = now;
    return sendAll($);
  }
  if (isPlanned) return;
  isPlanned = true;
  $.clock.after(wait, () => {
    isPlanned = false;
    return sendAll($);
  });
}

/** Runs `work` on its own: no turn waits for it. */
const aside = ($: EngineInterface, work: Promise<void>) =>
  $.session.waitUntil(
    work.catch(() => undefined),
    { label: 'token counts' },
  );

export const register: Register = (on) => {
  on('tool.call', { tool: CLAIM_TOOLS }, async ($, e, next) => {
    const ran = await next(e);
    try {
      if (ran.deny !== undefined || ran.isError || !ran.text) return ran;
      const changed = claimChange(e.tool ?? '', e as Record<string, unknown>, ran.text);
      if (changed && 'opened' in changed) await change($, (claims) => opened(claims, changed.opened));
      else if (changed) {
        const claim = (await read($, held)).find((c) => c.id === changed.closed && c.server === changed.server);
        if (claim) {
          ended.add(claim.id);
          ending.set(claim.id, claim);
          await change($, (claims) => closed(claims, claim.id));
          aside($, sendAll($));
        }
      }
    } catch {
      // An answer that is no JSON, or a state that would not take the write.
    }
    return ran;
  });

  on('turn.step', async function* ($, e, next) {
    // The claim held when the request starts, so the reply that makes a claim is not counted.
    let id: string | undefined;
    try {
      id = (await read($, held)).at(-1)?.id;
    } catch {
      // Not counted.
    }
    const reply = yield* next(e);
    try {
      const { usage } = reply;
      if (id && usage) {
        const claim = id;
        const after = (await change($, (claims) => counted(claims, claim, usage))).find((c) => c.id === claim);
        const at = await $.clock.now();
        if (after) moments.set(claim, remembered(moments.get(claim) ?? [], { at, claim: after }));
        aside($, sendInTurn($));
      }
    } catch {
      // Not counted.
    }
    return reply;
  });

  // The person's turn sends at once; a subagent's end waits its minute, since many can end together.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e);
    try {
      if (e.agentId === undefined) {
        const sent = sendAll($);
        aside($, sent);
        // A headless run may end with this turn, and then takes no more calls to a server.
        if ((await $.session.surfaces()).length === 0) await Promise.race([sent, $.clock.sleep(LAST_WAIT_MS)]);
      }
    } catch {
      // Not sent.
    }
    return done;
  });

  // The engine puts back what stood in the conversation: after a rewind, older totals and claims
  // released since. The claims keep the larger totals, as Punaise does, and an ended one stays ended.
  on('state.set', { plugin: 'punaise', key: 'claims' }, ($, e, next) => {
    if (next.origin.plugin !== 'engine' || !Array.isArray(e.value?.value)) return next(e);
    const value = putBack(e.value.value, latest, ended);
    for (const claim of value) latest.set(claim.id, claim);
    return next({ ...e, value: { ...e.value, value } });
  });
};
