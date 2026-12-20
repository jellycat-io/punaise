import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createWorkspace, listWorkspaces, type Workspace } from '@/db/board.ts';
import { navigate } from '@/app/navigation.ts';
import { supabase } from '@/lib/supabase.ts';

export function WorkspaceList() {
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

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
      <ul className="space-y-2">
        {workspaces?.map((w) => (
          <li key={w.id}>
            <a
              href={`/w/${w.id}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/w/${w.id}`);
              }}
              className="block rounded-lg border bg-card px-4 py-3 font-medium hover:border-primary"
            >
              {w.name}
            </a>
          </li>
        ))}
        {workspaces?.length === 0 && <li className="text-sm text-muted-foreground">No workspace yet.</li>}
      </ul>
      <form className="flex gap-2" onSubmit={(e) => void create(e)}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Marrow" required maxLength={80} />
        <Button type="submit">New workspace</Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
