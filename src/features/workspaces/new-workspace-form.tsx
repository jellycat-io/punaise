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
import { createWorkspace, repositoryFrom, WORKSPACE_NAME_MAX } from '@/db/board.ts';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { madeBefore } from '@/lib/attempt.ts';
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
  const { t: tc } = useTranslation('common');
  const { reload } = useWorkspaces();
  const [name, setName] = useState('');
  const [repository, setRepository] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const attempts = useAttempt<Fields>();
  const creating = useMutation({
    mutationFn: async (draft: Fields) => {
      const attempt = attempts.take(draft);
      const workspace = await createWorkspace(supabase, draft.name, draft.repository, currentLocale(), attempt.id);
      attempts.settle();
      // A retry that found the first try's workspace leaves it as it is: what was typed since stays
      // in the form, to create as a workspace of its own.
      return {
        workspace,
        earlier: madeBefore(draft, attempt.sent, { name: workspace.name, repository: workspace.repository }),
      };
    },
  });
  const repositoryField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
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
      const { workspace, earlier } = await creating.mutateAsync({
        name: name.trim(),
        repository: repositoryFrom(repository, 'create workspace'),
      });
      if (earlier) {
        setRefusal(null);
        notifySuccess(tc('earlierAdded'));
        // Create was disabled while the request ran: focus goes back to the name the message is about.
        nameField.current?.focus();
        return void reload();
      }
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
          ref={nameField}
          autoFocus={autoFocus}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            // Emptied, the name drops its attempt: what is typed next is a new workspace.
            if (!e.target.value.trim()) attempts.settle();
          }}
          placeholder={t('newWorkspace.namePlaceholder')}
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
