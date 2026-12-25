// The web app's one query cache, wrapped around src/db/: TanStack Query holds the server state,
// every fetch and write still goes through the shared query layer with the person's own client.
import { notifyManager, QueryClient } from '@tanstack/react-query';
import { isFinal } from '@/lib/errors.ts';

// A cache write reaches React in a microtask rather than TanStack's default `setTimeout(0)`, so it
// draws before the next animation frame, as a state update would: the board puts focus back on a
// moved tile a frame after the move, and must find it where it moved to.
notifyManager.setScheduler(queueMicrotask);

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < 1 && !isFinal(error),
        // Fresh for a while, refetched on focus after that; a realtime-fed query sets its own.
        staleTime: 30_000,
        // A fetch made offline fails at once, as it did before the cache: nothing waits silently.
        networkMode: 'always',
      },
      mutations: { networkMode: 'always' },
    },
  });
}
