// Card and column moves: optimistic, one after another in the order they were made, each rolled
// back on its own when refused; the board's refreshes wait for the last (refreshBoard).
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { moveCard, moveCardBetween, moveColumnBetween, type CardDetail, type Column } from '@/db/board.ts';
import { supabase } from '@/lib/supabase.ts';
import { moveKey, settled, type Board } from './board.ts';
import { keys } from './keys.ts';

const scope = (workspaceId: string) => ({ id: `board:${workspaceId}` });

type Place = { column_id: string; position: number };

export type CardMove = {
  cardId: string;
  columnId: string;
  /** The neighbours it lands between, by id, resolved by the database when the write runs. */
  slot: { above: string | null; below: string | null } | null;
  /** Where the card was, and where the board shows it now. */
  from: Place;
  to: Place;
};

export type ColumnMove = {
  columnId: string;
  slot: { above: string | null; below: string | null };
  from: number;
  to: number;
};

/**
 * Moves a card. The caller has already drawn the move in the cache (`drawCard`); a refusal puts
 * back that one card, unless a later move of it has moved it again.
 */
export function useMoveCard(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: moveKey(workspaceId),
    scope: scope(workspaceId),
    mutationFn: (move: CardMove) =>
      move.slot
        ? moveCardBetween(supabase, move.cardId, move.columnId, move.slot)
        : moveCard(supabase, move.cardId, move.columnId),
    // A refetch under way started before the move: its board or card would undo it on screen.
    onMutate: () => client.cancelQueries({ queryKey: keys.workspace(workspaceId) }),
    onError: (_error, move) => drawCard(client, workspaceId, move.cardId, move.from, move.to),
    onSettled: () => settled(client, workspaceId),
  });
}

export function useMoveColumn(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: moveKey(workspaceId),
    scope: scope(workspaceId),
    mutationFn: (move: ColumnMove) => moveColumnBetween(supabase, move.columnId, move.slot),
    onMutate: () => client.cancelQueries({ queryKey: keys.workspace(workspaceId) }),
    onError: (_error, move) => drawColumn(client, workspaceId, move.columnId, move.from, move.to),
    onSettled: () => settled(client, workspaceId),
  });
}

const byPosition = <T extends { id: string; position: number }>(a: T, b: T) =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Draws a card at `to` on the board, and on its open sheet. With `only`, only while it still is
 * where `only` says: a rollback never undoes a later move of the same card.
 */
export function drawCard(client: QueryClient, workspaceId: string, cardId: string, to: Place, only?: Place): void {
  const board = client.getQueryData<Board>(keys.board(workspaceId));
  const card = board?.cards.find((c) => c.id === cardId);
  if (!board || !card) return;
  if (only && (card.column_id !== only.column_id || card.position !== only.position)) return;
  client.setQueryData<Board>(keys.board(workspaceId), {
    ...board,
    cards: board.cards.map((c) => (c.id === cardId ? { ...c, ...to } : c)).toSorted(byPosition),
  });
  const column = board.columns.find((c) => c.id === to.column_id);
  client.setQueryData<CardDetail | null>(keys.card(workspaceId, cardId), (open) =>
    open && column ? { ...open, ...to, column } : open,
  );
}

/** Draws a column at `to`, with `only` as for a card. */
export function drawColumn(
  client: QueryClient,
  workspaceId: string,
  columnId: string,
  to: number,
  only?: number,
): void {
  const board = client.getQueryData<Board>(keys.board(workspaceId));
  const column = board?.columns.find((c) => c.id === columnId);
  if (!board || !column) return;
  if (only !== undefined && column.position !== only) return;
  client.setQueryData<Board>(keys.board(workspaceId), {
    ...board,
    columns: board.columns.map((c): Column => (c.id === columnId ? { ...c, position: to } : c)).toSorted(byPosition),
  });
}
