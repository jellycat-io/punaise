// Whether a tile has anything to say under its title: the tile's button is described by it only then.
import type { BoardCard } from '@/db/board.ts';

export const showsDetails = (card: BoardCard, claimed = false): boolean =>
  claimed ||
  card.blocked_at !== null ||
  card.priority !== 'none' ||
  card.due_on !== null ||
  card.assignee_id !== null ||
  card.milestone_id !== null ||
  card.links.length > 0 ||
  card.labels.length > 0 ||
  (card.checklist[0]?.total ?? 0) > 0;
