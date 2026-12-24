import { expect, test } from 'bun:test';
import { DEMO_CRITERIA, DEMO_STEPS, columnCards, stepDuration } from '../src/domain/landing-demo.ts';
import { tFor } from './i18n-fixture.ts';

test('the demo goes Ready, In progress, Done, and never back', () => {
  expect(DEMO_STEPS[0]?.column).toBe(0);
  expect(DEMO_STEPS.at(-1)?.column).toBe(2);
  for (let i = 1; i < DEMO_STEPS.length; i++)
    expect(DEMO_STEPS[i]!.column).toBeGreaterThanOrEqual(DEMO_STEPS[i - 1]!.column);
});

test('criteria only ever tick up, and the card reaches Done only with all of them met', () => {
  for (let i = 1; i < DEMO_STEPS.length; i++) expect(DEMO_STEPS[i]!.met).toBeGreaterThanOrEqual(DEMO_STEPS[i - 1]!.met);
  for (const step of DEMO_STEPS) if (step.column === 2) expect(step.met).toBe(DEMO_CRITERIA.length);
});

test('the card is claimed before any work, and the pull request runs its checks before they pass', () => {
  for (const step of DEMO_STEPS) if (step.met > 0 || step.pr !== 'none') expect(step.claimed).toBe(true);
  const prs = DEMO_STEPS.map((s) => s.pr);
  expect(prs.indexOf('running')).toBeGreaterThan(-1);
  expect(prs.indexOf('running')).toBeLessThan(prs.indexOf('passing'));
  expect(prs.slice(prs.indexOf('passing'))).not.toContain('running');
});

test('claiming leaves the card where it is: only move_card moves it', () => {
  const claim = DEMO_STEPS.findIndex((s) => s.claimed);
  expect(DEMO_STEPS[claim]?.column).toBe(DEMO_STEPS[claim - 1]?.column);
});

test('every step has its own caption, 1.7 s each and 2.6 s on the last', () => {
  expect(new Set(DEMO_STEPS.map((s) => s.caption)).size).toBe(DEMO_STEPS.length);
  for (const lng of ['en', 'fr'] as const) {
    const t = tFor(lng, 'landing');
    expect(new Set(DEMO_STEPS.map((s) => t(`demo.captions.${s.caption}`))).size).toBe(DEMO_STEPS.length);
  }
  for (let i = 0; i < DEMO_STEPS.length - 1; i++) expect(stepDuration(i)).toBe(1700);
  expect(stepDuration(DEMO_STEPS.length - 1)).toBe(2600);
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

// `<tool>` marks a tool name, read as English in either language; the words around it are the text.
const words = (message: string) => message.replace(/<\/?tool>/g, '');

test('the captions read the same in English as before, and in French', () => {
  const en = tFor('en', 'landing');
  const fr = tFor('fr', 'landing');
  expect(DEMO_STEPS.map((s) => words(en(`demo.captions.${s.caption}`)))).toEqual([
    'Ready: Rate limit the MCP endpoint, 3 criteria.',
    'Claude Code calls next_card and gets it. Claimed for 4 hours.',
    'move_card to In progress. Criterion 1 met, with a link to the commit.',
    'PR #42 linked. Checks running.',
    'Checks passing. Criteria 2 and 3 met.',
    'All 3 met, so move_card to Done goes through.',
  ]);
  expect(words(fr(`demo.captions.${DEMO_STEPS[1]!.caption}`))).toBe(
    'Claude Code appelle next_card et la reçoit. Prise en charge pour 4\u00a0heures.',
  );
});
