// Whether a tile has anything to say under its title (its button has a description only then), and
// its pull requests in words.
import type { TFunction } from 'i18next';
import type { BoardCard } from '@/db/board.ts';
import { openBlockers } from '@/domain/dependencies.ts';
import { mostUrgent, tileStatusWords } from '@/domain/pr-status.ts';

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

/**
 * A tile's pull requests in words: the one's number and state, or a count of several, then the most
 * urgent one by its number, since its state says nothing of the others.
 */
export function tileLinksWords(t: TFunction<'card'>, tw: TFunction<'words'>, links: BoardCard['links']): string {
  const [only] = links;
  if (!only) return '';
  const urgent = mostUrgent(links);
  const status = urgent && tileStatusWords(tw, urgent);
  const named = (link: BoardCard['links'][number]) => t('links.tilePr', { number: link.ref });
  if (links.length === 1) return status ? `${named(only)}, ${status}` : named(only);
  const count = t('links.tileSeveral', { count: links.length });
  const shown = links.find((link) => link.status === urgent);
  return status && shown ? `${count}, ${named(shown)} ${status}` : count;
}
