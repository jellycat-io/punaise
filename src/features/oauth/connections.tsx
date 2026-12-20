import { Bot } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase.ts';

type Grant = {
  client_id: string;
  client_name: string;
  actions: string[];
  created_at: string;
  workspace: { name: string } | null;
};

/** The MCP clients this user authorized, per workspace, and the way to cut them off. */
export function Connections() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      supabase
        .from('mcp_grants')
        .select('client_id, client_name, actions, created_at, workspace:workspaces(name)')
        .order('created_at')
        .then(({ data, error: e }) => (e ? setError(e.message) : setGrants(data))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(clientId: string) {
    // The grant rows go first: RLS refuses the client at its next query, whatever tokens it holds.
    const { error: e } = await supabase.from('mcp_grants').delete().eq('client_id', clientId);
    if (e) return setError(e.message);
    // Then Supabase's own consent, which ends the client's sessions and refresh tokens.
    const revoked = await supabase.auth.oauth.revokeGrant({ clientId });
    if (revoked.error) setError(revoked.error.message);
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
      {error && <p className="text-sm text-destructive">{error}</p>}
      {grants?.length === 0 && <p className="text-sm text-muted-foreground">No client authorized.</p>}
      {clients.map(([clientId, name]) => (
        <section key={clientId} className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-medium">
              <Bot className="size-4 text-agent" /> {name}
            </h2>
            <Button variant="destructive" size="sm" onClick={() => void revoke(clientId)}>
              Revoke
            </Button>
          </div>
          <ul className="space-y-1 text-sm">
            {grants
              ?.filter((g) => g.client_id === clientId)
              .map((g) => (
                <li key={g.workspace?.name} className="flex flex-wrap items-center gap-1.5">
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
