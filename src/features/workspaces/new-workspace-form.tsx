// Creating a workspace: one form for the dialogs of the sidebar and of an empty `/`, a name and an
// optional GitHub repository. A new workspace joins the shell's list and its board opens.
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { currentLocale, currentPath, navigate } from '@/app/navigation.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import {
  createWorkspace,
  renameWorkspace,
  repositoryFrom,
  setWorkspaceRepository,
  WORKSPACE_NAME_MAX,
} from '@/db/board.ts';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { followUp } from '@/lib/attempt.ts';
import { parseGithubRepository } from '@/domain/github-link.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';

type Fields = { name: string; repository: string | null };

/** What was refused, said next to the field it is about. */
type Refusal = { field: 'name' | 'repository'; message: string };

export function NewWorkspaceForm({ autoFocus, onCreated }: { autoFocus?: boolean; onCreated?: () => void }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { reload } = useWorkspaces();
  const [name, setName] = useState('');
  const [repository, setRepository] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const attempts = useAttempt<Fields>();
  const creating = useMutation({
    mutationFn: async (draft: Fields) => {
      const attempt = attempts.take(draft);
      const made = await createWorkspace(supabase, draft.name, draft.repository, currentLocale(), attempt.id);
      const change = followUp(draft, attempt.sent, { name: made.name, repository: made.repository });
      const renamed = change.name === undefined ? made : await renameWorkspace(supabase, made.id, change.name);
      const workspace =
        change.repository === undefined ? renamed : await setWorkspaceRepository(supabase, made.id, change.repository);
      attempts.settle();
      return workspace;
    },
  });
  const repositoryField = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), repository: useId(), hint: useId(), error: useId() };

  async function create(event: FormEvent) {
    event.preventDefault();
    if (repository.trim() !== '') {
      if (!parseGithubRepository(repository).ok) {
        setRefusal({ field: 'repository', message: t('repository.invalid') });
        repositoryField.current?.focus();
        return;
      }
    }
    try {
      const workspace = await creating.mutateAsync({
        name: name.trim(),
        repository: repositoryFrom(repository, 'create workspace'),
      });
      setName('');
      setRepository('');
      setRefusal(null);
      notifySuccess(t('newWorkspace.created', { name: workspace.name }));
      await reload();
      onCreated?.();
      // A signed-in `/` would only forward to the new board again, so the board takes its place.
      navigate(`/w/${workspace.id}`, { replace: currentPath() === '/' });
    } catch (e) {
      setRefusal({ field: 'name', message: sayError(e) });
    }
  }

  const error = (field: Refusal['field']) =>
    refusal?.field === field && (
      <p id={ids.error} role="alert" className="text-sm text-destructive">
        {refusal.message}
      </p>
    );
  const invalid = (field: Refusal['field']) => (refusal?.field === field ? true : undefined);

  return (
    <form className="space-y-4" onSubmit={(e) => void create(e)}>
      <div className="space-y-2">
        <Label htmlFor={ids.name}>{t('newWorkspace.name')}</Label>
        <Input
          id={ids.name}
          autoFocus={autoFocus}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            // Emptied, the name drops its attempt: what is typed next is a new workspace.
            if (!e.target.value.trim()) attempts.settle();
          }}
          placeholder="Marrow"
          required
          maxLength={WORKSPACE_NAME_MAX}
          aria-invalid={invalid('name')}
          aria-describedby={invalid('name') && ids.error}
        />
        {error('name')}
      </div>
      <div className="space-y-2">
        <Label htmlFor={ids.repository}>
          <Trans
            t={t}
            i18nKey="newWorkspace.repository"
            components={{ muted: <span className="font-normal text-muted-foreground" /> }}
          />
        </Label>
        <Input
          id={ids.repository}
          ref={repositoryField}
          value={repository}
          onChange={(e) => {
            setRepository(e.target.value);
            if (refusal?.field === 'repository') setRefusal(null);
          }}
          autoComplete="off"
          spellCheck={false}
          maxLength={2000}
          aria-invalid={invalid('repository')}
          aria-describedby={invalid('repository') ? `${ids.hint} ${ids.error}` : ids.hint}
        />
        <p id={ids.hint} className="text-sm text-muted-foreground">
          {t('repository.hint')}
        </p>
        {error('repository')}
      </div>
      <Button type="submit" disabled={creating.isPending}>
        {t('newWorkspace.create')}
      </Button>
    </form>
  );
}
