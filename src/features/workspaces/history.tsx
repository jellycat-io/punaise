// A workspace's "History" settings, for every member: who created it, and who changed its name or its
// GitHub repository, through which client when it was one.
import { useId, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ClientBadge } from '@/components/client-badge.tsx';
import { Bone, Loading } from '@/components/loading';
import { RetryButton } from '@/components/retry-button.tsx';
import { useFocusReturn } from '@/hooks/use-focus-return.ts';
import { useRetry } from '@/hooks/use-retry.ts';
import { HISTORY_MAX, listWorkspaceHistory, type Activity, type Workspace } from '@/db/board.ts';
import { day, moment } from '@/domain/when.ts';
import { supabase } from '@/lib/supabase.ts';
import { useHeldFailure } from '@/query/held-failure.ts';
import { keys } from '@/query/keys.ts';

export function WorkspaceHistory({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation('settings');
  const heading = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const query = useQuery({
    queryKey: keys.history(workspace.id),
    queryFn: () => listWorkspaceHistory(supabase, workspace.id),
  });
  const entries = query.data;
  const failure = useHeldFailure(query.error, query.isFetching, workspace.id);
  // A workspace older than this record has no entry for its creation, only its date.
  const undated =
    entries && entries.length < HISTORY_MAX && !entries.some((entry) => entry.kind === 'workspace.created');

  return (
    <section aria-labelledby={heading} className="space-y-3">
      <h2 id={heading} ref={headingRef} tabIndex={-1} className="text-sm font-semibold outline-none">
        {t('workspaceHistory.heading')}
      </h2>
      {!entries && !failure && (
        <Loading label={t('workspaceHistory.loading')} className="space-y-2">
          <Bone className="h-5 w-full" />
          <Bone className="h-5 w-56" />
        </Loading>
      )}
      {!entries && failure && <HistoryFailed onRetry={() => query.refetch()} focusAfter={() => headingRef.current} />}
      {entries && (
        <ul className="space-y-2 text-sm">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="min-w-0 wrap-anywhere">
                <span className="font-medium">{entry.actor?.display_name ?? t('notifications.deletedUser')}</span>{' '}
                <What entry={entry} />
              </span>
              {entry.client_name && <ClientBadge name={entry.client_name} />}
              <When at={entry.created_at} />
            </li>
          ))}
          {undated && (
            <li className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>{t('workspaceHistory.createdOn')}</span>
              <When at={workspace.created_at} />
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** Its own component, since it unmounts once the history loads: focus then goes to the heading. */
function HistoryFailed(props: { onRetry: () => Promise<unknown>; focusAfter: () => HTMLElement | null }) {
  const { t } = useTranslation('settings');
  const { retrying, failures, retry } = useRetry(props.onRetry);
  const { track } = useFocusReturn(props.focusAfter);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Each failure after a retry remounts the line, so it is said again. */}
      <p key={failures} role="alert" className="text-sm text-destructive">
        {t('workspaceHistory.failed')}
      </p>
      <RetryButton size="sm" retrying={retrying} onClick={() => void retry()} {...track} />
    </div>
  );
}

function What({ entry }: { entry: Activity }) {
  const { t } = useTranslation('settings');
  const { from = '', to } = entry.data as { from?: string; to?: string | null };
  if (entry.kind === 'workspace.created') return t('workspaceHistory.created');
  if (entry.kind === 'workspace.renamed') return t('workspaceHistory.renamed', { from, to: to ?? '' });
  return to ? t('workspaceHistory.repositorySet', { to }) : t('workspaceHistory.repositoryCleared');
}

function When({ at }: { at: string }) {
  const { t } = useTranslation('words');
  return (
    <time className="text-muted-foreground" dateTime={at} title={moment(t, at)}>
      {day(t, at)}
    </time>
  );
}
