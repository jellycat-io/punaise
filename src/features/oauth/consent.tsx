import { Plug } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Bone, BoneLines, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useTitle } from '@/app/title.ts';
import { listWorkspaces, type Workspace } from '@/db/board.ts';
import { setClientGrants, type GrantAction } from '@/db/grants.ts';
import { supabase } from '@/lib/supabase.ts';
import { toggle } from '@/lib/toggle.ts';
import { ActionCheckboxes } from './action-checkboxes.tsx';
import { DEFAULT_ACTIONS } from './actions.ts';

type Details = { authorizationId: string; clientId: string; clientName: string; redirectUri: string };

/**
 * Supabase's OAuth server sends an MCP client's user here. The grants are written before the
 * approval, so the first token the client gets is already limited to them. The client's name is
 * self-declared at registration, so the page quotes it as a claim and styles every name alike:
 * no known name gets a mark or colour here (docs/decisions.md, "Client colours after consent, no marks").
 */
export function Consent({ authorizationId }: { authorizationId: string | null }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [actions, setActions] = useState<Set<GrantAction>>(new Set(DEFAULT_ACTIONS));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  useTitle('Authorize an MCP client');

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
      let ws: Workspace[];
      try {
        ws = await listWorkspaces(supabase);
      } catch (failure) {
        return setError((failure as Error).message);
      }
      setWorkspaces(ws);
      if (ws.length === 1 && ws[0]) setChosen(new Set([ws[0].id]));
    })();
  }, [authorizationId]);

  if (!authorizationId)
    return (
      <p role="alert" className="p-8 text-sm text-destructive">
        This page needs an authorization id.
      </p>
    );
  if (error && !details)
    return (
      <p role="alert" className="p-8 text-sm text-destructive">
        {error}
      </p>
    );
  if (!details)
    return (
      <Loading
        label="Loading the authorization"
        className="mx-auto mt-16 w-full max-w-md space-y-6 rounded-xl border bg-card p-6"
      >
        <div className="flex items-start gap-3">
          <Bone className="size-5 shrink-0" />
          <div className="flex-1 space-y-3">
            <Bone className="h-5 w-48" />
            <BoneLines count={3} />
          </div>
        </div>
        {[2, 4].map((rows, i) => (
          <div key={i} aria-hidden="true" className="space-y-2">
            <Bone className="h-3 w-24" />
            {Array.from({ length: rows }, (_, r) => (
              <div key={r} className="flex items-start gap-2">
                <Bone className="mt-0.5 size-4" />
                <div className="space-y-1">
                  <Bone className="h-4 w-28" />
                  {i === 1 && <Bone className="h-4 w-48" />}
                </div>
              </div>
            ))}
          </div>
        ))}
        <div className="flex justify-end gap-2">
          <Bone className="h-9 w-20" />
          <Bone className="h-9 w-24" />
        </div>
      </Loading>
    );

  const incomplete = chosen.size === 0 || actions.size === 0;

  async function deny() {
    if (!details) return;
    setBusy(true);
    const { error: e } = await supabase.auth.oauth.denyAuthorization(details.authorizationId);
    if (!e) return;
    setBusy(false);
    setError(e.message);
  }

  async function approve() {
    if (!details) return;
    setBusy(true);
    try {
      await setClientGrants(supabase, {
        clientId: details.clientId,
        clientName: details.clientName,
        workspaceIds: [...chosen],
        actions: [...actions],
      });
      const { error: e } = await supabase.auth.oauth.approveAuthorization(details.authorizationId);
      if (e) throw e;
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-md space-y-6 rounded-xl border bg-card p-6">
      <div className="flex items-start gap-3">
        <Plug className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 space-y-2 wrap-anywhere">
          <h1 className="font-semibold">Authorize an MCP client</h1>
          <p className="text-sm">
            A client that calls itself <q className="font-medium">{details.clientName}</q> is asking for access. Any app
            can pick that name, so authorize it only if you just connected it yourself.
          </p>
          <p className="text-sm text-muted-foreground">
            It will act as you, only on the workspaces and actions you tick. Everything it does shows on the board as
            “via {details.clientName}”. You can revoke it at any time in Connections.
          </p>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">Workspaces</legend>
        {workspaces.length === 0 && !error && (
          <p className="text-sm text-muted-foreground">Create a workspace first.</p>
        )}
        {workspaces.map((w) => (
          <div key={w.id} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={`${id}-ws-${w.id}`}
              aria-labelledby={`${id}-ws-${w.id}-label`}
              checked={chosen.has(w.id)}
              onCheckedChange={() => setChosen(toggle(chosen, w.id))}
            />
            <label id={`${id}-ws-${w.id}-label`} htmlFor={`${id}-ws-${w.id}`}>
              {w.name}
            </label>
          </div>
        ))}
      </fieldset>

      <ActionCheckboxes
        idPrefix={id}
        legend="Actions"
        selected={actions}
        onToggle={(a) => setActions(toggle(actions, a))}
      />

      <p className="text-xs break-all text-muted-foreground">Returns to {details.redirectUri}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {incomplete && (
        <p id={`${id}-incomplete`} className="text-sm text-muted-foreground">
          Tick at least one workspace and one action to authorize.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void deny()}>
          Deny
        </Button>
        <Button
          disabled={busy || incomplete}
          aria-describedby={incomplete ? `${id}-incomplete` : undefined}
          onClick={() => void approve()}
        >
          Authorize
        </Button>
      </div>
    </div>
  );
}
