// The signed-in person's workspaces, loaded once for the shell (workspaces-provider.tsx): the
// sidebar and a signed-in `/` read the same list, and a workspace created from either shows in both.
import { createContext, useContext } from 'react';
import type { Workspace } from '@/db/board.ts';

export type Workspaces = {
  /** Null while the first load runs. */
  workspaces: Workspace[] | null;
  error: string | null;
  /** Settles once the latest load, this one or a later one, has applied its answer or error. */
  reload: () => Promise<void>;
};

export const WorkspacesContext = createContext<Workspaces | null>(null);

export function useWorkspaces(): Workspaces {
  const context = useContext(WorkspacesContext);
  if (!context) throw new Error('useWorkspaces needs a WorkspacesProvider');
  return context;
}
