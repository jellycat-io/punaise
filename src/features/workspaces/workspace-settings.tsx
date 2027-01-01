// A workspace's settings page (`/w/<id>/settings`): its name and GitHub repository, changed in
// place, the GitHub App's installations, its labels, and a danger zone that deletes it behind a
// dialog asking for the name. The labels and the history are any member's; the rest is a workspace owner's, and the
// database refuses anyone else (docs/decisions.md, "Workspaces").
import { ArrowLeft } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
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
import { Bone, Loading } from '@/components/loading';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AppLink } from '@/app/link.tsx';
import { navigate } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import {
  deleteWorkspace,
  listWorkspaces,
  myRole,
  NotFoundError,
  renameWorkspace,
  setWorkspaceRepository,
  WORKSPACE_NAME_MAX,
  type Workspace,
} from '@/db/board.ts';
import { parseGithubRepository } from '@/domain/github-link.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { GithubAppSettings } from './github-app-settings.tsx';
import { useLeaveGoneWorkspace } from './gone.ts';
import { WorkspaceHistory } from './history.tsx';
import { LabelSettings } from './label-settings.tsx';
import { PageFailed, PageNotFound } from '@/components/page-state.tsx';
import { useHeldFailure } from '@/query/held-failure.ts';
import { keys } from '@/query/keys.ts';
import { ShownError, useErrorMessage } from '@/lib/errors.ts';

type Loaded = { workspace: Workspace | null; owner: boolean };

/**
 * The workspace and whether the signed-in person owns it, read for this page rather than from the
 * shell's list, which may predate a workspace made or deleted in another tab. A null workspace:
 * deleted, or the person is not a member.
 */
function useWorkspace(workspaceId: string) {
  const { t } = useTranslation('settings');
  const client = useQueryClient();
  const queryKey = keys.settings(workspaceId);
  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<Loaded> => {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) throw new ShownError(t('workspaceSettings.signedOut'));
      const [workspaces, role] = await Promise.all([listWorkspaces(supabase), myRole(supabase, workspaceId, userId)]);
      return { workspace: workspaces.find((w) => w.id === workspaceId) ?? null, owner: role === 'owner' };
    },
  });
  const set = (workspace: Workspace | null) =>
    client.setQueryData<Loaded>(queryKey, (loaded) => (loaded ? { ...loaded, workspace } : loaded));
  // Whether the workspace was there on the first load: a link to one that is not (or not the
  // person's) says so, where one that goes while the page is open makes the page leave.
  const [existed, setExisted] = useState<boolean | null>(null);
  if (existed === null && query.data) setExisted(query.data.workspace !== null);
  return {
    loaded: query.data ?? null,
    notFound: existed === false,
    // A failed refetch keeps the page and its forms; only a page with nothing loaded says so.
    failure: useHeldFailure(query.error && !query.data ? query.error : null, query.isFetching, workspaceId),
    retry: () => client.refetchQueries({ queryKey }),
    /** The name or repository a form saved, without a second load. */
    renamed: (workspace: Workspace) => {
      set(workspace);
      void client.invalidateQueries({ queryKey: keys.history(workspaceId) });
    },
    /** A write found the workspace gone, or no longer the person's to change: the page leaves. */
    vanished: () => set(null),
  };
}

export function WorkspaceSettings({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation('settings');
  const { loaded, notFound, failure, retry, renamed, vanished } = useWorkspace(workspaceId);
  const workspace = loaded?.workspace ?? null;
  useLeaveGoneWorkspace(loaded !== null && workspace === null && !notFound);
  useTitle(...(notFound || failure ? [false as const] : [t('workspaceSettings.title'), workspace?.name]));

  if (notFound) return <PageNotFound signedIn />;
  if (failure) return <PageFailed error={failure} onRetry={retry} />;

  return (
    <div className="mx-auto w-full max-w-xl space-y-8 px-4 py-10">
      <div className="space-y-3">
        <AppLink
          to={`/w/${workspaceId}`}
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ml-2.5 text-muted-foreground' })}
        >
          <ArrowLeft aria-hidden="true" /> {t('workspaceSettings.back')}
        </AppLink>
        <h1 className="text-lg font-semibold break-words">
          {t('workspaceSettings.title')}
          <span className="sr-only">,</span>
          {workspace && <span className="block text-sm font-normal text-muted-foreground">{workspace.name}</span>}
        </h1>
      </div>
      {!workspace || !loaded ? (
        <Loading label={t('workspaceSettings.loading')} className="space-y-8">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-3">
              <Bone className="h-4 w-28" />
              <Bone className="h-9 w-full" />
              <Bone className="h-8 w-20" />
            </div>
          ))}
        </Loading>
      ) : loaded.owner ? (
        <>
          <RenameForm workspace={workspace} onRenamed={renamed} onVanished={vanished} />
          <RepositoryForm workspace={workspace} onSaved={renamed} onVanished={vanished} />
          <GithubAppSettings workspaceId={workspace.id} repository={workspace.repository} />
          <LabelSettings workspaceId={workspace.id} />
          <WorkspaceHistory workspace={workspace} />
          <DangerZone workspace={workspace} onVanished={vanished} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('workspaceSettings.ownerOnly')}</p>
          <LabelSettings workspaceId={workspace.id} />
          <WorkspaceHistory workspace={workspace} />
        </>
      )}
    </div>
  );
}

/**
 * A field that starts at `saved` and follows it when someone else changes it, unless the person has
 * typed something else meanwhile.
 */
function useSavedField(saved: string) {
  const [field, setField] = useState({ value: saved, saved });
  const current = field.saved === saved ? field : { value: field.value === field.saved ? saved : field.value, saved };
  if (current !== field) setField(current);
  return [current.value, (value: string) => setField({ value, saved })] as const;
}

function RenameForm(props: {
  workspace: Workspace;
  onRenamed: (workspace: Workspace) => void;
  onVanished: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { workspace, onRenamed } = props;
  const { reload } = useWorkspaces();
  const [name, setName] = useSavedField(workspace.name);
  const [error, setError] = useState<string | null>(null);
  const renaming = useMutation({ mutationFn: (next: string) => renameWorkspace(supabase, workspace.id, next) });
  const ids = { heading: useId(), name: useId(), error: useId() };

  async function rename(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (renaming.isPending) return;
    if (!next) return setError(t('workspaceSettings.nameRequired'));
    if (next === workspace.name) {
      setName(next);
      return setError(null);
    }
    try {
      const renamed = await renaming.mutateAsync(next);
      setName(renamed.name);
      setError(null);
      onRenamed(renamed);
      notifySuccess(t('workspaceSettings.renamed', { name: renamed.name }));
      await reload();
    } catch (e) {
      if (e instanceof NotFoundError) props.onVanished();
      else setError(sayError(e));
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="space-y-3">
      <h2 id={ids.heading} className="text-sm font-semibold">
        {t('workspaceSettings.name')}
      </h2>
      <form className="space-y-2" onSubmit={(e) => void rename(e)}>
        <Label htmlFor={ids.name} className="sr-only">
          {t('workspaceSettings.nameLabel')}
        </Label>
        <div className="flex gap-2">
          <Input
            id={ids.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={WORKSPACE_NAME_MAX}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? ids.error : undefined}
          />
          {/* Kept enabled while saving, so focus never drops to the page. */}
          <Button type="submit">{t('workspaceSettings.rename')}</Button>
        </div>
        {error && (
          <p id={ids.error} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}

function RepositoryForm(props: {
  workspace: Workspace;
  onSaved: (workspace: Workspace) => void;
  onVanished: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { workspace, onSaved } = props;
  const [value, setValue] = useSavedField(workspace.repository ?? '');
  const [error, setError] = useState<string | null>(null);
  const saving = useMutation({
    mutationFn: (repository: string | null) => setWorkspaceRepository(supabase, workspace.id, repository),
  });
  const field = useRef<HTMLInputElement>(null);
  const ids = { heading: useId(), field: useId(), hint: useId(), error: useId() };

  async function save(next: string) {
    if (saving.isPending) return;
    const parsed = next.trim() === '' ? null : parseGithubRepository(next);
    if (parsed && !parsed.ok) {
      setError(t('repository.invalid'));
      field.current?.focus();
      return;
    }
    const repository = parsed ? parsed.repository : null;
    if (repository === workspace.repository) {
      setValue(repository ?? '');
      return setError(null);
    }
    try {
      const saved = await saving.mutateAsync(repository);
      setValue(saved.repository ?? '');
      setError(null);
      onSaved(saved);
      notifySuccess(
        saved.repository
          ? t('workspaceSettings.repositorySet', { repository: saved.repository })
          : t('workspaceSettings.repositoryCleared'),
      );
    } catch (e) {
      if (e instanceof NotFoundError) props.onVanished();
      else setError(sayError(e));
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="space-y-3">
      <h2 id={ids.heading} className="text-sm font-semibold">
        {t('repository.label')}
      </h2>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(value);
        }}
      >
        <Label htmlFor={ids.field} className="sr-only">
          {t('repository.label')}
        </Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id={ids.field}
            ref={field}
            className="min-w-0 flex-1 basis-48"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            autoComplete="off"
            spellCheck={false}
            maxLength={2000}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${ids.hint} ${ids.error}` : ids.hint}
          />
          <div className="flex gap-2">
            {/* Kept enabled while saving, so focus never drops to the page. */}
            <Button type="submit">{t('workspaceSettings.save')}</Button>
            {workspace.repository && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  // The button goes once the repository is cleared; focus waits in the field.
                  field.current?.focus();
                  void save('');
                }}
              >
                {t('workspaceSettings.clear')}
              </Button>
            )}
          </div>
        </div>
        <p id={ids.hint} className="text-sm text-muted-foreground">
          {t('repository.hint')}
        </p>
        {error && (
          <p id={ids.error} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}

function DangerZone({ workspace, onVanished }: { workspace: Workspace; onVanished: () => void }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { reload } = useWorkspaces();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const deleting = useMutation({ mutationFn: () => deleteWorkspace(supabase, workspace.id) });
  // Once the workspace is gone, the page it was on goes too: focus moves to the workspace `/` opens.
  const deleted = useRef(false);
  // The dialog asks for typing first; Delete stays harmless until the name matches.
  const confirmField = useRef<HTMLInputElement>(null);
  const ids = { heading: useId(), confirm: useId(), error: useId() };

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (deleting.isPending) return;
    if (typed.trim() !== workspace.name) {
      setError(t('danger.mismatch'));
      return;
    }
    try {
      await deleting.mutateAsync();
      deleted.current = true;
      setOpen(false);
      notifySuccess(t('danger.deleted', { name: workspace.name }));
      // The list drops it before `/` picks a workspace to open; replaced, since the settings of a
      // deleted workspace are not a page to come back to. A person who moved on meanwhile stays.
      const from = location.pathname;
      await reload();
      if (location.pathname === from) navigate('/', { replace: true });
    } catch (e) {
      if (e instanceof NotFoundError) {
        setOpen(false);
        onVanished();
      } else setError(sayError(e));
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="space-y-3 rounded-xl border border-destructive/40 p-4">
      <h2 id={ids.heading} className="text-sm font-semibold text-destructive">
        {t('danger.heading')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('danger.text')}</p>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        {t('danger.delete')}
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setTyped('');
            setError(null);
          }
          setOpen(next);
        }}
      >
        <AlertDialogContent initialFocus={confirmField} finalFocus={() => !deleted.current}>
          <form className="grid gap-6" onSubmit={(e) => void confirm(e)}>
            <AlertDialogHeader>
              <AlertDialogTitle className="break-words">
                {t('danger.confirmTitle', { name: workspace.name })}
              </AlertDialogTitle>
              <AlertDialogDescription>{t('danger.confirmText')}</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-2">
              <Label htmlFor={ids.confirm} className="block break-words">
                <Trans
                  t={t}
                  i18nKey="danger.confirmLabel"
                  values={{ name: workspace.name }}
                  components={{ name: <span className="font-semibold" /> }}
                />
              </Label>
              <Input
                id={ids.confirm}
                ref={confirmField}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? ids.error : undefined}
              />
              {error && (
                <p id={ids.error} role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">{t('danger.cancel')}</AlertDialogCancel>
              <Button type="submit" variant="destructive">
                {t('danger.delete')}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
