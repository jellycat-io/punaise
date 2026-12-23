import { useCallback, useEffect, useRef, useState } from 'react';
import { ClientIcon } from '@/components/client-badge.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTitle } from '@/app/title.ts';
import { listGrants, revokeClient, type Grant } from '@/db/grants.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { ACTION_LABELS } from './actions.ts';
import { GrantEditor } from './grant-editor.tsx';

/** The MCP clients this user authorized, per workspace, and the way to cut them off. */
export function Connections() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // The client whose Change access button takes focus when it next mounts: once its editor
  // closes, saved or cancelled, keyboard and screen-reader users stay where they were.
  const focusAfter = useRef<string | null>(null);
  useTitle('Connections');

  const load = useCallback(() => listGrants(supabase).then(setGrants, (e: Error) => setError(e.message)), []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(clientId: string, name: string) {
    try {
      await revokeClient(supabase, clientId);
      setError(null);
      notifySuccess(`${name} is revoked.`);
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  function close(clientId: string) {
    focusAfter.current = clientId;
    setEditing(null);
  }

  async function saved(clientId: string, name: string) {
    notifySuccess(`${name}'s access is saved.`);
    await load();
    close(clientId);
  }

  const clients = [...new Map((grants ?? []).map((g) => [g.client_id, g.client_name])).entries()];

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 px-4 py-10">
      <div>
        <h1 className="text-lg font-semibold">Connections</h1>
        <p className="text-sm text-muted-foreground">
          MCP clients you authorized. Each one sees only the workspaces and actions listed here.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {grants === null && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      )}
      {grants?.length === 0 && <p className="text-sm text-muted-foreground">No client authorized.</p>}
      {clients.map(([clientId, name]) => (
        <section key={clientId} aria-label={name} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-medium">
              <ClientIcon name={name} /> {name}
            </h2>
            <Button variant="destructive" size="sm" onClick={() => void revoke(clientId, name)}>
              Revoke<span className="sr-only"> {name}</span>
            </Button>
          </div>
          {editing === clientId ? (
            <GrantEditor
              clientId={clientId}
              clientName={name}
              grants={grants?.filter((g) => g.client_id === clientId) ?? []}
              onSaved={() => void saved(clientId, name)}
              onCancel={() => close(clientId)}
            />
          ) : (
            <>
              <ul className="space-y-1 text-sm">
                {grants
                  ?.filter((g) => g.client_id === clientId)
                  .map((g) => (
                    <li key={g.workspace_id} className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{g.workspace?.name}</span>
                      {g.actions.map((a) => (
                        <Badge key={a} variant="secondary">
                          {ACTION_LABELS[a]}
                        </Badge>
                      ))}
                    </li>
                  ))}
              </ul>
              <Button
                ref={(el) => {
                  if (el && focusAfter.current === clientId) {
                    focusAfter.current = null;
                    el.focus();
                  }
                }}
                variant="outline"
                size="sm"
                onClick={() => setEditing(clientId)}
              >
                Change access<span className="sr-only"> for {name}</span>
              </Button>
            </>
          )}
          <p className="font-mono text-xs text-muted-foreground">client_id {clientId}</p>
        </section>
      ))}
    </div>
  );
}
