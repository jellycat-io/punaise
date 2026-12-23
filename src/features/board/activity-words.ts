// A card's activity rows in words and their times, as the card sheet's trace shows them.
import type { Activity, Column, Priority, Profile } from '@/db/board.ts';
import { PRIORITY_LABELS } from '@/domain/card-words.ts';
import { formatDue } from '@/domain/due.ts';
import { linkLabel } from '@/domain/github-link.ts';
import { clock, dayKey, dayMonth } from '@/domain/when.ts';

/** "23 Dec at 14:05", in the viewer's time zone. */
export const when = (iso: string, timeZone?: string) => `${dayMonth(iso, timeZone)} at ${clock(iso, timeZone)}`;

/** "14:05", in the viewer's time zone. */
export const time = (iso: string, timeZone?: string) => clock(iso, timeZone);

export const sameDay = (a: string, b: string, timeZone?: string) => dayKey(a, timeZone) === dayKey(b, timeZone);

/** A run's time span: one moment, a span within a day, or a span across days. */
export function span(from: string, to: string): string {
  if (when(from) === when(to)) return when(from);
  return `${when(from)} to ${sameDay(from, to) ? time(to) : when(to)}`;
}

const ACTIVITY: Record<string, string> = {
  'card.created': 'pinned the card',
  'card.moved': 'moved the card',
  'card.edited': 'edited the card',
  'card.reordered': 'reordered the card',
  'link.added': 'added the link',
  'link.removed': 'removed the link',
  'card.archived': 'archived the card',
  'card.restored': 'restored the card',
  'card.blocked': 'marked the card blocked',
  'card.unblocked': 'unblocked the card',
  'card.block_reason_changed': 'changed why the card is blocked',
  'checklist.item_moved': 'reordered the checklist',
  'card.claimed': 'claimed the card',
};

/** A field change in words, naming its new value. */
function fieldChange(activity: Activity, members: Profile[], today: string): string | undefined {
  const data = activity.data as { to?: string | null };
  const to = data.to ?? null;
  switch (activity.kind) {
    case 'comment.added':
      return (activity.data as { kind?: string }).kind === 'handoff' ? 'handed off' : 'commented';
    case 'card.priority_changed':
      return to && to !== 'none' ? `set the priority to ${PRIORITY_LABELS[to as Priority]}` : 'cleared the priority';
    case 'card.due_changed':
      return to ? `set the due date to ${formatDue(to, today)}` : 'cleared the due date';
    case 'checklist.item_added':
    case 'checklist.item_removed':
    case 'checklist.item_checked':
    case 'checklist.item_unchecked': {
      const body = (activity.data as { body?: string }).body ?? '';
      const verb = {
        'checklist.item_added': 'added',
        'checklist.item_removed': 'removed',
        'checklist.item_checked': 'checked',
        'checklist.item_unchecked': 'unchecked',
      }[activity.kind];
      return `${verb} the checklist item ${body}`.trim();
    }
    case 'checklist.item_edited':
      return `changed a checklist item to ${(activity.data as { to?: string }).to ?? ''}`.trim();
    case 'card.label_added':
    case 'card.label_removed': {
      // The label's name when it changed, kept in the row: a later rename does not rewrite it.
      const name = (activity.data as { name?: string }).name;
      return `${activity.kind === 'card.label_added' ? 'added' : 'removed'} the label ${name ?? ''}`.trim();
    }
    case 'card.milestone_set': {
      // The milestone's name when it changed: the new one's, or the one left when cleared.
      const name = (activity.data as { name?: string | null }).name ?? '';
      return (to ? `set the milestone to ${name}` : `took the card out of the milestone ${name}`).trim();
    }
    case 'card.claim_released': {
      const d = activity.data as { reason?: string; holder?: { user_id?: string | null; client_name?: string | null } };
      if (d.reason === 'done') return 'released the claim: the card is done';
      if (d.reason === 'archived') return 'released the claim: the card is archived';
      if (d.reason === 'left') return 'released the claim: its holder left the workspace';
      const holder = d.holder?.user_id;
      if (holder === activity.actor_id && (d.holder?.client_name ?? null) === activity.client_name)
        return 'released the claim';
      const name = holder ? members.find((m) => m.id === holder)?.display_name : null;
      const via = d.holder?.client_name ? ` via ${d.holder.client_name}` : '';
      return `released the claim held by ${name ?? 'a deleted user'}${via}`;
    }
    case 'card.claim_taken_over': {
      const from = (activity.data as { from?: { user_id?: string | null; client_name?: string | null } }).from;
      const name = from?.user_id ? members.find((m) => m.id === from.user_id)?.display_name : null;
      const via = from?.client_name ? ` via ${from.client_name}` : '';
      return `took over the claim from ${name ?? 'a deleted user'}${via}`;
    }
    case 'card.claim_expired': {
      // Written when someone next noticed it; the time it ran out is in the row.
      const at = (activity.data as { expired_at?: string }).expired_at;
      return at ? `held the claim until it expired at ${when(at)}` : 'held the claim until it expired';
    }
    case 'card.dependency_added':
    case 'card.dependency_removed': {
      // The other card's title when the link changed, kept in the row.
      const d = activity.data as { role?: string; other_title?: string; reason?: string };
      const other = d.other_title ?? 'a card';
      const waits = d.role === 'blocks';
      if (activity.kind === 'card.dependency_added')
        return waits ? `made ${other} wait on this card` : `made the card wait on ${other}`;
      if (d.reason === 'deleted')
        return waits ? `deleted ${other}, which waited on this card` : `deleted ${other}, which the card waited on`;
      return waits ? `stopped ${other} waiting on this card` : `stopped the card waiting on ${other}`;
    }
    case 'card.ready': {
      const d = activity.data as { blocker_title?: string; reason?: string };
      const blocker = d.blocker_title ?? 'its last blocker';
      const why =
        d.reason === 'archived'
          ? `${blocker} is archived`
          : d.reason === 'removed'
            ? `${blocker} no longer blocks it`
            : d.reason === 'deleted'
              ? `${blocker} was deleted`
              : `${blocker} is done`;
      return `made the card ready: nothing blocks it anymore, ${why}`;
    }
    case 'card.assigned': {
      // `to_deleted`: the new assignee's account is gone, and its id with it.
      if ((activity.data as { to_deleted?: boolean }).to_deleted) return 'assigned the card to a deleted user';
      if (!to) return 'unassigned the card';
      const name = members.find((m) => m.id === to)?.display_name;
      return name ? `assigned the card to ${name}` : 'assigned the card';
    }
    default:
      return undefined;
  }
}

/** What a row did, in words: "moved the card to Doing". */
export function describeActivity(activity: Activity, columns: Column[], members: Profile[], today: string): string {
  const data = activity.data as { to?: string; owner?: string; repo?: string; ref?: string };
  const change = fieldChange(activity, members, today);
  const target =
    activity.kind === 'card.moved'
      ? columns.find((c) => c.id === data.to)?.name
      : activity.kind.startsWith('link.') && data.owner && data.repo && data.ref
        ? linkLabel({ owner: data.owner, repo: data.repo, ref: data.ref })
        : undefined;
  const what = change ?? ACTIVITY[activity.kind] ?? activity.kind;
  return target ? `${what}${activity.kind === 'card.moved' ? ' to' : ''} ${target}` : what;
}
