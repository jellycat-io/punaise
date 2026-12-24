// The card sheet's one save queue, shared by its property rows, its block and the palette.
import { useEffect, useState } from 'react';
import { updateCard, type CardFields } from '@/db/board.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { serialQueue } from '@/lib/serial-queue.ts';
import { cardFieldSave } from './board-bridge.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export type CardSaver = {
  /** Saves fields of the card, after every save already queued, and says `said` once it lands. */
  save: (patch: CardFields, said: string) => Promise<void>;
  /** Queues any change of the card the same way. */
  enqueue: (change: () => Promise<unknown>, said: string) => Promise<void>;
};

/**
 * The sheet's one save queue: a field's save on blur lands before the click that caused the blur
 * (the reason before the unblock, the typed date before Clear), and a palette change joins it.
 */
export function useCardSaver(
  cardId: string,
  onChanged: () => Promise<void>,
  onError: (message: string | null) => void,
): CardSaver {
  const sayError = useErrorMessage();
  const [add] = useState(serialQueue);
  const enqueue = (change: () => Promise<unknown>, said: string): Promise<void> =>
    add(async () => {
      try {
        await change();
        onError(null);
        announceSuccess(said);
        await onChanged();
      } catch (e) {
        onError(sayError(e));
      }
    });
  const save = (patch: CardFields, said: string) => enqueue(() => updateCard(supabase, cardId, patch), said);

  useEffect(() => {
    cardFieldSave.set({ cardId, save });
    return () => cardFieldSave.set(null);
  });
  return { save, enqueue };
}
