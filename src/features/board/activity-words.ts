// A card's activity rows in words and their times, as the card sheet's trace shows them.
import type { TFunction } from 'i18next';
import type { Activity, Column, Priority, Profile } from '@/db/board.ts';
import { priorityLabel } from '@/domain/card-words.ts';
import { formatDue } from '@/domain/due.ts';
import { evidenceLabel } from '@/domain/criteria.ts';
import { linkLabel } from '@/domain/github-link.ts';
import { clock, dayKey, dayMonthTime } from '@/domain/when.ts';

type Words = TFunction<'words'>;

/** "23 Dec at 14:05", in the viewer's time zone. */
export const when = (t: Words, iso: string, timeZone?: string) => dayMonthTime(t, iso, timeZone);

/** "14:05", in the viewer's time zone. */
export const time = (iso: string, timeZone?: string) => clock(iso, timeZone);

export const sameDay = (a: string, b: string, timeZone?: string) => dayKey(a, timeZone) === dayKey(b, timeZone);

/** A run's time span: one moment, a span within a day, or a span across days. */
export function span(t: Words, from: string, to: string): string {
  if (when(t, from) === when(t, to)) return when(t, from);
  return t('date.span', { from: when(t, from), to: sameDay(from, to) ? time(to) : when(t, to) });
}

/** The rows said the same whatever their data. */
const ACTIVITY = {
  'card.created': 'activity.created',
  'card.moved': 'activity.moved',
  'card.edited': 'activity.edited',
  'card.reordered': 'activity.reordered',
  'link.added': 'activity.linkAdded',
  'link.removed': 'activity.linkRemoved',
  'card.archived': 'activity.archived',
  'card.restored': 'activity.restored',
  'card.blocked': 'activity.blocked',
  'card.unblocked': 'activity.unblocked',
  'card.block_reason_changed': 'activity.blockReasonChanged',
  'card.claimed': 'activity.claimed',
} as const;

const isPlain = (kind: string): kind is keyof typeof ACTIVITY => Object.hasOwn(ACTIVITY, kind);

/** A checklist item's change in words. */
function checklistChange(t: Words, activity: Activity): string | undefined {
  const data = activity.data as { body?: string; to?: string };
  const body = data.body ?? '';
  switch (activity.kind) {
    case 'checklist.item_added':
      return t('activity.checklist.added', { body }).trim();
    case 'checklist.item_removed':
      return t('activity.checklist.removed', { body }).trim();
    case 'checklist.item_checked':
      return t('activity.checklist.checked', { body }).trim();
    case 'checklist.item_unchecked':
      return t('activity.checklist.unchecked', { body }).trim();
    case 'checklist.item_edited':
      return t('activity.checklist.edited', { to: data.to ?? '' }).trim();
    case 'checklist.item_moved':
      return t('activity.checklist.moved');
    default:
      return undefined;
  }
}

/** Evidence after a criterion's text: ": the note (owner/repo#12)". */
const evidence = (t: Words, note?: string | null, url?: string | null) =>
  `${note ? t('activity.evidence.note', { note }) : ''}${url ? t('activity.evidence.link', { link: evidenceLabel(url) }) : ''}`;

/** An acceptance criterion's change in words, with the evidence a tick or a change gave. */
function criterionChange(t: Words, activity: Activity): string | undefined {
  const data = activity.data as {
    body?: string;
    from?: { note?: string | null; url?: string | null };
    to?: string | { note?: string | null; url?: string | null };
    evidence_note?: string;
    evidence_url?: string;
    completes?: boolean;
    total?: number;
  };
  const body = data.body ?? '';
  switch (activity.kind) {
    case 'checklist.item_added':
      return t('activity.criterion.added', { body }).trim();
    case 'checklist.item_removed':
      return t('activity.criterion.removed', { body }).trim();
    case 'checklist.item_checked': {
      const given = evidence(t, data.evidence_note, data.evidence_url);
      return data.completes && data.total
        ? t('activity.criterion.metAll', { body, evidence: given, total: data.total })
        : t('activity.criterion.met', { body, evidence: given });
    }
    case 'checklist.item_unchecked':
      return t('activity.criterion.unmet', { body });
    case 'checklist.item_edited':
      return t('activity.criterion.edited', { to: typeof data.to === 'string' ? data.to : '' }).trim();
    case 'checklist.item_moved':
      return t('activity.criterion.moved');
    case 'checklist.evidence_changed': {
      const to = typeof data.to === 'object' && data.to ? data.to : {};
      const given = evidence(t, to.note, to.url);
      if (!given) return t('activity.criterion.evidenceCleared', { body });
      return evidence(t, data.from?.note, data.from?.url)
        ? t('activity.criterion.evidenceChanged', { body, evidence: given })
        : t('activity.criterion.evidenceGiven', { body, evidence: given });
    }
    default:
      return undefined;
  }
}

/** A field change in words, naming its new value. */
function fieldChange(t: Words, activity: Activity, members: Profile[], today: string): string | undefined {
  const data = activity.data as { to?: string | null };
  const to = data.to ?? null;
  switch (activity.kind) {
    case 'comment.added':
      return t((activity.data as { kind?: string }).kind === 'handoff' ? 'activity.handedOff' : 'activity.commented');
    case 'card.priority_changed':
      return to && to !== 'none'
        ? t('activity.priority', { priority: priorityLabel(t, to as Priority) })
        : t('activity.priorityCleared');
    case 'card.due_changed':
      return to ? t('activity.due', { date: formatDue(t, to, today) }) : t('activity.dueCleared');
    case 'checklist.item_added':
    case 'checklist.item_removed':
    case 'checklist.item_checked':
    case 'checklist.item_unchecked':
    case 'checklist.item_edited':
    case 'checklist.item_moved':
    case 'checklist.evidence_changed':
      // A row with no `kind` predates criteria: a checklist item.
      if ((activity.data as { kind?: string }).kind === 'criterion') return criterionChange(t, activity);
      return checklistChange(t, activity);
    case 'card.label_added':
    case 'card.label_removed': {
      // The label's name when it changed, kept in the row: a later rename does not rewrite it.
      const name = (activity.data as { name?: string }).name ?? '';
      return t(activity.kind === 'card.label_added' ? 'activity.labelAdded' : 'activity.labelRemoved', { name }).trim();
    }
    case 'card.milestone_set': {
      // The milestone's name when it changed: the new one's, or the one left when cleared.
      const name = (activity.data as { name?: string | null }).name ?? '';
      return t(to ? 'activity.milestoneSet' : 'activity.milestoneCleared', { name }).trim();
    }
    case 'card.claim_released': {
      const d = activity.data as { reason?: string; holder?: { user_id?: string | null; client_name?: string | null } };
      if (d.reason === 'done') return t('activity.claim.releasedDone');
      if (d.reason === 'archived') return t('activity.claim.releasedArchived');
      if (d.reason === 'left') return t('activity.claim.releasedLeft');
      const holder = d.holder?.user_id;
      if (holder === activity.actor_id && (d.holder?.client_name ?? null) === activity.client_name)
        return t('activity.claim.released');
      const name = (holder ? members.find((m) => m.id === holder)?.display_name : null) ?? t('deletedUser');
      const client = d.holder?.client_name;
      return client
        ? t('activity.claim.releasedFromVia', { name, client })
        : t('activity.claim.releasedFrom', { name });
    }
    case 'card.claim_taken_over': {
      const from = (activity.data as { from?: { user_id?: string | null; client_name?: string | null } }).from;
      const name =
        (from?.user_id ? members.find((m) => m.id === from.user_id)?.display_name : null) ?? t('deletedUser');
      const client = from?.client_name;
      return client ? t('activity.claim.takenOverVia', { name, client }) : t('activity.claim.takenOver', { name });
    }
    case 'card.claim_expired': {
      // Written when someone next noticed it; the time it ran out is in the row.
      const at = (activity.data as { expired_at?: string }).expired_at;
      return at ? t('activity.claim.expiredAt', { when: when(t, at) }) : t('activity.claim.expired');
    }
    case 'card.dependency_added':
    case 'card.dependency_removed': {
      // The other card's title when the link changed, kept in the row.
      const d = activity.data as { role?: string; other_title?: string; reason?: string };
      const other = d.other_title ?? t('activity.dependency.aCard');
      const waits = d.role === 'blocks';
      if (activity.kind === 'card.dependency_added')
        return t(waits ? 'activity.dependency.addedBlocks' : 'activity.dependency.addedWaits', { other });
      if (d.reason === 'deleted')
        return t(waits ? 'activity.dependency.deletedBlocks' : 'activity.dependency.deletedWaits', { other });
      return t(waits ? 'activity.dependency.removedBlocks' : 'activity.dependency.removedWaits', { other });
    }
    case 'card.ready': {
      const d = activity.data as { blocker_title?: string; reason?: string };
      const blocker = d.blocker_title ?? t('activity.ready.lastBlocker');
      const reason = d.reason === 'archived' || d.reason === 'removed' || d.reason === 'deleted' ? d.reason : 'done';
      return t('activity.ready.text', { why: t(`activity.ready.${reason}`, { blocker }) });
    }
    case 'card.assigned': {
      // `to_deleted`: the new assignee's account is gone, and its id with it.
      if ((activity.data as { to_deleted?: boolean }).to_deleted) return t('activity.assignedDeleted');
      if (!to) return t('activity.unassigned');
      const name = members.find((m) => m.id === to)?.display_name;
      return name ? t('activity.assignedTo', { name }) : t('activity.assigned');
    }
    default:
      return undefined;
  }
}

/** What a row did, in words: "moved the card to Doing". */
export function describeActivity(
  t: Words,
  activity: Activity,
  columns: Column[],
  members: Profile[],
  today: string,
): string {
  const data = activity.data as { to?: string; owner?: string; repo?: string; ref?: string };
  if (activity.kind === 'card.moved') {
    const column = columns.find((c) => c.id === data.to)?.name;
    // The unmet count stays when the column is gone: it records an override.
    const unmet = activity.data as { criteria_unmet?: number; criteria_total?: number };
    if (unmet.criteria_unmet) {
      const counts = { unmet: unmet.criteria_unmet, total: unmet.criteria_total ?? 0 };
      return column ? t('activity.movedToUnmet', { column, ...counts }) : t('activity.movedUnmet', counts);
    }
    return column ? t('activity.movedTo', { column }) : t('activity.moved');
  }
  if ((activity.kind === 'link.added' || activity.kind === 'link.removed') && data.owner && data.repo && data.ref) {
    const link = linkLabel({ owner: data.owner, repo: data.repo, ref: data.ref });
    return t(activity.kind === 'link.added' ? 'activity.linkAddedTo' : 'activity.linkRemovedFrom', { link });
  }
  const change = fieldChange(t, activity, members, today);
  return change ?? (isPlain(activity.kind) ? t(ACTIVITY[activity.kind]) : activity.kind);
}
