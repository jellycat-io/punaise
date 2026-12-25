// The signed-in person's workspaces, one query for the shell: the sidebar, a signed-in `/`, the
// board, settings and the palette read the same list, and a workspace made from any of them shows
// in all.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { listWorkspaces, type Workspace } from '@/db/board.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { supabase } from '@/lib/supabase.ts';
import { keys } from '@/query/keys.ts';
import { refetchAfter } from '@/query/refresh.ts';
import { useMe } from './me.ts';
import { useHeldFailure } from '@/query/held-failure.ts';

export type Workspaces = {
  /** Null while the first load runs. */
  workspaces: Workspace[] | null;
  /** The last load's failure, while it is the last; the list loaded before it stays. */
  error: string | null;
  /** The same failure as thrown, held through a retry, for a page that says it whole (src/components/page-state.tsx). */
  failure: Error | null;
  /** Settles once a load started now has answered, with the list or an error. */
  reload: () => Promise<void>;
};

export function useWorkspaces(): Workspaces {
  const me = useMe();
  const sayError = useErrorMessage();
  const client = useQueryClient();
  const query = useQuery({ queryKey: keys.workspaces(me), queryFn: () => listWorkspaces(supabase) });
  const reload = useCallback(() => refetchAfter(client, keys.workspaces(me)), [client, me]);
  // Held through a retry, so a page saying the load failed stays while it tries again; `error`
  // is not, so the sidebar's alert goes during a reload and is said again if it fails again.
  const failure = useHeldFailure(query.error, query.isFetching, me);
  return {
    workspaces: query.data ?? null,
    error: query.error ? sayError(query.error) : null,
    failure,
    reload,
  };
}
