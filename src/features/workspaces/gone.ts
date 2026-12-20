// A workspace that went while one of its pages was open, or before a link to it was followed:
// deleted, or the person is no longer a member. The page leaves for the home page and says why.
import { useEffect } from 'react';
import { navigate } from '@/app/navigation.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { notifyError } from '@/lib/notify.ts';

export function useLeaveGoneWorkspace(gone: boolean): void {
  const { reload } = useWorkspaces();
  useEffect(() => {
    if (!gone) return;
    // Replaced, so Back does not land on the vanished page again.
    navigate('/', { replace: true });
    notifyError('That workspace was deleted, or you are no longer a member.', { id: 'workspace-gone' });
    // The sidebar may still list it, from before.
    void reload();
  }, [gone, reload]);
}
