import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { listWorkspaces, type Workspace } from '@/db/board.ts';
import { supabase } from '@/lib/supabase.ts';
import { ACTIONS, type GrantAction } from './actions.ts';

function toggle<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

type Details = { authorizationId: string; clientId: string; clientName: string; redirectUri: string };

/**
 * Supabase's OAuth server sends an MCP client's user here. The grants are written before the
 * approval, so the first token the client gets is already limited to them.
 */
export function Consent({ authorizationId }: { authorizationId: string | null }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [actions, setActions] = useState<Set<GrantAction>>(new Set(['read', 'comment', 'move']));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authorizationId) return;
    void (async () => {
      // Reading the details also binds this authorization to the signed-in user.
      const { data, error: e } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      if (e) return setError(e.message);
      // Already consented earlier: Supabase hands back the client's redirect straight away.
      if (!('client' in data)) {
        location.assign(data.redirect_url);
        return;
      }
      setDetails({
        authorizationId,
        clientId: data.client.id,
        clientName: data.client.name,
        redirectUri: data.redirect_uri,
      });
      const ws = await listWorkspaces(supabase);
      setWorkspaces(ws);
      if (ws.length === 1 && ws[0]) setChosen(new Set([ws[0].id]));
    })();
  }, [authorizationId]);

  if (!authorizationId) return <p className="p-8 text-sm text-destructive">This page needs an authorization id.</p>;
  if (error) return <p className="p-8 text-sm text-destructive">{error}</p>;
  if (!details) return <p className="p-8 text-sm text-muted-foreground">Loading…</p>;

  async function approve() {
    if (!details) return;
    setBusy(true);
    const { error: grantError } = await supabase.rpc('set_client_grants', {
      client: details.clientId,
      client_name: details.clientName,
      workspaces: [...chosen],
      actions: [...actions],
    });
    if (grantError) {
      setBusy(false);
      return setError(grantError.message);
    }
    const { error: e } = await supabase.auth.oauth.approveAuthorization(details.authorizationId);
    if (e) {
      setBusy(false);
      setError(e.message);
    }
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-md space-y-6 rounded-xl border bg-card p-6">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 text-agent" />
        <div>
          <h1 className="font-semibold">Authorize {details.clientName}</h1>
          <p className="text-sm text-muted-foreground">
            It will act as you, only on the workspaces and actions you tick. Everything it does shows on the board as
            “via {details.clientName}”. You can revoke it at any time in Connections.
          </p>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">Workspaces</legend>
        {workspaces.length === 0 && <p className="text-sm text-muted-foreground">Create a workspace first.</p>}
        {workspaces.map((w) => (
          <label key={w.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={chosen.has(w.id)} onChange={() => setChosen(toggle(chosen, w.id))} />
            {w.name}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">Actions</legend>
        {ACTIONS.map((a) => (
          <label key={a.value} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={actions.has(a.value)}
              onChange={() => setActions(toggle(actions, a.value))}
            />
            <span className="font-medium">{a.label}</span>
            <span className="text-muted-foreground">{a.hint}</span>
          </label>
        ))}
      </fieldset>

      <p className="text-xs break-all text-muted-foreground">Returns to {details.redirectUri}</p>
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void supabase.auth.oauth.denyAuthorization(details.authorizationId)}
        >
          Deny
        </Button>
        <Button disabled={busy || chosen.size === 0 || actions.size === 0} onClick={() => void approve()}>
          Authorize
        </Button>
      </div>
    </div>
  );
}
