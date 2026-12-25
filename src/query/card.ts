// The writes of one card: one after another in the order they were made, whichever part of the
// sheet or the palette makes them, each refreshing the workspace's pages before the next runs.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CardDetail } from '@/db/board.ts';
import { refreshBoard } from './board.ts';
import { keys } from './keys.ts';

/**
 * A write, given the card as the writes before it left it (null once it is gone). It resolves to
 * `false` when it found nothing to write.
 */
export type CardWrite = (card: CardDetail | null) => Promise<unknown>;

export const cardWriteKey = (workspaceId: string, cardId: string) => ['card-write', workspaceId, cardId] as const;

/** Where a write comes from, when its refusal is shown somewhere else than where it was made. */
export type CardWriteMeta = { from: 'palette' };

/**
 * `write` runs a write of the card after every write of it already asked for, and settles once the
 * pages show it. A refusal rejects at once: it changed nothing, so neither it nor the next write
 * waits for the refresh that follows it. `pending` holds while the last write asked for here has
 * not settled.
 */
export function useCardWrite(
  workspaceId: string,
  cardId: string,
  meta?: CardWriteMeta,
): { write: (write: CardWrite) => Promise<void>; pending: boolean } {
  const client = useQueryClient();
  const { mutateAsync, isPending } = useMutation({
    mutationKey: cardWriteKey(workspaceId, cardId),
    scope: { id: `card:${cardId}` },
    ...(meta && { meta }),
    mutationFn: async (write: CardWrite) =>
      (await write(client.getQueryData<CardDetail | null>(keys.card(workspaceId, cardId)) ?? null)) !== false,
    // Awaited before the next write of the card runs, so it works from what this one changed.
    onSettled: (wrote, error) => {
      if (wrote === false) return;
      const refreshed = refreshBoard(client, workspaceId);
      return error ? undefined : refreshed;
    },
  });
  return { write: async (write) => void (await mutateAsync(write)), pending: isPending };
}
