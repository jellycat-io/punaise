// The failed page as it is drawn, with no reading of the error: it needs nothing from the board or
// the database, so the root's failure page can sit in the entry chunk.
import { CloudOff, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTitle } from '@/app/title.ts';
import { useFocusReturn } from '@/hooks/use-focus-return.ts';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';

/**
 * A page whose load failed. Try again refetches in place: the button says it is working and keeps
 * the focus; a failure again is said again; once the page loads, focus goes to the page's start.
 * `final`, the sentence for an answer a retry won't change, is said as it is, with no button.
 */
export function PageFailedView(props: {
  heading?: string | undefined;
  final?: string | undefined;
  onRetry: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  useTitle(t('pageState.failed.title'));
  const final = props.final !== undefined;
  const [retrying, setRetrying] = useState(false);
  // Each failure after a retry remounts the alert, so it is said again.
  const [failures, setFailures] = useState(0);
  const { returnNow, track } = useFocusReturn();
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // A retry whose answer no retry will change takes the button away: focus goes to the page's
  // start, not to the document.
  useEffect(() => {
    if (final) returnNow();
  }, [final, returnNow]);

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    await props.onRetry().catch(() => undefined);
    if (!live.current) return;
    setRetrying(false);
    setFailures((n) => n + 1);
  }

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CloudOff aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle level={1}>{props.heading ?? t('pageState.failed.heading')}</EmptyTitle>
        <EmptyDescription key={failures} role="alert">
          {final ? props.final : t('pageState.failed.text')}
        </EmptyDescription>
      </EmptyHeader>
      {!final && (
        <EmptyContent>
          <Button variant="outline" aria-disabled={retrying} onClick={() => void retry()} {...track}>
            {retrying && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
            {retrying ? t('pageState.failed.retrying') : t('pageState.failed.retry')}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
