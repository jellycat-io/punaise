// The board on screen and its open card, from the query cache (src/query/board.ts): what the
// board component draws, its errors, and the board's own writes to the cache while a move lands.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardDetail } from '@/db/board.ts';
import { useMe } from '@/app/me.ts';
import { claimWait } from '@/domain/claim-expiry.ts';
import { dismissNotice, notifyError } from '@/lib/notify.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import {
  boardQuery,
  cardQuery,
  refreshBoard,
  useWorkspaceRealtime,
  WorkspaceGoneError,
  type Board,
} from '@/query/board.ts';
import { keys } from '@/query/keys.ts';

const REFRESH_FAILED = 'board-refresh';

export type BoardData = Board & {
  open: CardDetail | null;
  /** The card the URL names when it no longer exists, or is no longer this person's to read. */
  missing: string | null;
};

export function useBoard(workspaceId: string, cardId: string | null) {
  const { t } = useTranslation('board');
  const sayError = useErrorMessage();
  const me = useMe();
  const client = useQueryClient();
  const board = useQuery(boardQuery(me, workspaceId));
  const card = useQuery(cardQuery(workspaceId, cardId));
  useWorkspaceRealtime(workspaceId);

  // Not an error the board shows: the page leaves for `/` (useLeaveGoneWorkspace). A gone
  // workspace's card is gone too, but the page leaves for `/`, not for the board.
  const gone = board.error instanceof WorkspaceGoneError;
  const data: BoardData | null = board.data
    ? {
        ...board.data,
        open: (cardId && card.data) || null,
        missing: cardId && !gone && !card.isPlaceholderData && card.data === null ? cardId : null,
      }
    : null;
  // With nothing yet to show, a failure takes the board's place.
  const failed = (!board.data && board.error) || (cardId && card.data === undefined && card.error) || null;
  const error = failed && !gone ? sayError(failed) : null;

  // The board on screen stays when a refresh fails; one toast says it may be out of date, however
  // often it fails, until a refresh works or the board goes.
  const stale = !!board.data && (board.isRefetchError || (!!cardId && card.isRefetchError)) && !gone;
  useEffect(() => {
    if (stale) notifyError(t('board.refreshFailed'), { id: REFRESH_FAILED });
    else dismissNotice(REFRESH_FAILED);
  }, [stale, t]);
  useEffect(() => () => dismissNotice(REFRESH_FAILED), []);

  /** Refetches the board and the open card, after any pending move; settles once both have answered. */
  const reload = useCallback(() => refreshBoard(client, workspaceId), [client, workspaceId]);

  // A timer, not a query interval: it fires in a hidden tab too, and refreshes the open card's
  // claim with the board's.
  const claims = board.data?.claims;
  useEffect(() => {
    const wait = claimWait(claims);
    if (wait === false) return;
    const timer = setTimeout(() => void reload(), wait);
    return () => clearTimeout(timer);
  }, [claims, reload]);

  /**
   * The board as the cache holds it now, every move drawn so far included: a handler reads it
   * rather than the last render, which a quick second key press may come before.
   */
  const read = useCallback(() => client.getQueryData<Board>(keys.board(workspaceId)) ?? null, [client, workspaceId]);

  return { data, error, gone, reload, read };
}
