// A refetch that answers for now: a fetch already under way may have started before the change it
// is asked for, so it is waited for first, and the refetch starts after it.
import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Refetches the queries under `queryKey` once every fetch of theirs already running has answered;
 * with `still`, only if it holds after that wait.
 */
export async function refetchAfter(
  client: QueryClient,
  queryKey: QueryKey,
  { activeOnly = false, still }: { activeOnly?: boolean; still?: () => boolean } = {},
): Promise<void> {
  await settled(client, queryKey);
  if (still && !still()) return;
  await (activeOnly ? client.invalidateQueries({ queryKey }) : client.refetchQueries({ queryKey }));
}

/** Waits for every fetch already running under `queryKey` to answer, whatever it answers. */
export async function settled(client: QueryClient, queryKey: QueryKey): Promise<void> {
  const running = client.getQueryCache().findAll({ queryKey, fetchStatus: 'fetching' });
  await Promise.all(running.map((q) => q.promise?.catch(() => undefined)));
}
