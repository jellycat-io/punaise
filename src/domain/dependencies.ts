// Card dependencies as the board shows them: which blockers are open, whether a new link would
// close a loop (the guard's own walk, so the picker can say so before asking), and the words.
import type { TFunction } from 'i18next';

/** One link: `card` waits on `blocker`. */
export type Link = { card_id: string | null; blocker_id: string | null };

/** How many of a card's blockers are still open. */
export function openBlockers(card: { blocked_by: readonly { open: boolean }[] }): number {
  return card.blocked_by.filter((b) => b.open).length;
}

/** Whether making `card` wait on `blocker` would close a loop: `blocker` already waits on `card`. */
export function wouldLoop(links: readonly Link[], card: string, blocker: string): boolean {
  if (card === blocker) return true;
  const seen = new Set<string>();
  const next = [blocker];
  while (next.length > 0) {
    const at = next.pop();
    for (const l of links) {
      if (l.card_id !== at || !l.blocker_id || seen.has(l.blocker_id)) continue;
      if (l.blocker_id === card) return true;
      seen.add(l.blocker_id);
      next.push(l.blocker_id);
    }
  }
  return false;
}

/** "Waiting on 2" for the tile; with `long`, "Waiting on 2 cards" for its description. */
export function waitingWords(t: TFunction<'words'>, open: number, long = false): string {
  return long ? t('waiting.long', { count: open }) : t('waiting.short', { count: open });
}
