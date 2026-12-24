// A signed-in `/`: it opens the last workspace opened, else the first, in place of itself, so Back
// never returns to it. An account with no workspace sees one line and Create workspace.
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { pickWorkspace, rememberedWorkspace } from '@/app/last-workspace.ts';
import { navigate } from '@/app/navigation.ts';
import { boardPath } from '@/app/routes.ts';
import { useTitle } from '@/app/title.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { NewWorkspaceForm } from './new-workspace-form.tsx';

/** `onForward` runs just before `/` replaces itself with a board, unless the person asked for a retry. */
export function Home({ userId, onForward }: { userId: string; onForward: (workspaceId: string) => void }) {
  const { t } = useTranslation('settings');
  const { workspaces, error, reload } = useWorkspaces();
  // Set once a load that started here has answered: the list then counts as it is now, so a
  // workspace made in another tab, or one just deleted, is taken into account.
  const [fresh, setFresh] = useState(false);
  // A retry is the person's own action: a board it opens gets focus like a navigation, and an
  // empty state it lands on takes focus from the button it removed.
  const retrying = useRef(false);
  const [retried, setRetried] = useState(false);
  const [creating, setCreating] = useState(false);
  const created = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void reload().finally(() => setFresh(true));
  }, [reload]);

  // Never from a list whose last load failed: it may still hold a workspace that went.
  const target = fresh && workspaces && !error ? pickWorkspace(workspaces, rememberedWorkspace(userId)) : null;
  useEffect(() => {
    if (!target) return;
    if (!retrying.current) onForward(target);
    navigate(boardPath(target), { replace: true });
  }, [target, onForward]);

  const empty = fresh && !error && workspaces?.length === 0;
  useTitle(error ? t('home.notLoadedTitle') : empty ? t('home.emptyTitle') : null);
  // A retry that failed again keeps its button, and focus with it.
  useEffect(() => {
    if (retried && empty) heading.current?.focus();
  }, [retried, empty]);

  if (error)
    return (
      <div className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <h1 className="text-lg font-semibold">{t('home.notLoaded')}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              retrying.current = true;
              void reload().finally(() => setRetried(true));
            }}
          >
            {t('workspaces.reload')}
          </Button>
        </div>
      </div>
    );
  if (!empty)
    return (
      <Loading label={t('home.opening')} className="mx-auto w-full max-w-xl px-4 py-10">
        {null}
      </Loading>
    );

  return (
    <div className="mx-auto flex w-full max-w-xl flex-wrap items-center gap-3 px-4 py-10">
      <h1 ref={heading} tabIndex={-1} className="text-sm outline-none">
        {t('home.empty')}
      </h1>
      <Button
        ref={createButton}
        size="sm"
        onClick={() => {
          created.current = false;
          setCreating(true);
        }}
      >
        <Plus aria-hidden="true" /> {t('home.create')}
      </Button>
      <Dialog open={creating} onOpenChange={setCreating}>
        {/* Named, not `true`: the form's autoFocus takes focus before the dialog records where it came from. */}
        <DialogContent finalFocus={() => (created.current ? false : createButton.current)}>
          <DialogHeader>
            <DialogTitle>{t('newWorkspace.title')}</DialogTitle>
            <DialogDescription>{t('newWorkspace.description')}</DialogDescription>
          </DialogHeader>
          <NewWorkspaceForm
            autoFocus
            onCreated={() => {
              created.current = true;
              setCreating(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
