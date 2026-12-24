// The question a move into the done column asks when the card's acceptance criteria are not all
// met. Nothing moves until it is answered; Cancel, the safe choice, has the focus.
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
import type { BoardCard, Column } from '@/db/board.ts';
import { unmetOnDone } from '@/domain/criteria.ts';

type Question = { title: string; column: string; met: number; total: number };

/** `confirm` resolves true to move, false to stay; `dialog` is rendered once by the board. */
export function useDoneCheck() {
  const { t } = useTranslation('board');
  // The question stays set after an answer, so the dialog keeps its words while it fades out.
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const pending = useRef<((move: boolean) => void) | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  function answer(move: boolean) {
    pending.current?.(move);
    pending.current = null;
    setOpen(false);
  }

  function confirm(card: BoardCard, column: Column): Promise<boolean> {
    const unmet = unmetOnDone(card, column);
    if (!unmet) return Promise.resolve(true);
    // A question already waiting is answered "stay": only the latest move asks.
    pending.current?.(false);
    return new Promise((resolve) => {
      pending.current = resolve;
      setQuestion({ title: card.title, column: column.name, ...unmet });
      setOpen(true);
    });
  }

  const dialog = (
    <AlertDialog open={open} onOpenChange={(next) => !next && answer(false)}>
      <AlertDialogContent initialFocus={cancel}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            {t('doneCheck.title', {
              title: question?.title ?? '',
              column: question?.column ?? '',
              unmet: question ? question.total - question.met : 0,
              total: question?.total ?? '',
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('doneCheck.text', { met: question?.met ?? '', total: question?.total ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancel}>{t('cancel')}</AlertDialogCancel>
          <Button onClick={() => answer(true)}>{t('doneCheck.moveAnyway')}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirm, dialog };
}
