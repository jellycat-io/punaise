// A workspace that went while one of its pages was open, or before a link to it was followed:
// deleted, or the person is no longer a member. The page leaves for `/`, which opens another, and says why.
import { useEffect } from 'react';
import { navigate } from '@/app/navigation.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { notifyError } from '@/lib/notify.ts';

export function useLeaveGoneWorkspace(gone: boolean): void {
  const { reload } = useWorkspaces();
  useEffect(() => {
    if (!gone) return;
    notifyError('That workspace was deleted, or you are no longer a member.', { id: 'workspace-gone' });
    // The list drops it first, so `/` does not open it again; replaced, so Back does not land on
    // the vanished page either. A person who moved on meanwhile stays where they went.
    const from = location.pathname;
    void reload().finally(() => location.pathname === from && navigate('/', { replace: true }));
  }, [gone, reload]);
}
