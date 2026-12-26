// Where a sheet shows costs, when none could ever be read: a quiet line, since the workspace may
// have none, and a way to try again. It appears unannounced, as costs themselves do; a retry that
// fails is said.
import { useTranslation } from 'react-i18next';
import { RetryButton } from '@/components/retry-button.tsx';
import { useFocusReturn } from '@/hooks/use-focus-return.ts';
import { useRetry } from '@/hooks/use-retry.ts';

export function CostsUnread(props: {
  onRetry: () => Promise<unknown>;
  /** Where focus goes when a read works, which takes the button away. */
  focusAfter: () => HTMLElement | null;
}) {
  const { t: tw } = useTranslation('words');
  const { retrying, failures, retry } = useRetry(props.onRetry);
  const { track } = useFocusReturn(props.focusAfter);
  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      {/* Each failure after a retry remounts the line, so it is said again. */}
      <p key={failures} role={failures > 0 ? 'alert' : undefined} className="text-muted-foreground">
        {tw('cost.unread')}
      </p>
      <RetryButton size="sm" retrying={retrying} onClick={() => void retry()} {...track} />
    </div>
  );
}
