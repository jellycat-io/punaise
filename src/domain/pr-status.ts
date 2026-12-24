// A pull request's live status in words: its state, its checks, and which of a card's links the
// tile shows. Words carry the meaning; glyphs and colour only repeat it.
import type { LinkStatus } from '@/db/board.ts';

export type PrState = LinkStatus['state'];
type Checks = Pick<LinkStatus, 'checks' | 'checks_passed' | 'checks_failed' | 'checks_running'>;

const STATE_WORDS: Record<PrState, string> = { open: 'Open', draft: 'Draft', merged: 'Merged', closed: 'Closed' };

export const stateWord = (state: PrState): string => STATE_WORDS[state];

/** "Checks passing", "Checks failing (2)", "Checks running (1 of 4)"; null when none ran. */
export function checksWords(c: Checks): string | null {
  const total = c.checks_passed + c.checks_failed + c.checks_running;
  if (c.checks === 'failing') return `Checks failing (${c.checks_failed})`;
  if (c.checks === 'running') return `Checks running (${c.checks_running} of ${total})`;
  if (c.checks === 'passing') return 'Checks passing';
  return null;
}

const RANK = { open: 1, draft: 2, merged: 3, closed: 4 } as const;
/** Failing checks on a pull request still open come first; the rest by state. */
const rank = (s: Pick<LinkStatus, 'state' | 'checks'>) =>
  s.checks === 'failing' && (s.state === 'open' || s.state === 'draft') ? 0 : RANK[s.state];

/** The one status a tile shows for its links: failing checks first, then open, draft, merged, closed. */
export function mostUrgent<T extends { status: Pick<LinkStatus, 'state' | 'checks'> | null }>(
  links: readonly T[],
): Pick<LinkStatus, 'state' | 'checks'> | null {
  let best: Pick<LinkStatus, 'state' | 'checks'> | null = null;
  for (const { status } of links) if (status && (!best || rank(status) < rank(best))) best = status;
  return best;
}

/** What the tile's screen-reader text says of that status. */
export function tileStatusWords(s: Pick<LinkStatus, 'state' | 'checks'>): string {
  const state = stateWord(s.state).toLowerCase();
  return s.checks === 'failing' && (s.state === 'open' || s.state === 'draft') ? `${state}, checks failing` : state;
}
