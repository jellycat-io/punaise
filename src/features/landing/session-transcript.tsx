// "How the session got there": the tool calls of the session that left the Stargate card above and
// the replies it got, drawn with the stock Trace part, a note beside the turns that need one. Calls
// and replies are MCP text, English on every page; the refusal is the server's own message.
import { Ban, Wrench } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { cn } from '@/lib/utils.ts';

type Note = 'next' | 'refused' | 'handoff';
/** `note` is its key, `transcript.notes.<key>`. */
type Turn = { tool: string; input?: string; reply: string; refused?: boolean; note?: Note };

const PR = 'github.com/sgc/dialing-computer/pull/214';

const TURNS: Turn[] = [
  {
    tool: 'next_card',
    reply: 'Check GDO codes before the iris opens. Urgent, 3 criteria, 0 met. Claimed for 4 hours.',
    note: 'next',
  },
  { tool: 'move_card', input: 'In progress', reply: 'Moved.' },
  {
    tool: 'update_checklist_item',
    input: '“An unknown code keeps the iris shut”, evidence: commit 7f3a9c2',
    reply: '1 of 3 met.',
  },
  {
    tool: 'update_checklist_item',
    input: `“A test covers a revoked code”, evidence: ${PR}`,
    reply: '2 of 3 met.',
  },
  { tool: 'link_card', input: PR, reply: '#214 open, checks running.' },
  {
    tool: 'move_card',
    input: 'Done',
    reply:
      '1 of 3 acceptance criteria is unmet; tick it with evidence, or move the card with force to override. ' +
      'Unmet: "The control room sees which team sent the code". `force: true` moves it anyway, and the card ' +
      'records the unmet count.',
    refused: true,
    note: 'refused',
  },
  {
    tool: 'comment_on_card',
    input: 'handoff, next: Show the sending team’s designation on the control room display.',
    reply: 'Handoff posted.',
    note: 'handoff',
  },
];

export function SessionTranscript() {
  const { t } = useTranslation('landing');
  return (
    <ol className="mt-8 overflow-hidden rounded-xl border bg-card">
      {TURNS.map((turn, i) => (
        <li
          key={i}
          className={cn(
            'grid gap-x-8 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_15rem]',
            turn.refused && 'border-y border-destructive/40 bg-destructive/5 py-4',
          )}
        >
          <Trace className="min-w-0 gap-1">
            <div>
              {/* The lines wrap instead of truncating, so nothing is cut at 320 px. */}
              <TraceLine className="items-start text-foreground">
                <TraceIcon className="mt-0.5">
                  <Wrench />
                </TraceIcon>
                <TraceTitle className="font-mono wrap-anywhere whitespace-normal">
                  <span className="sr-only">{t('transcript.calls')} </span>
                  <span lang="en">
                    {turn.tool}
                    {turn.input && <span className="text-muted-foreground"> {turn.input}</span>}
                  </span>
                </TraceTitle>
              </TraceLine>
            </div>
            <div>
              <TraceLine
                {...(turn.refused ? { status: 'error' as const } : {})}
                className={cn('items-start', turn.refused && 'font-medium')}
              >
                <TraceIcon className={cn('mt-0.5', !turn.refused && 'invisible')}>
                  <Ban />
                </TraceIcon>
                <TraceTitle className="wrap-anywhere whitespace-normal">
                  <span className="sr-only">{turn.refused ? t('transcript.refused') : t('transcript.reply')} </span>
                  <span lang="en">{turn.reply}</span>
                </TraceTitle>
              </TraceLine>
            </div>
          </Trace>
          {turn.note && (
            <p className="ml-6 border-l pl-3 text-sm text-pretty text-muted-foreground md:ml-0 md:pl-4">
              <Trans t={t} i18nKey={`transcript.notes.${turn.note}`} components={{ en: <span lang="en" /> }} />
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
