// The live updates' state, under the header: nothing while they flow; a line while a channel is
// reconnecting, said politely once; and, once they are back, a polite word and no line.
import { CloudOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { announceSuccess } from '@/lib/notify.ts';
import { realtimeReturns, realtimeTrouble } from '@/query/realtime.ts';

export function RealtimeStatus() {
  const { t } = useTranslation();
  const paused = realtimeTrouble.use().size > 0;
  const returns = realtimeReturns.use();
  // The returns counted when the pause began: the strip clearing because the paused channel's
  // page went is no return, and says nothing.
  const pausedAt = useRef<number | null>(paused ? returns : null);
  useEffect(() => {
    if (paused) pausedAt.current ??= returns;
    else if (pausedAt.current !== null) {
      if (returns !== pausedAt.current) announceSuccess(t('realtime.back'));
      pausedAt.current = null;
    }
  }, [paused, returns, t]);
  // The region stays in the page, so a screen reader hears the line when it fills.
  return (
    <div role="status" className={paused ? 'border-b px-4 py-1.5 sm:px-6' : undefined}>
      {paused && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CloudOff aria-hidden="true" className="size-4 shrink-0" />
          {t('realtime.paused')}
        </p>
      )}
    </div>
  );
}
