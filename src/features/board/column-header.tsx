// A column's heading: its name and count, dragged to reorder, and its menu (rename, done column,
// ready column, move left or right, delete). Alt+Left and Alt+Right on the menu button move the column too.
import { ArrowLeft, ArrowRight, CircleCheck, CirclePlay, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { COLUMN_NAME_MAX, type Column } from '@/db/board.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export function ColumnHeader(props: {
  column: Column;
  headingId: string;
  /** Live cards in the column. */
  count: number;
  /** How many of them the board's filter shows, when one is on. */
  shown?: number | undefined;
  first: boolean;
  last: boolean;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onRename: (name: string) => Promise<void>;
  onToggleDone: () => void;
  /** Marks or unmarks the column next_card picks up from. */
  onToggleReady: () => void;
  onShift: (by: 'left' | 'right') => void;
  /** Deletes the column; throws the database's words when it refuses. */
  onDelete: () => Promise<void>;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(props.column.name);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // The menu gives focus back to its button on close, except when the item chosen moves it on:
  // into the rename field, or into the delete dialog.
  const focusMoves = useRef(false);
  const deleted = useRef(false);
  // A save on its way keeps the field open through a blur, so its outcome lands where it is seen.
  const saving = useRef(false);
  const errorId = `${props.headingId}-error`;
  const { column } = props;

  /** Closes the rename field; Escape and a save give focus back to the menu button, a blur leaves it where it went. */
  function stopRenaming(returnFocus: boolean) {
    setRenaming(false);
    setError(null);
    if (returnFocus) requestAnimationFrame(() => menuButton.current?.focus());
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setError(t('column.needsName'));
    if (next === column.name) return stopRenaming(true);
    saving.current = true;
    try {
      await props.onRename(next);
      stopRenaming(true);
    } catch (e) {
      setError(sayError(e));
    } finally {
      saving.current = false;
    }
  }

  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    try {
      await props.onDelete();
      deleted.current = true;
      setDeleting(false);
    } catch (e) {
      setDeleteError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1 px-1 py-1">
      {renaming ? (
        <form className="min-w-0 flex-1 space-y-1" onSubmit={(e) => void rename(e)}>
          {/* The column's region keeps its name while the heading is a field. */}
          <h2 id={props.headingId} className="sr-only">
            {column.name}
          </h2>
          <Input
            autoFocus
            value={name}
            maxLength={COLUMN_NAME_MAX}
            aria-label={t('column.renameField', { column: column.name })}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (!saving.current) stopRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              stopRenaming(true);
            }}
          />
          {error && (
            <p id={errorId} role="alert" className="rounded-md bg-card px-2 py-1 text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      ) : (
        <h2
          id={props.headingId}
          draggable
          onDragStart={props.onDragStart}
          className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 px-1 py-0.5 text-sm font-semibold"
        >
          <span className="truncate">{column.name}</span>
          {column.done && (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground">
              <CircleCheck aria-hidden="true" className="size-3.5" />
              {t('column.doneColumn')}
            </span>
          )}
          {column.ready && (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground">
              <CirclePlay aria-hidden="true" className="size-3.5" />
              {t('column.readyColumn')}
            </span>
          )}
          <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
            {props.shown === undefined ? (
              <Trans
                t={t}
                i18nKey="column.count"
                count={props.count}
                components={{ sr: <span className="sr-only" /> }}
              />
            ) : (
              <Trans
                t={t}
                i18nKey="column.shownOf"
                values={{ shown: props.shown, count: props.count }}
                components={{ sr: <span className="sr-only" /> }}
              />
            )}
          </span>
        </h2>
      )}
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) focusMoves.current = false;
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              ref={menuButton}
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted-foreground"
              aria-label={t('column.actions', { column: column.name })}
              aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
              data-column-menu={column.id}
              onKeyDown={(event) => {
                if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                // Also keeps Alt+Left and Alt+Right from going Back and Forward in the browser.
                event.preventDefault();
                props.onShift(event.key === 'ArrowLeft' ? 'left' : 'right');
              }}
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" finalFocus={() => !focusMoves.current}>
          <DropdownMenuItem
            onClick={() => {
              focusMoves.current = true;
              setName(column.name);
              setRenaming(true);
            }}
          >
            <Pencil aria-hidden="true" /> {t('column.rename')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={props.onToggleDone}>
            <CircleCheck aria-hidden="true" /> {column.done ? t('column.unmarkDone') : t('column.markDone')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={props.onToggleReady}>
            <CirclePlay aria-hidden="true" /> {column.ready ? t('column.unmarkReady') : t('column.markReady')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={props.first} onClick={() => props.onShift('left')}>
            <ArrowLeft aria-hidden="true" /> {t('column.moveLeft')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={props.last} onClick={() => props.onShift('right')}>
            <ArrowRight aria-hidden="true" /> {t('column.moveRight')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              focusMoves.current = true;
              setDeleteError(null);
              setDeleting(true);
            }}
          >
            <Trash2 aria-hidden="true" /> {t('column.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent finalFocus={() => (deleted.current ? false : menuButton.current)}>
          {props.count > 0 ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="break-words">
                  {t('column.holdsTitle', { column: column.name })}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t('column.holds', { column: column.name, count: props.count })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('close')}</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle className="break-words">
                  {t('column.deleteTitle', { column: column.name })}
                </AlertDialogTitle>
                <AlertDialogDescription>{t('column.deleteText')}</AlertDialogDescription>
              </AlertDialogHeader>
              {deleteError && (
                <p role="alert" className="text-sm text-destructive">
                  {deleteError}
                </p>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                <Button variant="destructive" onClick={() => void confirmDelete()}>
                  {t('column.deleteButton')}
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
