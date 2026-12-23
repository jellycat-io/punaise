// Whether a tile has anything to say under its title: the tile's button is described by it only then.
import type { BoardCard } from '@/db/board.ts';
import { openBlockers } from '@/domain/dependencies.ts';

export const showsDetails = (card: BoardCard, claimed = false): boolean =>
  claimed ||
  card.blocked_at !== null ||
  openBlockers(card) > 0 ||
  card.priority !== 'none' ||
  card.due_on !== null ||
  card.assignee_id !== null ||
  card.milestone_id !== null ||
  card.links.length > 0 ||
  card.labels.length > 0 ||
  (card.checklist[0]?.total ?? 0) > 0 ||
  (card.checklist[0]?.criteria_total ?? 0) > 0;
