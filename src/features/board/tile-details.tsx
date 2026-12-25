// What a board tile says under its title: labels, blocked, priority, milestone, due date, criteria
// and checklist progress, assignee, claim, open blockers and links, twice: as text and
// glyphs hidden from screen readers, and as one sentence, not shown, that describes the tile's button.
import {
  Bot,
  CalendarDays,
  Flag,
  Hand,
  Hourglass,
  ListChecks,
  Milestone as MilestoneIcon,
  SquareCheck,
  X,
} from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import type { BoardCard, Claim, Label, Milestone, Profile } from '@/db/board.ts';
import { clientShortName } from '@/domain/clients.ts';
import { claimHolder, claimText, workText } from '@/domain/claim-words.ts';
import { openBlockers, waitingWords } from '@/domain/dependencies.ts';
import { formatDue, isOverdue } from '@/domain/due.ts';
import { TileLinks } from './card-links.tsx';
import { LabelChip } from './label-chip.tsx';
import { labelsOf } from './labels.ts';
import { priorityLabel } from '@/domain/card-words.ts';
import { showsDetails, tileLinksWords } from './tile.ts';
import { WorkingDot } from './working-dot.tsx';

export function TileDetails(props: {
  /** The id of the details in words, which describe the tile's button; none for a dragged card. */
  id?: string;
  card: BoardCard;
  members: Profile[];
  labels: Label[];
  milestones: Milestone[];
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  inDoneColumn: boolean;
  /** The card's live claim, if any, and who is looking, for "you". */
  claim: Claim | undefined;
  /** The ids of the claims whose agent is at work. */
  working: ReadonlySet<string>;
  me: string;
}) {
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const { t: tc } = useTranslation('card');
  const { card } = props;
  const assignee = card.assignee_id ? props.members.find((m) => m.id === card.assignee_id) : undefined;
  const overdue = isOverdue(card.due_on, props.today, props.inDoneColumn);
  const { claim } = props;
  if (!showsDetails(card, claim !== undefined)) return null;
  const labels = labelsOf(card.labels, props.labels);
  const progress = card.checklist[0];
  const milestone = card.milestone_id ? props.milestones.find((m) => m.id === card.milestone_id) : undefined;
  const waiting = openBlockers(card);
  const working = !!claim && props.working.has(claim.id);
  const claimWords = claim
    ? [claimText(tw, claim, props.me), ...(claim.client_name ? [workText(tw, claim.client_name, working)] : [])]
    : [];
  const due =
    card.due_on && t(overdue ? 'tile.overdue' : 'tile.due', { date: formatDue(tw, card.due_on, props.today) });
  const criteria = progress &&
    progress.criteria_total > 0 && { met: progress.criteria_met, total: progress.criteria_total };
  const checklist = progress && progress.total > 0 && { done: progress.done, total: progress.total };
  // What the glyphs and short forms below stand for, in the same order.
  const words = [
    labels.length > 0 && t('tile.labels', { names: labels.map((l) => l.name).join(', ') }),
    card.blocked_at && t('tile.blocked'),
    card.priority !== 'none' && t('tile.priority', { priority: priorityLabel(tw, card.priority) }),
    milestone && t('tile.milestone', { name: milestone.name }),
    due,
    criteria && t('tile.criteria', criteria),
    checklist && t('tile.checklist', checklist),
    assignee && t('tile.assigned', { name: assignee.display_name }),
    ...claimWords,
    waiting > 0 && waitingWords(tw, waiting, true),
    tileLinksWords(tc, tw, card.links),
  ].filter(Boolean);
  return (
    <>
      {props.id && (
        <span id={props.id} hidden>
          {words.join(', ')}
        </span>
      )}
      <span
        aria-hidden="true"
        className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
      >
        {labels.length > 0 && (
          <span className="flex w-full flex-wrap gap-1">
            {labels.map((l) => (
              <LabelChip key={l.id} label={l} />
            ))}
          </span>
        )}
        {card.blocked_at && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-destructive px-1 font-medium text-destructive">
            <X className="size-3.5" />
            {t('tile.blocked')}
          </span>
        )}
        {card.priority !== 'none' && (
          <span className="inline-flex items-center gap-1">
            <Flag className="size-3.5" />
            {priorityLabel(tw, card.priority)}
          </span>
        )}
        {milestone && (
          <span className="inline-flex items-center gap-1">
            <MilestoneIcon className="size-3.5" />
            {milestone.name}
          </span>
        )}
        {due && (
          <span className={`inline-flex items-center gap-1 ${overdue ? 'font-medium text-destructive' : ''}`}>
            <CalendarDays className="size-3.5" />
            {due}
          </span>
        )}
        {criteria && (
          <span className="inline-flex items-center gap-1">
            <ListChecks className="size-3.5" />
            {criteria.met}/{criteria.total}
          </span>
        )}
        {checklist && (
          <span className="inline-flex items-center gap-1">
            <SquareCheck className="size-3.5" />
            {checklist.done}/{checklist.total}
          </span>
        )}
        {assignee && (
          <span className="inline-flex items-center">
            <MemberAvatar size="sm" name={assignee.display_name} avatarUrl={assignee.avatar_url} />
          </span>
        )}
        {claim && (
          // Above the title's button, which covers the tile, so its own tooltip shows.
          <span
            className={`relative z-1 inline-flex min-w-0 items-center ${working ? 'gap-1.5 font-medium text-agent' : 'gap-1'}`}
            title={claimWords.join(', ')}
          >
            {working ? (
              <WorkingDot />
            ) : claim.client_name ? (
              <Bot className="size-3.5 shrink-0" />
            ) : (
              <Hand className="size-3.5 shrink-0" />
            )}
            {claim.client_name ? (
              // The name shortens where the tile is narrow, never the state.
              <span className="inline-flex min-w-0 gap-1">
                <Trans
                  t={t}
                  i18nKey={working ? 'tile.working' : 'tile.quiet'}
                  values={{ client: clientShortName(claim.client_name) }}
                  components={{ name: <span className="truncate" />, state: <span className="shrink-0" /> }}
                />
              </span>
            ) : (
              <span className="truncate">{t('tile.claimedBy', { holder: claimHolder(tw, claim, props.me) })}</span>
            )}
          </span>
        )}
        {waiting > 0 && (
          <span className="inline-flex items-center gap-1">
            <Hourglass className="size-3.5" />
            {waitingWords(tw, waiting)}
          </span>
        )}
        <TileLinks links={card.links} />
      </span>
    </>
  );
}
