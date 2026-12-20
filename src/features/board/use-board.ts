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
import { dismissNotice, notifyError } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';

const REFRESH_FAILED = 'board-refresh';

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
        () =>
          void fetchBoard(workspaceId, cardId).then(
            (next) => {
              if (!live) return;
              setData(next);
              dismissNotice(REFRESH_FAILED);
            },
            // The board on screen stays; one toast says it may be out of date, however often it
            // fails, until a refresh works or the board goes.
            () =>
              live &&
              notifyError('The board could not refresh. Reload the page to see the latest.', { id: REFRESH_FAILED }),
          ),
      )
      .subscribe();
    return () => {
      live = false;
      dismissNotice(REFRESH_FAILED);
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, cardId]);

  return { data, error, reload, setData };
}
