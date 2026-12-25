// A fresh query cache per test, as TanStack's testing guide asks: the app's own defaults, with no
// retry so a failure shows at once, and nothing collected while a test still reads it.
import type { QueryClient } from '@tanstack/react-query';

const { createQueryClient } = await import('@/query/client.ts');

export function testQueryClient(): QueryClient {
  const client = createQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false, gcTime: Infinity } });
  return client;
}
