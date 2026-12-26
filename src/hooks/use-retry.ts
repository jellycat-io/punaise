// A failed load's retry: one at a time, and how many have failed.
import { useState } from 'react';

/**
 * `failures` counts the retries that settled, so the caller must unmount once the load works.
 * `onRetry` may reject.
 */
export function useRetry(onRetry: () => Promise<unknown>) {
  const [retrying, setRetrying] = useState(false);
  const [failures, setFailures] = useState(0);
  async function retry() {
    if (retrying) return;
    setRetrying(true);
    await onRetry().catch(() => undefined);
    setRetrying(false);
    setFailures((n) => n + 1);
  }
  return { retrying, failures, retry };
}
