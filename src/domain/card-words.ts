// A card's priority, a board's sort and a due filter as the app says them, one copy for the board,
// the card sheet and the command palette.
import type { TFunction } from 'i18next';
import type { CardSort, DueFilter, FilterPriority } from './card-filter.ts';

type Words = TFunction<'words'>;

export const priorityLabel = (t: Words, priority: FilterPriority): string => t(`priority.${priority}`);

export const sortLabel = (t: Words, sort: CardSort): string => t(`sort.${sort}`);

export const dueLabel = (t: Words, due: DueFilter): string => t(`dueFilter.${due}`);
