// "A session, abridged": one session's tool calls and the replies it got, each with a note, drawn
// with the stock Trace part. The tool names are the server's; the refusal is the database's own
// message; the other replies are shortened. Calls and replies are MCP text, English on every page.
import { Ban, Wrench } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { cn } from '@/lib/utils.ts';
import { Code } from './code.tsx';

type Call = { tool: string; input?: string };
type Note = 'next' | 'tick' | 'link' | 'refused' | 'moved';
/** `note` is its key, `transcript.notes.<key>`. */
type Turn = { calls: Call[]; reply: string; refused?: boolean; note: Note };

const TURNS: Turn[] = [
  {
    calls: [{ tool: 'next_card' }],
    reply: 'Rate limit the MCP endpoint. Claimed until 18:40. 3 criteria, 0 met.',
    note: 'next',
  },
  {
    calls: [{ tool: 'update_checklist_item', input: 'done: true, evidence: commit 9f2c1e4' }],
    reply: '1 of 3 met.',
    note: 'tick',
  },
  {
    calls: [{ tool: 'link_card', input: 'github.com/acme/api/pull/42' }],
    reply: '#42 open, checks running.',
    note: 'link',
  },
  {
    calls: [{ tool: 'move_card', input: 'Done' }],
    reply: '2 of 3 acceptance criteria are unmet; tick them with evidence, or move the card with force to override.',
    refused: true,
    note: 'refused',
  },
  {
    calls: [
      { tool: 'update_checklist_item', input: '×2, evidence: PR #42' },
      { tool: 'move_card', input: 'Done' },
    ],
    reply: 'Moved.',
    note: 'moved',
  },
];

/** The three facts under the transcript, `transcript.facts.<key>`. */
const FACTS = ['dependencies', 'claims', 'grants'] as const;

export function SessionTranscript() {
  const { t } = useTranslation('landing');
  return (
    <>
      <ol className="mt-8 space-y-6">
        {TURNS.map((turn, i) => (
          <li key={i} className="grid gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_14rem]">
            <Trace className="min-w-0 gap-1.5 rounded-xl border bg-card p-4">
              {turn.calls.map((call, j) => (
                <div key={j}>
                  {/* The line wraps instead of truncating, so nothing is cut at 320 px. */}
                  <TraceLine className="items-start text-foreground">
                    <TraceIcon className="mt-0.5">
                      <Wrench />
                    </TraceIcon>
                    <TraceTitle className="font-mono wrap-anywhere whitespace-normal">
                      <span className="sr-only">{t('transcript.calls')} </span>
                      <span lang="en">
                        {call.tool}
                        {call.input && <span className="text-muted-foreground"> {call.input}</span>}
                      </span>
                    </TraceTitle>
                  </TraceLine>
                </div>
              ))}
              <div>
                <TraceLine {...(turn.refused ? { status: 'error' as const } : {})} className="items-start">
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
            <p className="text-sm text-muted-foreground md:pt-4">{t(`transcript.notes.${turn.note}`)}</p>
          </li>
        ))}
      </ol>
      <ul className="mt-10 space-y-2 text-sm text-muted-foreground">
        {FACTS.map((fact) => (
          <li key={fact}>
            <Trans t={t} i18nKey={`transcript.facts.${fact}`} components={{ code: <Code /> }} />
          </li>
        ))}
      </ul>
    </>
  );
}
