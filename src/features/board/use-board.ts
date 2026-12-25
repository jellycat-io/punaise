import type { TFunction } from 'i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  listCards,
  listClaims,
  listColumns,
  listLabels,
  listMembers,
  listMilestones,
  listWorkspaces,
  myRole,
  NotFoundError,
  readCard,
  type BoardCard,
  type CardDetail,
  type Claim,
  type Column,
  type Label,
  type MilestoneWithProgress,
  type Profile,
  type Workspace,
} from '@/db/board.ts';
import { dismissNotice, notifyError } from '@/lib/notify.ts';
import { coalesce } from '@/lib/coalesce.ts';
import { supabase } from '@/lib/supabase.ts';
import { ShownError, useErrorMessage } from '@/lib/errors.ts';

const REFRESH_FAILED = 'board-refresh';

/** The workspace is not in the person's list: deleted, or they are no longer a member. */
export class WorkspaceGoneError extends NotFoundError {}

export type BoardData = {
  workspace: Workspace;
  columns: Column[];
  cards: BoardCard[];
  /** The workspace's members, the longest-standing first: assignees and their avatars. */
  members: Profile[];
  /** The workspace's label palette, by name. */
  labels: Label[];
  /** The workspace's milestones with their progress: the open ones in order, then the closed. */
  milestones: MilestoneWithProgress[];
  /** The live claims, one per claimed card. */
  claims: Claim[];
  open: CardDetail | null;
  /** The card the URL names when it no longer exists, or is no longer this person's to read. */
  missing: string | null;
  /** Who is looking, for what the board offers them: a card's author or an owner may delete it. */
  me: { id: string; owner: boolean };
};

async function fetchBoard(t: TFunction<'board'>, workspaceId: string, cardId: string | null): Promise<BoardData> {
  const { data: session } = await supabase.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) throw new ShownError(t('board.signedOut'));
  const [workspaces, columns, cards, members, labels, milestones, claims, open, role] = await Promise.all([
    listWorkspaces(supabase),
    listColumns(supabase, workspaceId),
    listCards(supabase, workspaceId),
    listMembers(supabase, workspaceId),
    listLabels(supabase, workspaceId),
    listMilestones(supabase, workspaceId),
    listClaims(supabase, workspaceId),
    // A card deleted while its URL is open (by someone else, or before a Back) closes the card,
    // not the board.
    cardId
      ? readCard(supabase, cardId).catch((e: unknown) => (e instanceof NotFoundError ? null : Promise.reject(e)))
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
    milestones,
    claims,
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
  const { t } = useTranslation('board');
  // The words in use when a fetch runs: reload and the Realtime refresh outlive the render.
  const words = useRef(t);
  const sayError = useErrorMessage();
  const say = useRef(sayError);
  useEffect(() => {
    words.current = t;
    say.current = sayError;
  }, [t, sayError]);
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Not an error the board shows: the page leaves for `/` (useLeaveGoneWorkspace).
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
    return fetchBoard(words.current, asked, current.current.cardId).then(
      (next) => {
        // A board of the workspace just left never shows on the next one.
        if (asked !== current.current.workspaceId || !take(applied, mine)) return;
        setData(next);
        setError(null);
      },
      (e: unknown) => {
        if (asked !== current.current.workspaceId || mine <= applied.current) return;
        if (e instanceof WorkspaceGoneError) setGone(true);
        else setError(say.current(e));
      },
    );
  }, []);

  useEffect(() => {
    let live = true;
    const first = ++latest.current;
    fetchBoard(words.current, workspaceId, cardId).then(
      (next) => {
        if (!live || !take(applied, first)) return;
        setData(next);
        setError(null);
      },
      (e: unknown) =>
        live && first > applied.current && (e instanceof WorkspaceGoneError ? setGone(true) : setError(say.current(e))),
    );
    const refresh = coalesce(() => {
      const mine = ++latest.current;
      return fetchBoard(words.current, workspaceId, cardId).then(
        (next) => {
          if (!live || !take(applied, mine)) return;
          setData(next);
          dismissNotice(REFRESH_FAILED);
        },
        // The board on screen stays; one toast says it may be out of date, however often it
        // fails, until a refresh works or the board goes.
        // A failure older than the board on screen says nothing about it.
        (e: unknown) =>
          live &&
          mine > applied.current &&
          (e instanceof WorkspaceGoneError
            ? setGone(true)
            : notifyError(words.current('board.refreshFailed'), {
                id: REFRESH_FAILED,
              })),
      );
    });
    const channel = supabase
      .channel(`activity:${workspaceId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'activity', filter: `workspace_id=eq.${workspaceId}` },
        refresh.request,
      )
      // The GitHub App changed a linked pull request's status; it writes no activity row for that.
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'github_card_signals', filter: `workspace_id=eq.${workspaceId}` },
        refresh.request,
      )
      .subscribe();
    return () => {
      live = false;
      refresh.stop();
      dismissNotice(REFRESH_FAILED);
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, cardId]);

  // A renewal writes no activity row, so when the first shown claim runs out the board refetches
  // rather than hiding it: it may have been renewed. Each fetch sets the timer again, at least 5 s
  // away, so a browser clock ahead of the server's refetches until the claim is gone.
  const claims = data?.claims;
  useEffect(() => {
    if (!claims?.length) return;
    const soonest = Math.min(...claims.map((k) => Date.parse(k.expires_at)));
    const wait = Math.min(Math.max(soonest - Date.now() + 1000, 5000), 2 ** 31 - 1);
    const timer = setTimeout(() => void reload(), wait);
    return () => clearTimeout(timer);
  }, [claims, reload]);

  return { data, error, gone, reload, setData };
}
