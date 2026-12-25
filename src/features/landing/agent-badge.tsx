// A client's name in its colour, from the colours the app's client badge uses: the demo's claim and
// its acting agent, the hero's line and the transcript's sessions. The name is always written out.
import { Bot } from 'lucide-react';
import { CLIENT_LOOK } from '@/components/client-look.ts';
import type { DemoAgent } from '@/domain/landing-demo.ts';
import { cn } from '@/lib/utils.ts';

const NAME: Record<DemoAgent, string> = { claude: 'Claude Code', codex: 'Codex' };

export function AgentBadge({ agent, size = 'sm' }: { agent: DemoAgent; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full font-medium',
        size === 'md' ? 'px-2.5 py-1 text-sm' : 'px-1.5 py-0.5',
        CLIENT_LOOK[agent],
      )}
    >
      <Bot aria-hidden="true" className={size === 'md' ? 'size-4' : 'size-3'} />
      {NAME[agent]}
    </span>
  );
}
