// The card sheet's Activity as a trace: one line per row, and a client's consecutive steps for one
// person folded into a run that opens on demand (`src/domain/activity-runs.ts`).
import { ClientBadge } from '@/components/client-badge.tsx';
import { Trace, TraceDescription, TraceLine, TraceTitle } from '@/components/ui/trace';
import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger } from '@/components/ui/trace-collapsible';
import type { Activity, Column, Profile } from '@/db/board.ts';
import { stepCount, traceSteps } from '@/domain/activity-runs.ts';
import { describeActivity, sameDay, span, time, when } from './activity-words.ts';

export function Who({ name, client }: { name: string | undefined; client: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="font-medium text-foreground">{name ?? 'a deleted user'}</span>
      {client && <ClientBadge name={client} />}
    </span>
  );
}

/** Long words, such as a checklist item's text, wrap instead of being cut. */
const WRAP = 'overflow-visible whitespace-normal wrap-anywhere';

export function CardActivity(props: { activity: Activity[]; columns: Column[]; members: Profile[]; today: string }) {
  const say = (a: Activity) => describeActivity(a, props.columns, props.members, props.today);
  return (
    <Trace role="list" className="text-sm">
      {traceSteps(props.activity).map((step) =>
        step.kind === 'line' ? (
          <div role="listitem" key={step.row.id}>
            <TraceLine className="flex-wrap gap-x-1.5 gap-y-0.5">
              <TraceTitle className={WRAP}>
                <Who name={step.row.actor?.display_name} client={step.row.client_name} /> {say(step.row)}
              </TraceTitle>
              <TraceDescription>
                <time dateTime={step.row.created_at}>· {when(step.row.created_at)}</time>
              </TraceDescription>
            </TraceLine>
          </div>
        ) : (
          <div role="listitem" key={step.rows[0]!.id}>
            <TraceCollapsible>
              <TraceCollapsibleTrigger className="min-h-6 flex-wrap gap-x-1.5 gap-y-0.5">
                <ClientBadge name={step.clientName} via={false} />{' '}
                <span className="text-foreground">· {stepCount(step.rows.length)}</span>
                <TraceDescription>
                  · {step.rows[0]!.actor?.display_name ?? 'a deleted user'} ·{' '}
                  <time dateTime={step.from}>{span(step.from, step.to)}</time>
                </TraceDescription>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent>
                <ul className="space-y-1.5">
                  {step.rows.map((a) => (
                    <li key={a.id}>
                      <TraceLine className="flex-wrap gap-x-1.5 gap-y-0.5">
                        <TraceTitle className={WRAP}>{say(a)}</TraceTitle>
                        <TraceDescription>
                          <time dateTime={a.created_at}>
                            · {sameDay(step.from, a.created_at) ? time(a.created_at) : when(a.created_at)}
                          </time>
                        </TraceDescription>
                      </TraceLine>
                    </li>
                  ))}
                </ul>
              </TraceCollapsibleContent>
            </TraceCollapsible>
          </div>
        ),
      )}
    </Trace>
  );
}
