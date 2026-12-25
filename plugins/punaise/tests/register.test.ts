// The hooks inside Claude Code's own test kit: `claude plugin test plugins/punaise`. The rules they
// apply are tested as plain functions in the repository's tests/plugin.test.ts.
import type { On } from 'claude-code';
import { expect, mock, test, type Engine } from 'claude-code/testing';

type Sent = { server: string; tool: string; args: Record<string, unknown>; asApp?: boolean };

/** Stands for Claude Code and Punaise: every claim tool answers `answers[tool]`, each reply costs 1 token. */
function engine(
  on: On,
  answers: Record<string, unknown>,
  stored: (args: Sent['args']) => unknown = () => ({ stored: true }),
) {
  const sent: Sent[] = [];
  const surfaces = ['terminal'];
  const clock = mock.clock(on, { now: 1_000_000 });
  on('tool.call', ($, e) => {
    const text = JSON.stringify(answers[e.tool?.split('__').at(-1) ?? ''] ?? {});
    return { result: text, text } as never;
  });
  // It answers whole, with no chunk before.
  // oxlint-disable-next-line require-yield
  on('turn.step', async function* ($, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: {
        model: e.model,
        input_tokens: 1,
        output_tokens: 1,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    } as never;
  });
  on('turn.complete', () => ({ text: '' }));
  on('session.surfaces', () => ({ value: surfaces }) as never);
  const awaited: string[] = [];
  on('session.waitUntil', () => {
    awaited.push('waited');
    return { value: undefined } as never;
  });
  on('mcp.call', async ($, e) => {
    sent.push(e);
    const text = JSON.stringify(await stored(e.args as Sent['args']));
    return { value: { content: [{ type: 'text', text }], isError: false } } as never;
  });
  return { sent, clock, awaited, surfaces };
}

const tool = ($: Engine, name: string, args: object = {}) =>
  $.tool.call({ tool: `mcp__plugin_punaise_punaise__${name}`, ...args } as never);
async function reply($: Engine, model = 'claude-opus-5-6') {
  const step = $.turn.step({ turnId: 't', index: 0, model, messageCount: 1 } as never);
  for await (const _ of step);
}
const turnEnds = ($: Engine, agentId?: string) =>
  $.turn.complete({ turnId: 't', reason: 'answer', answer: '', ...(agentId ? { agentId } : {}) } as never);
const inputs = (sent: Sent[]) =>
  sent.map((s) => [s.args.claim_id, (s.args.models as { input: number }[]).map((m) => m.input)]);
const [C1, C2] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] as const;
const claimed = (id: string) => ({ claim: { id }, report_usage: true });
const released = { released: true };

test('counts from the claim on, and sends the total through the server that made it, hidden tool included', async ($, on) => {
  const { sent, clock } = engine(on, { claim_card: claimed(C1), release_card: released });
  await reply($);
  await tool($, 'claim_card');
  await reply($);
  await clock.settle();
  await reply($);
  await clock.settle();
  // The second reply waits for the minute, the end of the turn or the end of the claim.
  expect(inputs(sent)).toEqual([[C1, [1]]]);
  await turnEnds($);
  await clock.settle();
  await reply($);
  await tool($, 'release_card', { claim_id: C1 });
  await clock.settle();
  expect(inputs(sent)).toEqual([
    [C1, [1]],
    [C1, [2]],
    [C1, [3]],
  ]);
  expect({ server: sent[0]?.server, tool: sent[0]?.tool, asApp: sent[0]?.asApp }).toEqual({
    server: 'plugin_punaise_punaise',
    tool: 'report_usage',
    asApp: true,
  });
  // The session ended the claim itself: only the last report says so.
  expect(sent.map((s) => s.args.closing)).toEqual([undefined, undefined, true]);
  await reply($);
  await turnEnds($);
  await clock.advance(120_000);
  expect(sent.length).toBe(3);
});

test('sends nothing without the flag', async ($, on) => {
  const { sent, clock } = engine(on, { claim_card: { claim: { id: C1 } } });
  await tool($, 'claim_card');
  await reply($);
  await turnEnds($);
  await clock.advance(120_000);
  expect(sent).toEqual([]);
});

test('with two cards held, each reply counts once, for the last one claimed', async ($, on) => {
  const answers: Record<string, unknown> = { claim_card: claimed(C1), move_card: { id: 'k', claim_released: C2 } };
  const { sent, clock } = engine(on, answers);
  await tool($, 'claim_card');
  await reply($);
  answers.claim_card = claimed(C2);
  await tool($, 'claim_card');
  await reply($);
  await reply($);
  await tool($, 'move_card');
  await reply($);
  await turnEnds($);
  await clock.settle();
  const last = new Map(inputs(sent).map(([id, n]) => [id, n]));
  expect([...last]).toEqual([
    [C1, [2]],
    [C2, [2]],
  ]);
});

test('subagents replying at once lose no token, and their ends send one round a minute', async ($, on) => {
  const { sent, clock } = engine(on, { claim_card: claimed(C1) });
  await tool($, 'claim_card');
  for (let round = 1; round <= 10; round++) {
    await Promise.all(Array.from({ length: 6 }, () => reply($)));
    await Promise.all(Array.from({ length: 6 }, (_, i) => turnEnds($, `agent-${i}`)));
    await clock.settle();
  }
  expect(sent.length).toBe(1);
  // They end after the person's turn: the planned round still carries everything.
  await clock.advance(60_000);
  expect(inputs(sent).at(-1)).toEqual([C1, [60]]);
  expect(sent.length).toBe(2);
});

test('a failing send changes no call, and what it carried goes with the next round, a release included', async ($, on) => {
  let isDown = true;
  const { sent, clock } = engine(on, { claim_card: claimed(C1), release_card: released }, () => {
    if (isDown) throw new Error('down');
    return { stored: true };
  });
  const said = await tool($, 'claim_card');
  expect(said.text).toBe(JSON.stringify(claimed(C1)));
  await reply($);
  expect((await tool($, 'release_card', { claim_id: C1 })).text).toBe(JSON.stringify(released));
  await clock.settle();
  isDown = false;
  await turnEnds($);
  await clock.settle();
  expect(inputs(sent).at(-1)).toEqual([C1, [1]]);
  const { length } = sent;
  await turnEnds($);
  await clock.settle();
  expect(sent.length).toBe(length);
});

test('a release that fails while an older send is under way still goes with the next round', async ($, on) => {
  const first = Promise.withResolvers<unknown>();
  const answers = [() => first.promise, () => Promise.reject(new Error('down'))];
  const { sent, clock } = engine(on, { claim_card: claimed(C1), release_card: released }, () =>
    (answers.shift() ?? (() => ({ stored: true })))(),
  );
  await tool($, 'claim_card');
  await reply($);
  await reply($);
  await tool($, 'release_card', { claim_id: C1 });
  await clock.settle();
  first.resolve({ stored: true });
  await clock.settle();
  await turnEnds($);
  await clock.settle();
  expect(inputs(sent)).toEqual([
    [C1, [1]],
    [C1, [2]],
    [C1, [2]],
  ]);
});

test('a headless run waits for the sends at the end of a turn and at a release', async ($, on) => {
  const { awaited } = engine(on, { claim_card: claimed(C1), release_card: released });
  await tool($, 'claim_card');
  await turnEnds($);
  expect(awaited.length).toBe(1);
  await tool($, 'release_card', { claim_id: C1 });
  expect(awaited.length).toBe(2);
});

test('in a run no app shows, a turn ends once its report is in, or after three seconds', async ($, on) => {
  const answer = Promise.withResolvers<unknown>();
  let isSlow = false;
  const { sent, clock, surfaces } = engine(on, { claim_card: claimed(C1) }, () =>
    isSlow ? answer.promise : { stored: true },
  );
  surfaces.length = 0;
  await tool($, 'claim_card');
  await reply($);
  await reply($);
  await turnEnds($);
  expect(inputs(sent).at(-1)).toEqual([C1, [2]]);
  isSlow = true;
  await reply($);
  let isOver = false;
  const end = turnEnds($).then(() => (isOver = true));
  await clock.advance(2900);
  expect(isOver).toBe(false);
  await clock.advance(200);
  await end;
  // In the terminal or an app, it ends at once.
  surfaces.push('desktop');
  await reply($);
  await turnEnds($);
  answer.resolve({ stored: true });
});

test('a claim Punaise no longer takes is dropped', async ($, on) => {
  const { sent, clock } = engine(on, { claim_card: claimed(C1) }, () => ({ stored: false }));
  await tool($, 'claim_card');
  await reply($);
  await clock.settle();
  await reply($);
  await turnEnds($);
  await clock.settle();
  expect(sent.length).toBe(1);
});

test('a claim that ended elsewhere sends its totals as they stood then, and nothing done since', async ($, on) => {
  let endedAt = Infinity;
  const { sent, clock } = engine(on, { claim_card: claimed(C1) }, ({ closing }) => {
    const ago = now - endedAt;
    return ago < 0 || closing ? { stored: true } : { stored: false, ended_ms_ago: ago };
  });
  let now = 0;
  const pass = async (ms: number) => {
    now += ms;
    await clock.advance(ms);
  };
  await tool($, 'claim_card');
  await reply($);
  await clock.settle();
  // Two replies before the end, not sent yet, then two after it that the session can't tell apart.
  await pass(10_000);
  await reply($);
  await reply($);
  await pass(10_000);
  endedAt = now;
  await pass(10_000);
  await reply($);
  await reply($);
  await turnEnds($);
  await clock.settle();
  expect(inputs(sent)).toEqual([
    [C1, [1]],
    [C1, [5]],
    [C1, [3]],
  ]);
  expect(sent.map((s) => s.args.closing)).toEqual([undefined, undefined, true]);
  await reply($);
  await turnEnds($);
  await pass(120_000);
  expect(sent.length).toBe(3);
});

test('the last totals of a claim that ended elsewhere go again when they fail, and never give way to later ones', async ($, on) => {
  const answers = [{ stored: true }, { stored: false, ended_ms_ago: 5000 }, null, { stored: true }];
  const { sent, clock } = engine(on, { claim_card: claimed(C1) }, () => {
    const answer = answers.shift();
    if (!answer) throw new Error('down');
    return answer;
  });
  await tool($, 'claim_card');
  await reply($);
  await clock.settle();
  await reply($);
  await clock.advance(10_000);
  await reply($);
  await turnEnds($);
  await clock.settle();
  await reply($);
  await turnEnds($);
  await clock.settle();
  expect(inputs(sent)).toEqual([
    [C1, [1]],
    [C1, [3]],
    [C1, [2]],
    [C1, [2]],
  ]);
});

test("a report refused because the session's own release overtook it leaves the last totals whole", async ($, on) => {
  const first = Promise.withResolvers<unknown>();
  const { sent, clock } = engine(on, { claim_card: claimed(C1), release_card: released }, ({ closing }) =>
    closing ? { stored: true } : first.promise,
  );
  await tool($, 'claim_card');
  await reply($);
  await reply($);
  await tool($, 'release_card', { claim_id: C1 });
  first.resolve({ stored: false, ended_ms_ago: 0 });
  await clock.settle();
  await turnEnds($);
  await clock.settle();
  expect(inputs(sent)).toEqual([
    [C1, [1]],
    [C1, [2]],
  ]);
});
