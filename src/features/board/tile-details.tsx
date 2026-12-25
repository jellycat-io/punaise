// What a board tile says under its title: labels, blocked, priority, milestone, due date, criteria
// and checklist progress, assignee, claim, open blockers and links, each visible text or an avatar
// named for a screen reader; the tile's button reads them as its description, after the title.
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
import { showsDetails } from './tile.ts';
import { WorkingDot } from './working-dot.tsx';

export function TileDetails(props: {
  id: string;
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
  return (
    <span id={props.id} className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {labels.length > 0 && (
        <span className="flex w-full flex-wrap gap-1">
          <span className="sr-only">{t('tile.labels')}</span>
          {labels.map((l, i) => (
            <LabelChip key={l.id} label={l}>
              <span className="sr-only">{i === labels.length - 1 ? ',' : ', '}</span>
            </LabelChip>
          ))}
        </span>
      )}
      {card.blocked_at && (
        <span className="inline-flex items-center gap-1 rounded-sm border border-destructive px-1 font-medium text-destructive">
          <X aria-hidden="true" className="size-3.5" />
          <Trans t={t} i18nKey="tile.blocked" components={{ sr: <span className="sr-only" /> }} />
        </span>
      )}
      {card.priority !== 'none' && (
        <span className="inline-flex items-center gap-1">
          <Flag aria-hidden="true" className="size-3.5" />
          <Trans
            t={t}
            i18nKey="tile.priority"
            values={{ priority: priorityLabel(tw, card.priority) }}
            components={{ sr: <span className="sr-only" /> }}
          />
        </span>
      )}
      {milestone && (
        <span className="inline-flex items-center gap-1">
          <MilestoneIcon aria-hidden="true" className="size-3.5" />
          <Trans
            t={t}
            i18nKey="tile.milestone"
            values={{ name: milestone.name }}
            components={{ sr: <span className="sr-only" /> }}
          />
        </span>
      )}
      {card.due_on && (
        <span className={`inline-flex items-center gap-1 ${overdue ? 'font-medium text-destructive' : ''}`}>
          <CalendarDays aria-hidden="true" className="size-3.5" />
          {t(overdue ? 'tile.overdue' : 'tile.due', { date: formatDue(tw, card.due_on, props.today) })}
          <span className="sr-only">,</span>
        </span>
      )}
      {progress && progress.criteria_total > 0 && (
        <span className="inline-flex items-center gap-1">
          <ListChecks aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">
            {progress.criteria_met}/{progress.criteria_total}
          </span>
          <span className="sr-only">
            {t('tile.criteria', { met: progress.criteria_met, total: progress.criteria_total })}
          </span>
        </span>
      )}
      {progress && progress.total > 0 && (
        <span className="inline-flex items-center gap-1">
          <SquareCheck aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">
            {progress.done}/{progress.total}
          </span>
          <span className="sr-only">{t('tile.checklist', { done: progress.done, total: progress.total })}</span>
        </span>
      )}
      {assignee && (
        <span className="inline-flex items-center">
          <MemberAvatar size="sm" name={assignee.display_name} avatarUrl={assignee.avatar_url} />
          <span className="sr-only">{t('tile.assigned', { name: assignee.display_name })}</span>
        </span>
      )}
      {claim && (
        <span
          className={`inline-flex min-w-0 items-center ${working ? 'gap-1.5 font-medium text-agent' : 'gap-1'}`}
          title={claimWords.join(', ')}
        >
          {working ? (
            <WorkingDot />
          ) : claim.client_name ? (
            <Bot aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <Hand aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          {claim.client_name ? (
            // The name shortens where the tile is narrow, never the state.
            <span aria-hidden="true" className="inline-flex min-w-0 gap-1">
              <Trans
                t={t}
                i18nKey={working ? 'tile.working' : 'tile.quiet'}
                values={{ client: clientShortName(claim.client_name) }}
                components={{ name: <span className="truncate" />, state: <span className="shrink-0" /> }}
              />
            </span>
          ) : (
            <span aria-hidden="true" className="truncate">
              {t('tile.claimedBy', { holder: claimHolder(tw, claim, props.me) })}
            </span>
          )}
          <span className="sr-only">{claimWords.join(', ')},</span>
        </span>
      )}
      {waiting > 0 && (
        <span className="inline-flex items-center gap-1">
          <Hourglass aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">{waitingWords(tw, waiting)}</span>
          <span className="sr-only">{waitingWords(tw, waiting, true)},</span>
        </span>
      )}
      <TileLinks links={card.links} />
    </span>
  );
}
