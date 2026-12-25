import { expect, test } from 'bun:test';
import { DEMO_CRITERIA, DEMO_STEPS, columnCards, stepDuration } from '../src/domain/landing-demo.ts';
import { tFor } from './i18n-fixture.ts';

test('the demo goes Ready, In progress, Done, and never back', () => {
  expect(DEMO_STEPS[0]?.column).toBe(0);
  expect(DEMO_STEPS.at(-1)?.column).toBe(2);
  for (let i = 1; i < DEMO_STEPS.length; i++)
    expect(DEMO_STEPS[i]!.column).toBeGreaterThanOrEqual(DEMO_STEPS[i - 1]!.column);
});

test('criteria are only ever added, and the card reaches Done only with all of them met', () => {
  for (let i = 1; i < DEMO_STEPS.length; i++)
    for (const criterion of DEMO_STEPS[i - 1]!.met) expect(DEMO_STEPS[i]!.met).toContain(criterion);
  for (const step of DEMO_STEPS) if (step.column === 2) expect(step.met.toSorted()).toEqual(DEMO_CRITERIA.toSorted());
});

test('a move to Done with a criterion unmet is refused and leaves the card where it is', () => {
  const refused = DEMO_STEPS.filter((s) => s.refused);
  expect(refused).toHaveLength(1);
  expect(refused[0]!.call).toBe('move_card Done');
  expect(refused[0]!.met.length).toBeLessThan(DEMO_CRITERIA.length);
  expect(refused[0]!.column).toBe(1);
});

test('every write comes from the agent holding the claim, and only the handoff lets it go', () => {
  for (const step of DEMO_STEPS)
    if (step.call && step.call !== 'comment_on_card handoff' && step.column < 2 && !step.refused)
      expect(step.claim).toBe(step.agent);
  const handoff = DEMO_STEPS.findIndex((s) => s.caption === 'handoff');
  expect(DEMO_STEPS[handoff - 1]!.claim).toBe('claude');
  expect(DEMO_STEPS[handoff]!.claim).toBeNull();
  expect(DEMO_STEPS[handoff]!.handoff).toBe(true);
});

test('Claude Code starts the card and Codex finishes it from the handoff', () => {
  const agents = DEMO_STEPS.map((s) => s.agent).filter(Boolean);
  expect(agents[0]).toBe('claude');
  expect(agents.at(-1)).toBe('codex');
  const firstCodex = DEMO_STEPS.findIndex((s) => s.agent === 'codex');
  expect(DEMO_STEPS[firstCodex]!.call).toBe('read_card');
  expect(DEMO_STEPS.slice(0, firstCodex).some((s) => s.handoff)).toBe(true);
  expect(DEMO_STEPS.slice(firstCodex).every((s) => s.agent === 'codex')).toBe(true);
});

test('the pull request runs its checks before they pass', () => {
  const prs = DEMO_STEPS.map((s) => s.pr);
  expect(prs.indexOf('running')).toBeGreaterThan(-1);
  expect(prs.indexOf('running')).toBeLessThan(prs.indexOf('passing'));
  expect(prs.slice(prs.indexOf('passing'))).not.toContain('running');
});

test('claiming leaves the card where it is: only move_card moves it', () => {
  for (let i = 1; i < DEMO_STEPS.length; i++)
    if (DEMO_STEPS[i]!.column !== DEMO_STEPS[i - 1]!.column) expect(DEMO_STEPS[i]!.call).toStartWith('move_card');
});

test('every step has its own caption; the refusal and the last step linger', () => {
  expect(new Set(DEMO_STEPS.map((s) => s.caption)).size).toBe(DEMO_STEPS.length);
  for (const lng of ['en', 'fr'] as const) {
    const t = tFor(lng, 'landing');
    expect(new Set(DEMO_STEPS.map((s) => t(`demo.captions.${s.caption}`))).size).toBe(DEMO_STEPS.length);
  }
  const refused = DEMO_STEPS.findIndex((s) => s.refused);
  const plain = DEMO_STEPS.findIndex((s) => !s.refused);
  expect(stepDuration(refused)).toBeGreaterThan(stepDuration(plain));
  expect(stepDuration(DEMO_STEPS.length - 1)).toBeGreaterThan(stepDuration(plain));
});

test('the demo card is the top of Ready and goes last in each column it is moved to', () => {
  expect(columnCards(DEMO_STEPS[0]!)[0]).toEqual(['demo', 'ready']);
  for (const step of DEMO_STEPS) {
    const columns = columnCards(step);
    expect(columns.flat().filter((c) => c === 'demo')).toHaveLength(1);
    expect(columns[step.column].includes('demo')).toBe(true);
    if (step.column > 0) expect(columns[step.column].at(-1)).toBe('demo');
    expect(columns[0]).toContain('ready');
    expect(columns[2]).toContain('done');
  }
});
