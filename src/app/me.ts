// The signed-in person's id, for the shell's pages: the keys of what the cache holds for them.
import { createContext, useContext } from 'react';

export const MeContext = createContext<string | null>(null);

/** The signed-in person's id; only under the signed-in shell. */
export function useMe(): string {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe needs a signed-in shell');
  return me;
}
