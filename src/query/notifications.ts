// The person's notifications and unread count, kept current: an activity row that names them as
// a card's author or assignee arrives over Realtime (RLS applies there too) and refetches through
// the same coalescing as the board, so a burst costs two refetches and one announcement. A refetch
// reads every page loaded, newest first. The same channel tells of a workspace created, renamed or
// moved to another repository, so the pages that show its name follow.
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  listNotifications,
  NOTIFICATIONS_PAGE,
  readAllNotifications,
  readCardNotifications,
  readNotifications,
  unreadNotificationCount,
  type Notification,
} from '@/db/notifications.ts';
import { WORKSPACE_HISTORY } from '@/db/board.ts';
import { coalesce, type Coalesced } from '@/lib/coalesce.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { keys } from './keys.ts';
import { useRealtime } from './realtime.ts';
import { refetchAfter, settled } from './refresh.ts';

/** What a notification's activity row carries for the filter, as Realtime delivers it. */
type ActivityRow = {
  card_creator?: string | null;
  card_assignee?: string | null;
  actor_id?: string | null;
  client_id?: string | null;
  workspace_id?: string;
  kind?: string;
  data?: { completes?: boolean } | null;
};

/** A page of the list, newest first; the first page carries the unread count. */
type Page = { items: Notification[]; unread: number | null };
type Pages = InfiniteData<Page, number | null>;

export type NotificationsState = {
  items: Notification[];
  unread: number;
  /** Whether an older page may follow the last one loaded. */
  more: boolean;
};

const notificationsQuery = (userId: string) => ({
  queryKey: keys.notifications(userId),
  queryFn: async ({ pageParam }: { pageParam: number | null }): Promise<Page> => {
    if (pageParam !== null) return { items: await listNotifications(supabase, pageParam), unread: null };
    const [items, unread] = await Promise.all([listNotifications(supabase), unreadNotificationCount(supabase)]);
    return { items, unread };
  },
  initialPageParam: null as number | null,
  getNextPageParam: (last: Page) => (last.items.length === NOTIFICATIONS_PAGE ? (last.items.at(-1)?.id ?? null) : null),
  // Realtime keeps it fresh; coming back to the tab or the network checks again, since another
  // tab may have read some.
  staleTime: Infinity,
  refetchOnWindowFocus: 'always' as const,
  refetchOnReconnect: 'always' as const,
});

/**
 * Every loaded item that `read` covers marked read, and the count lowered by those that were
 * unread; when `read` covers everything older too, pages not loaded included, the count is what
 * is left unread.
 */
function markRead(
  pages: Pages | undefined,
  read: (n: Notification) => boolean,
  everything: boolean,
): Pages | undefined {
  if (!pages) return pages;
  const count = (keep: (n: Notification) => boolean) =>
    pages.pages.reduce((sum, p) => sum + p.items.filter((n) => n.unread && keep(n)).length, 0);
  const lowered = count(read);
  // Everything covered: only a newer item a refetch brought since stays unread.
  const left = count((n) => !read(n));
  return {
    ...pages,
    pages: pages.pages.map((p, i) => ({
      items: p.items.map((n) => (read(n) ? { ...n, unread: false } : n)),
      unread: i === 0 && p.unread !== null ? (everything ? left : Math.max(0, p.unread - lowered)) : p.unread,
    })),
  };
}

export function useNotifications(userId: string) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const client = useQueryClient();
  const query = useInfiniteQuery(notificationsQuery(userId));

  const state = useMemo<NotificationsState | null>(() => {
    const first = query.data?.pages[0];
    if (!query.data || !first) return null;
    return { items: query.data.pages.flatMap((p) => p.items), unread: first.unread ?? 0, more: query.hasNextPage };
  }, [query.data, query.hasNextPage]);

  // New unread items since the last list are said once; the first list of a person says nothing.
  const newest = useRef<{ userId: string; id: number } | null>(null);
  const first = query.data?.pages[0]?.items;
  useEffect(() => {
    if (!first) return;
    const seen = newest.current?.userId === userId ? newest.current.id : null;
    if (seen !== null) {
      const fresh = first.filter((n) => n.unread && n.id > seen).length;
      if (fresh > 0) announceSuccess(t('notifications.fresh', { count: fresh }));
    }
    newest.current = { userId, id: Math.max(seen ?? 0, first[0]?.id ?? 0) };
  }, [first, userId, t]);

  const refresh = useRef<Coalesced | null>(null);
  useEffect(() => {
    const run = coalesce(() => refetchAfter(client, keys.notifications(userId)));
    refresh.current = run;
    return () => {
      run.stop();
      refresh.current = null;
    };
  }, [client, userId]);
  const reload = useCallback(() => refresh.current?.request(), []);

  const refreshWorkspaces = useRef<Coalesced | null>(null);
  useEffect(() => {
    const run = coalesce(() =>
      Promise.all([
        refetchAfter(client, keys.workspaces(userId)),
        refetchAfter(client, keys.connections(userId), { activeOnly: true }),
      ]),
    );
    refreshWorkspaces.current = run;
    return () => {
      run.stop();
      refreshWorkspaces.current = null;
    };
  }, [client, userId]);

  // Only rows that may concern this person: naming them as the card's author or assignee, and
  // not their own web work. The database decides the rest.
  useRealtime(
    `notifications:${userId}`,
    [{ table: 'activity' }],
    (_table, row: ActivityRow) => {
      if (WORKSPACE_HISTORY.some((kind) => kind === row.kind)) {
        refreshWorkspaces.current?.request();
        if (row.workspace_id) void client.invalidateQueries({ queryKey: keys.settings(row.workspace_id) });
        return;
      }
      const own = row.actor_id === userId && !row.client_id;
      const quietChecklist =
        (row.kind === 'checklist.item_checked' || row.kind === 'checklist.item_removed') && !row.data?.completes;
      if (!own && !quietChecklist && (row.card_creator === userId || row.card_assignee === userId)) reload();
    },
    () => {
      reload();
      refreshWorkspaces.current?.request();
      void client.invalidateQueries({
        predicate: ({ queryKey: [kind, , part] }) => kind === 'workspace' && part === 'settings',
      });
    },
  );

  // One older page per ask: a second click while it loads joins it. A fetch already running is
  // waited for first, since asking for a page would cancel it and lose the refetch it stood for.
  const { fetchNextPage } = query;
  const older = useRef<Promise<void> | null>(null);
  const loadOlder = useCallback(() => {
    older.current ??= (async () => {
      await settled(client, keys.notifications(userId));
      await fetchNextPage({ throwOnError: true });
    })().finally(() => {
      older.current = null;
    });
    return older.current;
  }, [client, userId, fetchNextPage]);

  /**
   * Writes `read` and shows it read as soon as no fetch of the list is running (one that is would
   * draw over it), then reads the list again, whatever the write said.
   */
  const mark = useCallback(
    async (read: (n: Notification) => boolean, write: () => Promise<void>, everything = false) => {
      const writing = write();
      // Handled below; a rejection must not go unheard while the wait runs.
      writing.catch(() => undefined);
      await settled(client, keys.notifications(userId));
      client.setQueryData<Pages>(keys.notifications(userId), (pages) => markRead(pages, read, everything));
      try {
        await writing;
      } finally {
        reload();
      }
    },
    [client, userId, reload],
  );

  /** Reads what opening this item shows: every item of its card, or the item alone for a deleted card. */
  const markOpened = useCallback(
    (item: Notification) =>
      mark(
        (n) => (item.card_id ? n.card_id === item.card_id : n.id === item.id),
        () => (item.card_id ? readCardNotifications(supabase, item.card_id) : readNotifications(supabase, [item.id])),
      ),
    [mark],
  );

  /** Reads everything up to the newest item listed, never past what the person has been shown. */
  const markAllRead = useCallback(async () => {
    const upTo = state?.items[0]?.id;
    if (upTo === undefined) return;
    await mark(
      (n) => n.id <= upTo,
      () => readAllNotifications(supabase, upTo),
      true,
    );
  }, [state, mark]);

  return {
    state,
    error: query.error ? sayError(query.error) : null,
    reload,
    loadOlder,
    markOpened,
    markAllRead,
  };
}
