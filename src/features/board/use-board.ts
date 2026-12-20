import { useCallback, useEffect, useState } from 'react';
import {
  listCards,
  listColumns,
  listWorkspaces,
  readCard,
  type BoardCard,
  type CardDetail,
  type Column,
  type Workspace,
} from '@/db/board.ts';
import { supabase } from '@/lib/supabase.ts';

export type BoardData = { workspace: Workspace; columns: Column[]; cards: BoardCard[]; open: CardDetail | null };

async function fetchBoard(workspaceId: string, cardId: string | null): Promise<BoardData> {
  const [workspaces, columns, cards, open] = await Promise.all([
    listWorkspaces(supabase),
    listColumns(supabase, workspaceId),
    listCards(supabase, workspaceId),
    cardId ? readCard(supabase, cardId) : null,
  ]);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  if (!workspace) throw new Error('This workspace does not exist, or you are not a member.');
  return { workspace, columns, cards, open };
}

/**
 * The board and its open card, kept current: every change from any path writes an activity
 * row, and the board reloads when one arrives over Realtime (RLS applies to Realtime too).
 */
export function useBoard(workspaceId: string, cardId: string | null) {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      fetchBoard(workspaceId, cardId).then(
        (next) => {
          setData(next);
          setError(null);
        },
        (e: Error) => setError(e.message),
      ),
    [workspaceId, cardId],
  );

  useEffect(() => {
    let live = true;
    fetchBoard(workspaceId, cardId).then(
      (next) => live && setData(next),
      (e: Error) => live && setError(e.message),
    );
    const channel = supabase
      .channel(`activity:${workspaceId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'activity', filter: `workspace_id=eq.${workspaceId}` },
        () => void fetchBoard(workspaceId, cardId).then((next) => live && setData(next)),
      )
      .subscribe();
    return () => {
      live = false;
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, cardId]);

  return { data, error, reload, setData };
}
