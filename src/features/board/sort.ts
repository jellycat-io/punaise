// A board sort as the board says it.
import type { CardSort } from '@/domain/card-filter.ts';

export const SORT_LABELS: Record<CardSort, string> = {
  manual: 'Manual',
  priority: 'Priority',
  due: 'Due date',
  updated: 'Last edited',
};
