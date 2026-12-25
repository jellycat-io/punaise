// The card sheet's saves of its fields, labels and block, written in the card's one order.
import { updateCard, type CardFields } from '@/db/board.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { useCardWrite } from '@/query/card.ts';

export type CardSaver = {
  /** Saves fields of the card, after every write of it already asked for, and says `said` once it lands. */
  save: (patch: CardFields, said: string) => Promise<void>;
  /** Writes any change of the card the same way. */
  enqueue: (change: () => Promise<unknown>, said: string) => Promise<void>;
};

/**
 * A field's save on blur lands before the click that caused the blur (the reason before the
 * unblock, the typed date before Clear), and a palette change joins the same order.
 */
export function useCardSaver(
  workspaceId: string,
  cardId: string,
  onError: (message: string | null) => void,
): CardSaver {
  const sayError = useErrorMessage();
  const { write } = useCardWrite(workspaceId, cardId);
  const enqueue = (change: () => Promise<unknown>, said: string): Promise<void> =>
    write(async () => {
      await change();
      onError(null);
      announceSuccess(said);
    }).catch((e: unknown) => onError(sayError(e)));
  const save = (patch: CardFields, said: string) => enqueue(() => updateCard(supabase, cardId, patch), said);
  return { save, enqueue };
}
