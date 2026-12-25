// The board and its open card, kept current: every change from any path writes an activity row,
// and the workspace's queries refetch when one arrives over Realtime (RLS applies there too).
import { keepPreviousData, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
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

/** Refetches what the workspace's pages on screen show, after any fetch already under way. */
export const refreshWorkspace = (client: QueryClient, workspaceId: string): Promise<void> =>
  refetchAfter(client, keys.workspace(workspaceId), { activeOnly: true });

export const boardQuery = (userId: string, workspaceId: string) => ({
  queryKey: keys.board(workspaceId),
  queryFn: () => fetchBoard(userId, workspaceId),
  // Realtime keeps it fresh; a reconnect of the browser refetches it all the same.
  staleTime: Infinity,
  refetchOnReconnect: 'always' as const,
  // While the next workspace's board loads, the last one stays on screen.
  placeholderData: keepPreviousData,
});

export const cardQuery = (workspaceId: string, cardId: string | null) => ({
  queryKey: keys.card(workspaceId, cardId ?? ''),
  queryFn: () => fetchCard(cardId ?? ''),
  enabled: cardId !== null,
  staleTime: Infinity,
  refetchOnReconnect: 'always' as const,
  // Until the next card's own data arrives, the card shown before stays.
  placeholderData: keepPreviousData,
});

/**
 * Refetches the workspace's pages when an activity row or a GitHub signal arrives, and once its
 * channel is back after a loss. A burst of rows costs two refetches: one running, one waiting.
 */
export function useWorkspaceRealtime(workspaceId: string): void {
  const client = useQueryClient();
  const refresh = useRef<Coalesced | null>(null);
  useEffect(() => {
    const run = coalesce(() => refreshWorkspace(client, workspaceId));
    refresh.current = run;
    return () => {
      run.stop();
      refresh.current = null;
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
    request,
    request,
  );
}
