// The board and its open card, kept current: every change from any path writes an activity row,
// and the workspace's queries refetch when one arrives over Realtime (RLS applies there too).
import { keepPreviousData, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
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
import type { Write } from '@/domain/agent-writes.ts';
import { coalesce, type Coalesced } from '@/lib/coalesce.ts';
import { supabase } from '@/lib/supabase.ts';
import { keys } from './keys.ts';
import { useRealtime } from './realtime.ts';
import { refetchAfter } from './refresh.ts';

/** The workspace is not in the person's list: deleted, or they are no longer a member. */
export class WorkspaceGoneError extends NotFoundError {}

/** The board as one snapshot, so it never shows cards of a column that hasn't loaded. */
export type Board = {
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
  /** Who is looking, for what the board offers them: a card's author or an owner may delete it. */
  me: { id: string; owner: boolean };
};

async function fetchBoard(userId: string, workspaceId: string): Promise<Board> {
  const [workspaces, columns, cards, members, labels, milestones, claims, role] = await Promise.all([
    listWorkspaces(supabase),
    listColumns(supabase, workspaceId),
    listCards(supabase, workspaceId),
    listMembers(supabase, workspaceId),
    listLabels(supabase, workspaceId),
    listMilestones(supabase, workspaceId),
    listClaims(supabase, workspaceId),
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
    me: { id: userId, owner: role === 'owner' },
  };
}

/** The card, or null once it is gone (deleted, or no longer the person's to read). */
const fetchCard = (cardId: string): Promise<CardDetail | null> =>
  readCard(supabase, cardId).catch((e: unknown) => (e instanceof NotFoundError ? null : Promise.reject(e)));

export const moveKey = (workspaceId: string) => ['move', workspaceId] as const;

/** A refresh asked for while moves were pending, settled once the last move's refresh has. */
const owed = new WeakMap<QueryClient, Map<string, PromiseWithResolvers<void>>>();

/**
 * Refetches the workspace's pages on screen, after any fetch already under way; while a move of
 * this board is pending, once the last one has settled instead: a refetch landing between two
 * queued moves would draw a tile back where it was, then forward again. The check runs again
 * after the wait, since a move may start while an earlier fetch is answering.
 */
export function refreshBoard(client: QueryClient, workspaceId: string): Promise<void> {
  if (movesPending(client, workspaceId)) return owe(client, workspaceId);
  let deferred: Promise<void> | undefined;
  return refetchAfter(client, keys.workspace(workspaceId), {
    activeOnly: true,
    still: () => {
      if (!movesPending(client, workspaceId)) return true;
      deferred = owe(client, workspaceId);
      return false;
    },
  }).then(() => deferred);
}

/** A refresh owed to a pending move: it settles with the refresh that follows the last move. */
function owe(client: QueryClient, workspaceId: string): Promise<void> {
  let byWorkspace = owed.get(client);
  if (!byWorkspace) owed.set(client, (byWorkspace = new Map()));
  let waiting = byWorkspace.get(workspaceId);
  if (!waiting) {
    waiting = Promise.withResolvers<void>();
    byWorkspace.set(workspaceId, waiting);
  }
  return waiting.promise;
}

const takeOwed = (client: QueryClient, workspaceId: string) => {
  const waiting = owed.get(client)?.get(workspaceId);
  owed.get(client)?.delete(workspaceId);
  return waiting;
};

const movesPending = (client: QueryClient, workspaceId: string) =>
  client.isMutating({ mutationKey: moveKey(workspaceId) }) > 0;

/**
 * A move has settled: once the mutation has left the scope (a task later, past the callbacks it
 * still counts as pending during), one refresh confirms the moves and answers those owed. A move
 * pending by then confirms in its turn, so nothing here refetches between two moves: no refresh
 * starts while one is pending, and those owed wait for it.
 */
export function settled(client: QueryClient, workspaceId: string): void {
  setTimeout(() => {
    if (movesPending(client, workspaceId)) return;
    const waiting = takeOwed(client, workspaceId);
    const answer = () => {
      if (movesPending(client, workspaceId)) {
        if (waiting) void refreshBoard(client, workspaceId).then(waiting.resolve, waiting.resolve);
        return;
      }
      waiting?.resolve();
    };
    void refetchAfter(client, keys.workspace(workspaceId), {
      activeOnly: true,
      still: () => !movesPending(client, workspaceId),
    }).then(answer, answer);
  }, 0);
}

type WorkspaceWrite = { workspaceId: string; write: () => Promise<unknown> };

/**
 * A write of the workspace's structure (columns, cards pinned, archived or deleted, milestones,
 * labels): `write` settles once the pages on screen show it, or rejects with the refusal at once,
 * since a refusal changed nothing. It refreshes `workspace`, the hook's unless the write names
 * another: an Undo clicked after the board moved on refreshes the workspace it undoes in.
 * `pending` holds while the last write asked for here has not settled.
 */
export function useWorkspaceWrite(workspaceId: string): {
  write: <T>(write: () => Promise<T>, workspace?: string) => Promise<T>;
  pending: boolean;
} {
  const client = useQueryClient();
  const { mutateAsync, isPending } = useMutation({
    mutationFn: ({ write }: WorkspaceWrite) => write(),
    onSettled: (_done, error, { workspaceId: written }) => {
      const refreshed = refreshBoard(client, written);
      return error ? undefined : refreshed;
    },
  });
  return {
    write: <T>(write: () => Promise<T>, workspace = workspaceId) =>
      mutateAsync({ workspaceId: workspace, write }) as Promise<T>,
    pending: isPending,
  };
}

/**
 * Realtime keeps the workspace's pages fresh while it listens to them, and marks them stale when it
 * stops. While a move is pending nothing reads them, a page coming back included: the read would
 * draw the tile back, and the last move's refresh reads them anyway.
 */
const freshness = (client: QueryClient, workspaceId: string) => () =>
  movesPending(client, workspaceId) ? ('static' as const) : Infinity;

export const boardQuery = (client: QueryClient, userId: string, workspaceId: string) => ({
  queryKey: keys.board(workspaceId),
  queryFn: () => fetchBoard(userId, workspaceId),
  staleTime: freshness(client, workspaceId),
  // A reconnect of the browser refetches it, whatever Realtime says.
  refetchOnReconnect: 'always' as const,
  // While the next workspace's board loads, the last one stays on screen.
  placeholderData: keepPreviousData,
});

export const cardQuery = (client: QueryClient, workspaceId: string, cardId: string | null) => ({
  queryKey: keys.card(workspaceId, cardId ?? ''),
  queryFn: () => fetchCard(cardId ?? ''),
  enabled: cardId !== null,
  staleTime: freshness(client, workspaceId),
  refetchOnReconnect: 'always' as const,
  // Until the next card's own data arrives, the card shown before stays.
  placeholderData: keepPreviousData,
});

/**
 * Refetches the workspace's pages when an activity row or a GitHub signal arrives, and each time
 * rows start to arrive: on opening and after a loss. A burst of rows costs two refetches: one
 * running, one waiting. Once it stops listening, the pages it leaves in the cache are stale: they
 * show at once on the way back, and are read again; one whose read was still answering when it was
 * left is read again when rows start to arrive. `onWrites` gets the activity rows once the
 * refetch they asked for has answered; rows it was not there for never reach it.
 */
export function useWorkspaceRealtime(workspaceId: string, onWrites: (writes: Write[]) => void): void {
  const client = useQueryClient();
  const refresh = useRef<Coalesced | null>(null);
  const waiting = useRef<Write[]>([]);
  const wrote = useEffectEvent(onWrites);
  useEffect(() => {
    waiting.current = [];
    const run = coalesce(async () => {
      const writes = waiting.current.splice(0);
      await refreshBoard(client, workspaceId);
      // A move started meanwhile cancelled that refetch: the one after the move answers instead.
      while (movesPending(client, workspaceId)) await refreshBoard(client, workspaceId);
      if (writes.length && refresh.current === run) wrote(writes);
    });
    refresh.current = run;
    return () => {
      run.stop();
      refresh.current = null;
      void client.invalidateQueries({ queryKey: keys.workspace(workspaceId), refetchType: 'none' });
    };
  }, [client, workspaceId]);
  const request = () => refresh.current?.request();
  const scoped = `workspace_id=eq.${workspaceId}`;
  useRealtime(
    `activity:${workspaceId}`,
    [
      { table: 'activity', filter: scoped },
      // The GitHub App changed a linked pull request's status; it writes no activity row for that.
      { table: 'github_card_signals', filter: scoped },
    ],
    (table, row) => {
      if (table === 'activity') waiting.current.push(row as Write);
      request();
    },
    request,
  );
}
