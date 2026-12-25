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

/** A tile's pull requests in words: the one pull request's number, or a count of several, and the most urgent state. */
export function tileLinksWords(t: TFunction<'card'>, tw: TFunction<'words'>, links: BoardCard['links']): string {
  const [only] = links;
  if (!only) return '';
  const urgent = mostUrgent(links);
  const which =
    links.length === 1 ? t('links.tilePr', { number: only.ref }) : t('links.tileCount', { count: links.length });
  return urgent ? `${which}, ${tileStatusWords(tw, urgent)}` : which;
}
