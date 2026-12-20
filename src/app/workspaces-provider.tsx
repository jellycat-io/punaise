import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { listWorkspaces, type Workspace } from '@/db/board.ts';
import { supabase } from '@/lib/supabase.ts';
import { WorkspacesContext } from './workspaces.ts';

type Loaded = { userId: string; workspaces: Workspace[] | null; error: string | null };

export function WorkspacesProvider({ userId, children }: { userId: string; children: ReactNode }) {
  // Kept with the user it belongs to, so another account's list never shows while one loads.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The signed-in user now: a load that answers after the account changed is dropped.
  const currentUser = useRef(userId);
  // Loads can overlap (a retry, the home page, after a create): only the latest one applies.
  const latest = useRef(0);

  const load = useCallback(() => {
    const request = ++latest.current;
    const keep = () => currentUser.current === userId && latest.current === request;
    return listWorkspaces(supabase).then(
      (workspaces) => keep() && setLoaded({ userId, workspaces, error: null }),
      (e: Error) =>
        keep() &&
        setLoaded((l) => ({ userId, workspaces: l?.userId === userId ? l.workspaces : null, error: e.message })),
    );
  }, [userId]);

  useEffect(() => {
    currentUser.current = userId;
    void load();
    return () => {
      currentUser.current = '';
    };
  }, [userId, load]);

  const mine = loaded?.userId === userId ? loaded : null;
  const reload = useCallback(async () => {
    await load();
  }, [load]);
  return (
    <WorkspacesContext.Provider value={{ workspaces: mine?.workspaces ?? null, error: mine?.error ?? null, reload }}>
      {children}
    </WorkspacesContext.Provider>
  );
}
