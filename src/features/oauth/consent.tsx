import { Plug } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Bone, BoneLines, Loading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import { MultiSelect } from '@/components/multi-select';
import { useTitle } from '@/app/title.ts';
import { listAccountGrants, listGrants, setClientGrants, type GrantAction } from '@/db/grants.ts';
import { supabase } from '@/lib/supabase.ts';
import { toggle } from '@/lib/toggle.ts';
import { AccountCheckbox, ActionCheckboxes } from './action-checkboxes.tsx';
import { DEFAULT_ACTIONS } from './actions.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { keys } from '@/query/keys.ts';
import { listWorkspaces } from '@/db/board.ts';
import { NotFoundError } from '@/db/refusal.ts';
import { PageFailed, PageNotFound } from '@/components/page-state.tsx';
import { useHeldFailure } from '@/query/held-failure.ts';

type Details = { authorizationId: string; clientId: string; clientName: string; redirectUri: string };

/**
 * Supabase's OAuth server sends an MCP client's user here. The grants are written before the
 * approval, so the first token the client gets is already limited to them. The client's name is
 * self-declared at registration, so the page quotes it as a claim and styles every name alike:
 * no known name gets a mark or colour here (docs/decisions.md, "Look").
 */
export function Consent({ authorizationId }: { authorizationId: string | null }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const id = useId();

  // Read once: reading the details also binds this authorization to the signed-in user.
  const query = useQuery({
    queryKey: keys.consent(authorizationId ?? ''),
    queryFn: async () => {
      const { data, error: e } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId ?? '');
      // An authorization unknown or someone else's (404 oauth_authorization_not_found), or one
      // already decided (400 validation_failed), leads nowhere, as a wrong address does. Anything
      // else (an expired sign-in, a rate limit) is a failed load, with Try again.
      if (e && (e.code === 'oauth_authorization_not_found' || e.code === 'validation_failed'))
        throw new NotFoundError(`authorization: ${e.message}`);
      if (e) throw e;
      // Already consented earlier: Supabase hands back the client's redirect straight away.
      if (!('client' in data)) return { redirect: data.redirect_url } as const;
      const details: Details = {
        authorizationId: authorizationId ?? '',
        clientId: data.client.id,
        clientName: data.client.name,
        redirectUri: data.redirect_uri,
      };
      return { details } as const;
    },
    enabled: !!authorizationId,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const redirect = query.data && 'redirect' in query.data ? query.data.redirect : null;
  useEffect(() => {
    if (redirect) location.assign(redirect);
  }, [redirect]);
  const loaded = query.data && 'details' in query.data ? query.data : null;
  const details = loaded?.details ?? null;
  // What the choice rests on, read once the details are in: the person's workspaces, and whether the
  // client already holds something this consent would replace. Nothing can be authorized without it,
  // since leaving out a workspace the page never showed would take its access away. The page sits
  // outside the shell, so it reads the list itself.
  const listed = useQuery({
    queryKey: keys.consentWorkspaces(authorizationId ?? ''),
    queryFn: async () => {
      const [list, grants, account] = await Promise.all([
        listWorkspaces(supabase),
        listGrants(supabase),
        listAccountGrants(supabase),
      ]);
      return { workspaces: list, again: [...grants, ...account].some((g) => g.client_id === details?.clientId) };
    },
    enabled: details !== null,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const loadFailure = useHeldFailure(
    query.error ?? listed.error,
    query.isFetching || listed.isFetching,
    `${authorizationId}:${details ? 'list' : 'details'}`,
  );
  useTitle(...(!authorizationId || loadFailure ? [false as const] : [t('consent.title')]));
  const workspaces = listed.data?.workspaces ?? [];
  const [picked, setChosen] = useState<Set<string> | null>(null);
  // The one workspace there is starts chosen.
  const chosen = picked ?? new Set(workspaces.length === 1 && workspaces[0] ? [workspaces[0].id] : []);
  const [actions, setActions] = useState<Set<GrantAction>>(new Set(DEFAULT_ACTIONS));
  const [creates, setCreates] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!authorizationId || loadFailure instanceof NotFoundError) return <PageNotFound signedIn />;
  if (loadFailure)
    return <PageFailed error={loadFailure} onRetry={() => (details ? listed.refetch() : query.refetch())} />;
  if (!details || !listed.data)
    return (
      <Loading
        label={t('consent.loading')}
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

  const noWorkspace = workspaces.length === 0;
  const incomplete = chosen.size === 0 ? !creates : actions.size === 0;

  async function deny() {
    if (!details) return;
    setBusy(true);
    const { error: e } = await supabase.auth.oauth.denyAuthorization(details.authorizationId);
    if (!e) return;
    setBusy(false);
    setError(sayError(e));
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
        account: creates ? ['create_workspaces'] : [],
      });
      const { error: e } = await supabase.auth.oauth.approveAuthorization(details.authorizationId);
      if (e) throw e;
    } catch (e) {
      setBusy(false);
      setError(sayError(e));
    }
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-md space-y-6 rounded-xl border bg-card p-6">
      <div className="flex items-start gap-3">
        <Plug className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 space-y-2 wrap-anywhere">
          <h1 className="font-semibold">{t('consent.title')}</h1>
          <p className="text-sm">
            <Trans
              t={t}
              i18nKey="consent.claim"
              values={{ name: details.clientName }}
              components={{ name: <q className="font-medium" /> }}
            />
          </p>
          <p className="text-sm text-muted-foreground">
            {t('consent.scope', { via: t('clientBadge.via', { name: details.clientName }) })}
          </p>
        </div>
      </div>

      {listed.data.again && <p className="rounded-lg border p-3 text-sm">{t('consent.again')}</p>}

      <div className="space-y-2">
        <label htmlFor={`${id}-ws`} className="block text-xs font-semibold text-muted-foreground uppercase">
          {t('consent.workspaces')}
        </label>
        {noWorkspace ? (
          <p className="text-sm text-muted-foreground">{t('consent.noWorkspace')}</p>
        ) : (
          <MultiSelect
            id={`${id}-ws`}
            options={workspaces.map((w) => ({ value: w.id, label: w.name }))}
            value={[...chosen]}
            onChange={(value) => setChosen(new Set(value))}
            count={(n) => (n === 0 ? t('consent.nonePicked') : t('consent.picked', { count: n }))}
            placeholder={t('consent.search')}
            empty={t('consent.noMatch')}
          />
        )}
      </div>

      {/* With no workspace, an action would apply to nothing. */}
      {!noWorkspace && (
        <ActionCheckboxes
          idPrefix={id}
          legend={t('consent.actions')}
          selected={actions}
          onToggle={(a) => setActions(toggle(actions, a))}
        />
      )}
      <AccountCheckbox idPrefix={id} checked={creates} onToggle={() => setCreates(!creates)} />

      <p className="text-xs break-all text-muted-foreground">{t('consent.returnsTo', { uri: details.redirectUri })}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {incomplete && (
        <p id={`${id}-incomplete`} className="text-sm text-muted-foreground">
          {noWorkspace ? t('consent.incompleteNoWorkspace') : t('consent.incomplete')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void deny()}>
          {t('consent.deny')}
        </Button>
        <Button
          disabled={busy || incomplete}
          aria-describedby={incomplete ? `${id}-incomplete` : undefined}
          onClick={() => void approve()}
        >
          {t('consent.authorize')}
        </Button>
      </div>
    </div>
  );
}
