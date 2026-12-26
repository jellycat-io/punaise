// The cards whose tile is tinted because their agent just wrote, each with when its tint began. One
// leaves by its own timer, not by its animation's end, which a tile taken off the board never sees.
import { useCallback, useRef, useState } from 'react';
import type { Claim } from '@/db/board.ts';
import { cardsToTint, type Write } from '@/domain/agent-writes.ts';

/** Past the 2.4 s of `agent-tint` in src/styles.css. */
const TINT_MS = 2500;

export function useAgentTints() {
  const [tinted, setTinted] = useState<ReadonlyMap<string, number>>(new Map());
  const last = useRef(new Map<string, number>());
  /** Tints the cards that `writes` tint, by the board's claims read after them. */
  const tint = useCallback((writes: readonly Write[], claims: readonly Claim[]) => {
    const cards = cardsToTint(writes, claims, last.current);
    if (!cards.length) return;
    const now = Date.now();
    for (const id of cards) last.current.set(id, now);
    setTinted((shown) => new Map([...shown, ...cards.map((id) => [id, now] as const)]));
    setTimeout(() => setTinted((shown) => new Map([...shown].filter(([id]) => !cards.includes(id)))), TINT_MS);
  }, []);
  return { tinted, tint };
}
