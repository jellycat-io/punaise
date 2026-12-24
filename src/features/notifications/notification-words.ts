// What a notification says around its card's title ("moved" “Fix login” "to Doing"), and the
// bell's count.
import type { TFunction } from 'i18next';
import type { Priority } from '@/db/board.ts';
import { UNREAD_CAP, type Notification } from '@/db/notifications.ts';
import { priorityLabel } from '@/domain/card-words.ts';
import { formatDue } from '@/domain/due.ts';

type Words = TFunction<'words'>;

/** The words before and after the card's title. */
export type Phrase = { before: string; after: string };

/** Every kind the database's rule lets through, in words; anything else is never listed. */
export function notificationPhrase(
  t: Words,
  n: Pick<Notification, 'kind' | 'data' | 'column_name'>,
  today: string,
): Phrase {
  const data = (n.data ?? {}) as {
    kind?: string;
    to?: string | null;
    body?: string;
    done?: number;
    total?: number;
    criteria_unmet?: number;
    criteria_total?: number;
  };
  switch (n.kind) {
    case 'comment.added':
      return { before: t(data.kind === 'handoff' ? 'notification.handedOff' : 'notification.commented'), after: '' };
    case 'card.assigned':
      return { before: t('notification.assigned'), after: '' };
    case 'card.created':
      return { before: t('notification.created'), after: t('notification.createdAfter') };
    case 'card.moved': {
      const column = n.column_name;
      const counts = { unmet: data.criteria_unmet ?? 0, total: data.criteria_total ?? 0 };
      const after = data.criteria_unmet
        ? column
          ? t('notification.movedToUnmet', { column, ...counts })
          : t('notification.movedUnmet', counts)
        : column
          ? t('notification.movedTo', { column })
          : '';
      return { before: t('notification.moved'), after };
    }
    case 'card.blocked':
      return { before: t('notification.blocked'), after: t('notification.blockedAfter') };
    case 'card.unblocked':
      return { before: t('notification.unblocked'), after: '' };
    case 'card.due_changed':
      return data.to
        ? { before: t('notification.due'), after: t('notification.dueAfter', { date: formatDue(t, data.to, today) }) }
        : { before: t('notification.dueCleared'), after: '' };
    case 'card.priority_changed':
      return data.to && data.to !== 'none'
        ? {
            before: t('notification.priority'),
            after: t('notification.priorityAfter', { priority: priorityLabel(t, data.to as Priority) }),
          }
        : { before: t('notification.priorityCleared'), after: '' };
    case 'card.archived':
      return { before: t('notification.archived'), after: '' };
    case 'card.deleted':
      return { before: t('notification.deleted'), after: '' };
    // The card's last open blocker closed.
    case 'card.ready':
      return { before: t('notification.ready'), after: t('notification.readyAfter') };
    // Only the tick or the removal that completes the list notifies.
    case 'checklist.item_checked':
    case 'checklist.item_removed':
      return {
        before: t(data.kind === 'criterion' ? 'notification.criteriaMet' : 'notification.checklistDone'),
        after: data.total ? t('notification.progress', { done: data.done ?? 0, total: data.total }) : '',
      };
    default:
      return { before: t('notification.changed'), after: '' };
  }
}

/** The count as the badge shows it: the database counts to 100, shown as "99+". */
export const shownCount = (unread: number) => (unread >= UNREAD_CAP ? '99+' : String(unread));

/** The bell's name, with the count, since the badge is only seen. */
export function bellName(t: Words, unread: number | null): string {
  if (!unread) return t('bell.label');
  return unread >= UNREAD_CAP ? t('bell.many') : t('bell.unread', { count: unread });
}
