// The MCP calls behind the Stargate card, in two sessions: Claude Code's, which ends on the refused
// move and the handoff, and Codex's, which finishes the card. The main calls show; the others sit
// behind a disclosure, in place. Drawn with the stock Trace part, calls and replies in one code
// face, a note beside the turns that need one. Calls and replies are MCP text, English on every
// page; the refusal is the server's own message.
import { Ban, ChevronDown, Wrench } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import type { DemoAgent } from '@/domain/landing-demo.ts';
import { cn } from '@/lib/utils.ts';
import { AgentBadge } from './agent-badge.tsx';

type Note = 'next' | 'refused' | 'handoff' | 'read' | 'done';
/**
 * `note` is its key, `transcript.notes.<key>`; `main` turns show before the disclosure opens;
 * `mark` is the part of the reply set in bold.
 */
type Turn = {
  tool: string;
  input?: string;
  reply: string;
  mark?: string;
  main?: boolean;
  refused?: boolean;
  handoff?: boolean;
  note?: Note;
};

const PR = 'github.com/sgc/dialing-computer/pull/214';
const UNMET = '"The control room sees which team sent the code"';

const SESSIONS: { agent: DemoAgent; turns: Turn[] }[] = [
  {
    agent: 'claude',
    turns: [
      {
        tool: 'next_card',
        reply: 'Check GDO codes before the iris opens. Urgent, 3 criteria, 0 met. Claimed for 4 hours.',
        main: true,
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
          `Unmet: ${UNMET}. \`force: true\` moves it anyway, and the card records the unmet count.`,
        mark: UNMET,
        main: true,
        refused: true,
        note: 'refused',
      },
      {
        tool: 'comment_on_card',
        input: 'handoff, next: Show the sending team’s designation on the control room display.',
        reply: 'Handoff posted.',
        main: true,
        handoff: true,
        note: 'handoff',
      },
      { tool: 'release_card', reply: 'Released.' },
    ],
  },
  {
    agent: 'codex',
    turns: [
      {
        tool: 'read_card',
        input: 'punaise.jellycat.fr/w/…/c/…',
        reply:
          'Check GDO codes before the iris opens. In progress, 2 of 3 met, not claimed. Latest handoff, from ' +
          'Claude Code: next, show the sending team’s designation on the control room display.',
        main: true,
        note: 'read',
      },
      { tool: 'claim_card', reply: 'Claimed for 4 hours.' },
      {
        tool: 'update_checklist_item',
        input: '“The control room sees which team sent the code”, evidence: commit e41b0d8',
        reply: '3 of 3 met.',
        main: true,
      },
      { tool: 'move_card', input: 'Done', reply: 'Moved. Claim released.', main: true, note: 'done' },
    ],
  },
];

const COUNT = SESSIONS.reduce((sum, s) => sum + s.turns.length, 0);

/** The reply, with its marked part in bold. */
function Reply({ turn }: { turn: Turn }): ReactNode {
  if (!turn.mark) return turn.reply;
  const at = turn.reply.indexOf(turn.mark);
  return (
    <>
      {turn.reply.slice(0, at)}
      <strong className="font-semibold">{turn.mark}</strong>
      {turn.reply.slice(at + turn.mark.length)}
    </>
  );
}

function TurnRow({ turn, shown }: { turn: Turn; shown: boolean }) {
  const { t } = useTranslation('landing');
  return (
    <li
      hidden={!shown}
      className={cn(
        'grid gap-x-8 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_15rem]',
        turn.refused && 'border-y border-destructive/40 bg-destructive/5 py-4',
        turn.handoff && 'bg-muted/60 py-4',
      )}
    >
      <Trace className="min-w-0 gap-1 font-mono text-[13px]">
        <div>
          {/* The lines wrap instead of truncating, so nothing is cut at 320 px. */}
          <TraceLine className="items-start text-[length:inherit] text-foreground">
            <TraceIcon className="mt-0.5">
              <Wrench />
            </TraceIcon>
            <TraceTitle className="wrap-anywhere whitespace-normal">
              <span className="sr-only">{t('transcript.calls')} </span>
              <span lang="en">
                <span className="font-semibold">{turn.tool}</span>
                {turn.input && <span className="text-muted-foreground"> {turn.input}</span>}
              </span>
            </TraceTitle>
          </TraceLine>
        </div>
        <div>
          <TraceLine
            {...(turn.refused ? { status: 'error' as const } : {})}
            className="items-start text-[length:inherit] text-foreground/80"
          >
            <TraceIcon className={cn('mt-0.5', !turn.refused && 'invisible')}>
              <Ban />
            </TraceIcon>
            <TraceTitle className="wrap-anywhere whitespace-normal">
              <span className="sr-only">{turn.refused ? t('transcript.refused') : t('transcript.reply')} </span>
              <span lang="en">
                <Reply turn={turn} />
              </span>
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
  );
}

export function SessionTranscript() {
  const { t } = useTranslation('landing');
  const [all, setAll] = useState(false);
  const id = useId();
  const listId = (agent: DemoAgent) => `${id}-${agent}`;
  return (
    <div className="mt-8">
      <div className="overflow-hidden rounded-xl border bg-card">
        {SESSIONS.map(({ agent, turns }) => (
          <section key={agent} aria-labelledby={`${listId(agent)}-heading`} className="not-first:border-t">
            <h3
              id={`${listId(agent)}-heading`}
              className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm font-medium"
            >
              <span className="text-muted-foreground">{t(`transcript.sessions.${agent}`)}</span>
              <AgentBadge agent={agent} />
            </h3>
            <ol id={listId(agent)}>
              {turns.map((turn, i) => (
                <TurnRow key={i} turn={turn} shown={all || !!turn.main} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      <Button
        variant="ghost"
        className="mt-3 -ml-2.5 text-muted-foreground"
        aria-expanded={all}
        aria-controls={SESSIONS.map((s) => listId(s.agent)).join(' ')}
        onClick={() => setAll((a) => !a)}
      >
        <ChevronDown className={cn('transition-transform motion-reduce:transition-none', all && 'rotate-180')} />
        {t('transcript.all', { count: COUNT })}
      </Button>
    </div>
  );
}
