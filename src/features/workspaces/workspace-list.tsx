import { useEffect, useId } from 'react';
import { Bone, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { AppLink } from '@/app/link.tsx';
import { useTitle } from '@/app/title.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { NewWorkspaceForm } from './new-workspace-form.tsx';

export function WorkspaceList() {
  const { workspaces, error, reload } = useWorkspaces();
  const newId = useId();
  useTitle('Workspaces');
  // Visiting the page fetches the list again, so a workspace made in another tab shows.
  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 px-4 py-10">
      <h1 className="text-lg font-semibold">Workspaces</h1>
      {workspaces === null && !error && (
        <Loading label="Loading the workspaces" className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden="true" className="rounded-lg border bg-card px-4 py-3">
              <Bone className="h-5 w-40" />
            </div>
          ))}
        </Loading>
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={() => void reload()}>
            Load the workspaces again
          </Button>
        </div>
      )}
      <ul className="space-y-2">
        {workspaces?.map((w) => (
          <li key={w.id}>
            <AppLink
              to={`/w/${w.id}`}
              className="block rounded-lg border bg-card px-4 py-3 font-medium break-words hover:border-primary"
            >
              {w.name}
            </AppLink>
          </li>
        ))}
        {workspaces?.length === 0 && <li className="text-sm text-muted-foreground">No workspace yet.</li>}
      </ul>
      <section aria-labelledby={newId} className="space-y-3">
        <h2 id={newId} className="text-sm font-semibold">
          New workspace
        </h2>
        <NewWorkspaceForm />
      </section>
    </div>
  );
}
