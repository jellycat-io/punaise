// The workspace settings' Labels section: the palette, each label renamed, recoloured or deleted
// in place, and a form for a new one. Any member may change it on the web (board management);
// deleting asks first and names how many cards carry the label.
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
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
import { Bone, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  countLabelUses,
  deleteLabel,
  LABEL_NAME_MAX,
  listLabels,
  updateLabel,
  type Label as LabelRow,
  type LabelColor,
} from '@/db/board.ts';
import { LabelChip } from '@/features/board/label-chip.tsx';
import { ColorMenu, NewLabelForm } from '@/features/board/label-form.tsx';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { useWorkspaceWrite } from '@/query/board.ts';
import { keys } from '@/query/keys.ts';

export function LabelSettings({ workspaceId }: { workspaceId: string }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  // Under the workspace's key: every write's refresh reads it again, from the board's tab too.
  const query = useQuery({ queryKey: keys.labels(workspaceId), queryFn: () => listLabels(supabase, workspaceId) });
  const labels = query.data ?? null;
  const [failure, setError] = useState<string | null>(null);
  const error = failure ?? (query.error ? sayError(query.error) : null);
  const heading = useId();
  // Where focus goes once a deleted label's row has gone.
  const newName = useRef<HTMLInputElement>(null);

  return (
    <section aria-labelledby={heading} className="space-y-3">
      <h2 id={heading} className="text-sm font-semibold">
        {t('labels.heading')}
      </h2>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {labels === null ? (
        <Loading label={t('labels.loading')} className="divide-y rounded-xl border">
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="flex items-center gap-3 px-4 py-3">
              <Bone className="h-5 w-20 rounded-full" />
              <Bone className="ml-auto h-8 w-8" />
            </div>
          ))}
        </Loading>
      ) : labels.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('labels.empty')}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {labels.map((label) => (
            <LabelRowItem
              key={label.id}
              label={label}
              onWritten={(said) => {
                setError(null);
                announceSuccess(said);
              }}
              onError={setError}
              onDeleted={() => requestAnimationFrame(() => newName.current?.focus())}
            />
          ))}
        </ul>
      )}
      <h3 className="text-sm font-medium">{t('labels.new')}</h3>
      <NewLabelForm
        workspaceId={workspaceId}
        nameRef={newName}
        onCreated={(label) => announceSuccess(t('labels.created', { name: label.name }))}
      />
    </section>
  );
}

function LabelRowItem(props: {
  label: LabelRow;
  /** Called once a change is written, before the list reads it back. */
  onWritten: (said: string) => void;
  onError: (message: string) => void;
  onDeleted: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { label } = props;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(label.name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uses, setUses] = useState<number | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  // Deleted: the row goes, so the dialog does not hand focus back to it.
  const deleted = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const ids = { field: useId(), error: useId() };
  const { write } = useWorkspaceWrite(label.workspace_id);

  async function rename(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setRenameError(t('labels.nameRequired'));
    if (next === label.name) return stopRenaming();
    try {
      await write(async () => {
        await updateLabel(supabase, label.id, { name: next });
        stopRenaming();
        props.onWritten(t('labels.renamed', { name: label.name, next }));
      });
    } catch (e) {
      setRenameError(sayError(e));
    }
  }

  function stopRenaming() {
    setRenaming(false);
    setRenameError(null);
    requestAnimationFrame(() => renameButton.current?.focus());
  }

  async function recolour(color: LabelColor) {
    try {
      await write(async () => {
        await updateLabel(supabase, label.id, { color });
        props.onWritten(t('labels.recoloured', { name: label.name, color: t(`labels.colors.${color}`) }));
      });
    } catch (e) {
      props.onError(sayError(e));
    }
  }

  async function askDelete() {
    setUses(null);
    setDeleting(true);
    try {
      setUses(await countLabelUses(supabase, label.id));
    } catch (e) {
      props.onError(sayError(e));
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-2 p-3">
      {renaming ? (
        <form className="flex min-w-0 flex-1 basis-60 flex-wrap gap-2" onSubmit={(e) => void rename(e)}>
          <Label htmlFor={ids.field} className="sr-only">
            {t('labels.newName', { name: label.name })}
          </Label>
          <Input
            id={ids.field}
            ref={field}
            autoFocus
            className="min-w-0 flex-1 basis-32"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setRenameError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setName(label.name);
                stopRenaming();
              }
            }}
            maxLength={LABEL_NAME_MAX}
            autoComplete="off"
            aria-invalid={renameError ? true : undefined}
            aria-describedby={renameError ? ids.error : undefined}
          />
          <Button type="submit">{t('labels.save')}</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setName(label.name);
              stopRenaming();
            }}
          >
            {t('labels.cancel')}
          </Button>
          {renameError && (
            <p id={ids.error} role="alert" className="w-full text-sm text-destructive">
              {renameError}
            </p>
          )}
        </form>
      ) : (
        <>
          <span className="min-w-0 flex-1 basis-32">
            <LabelChip label={label} />
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              ref={renameButton}
              variant="outline"
              size="sm"
              onClick={() => {
                setName(label.name);
                setRenaming(true);
              }}
            >
              {t('labels.rename')}
              <span className="sr-only"> {label.name}</span>
            </Button>
            <ColorMenu
              value={label.color}
              onChange={(color) => void recolour(color)}
              name={t('labels.colour', { name: label.name })}
            />
            <Button variant="outline" size="sm" onClick={() => void askDelete()}>
              {t('labels.delete')}
              <span className="sr-only"> {label.name}</span>
            </Button>
          </div>
        </>
      )}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent finalFocus={() => !deleted.current}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{t('labels.deleteTitle', { name: label.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {uses === null
                ? t('labels.counting')
                : uses === 0
                  ? t('labels.unused')
                  : t('labels.uses', { count: uses })}{' '}
              {t('labels.final')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('labels.cancel')}</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                void (async () => {
                  try {
                    await write(async () => {
                      await deleteLabel(supabase, label.id);
                      deleted.current = true;
                      setDeleting(false);
                      props.onWritten(t('labels.deleted', { name: label.name }));
                    });
                    props.onDeleted();
                  } catch (e) {
                    setDeleting(false);
                    props.onError(sayError(e));
                  }
                })();
              }}
            >
              {t('labels.deleteLabel')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
