// A whole page that has nothing to show, centred in the space it has: an address that leads
// nowhere (or to something not shared with the person, which reads the same), a page whose load
// failed, with a way to try again in place, or a stored session waiting for the server to answer.
import { CloudOff, FileQuestion, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/app/link.tsx';
import { useTitle } from '@/app/title.ts';
import { buttonVariants } from '@/components/ui/button';
import { PageFailedView } from '@/components/page-failed.tsx';
import { useFocusReturn } from '@/hooks/use-focus-return.ts';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { cn } from '@/lib/utils';
import { isFinal, useErrorMessage } from '@/lib/errors.ts';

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
 * A page whose load failed. An answer a retry won't change is said as it is, with no button; any
 * other failure offers Try again (page-failed.tsx).
 */
export function PageFailed(props: { error: unknown; heading?: string; onRetry: () => Promise<unknown> }) {
  const sayError = useErrorMessage();
  const final = isFinal(props.error) ? sayError(props.error) : undefined;
  return <PageFailedView heading={props.heading} final={final} onRetry={props.onRetry} />;
}

/**
 * A stored session whose refresh got no answer: auth-js tries again by itself, and the page the
 * person was on comes back once it answers. Sign in is there for anyone who would rather not wait.
 */
export function PageReconnecting() {
  const { t } = useTranslation();
  useTitle(t('pageState.reconnecting.title'));
  const { track } = useFocusReturn();
  // A polite region is read when its content changes, not when it arrives already filled: it
  // mounts empty and takes its text a moment later.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(true), 100);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {/* The loading spinner Try again uses while it waits; a still icon where motion is reduced. */}
          <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:hidden" />
          <CloudOff aria-hidden="true" className="hidden motion-reduce:block" />
        </EmptyMedia>
        <EmptyTitle level={1}>{t('pageState.reconnecting.heading')}</EmptyTitle>
        <EmptyDescription role="status" className="min-h-[3.25em]">
          {said && t('pageState.reconnecting.text')}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <AppLink to="/sign-in" className={cn(buttonVariants({ variant: 'outline' }))} {...track}>
          {t('pageState.reconnecting.signIn')}
        </AppLink>
      </EmptyContent>
    </Empty>
  );
}
