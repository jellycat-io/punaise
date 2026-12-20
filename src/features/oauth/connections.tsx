import { Bot } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTitle } from '@/app/title.ts';
import { listGrants, revokeClient, type Grant } from '@/db/grants.ts';
import { supabase } from '@/lib/supabase.ts';

/** The MCP clients this user authorized, per workspace, and the way to cut them off. */
export function Connections() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  useTitle('Connections');

  const load = useCallback(() => listGrants(supabase).then(setGrants, (e: Error) => setError(e.message)), []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(clientId: string, name: string) {
    try {
      await revokeClient(supabase, clientId);
      setError(null);
      setNotice(`${name} is revoked.`);
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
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
      <p role="status" className="sr-only">
        {notice}
      </p>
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
              <Bot className="size-4 text-agent" aria-hidden="true" /> {name}
            </h2>
            <Button variant="destructive" size="sm" onClick={() => void revoke(clientId, name)}>
              Revoke<span className="sr-only"> {name}</span>
            </Button>
          </div>
          <ul className="space-y-1 text-sm">
            {grants
              ?.filter((g) => g.client_id === clientId)
              .map((g) => (
                <li key={g.workspace_id} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{g.workspace?.name}</span>
                  {g.actions.map((a) => (
                    <Badge key={a} variant="secondary">
                      {a}
                    </Badge>
                  ))}
                </li>
              ))}
          </ul>
          <p className="font-mono text-xs text-muted-foreground">client_id {clientId}</p>
        </section>
      ))}
    </div>
  );
}
