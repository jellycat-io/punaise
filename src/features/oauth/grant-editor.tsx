// Connections' in-place edit of one client's grants: every workspace of the person's, each a
// group of the consent page's action checkboxes. A workspace with nothing ticked is removed.
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bone, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { useWorkspaces } from '@/app/workspaces.ts';
import { editClientGrants, type Grant, type GrantAction } from '@/db/grants.ts';
import { supabase } from '@/lib/supabase.ts';
import { toggle } from '@/lib/toggle.ts';
import { ActionCheckboxes } from './action-checkboxes.tsx';
import { ACTIONS } from './actions.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export function GrantEditor({
  clientId,
  clientName,
  grants,
  onSaved,
  onCancel,
}: {
  clientId: string;
  clientName: string;
  grants: Grant[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const listed = useWorkspaces();
  const workspaces = listed.workspaces;
  const [chosen, setChosen] = useState<Map<string, Set<GrantAction>>>(
    () => new Map(grants.map((g) => [g.workspace_id, new Set(g.actions)])),
  );
  const [failure, setError] = useState<string | null>(null);
  // The shell's list failing matters here only while nothing of it is listed.
  const error = failure ?? (workspaces === null ? listed.error : null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);

  // Without the workspaces there is nothing to tick, so focus goes to Cancel.
  const unlisted = workspaces === null && listed.error !== null;
  useEffect(() => {
    if (unlisted) cancel.current?.focus();
  }, [unlisted]);

  // Opening the editor moves focus to its first checkbox once the workspaces are there, or to
  // Cancel when there are none.
  // Once only: the shell's list may refetch while the person works in the editor.
  const first = workspaces?.[0]?.id;
  const listedYet = workspaces !== null;
  const focused = useRef(false);
  useEffect(() => {
    if (!listedYet || focused.current) return;
    focused.current = true;
    if (first) document.getElementById(`${id}-${first}-action-${ACTIONS[0]}`)?.focus();
    else cancel.current?.focus();
  }, [listedYet, first, id]);

  const kept = (workspaces ?? [])
    .map((w) => ({ workspaceId: w.id, actions: [...(chosen.get(w.id) ?? [])] }))
    .filter((g) => g.actions.length > 0);
  const empty = workspaces !== null && kept.length === 0;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (empty || busy) return;
    setBusy(true);
    try {
      await editClientGrants(supabase, clientId, kept);
      onSaved();
    } catch (e) {
      setBusy(false);
      setError(sayError(e));
    }
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      aria-label={t('grantEditor.label', { name: clientName })}
      className="space-y-4"
    >
      {workspaces === null && !error && (
        <Loading label={t('grantEditor.loading')} className="space-y-2">
          <Bone className="h-3 w-24" />
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="flex items-start gap-2">
              <Bone className="mt-0.5 size-4" />
              <div className="space-y-1">
                <Bone className="h-4 w-28" />
                <Bone className="h-4 w-48" />
              </div>
            </div>
          ))}
        </Loading>
      )}
      {workspaces?.map((w) => {
        const actions = chosen.get(w.id) ?? new Set<GrantAction>();
        return (
          <ActionCheckboxes
            key={w.id}
            idPrefix={`${id}-${w.id}`}
            className="space-y-2 rounded-lg border p-3"
            legend={
              <>
                {w.name}
                {actions.size === 0 && <span className="font-normal normal-case"> · {t('grantEditor.noAccess')}</span>}
              </>
            }
            selected={actions}
            onToggle={(a) => setChosen(new Map(chosen).set(w.id, toggle(actions, a)))}
          />
        );
      })}
      {workspaces !== null && (
        <p id={`${id}-note`} aria-live="polite" className="text-sm text-muted-foreground">
          {empty ? t('grantEditor.empty') : t('grantEditor.note')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button ref={cancel} type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('grantEditor.cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          // Not disabled while saving: a focused button that turns disabled drops focus to the page.
          disabled={empty || workspaces === null}
          aria-busy={busy}
          aria-describedby={empty ? `${id}-note` : undefined}
        >
          {t('grantEditor.save')}
          <span className="sr-only"> {t('grantEditor.saveFor', { name: clientName })}</span>
        </Button>
      </div>
    </form>
  );
}
