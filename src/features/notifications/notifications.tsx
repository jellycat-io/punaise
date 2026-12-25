// The bell in the top bar and its panel: what others, the person's own MCP clients included, did
// to the cards they created or are assigned (docs/decisions.md, "Notifications").
import { Bell } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Bone, BoneLines, Loading } from '@/components/loading';
import { AppLink } from '@/app/link.tsx';
import { currentPath } from '@/app/navigation.ts';
import { boardPath, cardPath } from '@/app/routes.ts';
import { closeOverlay, openOverlay, overlay, overlayReturn } from '@/app/shortcuts.ts';
import { ClientBadge } from '@/components/client-badge.tsx';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import type { Notification } from '@/db/notifications.ts';
import { when } from '@/features/board/activity-words.ts';
import { useToday } from '@/features/board/use-today.ts';
import { notifyError } from '@/lib/notify.ts';
import { cn } from '@/lib/utils.ts';
import { bellName, notificationPhrase, shownCount } from './notification-words.ts';
import { useNotifications } from '@/query/notifications.ts';
import { useErrorMessage } from '@/lib/errors.ts';

function Item({ item, today, onOpen }: { item: Notification; today: string; onOpen: (item: Notification) => void }) {
  const { t } = useTranslation('settings');
  const { t: tw } = useTranslation('words');
  const { before, after } = notificationPhrase(tw, item, today);
  const actor = item.actor_name ?? t('notifications.deletedUser');
  const to = item.card_id ? cardPath(item.workspace_id, item.card_id) : boardPath(item.workspace_id);
  return (
    <li>
      <AppLink
        to={to}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
          onOpen(item);
        }}
        className="flex gap-3 rounded-md px-3 py-2.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <MemberAvatar name={actor} avatarUrl={item.actor_avatar} size="sm" className="mt-0.5" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn('wrap-anywhere', item.unread ? 'font-medium' : 'text-muted-foreground')}>
            {item.unread && <span className="sr-only">{t('notifications.unread')} </span>}
            <span className="text-foreground">{actor}</span> {before}{' '}
            <span className="text-foreground">
              {t('notifications.cardTitle', { title: item.card_title ?? t('notifications.aCard') })}
            </span>
            {after ? ` ${after}` : ''}
          </span>
          {item.client_name && <ClientBadge name={item.client_name} />}
          <span className="text-xs text-muted-foreground">
            {item.workspace_name} · <time dateTime={item.created_at}>{when(tw, item.created_at)}</time>
          </span>
        </span>
        {item.unread && <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-primary" />}
      </AppLink>
    </li>
  );
}

export function Notifications({ userId }: { userId: string }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { t: tw } = useTranslation('words');
  const open = overlay.use() === 'notifications';
  const today = useToday();
  const { state, error, reload, loadOlder, markOpened, markAllRead } = useNotifications(userId);
  // Focus goes back to the bell (or wherever the panel was opened from) unless an item opened a
  // card, whose sheet takes it.
  const returnFocus = useRef(true);
  const list = useRef<HTMLDivElement>(null);
  const unread = state?.unread ?? null;

  // Fresh on every opening, from the bell or the palette: another tab may have read some.
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);

  function setOpen(next: boolean, event?: Event) {
    if (next) {
      returnFocus.current = true;
      openOverlay('notifications');
    } else closeOverlay('notifications', event);
  }

  function opened(item: Notification) {
    // A card that opens takes focus in its sheet; a deleted card's board, or the card already on
    // screen, opens nothing new, so focus goes back where the panel was opened from.
    returnFocus.current = !item.card_id || currentPath() === cardPath(item.workspace_id, item.card_id);
    closeOverlay('notifications');
    markOpened(item).catch((e: unknown) => notifyError(sayError(e)));
  }

  return (
    <Popover open={open} onOpenChange={(next, details) => setOpen(next, details.event)}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative text-muted-foreground"
            aria-label={bellName(tw, unread)}
          >
            <Bell />
            {unread ? (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 min-w-4.5 rounded-full bg-primary px-1 text-center text-[11px] leading-4.5 font-semibold text-primary-foreground"
              >
                {shownCount(unread)}
              </span>
            ) : null}
          </Button>
        }
      />
      <PopoverContent
        align="end"
        className="w-[min(24rem,calc(100vw-1rem))] gap-0 p-0"
        // The newest item first, not "Mark all read", where a stray Enter would read everything.
        initialFocus={() => list.current?.querySelector('a') ?? true}
        finalFocus={() => (returnFocus.current ? overlayReturn() : false)}
      >
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <PopoverTitle className="text-sm font-semibold">{t('notifications.title')}</PopoverTitle>
          {/* Not disabled: focus stays on it once everything is read. */}
          <Button
            variant="ghost"
            size="sm"
            aria-disabled={!unread}
            className="aria-disabled:opacity-50"
            onClick={() => unread && markAllRead().catch((e: unknown) => notifyError(sayError(e)))}
          >
            {t('notifications.markAllRead')}
          </Button>
        </div>
        <div ref={list} className="max-h-[min(28rem,70dvh)] overflow-y-auto p-1">
          {error && !state ? (
            <div role="alert" className="flex flex-col items-start gap-2 p-3 text-sm">
              <p>{t('notifications.failed')}</p>
              <Button variant="outline" size="sm" onClick={reload}>
                {t('notifications.retry')}
              </Button>
            </div>
          ) : !state ? (
            <Loading label={t('notifications.loading')}>
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="flex gap-3 px-3 py-2.5">
                  <Bone className="mt-0.5 size-6 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <BoneLines count={2} />
                    <Bone className="h-3 w-16" />
                  </div>
                </div>
              ))}
            </Loading>
          ) : state.items.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">{t('notifications.empty')}</p>
          ) : (
            <ul aria-label={t('notifications.list')} className="flex flex-col">
              {state.items.map((item) => (
                <Item key={item.id} item={item} today={today} onOpen={opened} />
              ))}
            </ul>
          )}
          {state?.more && (
            <div className="p-2">
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => loadOlder().catch((e: unknown) => notifyError(sayError(e)))}
              >
                {t('notifications.older')}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
