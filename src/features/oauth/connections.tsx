import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bone, Loading } from '@/components/loading';
import { ClientIcon } from '@/components/client-badge.tsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTitle } from '@/app/title.ts';
import {
  listAccountGrants,
  listClientUse,
  listGrants,
  revokeClient,
  type AccountGrant,
  type ClientUse,
  type Grant,
} from '@/db/grants.ts';
import { clientSource } from '@/domain/clients.ts';
import { ago, day, moment } from '@/domain/when.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { GrantEditor } from './grant-editor.tsx';
import { PageFailed } from '@/components/page-state.tsx';
import { useHeldFailure } from '@/query/held-failure.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { useMe } from '@/app/me.ts';
import { keys } from '@/query/keys.ts';

/** The MCP clients this user authorized, on their account and per workspace, and the way to cut them off. */
export function Connections() {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { t: tw } = useTranslation('words');
  const client = useQueryClient();
  const userId = useMe();
  const query = useQuery({
    queryKey: keys.connections(userId),
    queryFn: async () => {
      const [grants, account, uses] = await Promise.all([
        listGrants(supabase),
        listAccountGrants(supabase),
        // The dates only tell clients apart: without them the list and Revoke still work.
        listClientUse(supabase).catch((): ClientUse[] => []),
      ]);
      return { grants, account, uses: new Map(uses.map((c) => [c.client_id, c])) };
    },
  });
  const grants: Grant[] | null = query.data?.grants ?? null;
  const account: AccountGrant[] = query.data?.account ?? [];
  const uses = query.data?.uses ?? new Map<string, ClientUse>();
  // A load that failed with nothing listed is the page's; a refused revoke shows beside the list.
  const [error, setError] = useState<string | null>(null);
  const loadFailure = useHeldFailure(query.error && !query.data ? query.error : null, query.isFetching, 'connections');
  const [editing, setEditing] = useState<string | null>(null);
  // The client whose Change access button takes focus when it next mounts: once its editor
  // closes, saved or cancelled, keyboard and screen-reader users stay where they were.
  const focusAfter = useRef<string | null>(null);
  useTitle(...(loadFailure ? [false as const] : [t('connections.title')]));

  /** Reads the grants again after a change. */
  const load = () => client.refetchQueries({ queryKey: keys.connections(userId) });

  async function revoke(clientId: string, name: string) {
    try {
      await revokeClient(supabase, clientId);
      setError(null);
      notifySuccess(t('connections.revoked', { name }));
    } catch (e) {
      setError(sayError(e));
    }
    await load();
  }

  function close(clientId: string) {
    focusAfter.current = clientId;
    setEditing(null);
  }

  async function saved(clientId: string, name: string) {
    notifySuccess(t('connections.saved', { name }));
    await load();
    close(clientId);
  }

  // Last used first, never used last, then the latest connected: the client in use is on top.
  const named = new Map([...account, ...(grants ?? [])].map((g) => [g.client_id, g.client_name]));
  const clients = [...named.entries()].toSorted(([a], [b]) => {
    const ua = uses.get(a);
    const ub = uses.get(b);
    return (
      (ub?.last_used_at ?? '').localeCompare(ua?.last_used_at ?? '') ||
      (ub?.connected_at ?? '').localeCompare(ua?.connected_at ?? '')
    );
  });

  if (loadFailure) return <PageFailed error={loadFailure} onRetry={load} />;

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 px-4 py-10">
      <div>
        <h1 className="text-lg font-semibold">{t('connections.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('connections.intro')}</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {grants === null && !error && (
        <Loading label={t('connections.loading')} className="space-y-6">
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true" className="space-y-3 rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <Bone className="h-5 w-36" />
                  <Bone className="h-3 w-48" />
                </div>
                <Bone className="h-8 w-20" />
              </div>
              <Bone className="h-5 w-56" />
              <Bone className="h-8 w-28" />
            </div>
          ))}
        </Loading>
      )}
      {grants !== null && clients.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('connections.none')}</p>
      )}
      {clients.map(([clientId, name]) => {
        const use = uses.get(clientId);
        const creates = account.some((g) => g.client_id === clientId);
        const hint = clientSource(tw, use?.redirect_uris ?? null);
        return (
          <section
            key={clientId}
            aria-labelledby={`client-${clientId} client-${clientId}-dates`}
            className="space-y-3 rounded-xl border bg-card p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                {/* The icon stays with the name; the hint drops under them whole. */}
                <h2 id={`client-${clientId}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <ClientIcon name={name} /> <span className="min-w-0 wrap-anywhere">{name}</span>
                  </span>
                  {hint && (
                    <span className="text-sm font-normal whitespace-nowrap text-muted-foreground">
                      <span className="sr-only">, </span>
                      {hint}
                    </span>
                  )}
                </h2>
                <ClientDates id={`client-${clientId}-dates`} use={use} />
              </div>
              <Button variant="destructive" size="sm" onClick={() => void revoke(clientId, name)}>
                {t('connections.revoke')}
                <span className="sr-only"> {name}</span>
              </Button>
            </div>
            {editing === clientId ? (
              <GrantEditor
                clientId={clientId}
                clientName={name}
                grants={grants?.filter((g) => g.client_id === clientId) ?? []}
                creates={creates}
                onSaved={() => void saved(clientId, name)}
                onCancel={() => close(clientId)}
              />
            ) : (
              <>
                <ul className="space-y-1 text-sm">
                  {creates && (
                    <li className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{t('grant.account.legend')}</span>
                      <Badge variant="secondary">{t('grant.account.create_workspaces.label')}</Badge>
                    </li>
                  )}
                  {grants
                    ?.filter((g) => g.client_id === clientId)
                    .map((g) => (
                      <li key={g.workspace_id} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{g.workspace?.name}</span>
                        {g.actions.map((a) => (
                          <Badge key={a} variant="secondary">
                            {t(`grant.actions.${a}.label`)}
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
                  {t('connections.change')}
                  <span className="sr-only"> {t('connections.changeFor', { name })}</span>
                </Button>
              </>
            )}
            <p className="font-mono text-xs text-muted-foreground">client_id {clientId}</p>
          </section>
        );
      })}
    </div>
  );
}

/** "Last used 3 hours ago · Connected 23 Dec 2026", each with its exact time in `<time>`. */
function ClientDates({ id, use }: { id: string; use: ClientUse | undefined }) {
  const { t } = useTranslation('settings');
  const { t: tw } = useTranslation('words');
  return (
    <p id={id} className="text-sm text-muted-foreground">
      <span className="whitespace-nowrap">
        {use?.last_used_at ? (
          <>
            {t('connections.lastUsed')}{' '}
            <time dateTime={use.last_used_at} title={moment(tw, use.last_used_at)}>
              {ago(tw, use.last_used_at)}
            </time>
          </>
        ) : (
          t('connections.neverUsed')
        )}
      </span>
      {use?.connected_at && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">, </span>
          <span className="whitespace-nowrap">
            {t('connections.connected')}{' '}
            <time dateTime={use.connected_at} title={moment(tw, use.connected_at)}>
              {day(tw, use.connected_at)}
            </time>
          </span>
        </>
      )}
    </p>
  );
}
