import { describe, expect, test } from 'bun:test';
import { stepCount, traceSteps, type RunnableRow } from '../src/domain/activity-runs.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

type Row = RunnableRow & { id: number };
let next = 0;
const row = (actor: string | null, client: string | null, name: string | null = client): Row => ({
  id: ++next,
  actor_id: actor,
  client_id: client,
  client_name: name,
  created_at: `2026-12-23T10:${String(next).padStart(2, '0')}:00Z`,
});
const shape = (rows: Row[]) => traceSteps(t, rows).map((s) => (s.kind === 'line' ? s.row.id : s.rows.map((r) => r.id)));

describe('traceSteps', () => {
  test('an empty list has no step', () => {
    expect(traceSteps(t, [])).toEqual([]);
  });

  test('a single action is a plain line, from the web or a client', () => {
    const web = row('ana', null);
    const agent = row('ana', 'claude');
    expect(traceSteps(t, [web])).toEqual([{ kind: 'line', row: web }]);
    expect(traceSteps(t, [agent])).toEqual([{ kind: 'line', row: agent }]);
  });

  test('consecutive actions by one client for one person fold into a run with its span', () => {
    const rows = [row('ana', 'c1', 'Claude Code'), row('ana', 'c1', 'Claude Code'), row('ana', 'c1', 'Claude Code')];
    const [step] = traceSteps(t, rows);
    expect(step).toEqual({
      kind: 'run',
      clientId: 'c1',
      clientName: 'Claude Code',
      actorId: 'ana',
      rows,
      from: rows[0]!.created_at,
      to: rows[2]!.created_at,
    });
  });

  test('a run ends where another client starts', () => {
    const rows = [row('ana', 'c1'), row('ana', 'c1'), row('ana', 'c2'), row('ana', 'c2')];
    expect(shape(rows)).toEqual([
      [rows[0]!.id, rows[1]!.id],
      [rows[2]!.id, rows[3]!.id],
    ]);
  });

  test('a different person under the same client starts a new run', () => {
    const rows = [row('ana', 'c1'), row('ana', 'c1'), row('ben', 'c1'), row('ben', 'c1'), row('ben', 'c1')];
    expect(shape(rows)).toEqual([
      [rows[0]!.id, rows[1]!.id],
      [rows[2]!.id, rows[3]!.id, rows[4]!.id],
    ]);
  });

  test('web actions between agent actions split them, and stay lines of their own', () => {
    const rows = [row('ana', 'c1'), row('ana', 'c1'), row('ana', null), row('ana', null), row('ana', 'c1')];
    expect(shape(rows)).toEqual([[rows[0]!.id, rows[1]!.id], rows[2]!.id, rows[3]!.id, rows[4]!.id]);
  });

  test('web actions never fold, even many in a row', () => {
    const rows = [row('ana', null), row('ana', null), row('ana', null)];
    expect(shape(rows)).toEqual(rows.map((r) => r.id));
  });

  test('the run is named by its latest client name, and never blank', () => {
    const renamed = [row('ana', 'c1', 'Claude Code (old)'), row('ana', 'c1', 'Claude Code (punaise)')];
    const unnamed = [row('ana', 'c2', null), row('ana', 'c2', null)];
    const [a] = traceSteps(t, renamed);
    const [b] = traceSteps(t, unnamed);
    expect(a?.kind === 'run' && a.clientName).toBe('Claude Code (punaise)');
    expect(b?.kind === 'run' && b.clientName).toBe('an MCP client');
  });

  test('the order given is kept', () => {
    const rows = [row('ana', null), row('ben', 'c1'), row('ben', 'c1'), row('ana', 'c1')];
    expect(traceSteps(t, rows).flatMap((s) => (s.kind === 'line' ? [s.row] : s.rows))).toEqual(rows);
  });
});

test('stepCount says one step or many', () => {
  expect(stepCount(t, 1)).toBe('1 step');
  expect(stepCount(t, 8)).toBe('8 steps');
  expect(stepCount(fr, 1)).toBe('1 étape');
  expect(stepCount(fr, 8)).toBe('8 étapes');
});
