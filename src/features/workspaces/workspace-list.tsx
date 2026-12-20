import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AppLink } from '@/app/link.tsx';
import { navigate } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { createWorkspace, listWorkspaces, type Workspace } from '@/db/board.ts';
import { supabase } from '@/lib/supabase.ts';

export function WorkspaceList() {
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const errorId = useId();
  useTitle('Workspaces');

  useEffect(() => {
    listWorkspaces(supabase).then(setWorkspaces, (e: Error) => setError(e.message));
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    try {
      const workspace = await createWorkspace(supabase, name.trim());
      navigate(`/w/${workspace.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 px-4 py-10">
      <h1 className="text-lg font-semibold">Workspaces</h1>
      {workspaces === null && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      )}
      <ul className="space-y-2">
        {workspaces?.map((w) => (
          <li key={w.id}>
            <AppLink
              to={`/w/${w.id}`}
              className="block rounded-lg border bg-card px-4 py-3 font-medium hover:border-primary"
            >
              {w.name}
            </AppLink>
          </li>
        ))}
        {workspaces?.length === 0 && <li className="text-sm text-muted-foreground">No workspace yet.</li>}
      </ul>
      <form className="space-y-2" onSubmit={(e) => void create(e)}>
        <Label htmlFor={nameId}>New workspace</Label>
        <div className="flex gap-2">
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Marrow"
            required
            maxLength={80}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <Button type="submit">Create</Button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
