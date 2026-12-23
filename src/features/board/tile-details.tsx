// What a board tile says under its title: labels, blocked, priority, milestone, due date, checklist
// progress, assignee and links, each visible text or an avatar named for a screen reader; the tile's button
// reads them as its description, after the title.
import { CalendarDays, Flag, Milestone as MilestoneIcon, OctagonX, SquareCheck } from 'lucide-react';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import type { BoardCard, Label, Milestone, Profile } from '@/db/board.ts';
import { formatDue, isOverdue } from '@/domain/due.ts';
import { TileLinks } from './card-links.tsx';
import { LabelChip } from './label-chip.tsx';
import { labelsOf } from './labels.ts';
import { PRIORITY_LABELS } from '@/domain/card-words.ts';
import { showsDetails } from './tile.ts';

export function TileDetails(props: {
  id: string;
  card: BoardCard;
  members: Profile[];
  labels: Label[];
  milestones: Milestone[];
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  inDoneColumn: boolean;
}) {
  const { card } = props;
  const assignee = card.assignee_id ? props.members.find((m) => m.id === card.assignee_id) : undefined;
  const overdue = isOverdue(card.due_on, props.today, props.inDoneColumn);
  if (!showsDetails(card)) return null;
  const labels = labelsOf(card.labels, props.labels);
  const progress = card.checklist[0];
  const milestone = card.milestone_id ? props.milestones.find((m) => m.id === card.milestone_id) : undefined;
  return (
    <span id={props.id} className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {labels.length > 0 && (
        <span className="flex w-full flex-wrap gap-1">
          <span className="sr-only">Labels: </span>
          {labels.map((l, i) => (
            <LabelChip key={l.id} label={l}>
              <span className="sr-only">{i === labels.length - 1 ? ',' : ', '}</span>
            </LabelChip>
          ))}
        </span>
      )}
      {card.blocked_at && (
        <span className="inline-flex items-center gap-1 rounded-sm bg-destructive/10 px-1 font-medium text-destructive dark:bg-destructive/20">
          <OctagonX aria-hidden="true" className="size-3.5" />
          Blocked<span className="sr-only">,</span>
        </span>
      )}
      {card.priority !== 'none' && (
        <span className="inline-flex items-center gap-1">
          <Flag aria-hidden="true" className="size-3.5" />
          {PRIORITY_LABELS[card.priority]}
          <span className="sr-only"> priority,</span>
        </span>
      )}
      {milestone && (
        <span className="inline-flex items-center gap-1">
          <MilestoneIcon aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Milestone </span>
          {milestone.name}
          <span className="sr-only">,</span>
        </span>
      )}
      {card.due_on && (
        <span className={`inline-flex items-center gap-1 ${overdue ? 'font-medium text-destructive' : ''}`}>
          <CalendarDays aria-hidden="true" className="size-3.5" />
          {overdue ? `Overdue · ${formatDue(card.due_on, props.today)}` : `Due ${formatDue(card.due_on, props.today)}`}
          <span className="sr-only">,</span>
        </span>
      )}
      {progress && progress.total > 0 && (
        <span className="inline-flex items-center gap-1">
          <SquareCheck aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">
            {progress.done}/{progress.total}
          </span>
          <span className="sr-only">
            {progress.done} of {progress.total} checklist items done,
          </span>
        </span>
      )}
      {assignee && (
        <span className="inline-flex items-center">
          <MemberAvatar size="sm" name={assignee.display_name} avatarUrl={assignee.avatar_url} />
          <span className="sr-only">Assigned to {assignee.display_name},</span>
        </span>
      )}
      <TileLinks links={card.links} />
    </span>
  );
}
