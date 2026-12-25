// A whole page that has nothing to show, centred in the space it has: an address that leads
// nowhere (or to something not shared with the person, which reads the same), or a page whose
// load failed, with a way to try again in place.
import { CloudOff, FileQuestion, LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/app/link.tsx';
import { useTitle } from '@/app/title.ts';
import { buttonVariants, Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { isFinal } from '@/query/client.ts';
import { cn } from '@/lib/utils';
import { useErrorMessage } from '@/lib/errors.ts';

/** Nothing at this address, or nothing the person may see there: the two read the same. */
export function PageNotFound({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation();
  useTitle(t('pageState.notFound.title'));
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestion aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle level={1}>{t('pageState.notFound.heading')}</EmptyTitle>
        <EmptyDescription>{t('pageState.notFound.text')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <AppLink to="/" className={cn(buttonVariants({ variant: 'outline' }))}>
          {signedIn ? t('pageState.notFound.home') : t('pageState.notFound.landing')}
        </AppLink>
      </EmptyContent>
    </Empty>
  );
}

/**
 * A page whose load failed. Try again refetches in place: the button says it is working and keeps
 * the focus; a failure again is said again; once the page loads, focus goes to the page's start.
 * An answer a retry won't change is said as it is, with no button.
 */
export function PageFailed(props: { error: unknown; heading?: string; onRetry: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const sayError = useErrorMessage();
  useTitle(t('pageState.failed.title'));
  const final = isFinal(props.error);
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
          {final ? sayError(props.error) : t('pageState.failed.text')}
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

/**
 * Focus for a control that goes with its page state: when the state unmounts (the page loaded)
 * while the control held focus, focus goes to the page's start, unless the page has put it
 * somewhere itself. A blur toward somewhere else clears it; the control's removal does not, and by
 * the time the state unmounts the control is already out of the page.
 */
function useFocusReturn() {
  const focused = useRef(false);
  useEffect(
    () => () => {
      if (focused.current)
        requestAnimationFrame(() => {
          if (!document.activeElement || document.activeElement === document.body)
            document.getElementById('main')?.focus();
        });
    },
    [],
  );
  const track = {
    onFocus: () => {
      focused.current = true;
    },
    onBlur: (event: React.FocusEvent) => {
      if (event.relatedTarget) focused.current = false;
    },
  };
  /** The control goes while the state stays: focus goes to the page's start now, if it held it. */
  const returnNow = useCallback(() => {
    if (!focused.current) return;
    focused.current = false;
    document.getElementById('main')?.focus();
  }, []);
  return { returnNow, track };
}
