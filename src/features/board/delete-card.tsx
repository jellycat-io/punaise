// Deleting a card for good, behind a confirmation that names it: one dialog for the card panel
// and the archived cards. Cancel comes first, so Enter on an unread dialog deletes nothing.
import { useRef, useState } from 'react';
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
import { deleteCard, type Card } from '@/db/board.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export function DeleteCardDialog(props: {
  card: Pick<Card, 'id' | 'title'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('card');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Once the card is gone, whoever handles onDeleted places focus: the button that opened this
  // dialog may be about to go too.
  const deleted = useRef(false);

  // Guarded here rather than by disabling the button, which would drop focus out of the dialog.
  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteCard(supabase, props.card.id);
      setError(null);
      deleted.current = true;
      props.onOpenChange(false);
      notifySuccess(t('delete.deleted', { title: props.card.title }));
      props.onDeleted();
    } catch (e) {
      setError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) setError(null);
        props.onOpenChange(open);
      }}
    >
      <AlertDialogContent finalFocus={() => !deleted.current}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{t('delete.title', { title: props.card.title })}</AlertDialogTitle>
          <AlertDialogDescription>{t('delete.text')}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
          <Button variant="destructive" onClick={() => void confirm()}>
            {t('delete.confirm')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
