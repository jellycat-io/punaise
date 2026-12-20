// Creating a workspace: one form for the home page and the sidebar's dialog. A new workspace
// joins the shell's list and its board opens.
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { navigate } from '@/app/navigation.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { createWorkspace } from '@/db/board.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';

export function NewWorkspaceForm({ autoFocus, onCreated }: { autoFocus?: boolean; onCreated?: () => void }) {
  const { reload } = useWorkspaces();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const errorId = useId();

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const workspace = await createWorkspace(supabase, name.trim());
      setName('');
      setError(null);
      notifySuccess(`Created ${workspace.name}.`);
      await reload();
      onCreated?.();
      navigate(`/w/${workspace.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-2" onSubmit={(e) => void create(e)}>
      <Label htmlFor={nameId}>Name</Label>
      <div className="flex gap-2">
        <Input
          id={nameId}
          autoFocus={autoFocus}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Marrow"
          required
          maxLength={80}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <Button type="submit" disabled={busy}>
          Create
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
