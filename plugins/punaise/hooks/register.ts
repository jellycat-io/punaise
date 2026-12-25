// Counts the tokens this session uses while it holds a Punaise card, and sends the running totals to
// the server that made the claim. Only for a claim that server answered with `report_usage: true`,
// which Punaise does on the person's own tick in Connections. Every failure is dropped: a count that
// is late or lost makes a card's cost lower, and must never delay or change one of Claude's calls.
import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register } from 'claude-code';
import type { Claim } from '../types/index.d.ts';
import { CLAIM_TOOLS, claimChange, closed, counted, opened, putBack, report } from './counting.ts';

/** While Claude works, one round of reports at most every minute: Punaise limits requests by address. */
const EVERY_MS = 60_000;

// Kept with the conversation, so resuming and a compaction carry it. The shape is changed with the
// type: a value an earlier version stored is then dropped.
const held = atom({ plugin: 'punaise', key: 'claims' } as const, [], { shape: 'claims-1' });

/** This process's own memory of each claim, which a rewind of the conversation does not undo. */
const latest = new Map<string, Claim>();
/** The claims that ended, and those of them whose last totals are still to send. */
const ended = new Set<string>();
const ending = new Map<string, Claim>();
/** The totals last taken by Punaise, by claim: a claim whose totals differ has something to send. */
const taken = new Map<string, string>();
let sentAt = 0;
let isPlanned = false;

const change = async ($: EngineInterface, to: (claims: Claim[]) => Claim[]) => {
  const claims = await update($, held, to, { lasts: 'transcript' });
  for (const claim of claims) latest.set(claim.id, claim);
};

async function send($: EngineInterface, claim: Claim): Promise<void> {
  const body = report(claim);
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
    const { content, isError } = await $.mcp.call(claim.server, 'report_usage', body, { asApp: true });
    if (isError || content[0]?.type !== 'text') return;
    const { stored } = JSON.parse(content[0].text ?? '{}') as { stored?: boolean };
    if (stored === undefined) return;
    taken.set(claim.id, totals);
    settle();
    // Refused for good: the claim ended elsewhere, or the box was unticked.
    if (!stored) {
      ending.delete(claim.id);
      ended.add(claim.id);
      await change($, (claims) => closed(claims, claim.id));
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

/** Runs `work` on its own: no turn waits for it, and a headless run ends once it has finished. */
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
        await change($, (claims) => counted(claims, claim, usage));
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
      if (e.agentId === undefined) aside($, sendAll($));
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
