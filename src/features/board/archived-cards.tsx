// A workspace's archived cards, in a sheet the board header opens: each can be restored to the
// column it left, or deleted for good by its author or a workspace owner.
import { ArchiveRestore, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { onToast } from '@/components/ui/sonner';
import { listArchivedCards, restoreCard, type Card, type Column } from '@/db/board.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { DeleteCardDialog } from './delete-card.tsx';

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function ArchivedCards(props: {
  workspaceId: string;
  columns: Column[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canDelete: (card: Card) => boolean;
  onChanged: () => Promise<void>;
}) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);
  // One restore at a time: a double click would restore twice and say so twice.
  const [restoring, setRestoring] = useState(false);
  const headingId = useId();

  const load = () =>
    listArchivedCards(supabase, props.workspaceId).then(
      (next) => {
        setCards(next);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );

  useEffect(() => {
    if (!props.open) return;
    let live = true;
    listArchivedCards(supabase, props.workspaceId).then(
      (next) => live && setCards(next),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [props.open, props.workspaceId]);

  async function restore(card: Card) {
    if (restoring) return;
    setRestoring(true);
    try {
      await restoreCard(supabase, card.id);
      const column = props.columns.find((c) => c.id === card.column_id)?.name;
      notifySuccess(column ? `Restored “${card.title}” to ${column}.` : `Restored “${card.title}”.`);
      // The button goes with its row: focus stays in the sheet, on its heading.
      document.getElementById(headingId)?.focus();
      await Promise.all([load(), props.onChanged()]);
    } catch (e) {
      setError((e as Error).message);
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
            Archived cards
          </SheetTitle>
          <SheetDescription>Off the board, with their comments and links. Restore one to put it back.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--toast-reach,0px))]">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {cards === null && !error && (
            <p role="status" className="text-sm text-muted-foreground">
              Loading…
            </p>
          )}
          {cards?.length === 0 && <p className="text-sm text-muted-foreground">No archived card.</p>}
          <ul className="space-y-2">
            {cards?.map((card) => (
              <li key={card.id} className="space-y-2 rounded-lg border bg-card p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-medium break-words">{card.title}</span>
                  {card.archived_at && (
                    <time dateTime={card.archived_at} className="shrink-0 text-xs text-muted-foreground">
                      {when(card.archived_at)}
                    </time>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => void restore(card)}>
                    <ArchiveRestore /> Restore<span className="sr-only"> “{card.title}”</span>
                  </Button>
                  {props.canDelete(card) && (
                    <Button variant="destructive" size="sm" onClick={() => setDeleting(card)}>
                      <Trash2 /> Delete<span className="sr-only"> “{card.title}”</span>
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
