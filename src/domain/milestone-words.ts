// How a milestone's progress and due date read, on the board's header line and in the Milestones
// sheet alike.
import type { TFunction } from 'i18next';
import { formatDue, isOverdue } from './due.ts';

type Words = TFunction<'words'>;

/** "7 of 12 done"; without a done column nothing can count as done, and the words say so. */
export function progressText(t: Words, m: { done: number; total: number }, hasDone: boolean): string {
  if (!hasDone) return t('milestone.noDone');
  if (m.total === 0) return t('milestone.noCards');
  return t('milestone.progress', { done: m.done, total: m.total });
}

/** "Due 10 Jan", "Overdue · 2 Jan", or null with no date; a closed milestone is never overdue. */
export function milestoneDue(
  t: Words,
  m: { due_on: string | null; closed_at: string | null },
  today: string,
): string | null {
  if (!m.due_on) return null;
  const date = formatDue(t, m.due_on, today);
  return isOverdue(m.due_on, today, m.closed_at !== null)
    ? t('milestone.overdue', { date })
    : t('milestone.due', { date });
}
