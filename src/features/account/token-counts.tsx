// The account page's token counts: on how many cards the person's clients reported some, and their
// deletion behind a confirmation. Nothing shows while there are none.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { countMyMeasuredCards, deleteMyUsage } from '@/db/usage.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { keys } from '@/query/keys.ts';

export function TokenCounts({ userId, onGone }: { userId: string; onGone: () => void }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const client = useQueryClient();
  const { data: cards, error: unread } = useQuery({
    queryKey: keys.measuredCards(userId),
    queryFn: () => countMyMeasuredCards(supabase),
  });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (unread && cards === undefined)
    return (
      <section className="space-y-3">
        <h2 className="font-medium">{t('account.countsHeading')}</h2>
        <p role="alert" className="text-sm text-destructive">
          {sayError(unread)}
        </p>
      </section>
    );
  if (!cards) return null;

  async function deleteCounts() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteMyUsage(supabase);
      setAsking(false);
      notifySuccess(t('account.countsDeleted'));
      client.setQueryData(keys.measuredCards(userId), 0);
      // Every board read before still holds the counts just deleted.
      client.removeQueries({ queryKey: keys.allCosts });
      requestAnimationFrame(onGone);
    } catch (e) {
      setError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="font-medium">{t('account.countsHeading')}</h2>
      <p className="text-sm text-muted-foreground">{t('account.countsText', { count: cards })}</p>
      <Button
        variant="outline"
        onClick={() => {
          setError(null);
          setAsking(true);
        }}
      >
        {t('account.deleteCounts')}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('account.deleteCountsTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('account.deleteFinal')}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('account.cancel')}</AlertDialogCancel>
            {/* Guarded in the handler: a disabled button would drop focus out of the dialog. */}
            <Button variant="destructive" onClick={() => void deleteCounts()}>
              {t('account.deleteCounts')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
