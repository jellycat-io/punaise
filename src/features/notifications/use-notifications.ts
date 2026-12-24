// The person's notifications and unread count, kept current: an activity row that names them as
// a card's author or assignee arrives over Realtime (RLS applies there too) and reloads through
// the same coalescing as the board, so a burst costs two fetches and one announcement.
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { coalesce, type Coalesced } from '@/lib/coalesce.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export type NotificationsState = {
  items: Notification[];
  unread: number;
  /** Whether an older page may follow the last one loaded. */
  more: boolean;
};

/** The first page replaces the newest items; older pages already loaded stay below it. */
function merge(first: Notification[], previous: Notification[]): Notification[] {
  const oldest = first.at(-1)?.id;
  if (oldest === undefined) return first;
  return [...first, ...previous.filter((n) => n.id < oldest)];
}

export function useNotifications(userId: string) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const [state, setState] = useState<NotificationsState | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Another person signed in on this tab: their list starts empty, not with the last one's.
  const [shownFor, setShownFor] = useState(userId);
  if (shownFor !== userId) {
    setShownFor(userId);
    setState(null);
    setError(null);
  }
  /** The newest id seen so far; null until the first load, which announces nothing. */
  const newest = useRef<number | null>(null);
  const refresh = useRef<Coalesced | null>(null);

  /** Whether a "Show older" fetch is under way: a second click while it runs would add its page twice. */
  const loadingOlder = useRef(false);
  /** Whose list is on screen, so a page fetched for the last person is dropped. */
  const shownUser = useRef(userId);

  useEffect(() => {
    // Another person's list never shows, nor an answer that arrives after they left.
    let live = true;
    newest.current = null;
    const load = async () => {
      try {
        const [first, unread] = await Promise.all([listNotifications(supabase), unreadNotificationCount(supabase)]);
        if (!live) return;
        const seen = newest.current;
        if (seen !== null) {
          const fresh = first.filter((n) => n.unread && n.id > seen).length;
          if (fresh > 0) announceSuccess(t('notifications.fresh', { count: fresh }));
        }
        newest.current = Math.max(seen ?? 0, first[0]?.id ?? 0);
        setState((previous) => ({
          items: merge(first, previous?.items ?? []),
          unread,
          more: previous && previous.items.length > first.length ? previous.more : first.length === NOTIFICATIONS_PAGE,
        }));
        setError(null);
      } catch (e) {
        if (live) setError(sayError(e));
      }
    };
    shownUser.current = userId;
    const reload = coalesce(load);
    refresh.current = reload;
    reload.request();
    // Only rows that may concern this person: naming them as the card's author or assignee, and
    // not their own web work. The database decides the rest.
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity' }, (payload) => {
        const row = payload.new as {
          card_creator?: string | null;
          card_assignee?: string | null;
          actor_id?: string | null;
          client_id?: string | null;
          kind?: string;
          data?: { completes?: boolean } | null;
        };
        const own = row.actor_id === userId && !row.client_id;
        const quietChecklist =
          (row.kind === 'checklist.item_checked' || row.kind === 'checklist.item_removed') && !row.data?.completes;
        if (!own && !quietChecklist && (row.card_creator === userId || row.card_assignee === userId)) reload.request();
      })
      .subscribe();
    // Another tab may have read some: the count is checked again when this one comes back.
    const onVisible = () => document.visibilityState === 'visible' && reload.request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      reload.stop();
      refresh.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [userId, t, sayError]);

  const reload = useCallback(() => refresh.current?.request(), []);

  const loadOlder = useCallback(async () => {
    const oldest = state?.items.at(-1)?.id;
    if (oldest === undefined || loadingOlder.current) return;
    loadingOlder.current = true;
    try {
      const older = await listNotifications(supabase, oldest);
      if (shownUser.current !== userId) return;
      setState((previous) => {
        if (!previous) return previous;
        const last = previous.items.at(-1)?.id ?? Infinity;
        return {
          ...previous,
          items: [...previous.items, ...older.filter((n) => n.id < last)],
          more: older.length === NOTIFICATIONS_PAGE,
        };
      });
    } finally {
      loadingOlder.current = false;
    }
  }, [state, userId]);

  /** Reads what opening this item shows: every item of its card, or the item alone for a deleted card. */
  const markOpened = useCallback(
    async (item: Notification) => {
      const same = (n: Notification) => (item.card_id ? n.card_id === item.card_id : n.id === item.id);
      setState((previous) =>
        previous
          ? {
              ...previous,
              items: previous.items.map((n) => (same(n) ? { ...n, unread: false } : n)),
              unread: Math.max(0, previous.unread - previous.items.filter((n) => same(n) && n.unread).length),
            }
          : previous,
      );
      await (item.card_id ? readCardNotifications(supabase, item.card_id) : readNotifications(supabase, [item.id]));
      reload();
    },
    [reload],
  );

  /** Reads everything up to the newest item listed, never past what the person has been shown. */
  const markAllRead = useCallback(async () => {
    const upTo = state?.items[0]?.id;
    if (upTo === undefined) return;
    await readAllNotifications(supabase, upTo);
    setState((previous) =>
      previous ? { ...previous, items: previous.items.map((n) => ({ ...n, unread: false })), unread: 0 } : previous,
    );
    reload();
  }, [state, reload]);

  return { state, error, reload, loadOlder, markOpened, markAllRead };
}
