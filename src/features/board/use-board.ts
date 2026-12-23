import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listCards,
  listColumns,
  listLabels,
  listMembers,
  listWorkspaces,
  myRole,
  NotFoundError,
  readCard,
  type BoardCard,
  type CardDetail,
  type Column,
  type Label,
  type Profile,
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
  /** The workspace's members, the longest-standing first: assignees and their avatars. */
  members: Profile[];
  /** The workspace's label palette, by name. */
  labels: Label[];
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
  const [workspaces, columns, cards, members, labels, open, role] = await Promise.all([
    listWorkspaces(supabase),
    listColumns(supabase, workspaceId),
    listCards(supabase, workspaceId),
    listMembers(supabase, workspaceId),
    listLabels(supabase, workspaceId),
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
    members,
    labels,
    open,
    missing: cardId && !open ? cardId : null,
    me: { id: userId, owner: role === 'owner' },
  };
}

/** Marks fetch `mine` as applied unless a newer one already was; true when it may be applied. */
function take(applied: { current: number }, mine: number): boolean {
  if (mine <= applied.current) return false;
  applied.current = mine;
  return true;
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
  // Each fetch takes the next number, and its answer is applied unless a newer one already was: an
  // older answer never overwrites a newer board, and an awaited reload always ends with a board at
  // least as new as its own fetch, so a focus move after it finds what it looks for.
  const latest = useRef(0);
  const applied = useRef(0);

  const reload = useCallback(() => {
    const mine = ++latest.current;
    const asked = current.current.workspaceId;
    return fetchBoard(asked, current.current.cardId).then(
      (next) => {
        // A board of the workspace just left never shows on the next one.
        if (asked !== current.current.workspaceId || !take(applied, mine)) return;
        setData(next);
        setError(null);
      },
      (e: Error) => {
        if (asked !== current.current.workspaceId || mine <= applied.current) return;
        if (e instanceof WorkspaceGoneError) setGone(true);
        else setError(e.message);
      },
    );
  }, []);

  useEffect(() => {
    let live = true;
    const first = ++latest.current;
    fetchBoard(workspaceId, cardId).then(
      (next) => {
        if (!live || !take(applied, first)) return;
        setData(next);
        setError(null);
      },
      (e: Error) =>
        live && first > applied.current && (e instanceof WorkspaceGoneError ? setGone(true) : setError(e.message)),
    );
    // One write can log a hundred rows at once: at most one fetch runs and one waits, so a burst
    // costs two fetches, and the waiting one sees everything the burst wrote.
    let running = false;
    let waiting = false;
    const refresh = () => {
      if (running) {
        waiting = true;
        return;
      }
      running = true;
      const mine = ++latest.current;
      void fetchBoard(workspaceId, cardId)
        .then(
          (next) => {
            if (!live || !take(applied, mine)) return;
            setData(next);
            dismissNotice(REFRESH_FAILED);
          },
          // The board on screen stays; one toast says it may be out of date, however often it
          // fails, until a refresh works or the board goes.
          // A failure older than the board on screen says nothing about it.
          (e: Error) =>
            live &&
            mine > applied.current &&
            (e instanceof WorkspaceGoneError
              ? setGone(true)
              : notifyError('The board could not refresh. Reload the page to see the latest.', {
                  id: REFRESH_FAILED,
                })),
        )
        .finally(() => {
          running = false;
          if (waiting && live) {
            waiting = false;
            refresh();
          }
        });
    };
    const channel = supabase
      .channel(`activity:${workspaceId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'activity', filter: `workspace_id=eq.${workspaceId}` },
        refresh,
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
