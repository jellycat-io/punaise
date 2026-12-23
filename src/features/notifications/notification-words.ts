// What a notification says around its card's title ("moved" “Fix login” "to Doing"), and the
// bell's count.
import type { Priority } from '@/db/board.ts';
import { UNREAD_CAP, type Notification } from '@/db/notifications.ts';
import { PRIORITY_LABELS } from '@/domain/card-words.ts';
import { formatDue } from '@/domain/due.ts';

/** The words before and after the card's title. */
export type Phrase = { before: string; after: string };

/** Every kind the database's rule lets through, in words; anything else is never listed. */
export function notificationPhrase(n: Pick<Notification, 'kind' | 'data' | 'column_name'>, today: string): Phrase {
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
      return data.kind === 'handoff' ? { before: 'handed off', after: '' } : { before: 'commented on', after: '' };
    case 'card.assigned':
      return { before: 'assigned you', after: '' };
    case 'card.created':
      return { before: 'pinned', after: 'for you' };
    case 'card.moved': {
      const unmet = data.criteria_unmet ? `with ${data.criteria_unmet} of ${data.criteria_total} criteria unmet` : '';
      return { before: 'moved', after: [n.column_name ? `to ${n.column_name}` : '', unmet].filter(Boolean).join(' ') };
    }
    case 'card.blocked':
      return { before: 'marked', after: 'blocked' };
    case 'card.unblocked':
      return { before: 'unblocked', after: '' };
    case 'card.due_changed':
      return data.to
        ? { before: 'set the due date of', after: `to ${formatDue(data.to, today)}` }
        : { before: 'cleared the due date of', after: '' };
    case 'card.priority_changed':
      return data.to && data.to !== 'none'
        ? { before: 'set the priority of', after: `to ${PRIORITY_LABELS[data.to as Priority]}` }
        : { before: 'cleared the priority of', after: '' };
    case 'card.archived':
      return { before: 'archived', after: '' };
    case 'card.deleted':
      return { before: 'deleted', after: '' };
    // The card's last open blocker closed.
    case 'card.ready':
      return { before: 'made', after: 'ready: nothing blocks it anymore' };
    // Only the tick or the removal that completes the list notifies.
    case 'checklist.item_checked':
    case 'checklist.item_removed':
      return {
        before: data.kind === 'criterion' ? 'met every criterion on' : 'finished the checklist on',
        after: data.total ? `(${data.done}/${data.total})` : '',
      };
    default:
      return { before: 'changed', after: '' };
  }
}

/** The count as the badge shows it: the database counts to 100, shown as "99+". */
export const shownCount = (unread: number) => (unread >= UNREAD_CAP ? '99+' : String(unread));

/** The bell's name, with the count, since the badge is only seen. */
export function bellName(unread: number | null): string {
  if (!unread) return 'Notifications';
  return `Notifications, ${unread >= UNREAD_CAP ? 'more than 99' : unread} unread`;
}
