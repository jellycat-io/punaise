// Try again, for a load that failed: it says when it is working, and stays focusable meanwhile.
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

export function RetryButton({ retrying, ...props }: { retrying: boolean } & ComponentProps<typeof Button>) {
  const { t } = useTranslation();
  return (
    <Button variant="outline" aria-disabled={retrying} {...props}>
      {retrying && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {retrying ? t('pageState.failed.retrying') : t('pageState.failed.retry')}
    </Button>
  );
}
