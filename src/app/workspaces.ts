// The signed-in person's workspaces, loaded once for the shell (workspaces-provider.tsx): the
// sidebar and the home page read the same list, and a workspace created from either shows in both.
import { createContext, useContext } from 'react';
import type { Workspace } from '@/db/board.ts';

export type Workspaces = {
  /** Null while the first load runs. */
  workspaces: Workspace[] | null;
  error: string | null;
  reload: () => Promise<void>;
};

export const WorkspacesContext = createContext<Workspaces | null>(null);

export function useWorkspaces(): Workspaces {
  const context = useContext(WorkspacesContext);
  if (!context) throw new Error('useWorkspaces needs a WorkspacesProvider');
  return context;
}
