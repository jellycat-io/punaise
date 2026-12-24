// The "via <client>" badge for work an authorized MCP client did. Claude Code and Codex get their
// own colour, any other client the teal --agent outline; the name is always written out, so the
// colour is never the only signal.
import { Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { knownClient } from '@/domain/clients.ts';
import { cn } from '@/lib/utils';

const LOOK = {
  claude: 'bg-client-claude text-client-claude-foreground',
  codex: 'bg-client-codex text-client-codex-foreground',
  other: 'border-agent/40 text-agent',
} as const;

/**
 * Only for work a granted client did: a registered name alone must not earn a colour. Without
 * `via`, the badge is the client's name alone, as a trace run's heading shows it.
 */
export function ClientBadge({ name, via = true }: { name: string; via?: boolean }) {
  const { t } = useTranslation('settings');
  const known = knownClient(name);
  return (
    <Badge
      variant={known ? 'default' : 'outline'}
      className={cn('h-auto min-w-0 shrink gap-1 wrap-anywhere whitespace-normal', LOOK[known ?? 'other'])}
      title={t('clientBadge.title')}
    >
      <Bot aria-hidden="true" />
      {via ? t('clientBadge.via', { name }) : name}
    </Badge>
  );
}

const TILE = {
  claude: 'bg-client-claude text-client-claude-foreground',
  codex: 'bg-client-codex text-client-codex-foreground',
  other: 'text-agent',
} as const;

/** A decorative tile before a granted client's written name, in its colour when it is known. */
export function ClientIcon({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-md',
        TILE[knownClient(name) ?? 'other'],
      )}
    >
      <Bot className="size-4" />
    </span>
  );
}
