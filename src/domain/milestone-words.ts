// How a milestone's progress and due date read, on the board's header line and in the Milestones
// sheet alike.
import { formatDue, isOverdue } from './due.ts';

/** "7 of 12 done"; without a done column nothing can count as done, and the words say so. */
export function progressText(m: { done: number; total: number }, hasDone: boolean): string {
  if (!hasDone) return 'No done column';
  if (m.total === 0) return 'No cards yet';
  return `${m.done} of ${m.total} done`;
}

/** "Due 10 Jan", "Overdue · 2 Jan", or null with no date; a closed milestone is never overdue. */
export function milestoneDue(m: { due_on: string | null; closed_at: string | null }, today: string): string | null {
  if (!m.due_on) return null;
  return isOverdue(m.due_on, today, m.closed_at !== null)
    ? `Overdue · ${formatDue(m.due_on, today)}`
    : `Due ${formatDue(m.due_on, today)}`;
}
