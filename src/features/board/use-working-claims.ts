// Which claims show an agent at work, kept true as time passes: one check a minute for the whole
// board, and one when the page shows again, since a sleeping computer's timers run late. The board
// draws again only when a claim changes state.
import { useSyncExternalStore } from 'react';
import type { Claim } from '@/db/board.ts';
import { isWorking } from '@/domain/agent-work.ts';

function subscribe(check: () => void): () => void {
  const timer = setInterval(check, 60_000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
  };
}

/** The ids of the working ones among `claims`. */
export function useWorkingClaims(claims: readonly Claim[]): ReadonlySet<string> {
  // One string, so an unchanged answer is the same snapshot.
  const working = useSyncExternalStore(subscribe, () =>
    claims
      .filter((k) => isWorking(k))
      .map((k) => k.id)
      .join(' '),
  );
  return new Set(working.split(' '));
}
