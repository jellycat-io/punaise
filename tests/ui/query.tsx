// The app's query provider around a test's tree, on a fresh cache (query-client.ts).
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { testQueryClient } from './query-client.ts';

const { QueryProvider } = await import('@/query/provider.tsx');

/** Wraps `children` in a new cache, or in `client` when the test reads the cache itself. */
export function WithQuery({ client, children }: { client?: QueryClient; children: ReactNode }) {
  return <QueryProvider client={client ?? testQueryClient()}>{children}</QueryProvider>;
}
