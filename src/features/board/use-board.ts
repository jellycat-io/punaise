// The board on screen and its open card, from the query cache (src/query/board.ts): what the
// board component draws, its errors, and the board's own writes to the cache while a move lands.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardDetail } from '@/db/board.ts';
import { useMe } from '@/app/me.ts';
import { fresher } from '@/domain/agent-work.ts';
import { claimWait } from '@/domain/claim-expiry.ts';
import { dismissNotice, notifyError } from '@/lib/notify.ts';
import {
  boardQuery,
  cardQuery,
  refreshBoard,
  useWorkspaceRealtime,
  WorkspaceGoneError,
  type Board,
} from '@/query/board.ts';
import { keys } from '@/query/keys.ts';
import { useHeldFailure } from '@/query/held-failure.ts';
import { useAgentTints } from './use-agent-tints.ts';

const REFRESH_FAILED = 'board-refresh';

export type BoardData = Board & {
  open: CardDetail | null;
  /** The card the URL names when it no longer exists, or is no longer this person's to read. */
  missing: string | null;
};

export function useBoard(workspaceId: string, cardId: string | null) {
  const { t } = useTranslation('board');
  const me = useMe();
  const client = useQueryClient();
  const board = useQuery(boardQuery(client, me, workspaceId));
  const card = useQuery(cardQuery(client, workspaceId, cardId));
  const { tinted, tint } = useAgentTints();
  useWorkspaceRealtime(workspaceId, (writes) =>
    tint(writes, client.getQueryData<Board>(keys.board(workspaceId))?.claims ?? []),
  );

  // A workspace that is not there, or not the person's: on the first load the page says so (it
  // reads the same as an address that leads nowhere); once its board was shown, the page leaves
  // for `/` and says why (useLeaveGoneWorkspace). Its card is gone too, but the page leaves.
  const missingWorkspace = board.error instanceof WorkspaceGoneError;
  // A read with nothing loaded clears its error as it runs again: the page holds what it said.
  const notFound =
    useHeldFailure(missingWorkspace && !board.data ? board.error : null, board.isFetching, workspaceId) !== null;
  const gone = missingWorkspace && !!board.data;
  const data: BoardData | null = board.data
    ? {
        ...board.data,
        open: (cardId && card.data) || null,
        missing: cardId && !missingWorkspace && !card.isPlaceholderData && card.data === null ? cardId : null,
      }
    : null;
  // With nothing yet to show, a failure takes the board's place.
  const failed = (!board.data && board.error) || (cardId && card.data === undefined && card.error) || null;
  const failure = useHeldFailure(
    failed && !missingWorkspace && !notFound ? failed : null,
    board.isFetching || card.isFetching,
    `${workspaceId}/${cardId ?? ''}`,
  );
  /** Reads the board and the open card again, after a failed load. */
  const retry = useCallback(() => refreshBoard(client, workspaceId), [client, workspaceId]);

  // The board on screen stays when a refresh fails; one toast says it may be out of date, however
  // often it fails, until a refresh works or the board goes.
  const stale = !!board.data && (board.isRefetchError || (!!cardId && card.isRefetchError)) && !missingWorkspace;
  useEffect(() => {
    if (stale) notifyError(t('board.refreshFailed'), { id: REFRESH_FAILED });
    else dismissNotice(REFRESH_FAILED);
  }, [stale, t]);
  useEffect(() => () => dismissNotice(REFRESH_FAILED), []);

  // A renewal sends no event, so the open card may have read a claim later than the board did: the
  // board takes that read, and keeps it once the card closes.
  const opened = card.data?.claim;
  useEffect(() => {
    const held = client.getQueryData<Board>(keys.board(workspaceId));
    if (!opened || !held?.claims.some((k) => k.id === opened.id && fresher(k, opened) === opened)) return;
    client.setQueryData<Board>(keys.board(workspaceId), {
      ...held,
      claims: held.claims.map((k) => (k.id === opened.id ? opened : k)),
    });
  }, [opened, client, workspaceId]);

  // A timer, not a query interval: it fires in a hidden tab too, and refreshes the open card's
  // claim with the board's, after any pending move.
  const claims = board.data?.claims;
  // Claims that came back unchanged are the same object, so each load sets the timer again.
  const loadedAt = board.dataUpdatedAt;
  useEffect(() => {
    const wait = loadedAt ? claimWait(claims) : false;
    if (wait === false) return;
    const timer = setTimeout(() => void refreshBoard(client, workspaceId), wait);
    return () => clearTimeout(timer);
  }, [claims, loadedAt, client, workspaceId]);

  /**
   * The board as the cache holds it now, every move drawn so far included: a handler reads it
   * rather than the last render, which a quick second key press may come before.
   */
  const read = useCallback(() => client.getQueryData<Board>(keys.board(workspaceId)) ?? null, [client, workspaceId]);

  /**
   * Whether the board's own read is under way. A card read can answer before it for a workspace
   * that just went: the card's sheet closes at once, but what is said waits for the board, so the
   * workspace is named and not the card.
   */
  const settling = board.isFetching;
  return { data, failure, notFound, gone, settling, tinted, read, retry };
}
