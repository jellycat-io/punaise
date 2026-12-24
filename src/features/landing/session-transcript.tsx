// "A session, abridged": one session's tool calls and the replies it got, each with a note, drawn
// with the stock Trace part. The tool names are the server's; the refusal is the database's own
// message; the other replies are shortened.
import { Ban, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { cn } from '@/lib/utils.ts';
import { Code } from './code.tsx';

type Call = { tool: string; input?: string };
type Turn = { calls: Call[]; reply: string; refused?: boolean; note: ReactNode };

const TURNS: Turn[] = [
  {
    calls: [{ tool: 'next_card' }],
    reply: 'Rate limit the MCP endpoint. Claimed until 18:40. 3 criteria, 0 met.',
    note: 'Top of Ready. Nobody else gets it for 4 hours.',
  },
  {
    calls: [{ tool: 'update_checklist_item', input: 'done: true, evidence: commit 9f2c1e4' }],
    reply: '1 of 3 met.',
    note: 'The tick carries its evidence: here, the commit.',
  },
  {
    calls: [{ tool: 'link_card', input: 'github.com/acme/api/pull/42' }],
    reply: '#42 open, checks running.',
    note: 'Live status once the GitHub App is on the repo.',
  },
  {
    calls: [{ tool: 'move_card', input: 'Done' }],
    reply: '2 of 3 acceptance criteria are unmet; tick them with evidence, or move the card with force to override.',
    refused: true,
    note: 'It can’t skip the work by accident.',
  },
  {
    calls: [
      { tool: 'update_checklist_item', input: '×2, evidence: PR #42' },
      { tool: 'move_card', input: 'Done' },
    ],
    reply: 'Moved.',
    note: 'The activity says “via Claude Code”.',
  },
];

const FACTS: ReactNode[] = [
  <>
    A card can wait on up to 20 others. <Code>next_card</Code> skips it until they’re done or archived.
  </>,
  'A claim lasts 15 minutes to 12 hours, and the holder’s own writes renew it.',
  'A client reaches only the workspaces and actions you tick for it.',
];

export function SessionTranscript() {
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
                      <span className="sr-only">Calls </span>
                      {call.tool}
                      {call.input && <span className="text-muted-foreground"> {call.input}</span>}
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
                    <span className="sr-only">{turn.refused ? 'Refused: ' : 'Reply: '}</span>
                    {turn.reply}
                  </TraceTitle>
                </TraceLine>
              </div>
            </Trace>
            <p className="text-sm text-muted-foreground md:pt-4">{turn.note}</p>
          </li>
        ))}
      </ol>
      <ul className="mt-10 space-y-2 text-sm text-muted-foreground">
        {FACTS.map((fact, i) => (
          <li key={i}>{fact}</li>
        ))}
      </ul>
    </>
  );
}
