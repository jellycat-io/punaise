// A card's activity as trace steps: consecutive rows written by one MCP client for one person
// fold into a run; everything else, and a run of one, stays a single line. Order is kept as given
// (the database's `created_at`, then `id`).
import type { TFunction } from 'i18next';

/** What grouping reads of an activity row. */
export type RunnableRow = {
  actor_id: string | null;
  client_id: string | null;
  client_name: string | null;
  created_at: string;
};

export type TraceStep<T extends RunnableRow> =
  | { kind: 'line'; row: T }
  | {
      kind: 'run';
      clientId: string;
      clientName: string;
      actorId: string | null;
      rows: T[];
      /** The first and last rows' `created_at`. */
      from: string;
      to: string;
    };

/** Whether `row` continues a run of `client` for `actor`: the same client, the same person. */
const continues = (row: RunnableRow, client: string, actor: string | null) =>
  row.client_id === client && row.actor_id === actor;

export function traceSteps<T extends RunnableRow>(t: TFunction<'words'>, rows: readonly T[]): TraceStep<T>[] {
  const steps: TraceStep<T>[] = [];
  let at = 0;
  while (at < rows.length) {
    const first = rows[at]!;
    const client = first.client_id;
    let end = at + 1;
    if (client !== null) while (end < rows.length && continues(rows[end]!, client, first.actor_id)) end++;
    const run = rows.slice(at, end);
    if (client === null || run.length === 1) steps.push({ kind: 'line', row: first });
    else
      steps.push({
        kind: 'run',
        clientId: client,
        // A client's name is stamped on each row; the latest is the one it registered last.
        clientName: run.at(-1)!.client_name ?? first.client_name ?? t('clients.unknown'),
        actorId: first.actor_id,
        rows: run,
        from: first.created_at,
        to: run.at(-1)!.created_at,
      });
    at = end;
  }
  return steps;
}

/** "8 steps", or "1 step". */
export const stepCount = (t: TFunction<'words'>, n: number): string => t('steps', { count: n });
