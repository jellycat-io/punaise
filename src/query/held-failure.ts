import { useState } from 'react';

/**
 * The failure to show while its retry runs: a query with nothing loaded clears its error when it
 * fetches again, and the page state would go with the focused Try again. Null once a load works,
 * and at once when `key` (what the query reads) changes: another page's failure is not this one's.
 */
export function useHeldFailure<E>(failure: E | null, fetching: boolean, key: string): E | null {
  const [held, setHeld] = useState<{ key: string; failure: E } | null>(null);
  const mine = held?.key === key ? held.failure : null;
  if (failure !== null && (failure !== mine || held?.key !== key)) setHeld({ key, failure });
  else if (failure === null && held !== null && (!fetching || held.key !== key)) setHeld(null);
  return failure ?? (fetching ? mine : null);
}
