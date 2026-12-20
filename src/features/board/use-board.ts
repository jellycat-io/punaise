import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listCards,
  listColumns,
  listWorkspaces,
  myRole,
  NotFoundError,
  readCard,
  type BoardCard,
  type CardDetail,
  type Column,
  type Workspace,
} from '@/db/board.ts';
import { dismissNotice, notifyError } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';

const REFRESH_FAILED = 'board-refresh';

/** The workspace is not in the person's list: deleted, or they are no longer a member. */
export class WorkspaceGoneError extends Error {}

export type BoardData = {
  workspace: Workspace;
  columns: Column[];
  cards: BoardCard[];
  open: CardDetail | null;
  /** The card the URL names when it no longer exists, or is no longer this person's to read. */
  missing: string | null;
  /** Who is looking, for what the board offers them: a card's author or an owner may delete it. */
  me: { id: string; owner: boolean };
};

async function fetchBoard(workspaceId: string, cardId: string | null): Promise<BoardData> {
  const { data: session } = await supabase.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) throw new Error('You are signed out. Sign in to see this board.');
  const [workspaces, columns, cards, open, role] = await Promise.all([
    listWorkspaces(supabase),
    listColumns(supabase, workspaceId),
    listCards(supabase, workspaceId),
    // A card deleted while its URL is open (by someone else, or before a Back) closes the card,
    // not the board.
    cardId
      ? readCard(supabase, cardId).catch((e: Error) => (e instanceof NotFoundError ? null : Promise.reject(e)))
      : null,
    myRole(supabase, workspaceId, userId),
  ]);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  if (!workspace) throw new WorkspaceGoneError('This workspace does not exist, or you are not a member.');
  return {
    workspace,
    columns,
    cards,
    open,
    missing: cardId && !open ? cardId : null,
    me: { id: userId, owner: role === 'owner' },
  };
}

/**
 * The board and its open card, kept current: every change from any path writes an activity
 * row, and the board reloads when one arrives over Realtime (RLS applies to Realtime too).
 */
export function useBoard(workspaceId: string, cardId: string | null) {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Not an error the board shows: the page leaves for the home page (useLeaveGoneWorkspace).
  const [gone, setGone] = useState(false);

  // What reload fetches is what the page shows when it runs, not when it was handed out: an Undo
  // toast calls it long after the card it came from has closed.
  const current = useRef({ workspaceId, cardId });
  useEffect(() => {
    current.current = { workspaceId, cardId };
  }, [workspaceId, cardId]);

  const reload = useCallback(
    () =>
      fetchBoard(current.current.workspaceId, current.current.cardId).then(
        (next) => {
          setData(next);
          setError(null);
        },
        (e: Error) => (e instanceof WorkspaceGoneError ? setGone(true) : setError(e.message)),
      ),
    [],
  );

  useEffect(() => {
    let live = true;
    fetchBoard(workspaceId, cardId).then(
      (next) => {
        if (!live) return;
        setData(next);
        setError(null);
      },
      (e: Error) => live && (e instanceof WorkspaceGoneError ? setGone(true) : setError(e.message)),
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
            (e: Error) =>
              live &&
              (e instanceof WorkspaceGoneError
                ? setGone(true)
                : notifyError('The board could not refresh. Reload the page to see the latest.', {
                    id: REFRESH_FAILED,
                  })),
          ),
      )
      .subscribe();
    return () => {
      live = false;
      dismissNotice(REFRESH_FAILED);
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, cardId]);

  return { data, error, gone, reload, setData };
}
