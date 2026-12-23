// A card's priority, a board's sort and a due filter as the app says them, one copy for the board,
// the card sheet and the command palette.
import type { CardSort, DueFilter, FilterPriority } from './card-filter.ts';

export const PRIORITY_LABELS: Record<FilterPriority, string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const SORT_LABELS: Record<CardSort, string> = {
  manual: 'Manual',
  priority: 'Priority',
  due: 'Due date',
  updated: 'Last edited',
};

export const DUE_LABELS: Record<DueFilter, string> = { overdue: 'Overdue', week: 'Due this week', none: 'No due date' };
