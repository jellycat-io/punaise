// A workspace's archived cards, in a sheet the board header opens: each can be restored to the
// column it left (or to one the person picks, when that column was deleted), or deleted for good
// by its author or a workspace owner.
import { ArchiveRestore, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Bone, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { onToast } from '@/components/ui/sonner';
import { listArchivedCards, restoreCard, type Card, type Column } from '@/db/board.ts';
import { dayMonth } from '@/domain/when.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { DeleteCardDialog } from './delete-card.tsx';
import { useErrorMessage } from '@/lib/errors.ts';

export function ArchivedCards(props: {
  workspaceId: string;
  columns: Column[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canDelete: (card: Card) => boolean;
  onChanged: () => Promise<void>;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);
  // One restore at a time: a double click would restore twice and say so twice.
  const [restoring, setRestoring] = useState(false);
  // Per card whose column was deleted, the column its restore goes to.
  const [targets, setTargets] = useState<Record<string, string>>({});
  const headingId = useId();

  const load = () =>
    listArchivedCards(supabase, props.workspaceId).then(
      (next) => {
        setCards(next);
        setError(null);
      },
      (e: unknown) => setError(sayError(e)),
    );

  useEffect(() => {
    if (!props.open) return;
    let live = true;
    listArchivedCards(supabase, props.workspaceId).then(
      (next) => live && setCards(next),
      (e: unknown) => live && setError(sayError(e)),
    );
    return () => {
      live = false;
    };
  }, [props.open, props.workspaceId, sayError]);

  async function restore(card: Card) {
    if (restoring) return;
    setRestoring(true);
    try {
      const target = card.column_id ?? targets[card.id];
      if (!target) {
        setError(t('archived.chooseFirst', { title: card.title }));
        return;
      }
      await restoreCard(supabase, card.id, card.column_id ? undefined : target);
      const column = props.columns.find((c) => c.id === target)?.name;
      notifySuccess(
        column ? t('archived.restoredTo', { title: card.title, column }) : t('board.restored', { title: card.title }),
      );
      // The button goes with its row: focus stays in the sheet, on its heading.
      document.getElementById(headingId)?.focus();
      await Promise.all([load(), props.onChanged()]);
    } catch (e) {
      setError(sayError(e));
    } finally {
      setRestoring(false);
    }
  }

  return (
    <Sheet
      open={props.open}
      onOpenChange={(open, details) => {
        if (!open && details.reason === 'outside-press' && onToast(details.event)) return details.cancel();
        props.onOpenChange(open);
      }}
    >
      <SheetContent side="right" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle id={headingId} tabIndex={-1} className="outline-none">
            {t('archived.title')}
          </SheetTitle>
          <SheetDescription>{t('archived.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--toast-reach,0px))]">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {cards === null && !error && (
            <Loading label={t('archived.loading')} className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="space-y-2 rounded-lg border bg-card p-3">
                  <Bone className="h-4 w-2/3" />
                  <Bone className="h-8 w-24" />
                </div>
              ))}
            </Loading>
          )}
          {cards?.length === 0 && <p className="text-sm text-muted-foreground">{t('archived.empty')}</p>}
          <ul className="space-y-2">
            {cards?.map((card) => (
              <li key={card.id} className="space-y-2 rounded-lg border bg-card p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-medium break-words">{card.title}</span>
                  {card.archived_at && (
                    <time dateTime={card.archived_at} className="shrink-0 text-xs text-muted-foreground">
                      {dayMonth(tw, card.archived_at)}
                    </time>
                  )}
                </div>
                {!card.column_id && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground" id={`${card.id}-column-hint`}>
                      {t('archived.columnGone')}
                    </p>
                    <Select
                      value={targets[card.id] ?? null}
                      items={props.columns.map((c) => ({ value: c.id, label: c.name }))}
                      onValueChange={(columnId) => columnId && setTargets({ ...targets, [card.id]: columnId })}
                    >
                      <SelectTrigger
                        size="sm"
                        className="w-full"
                        aria-label={t('archived.columnFor', { title: card.title })}
                        aria-describedby={`${card.id}-column-hint`}
                      >
                        <SelectValue placeholder={t('archived.chooseColumn')} />
                      </SelectTrigger>
                      <SelectContent>
                        {props.columns.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => void restore(card)}>
                    <ArchiveRestore />{' '}
                    <Trans
                      t={t}
                      i18nKey="archived.restore"
                      values={{ title: card.title }}
                      components={{ sr: <span className="sr-only" /> }}
                    />
                  </Button>
                  {props.canDelete(card) && (
                    <Button variant="destructive" size="sm" onClick={() => setDeleting(card)}>
                      <Trash2 />{' '}
                      <Trans
                        t={t}
                        i18nKey="archived.delete"
                        values={{ title: card.title }}
                        components={{ sr: <span className="sr-only" /> }}
                      />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
        {deleting && (
          <DeleteCardDialog
            card={deleting}
            open
            onOpenChange={(open) => !open && setDeleting(null)}
            onDeleted={() => {
              setDeleting(null);
              document.getElementById(headingId)?.focus();
              void load();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
