// The signed-in shell's sidebar (shadcn's sidebar-07 shape): the logo, the workspaces with the
// current one marked, New workspace, and the account menu at the foot. It collapses to an icon
// rail from md up and is an off-canvas sheet below (docs/decisions.md, "The sidebar").
import type { Session } from '@supabase/supabase-js';
import { Plus, RotateCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from '@/components/ui/sidebar';
import type { Profile } from '@/db/board.ts';
import { NewWorkspaceForm } from '@/features/workspaces/new-workspace-form.tsx';
import { cn } from '@/lib/utils.ts';
import { AccountMenu } from './account-menu.tsx';
import { AppLink } from './link.tsx';
import { useWorkspaces } from './workspaces.ts';

/** The workspace's first character, the rail's stand-in for its name. */
const letter = (name: string) => [...name.trim()][0]?.toLocaleUpperCase() ?? '?';

export function AppSidebar(props: {
  session: Session;
  profile: Profile | null;
  workspaceId: string | null;
  /** Off on a signed-in `/`, which says a failed load itself. */
  announceErrors: boolean;
}) {
  const { t } = useTranslation('settings');
  const { session, profile, workspaceId, announceErrors } = props;
  const { workspaces, error, reload } = useWorkspaces();
  const { isMobile, setOpenMobile } = useSidebar();
  const [creating, setCreating] = useState(false);
  // The dialog opens from code, not from a Base UI trigger, so it is told where focus goes back:
  // to New workspace, unless a workspace was created and its board takes focus instead.
  const newItem = useRef<HTMLLIElement>(null);
  const created = useRef(false);
  // Following a link inside the sheet closes it, so the new page is not hidden behind it.
  const closeSheet = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon">
      <nav aria-label={t('sidebar.nav')} className="flex min-h-0 flex-1 flex-col">
        {/* In the sheet, the logo stops short of the sheet's close button. */}
        <SidebarHeader className={isMobile ? 'pr-12' : undefined}>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" tooltip="Punaise" render={<AppLink to="/" onClick={closeSheet} />}>
                <span aria-hidden="true" className="wordmark h-7 w-[6.125rem] group-data-[collapsible=icon]:hidden" />
                <span
                  aria-hidden="true"
                  className="punaise-mark mx-auto hidden size-6 bg-sidebar-primary group-data-[collapsible=icon]:block"
                />
                <span className="sr-only">Punaise</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        {/* Scrolls in the rail too, so a long list stays reachable by pointer. */}
        <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
          <SidebarGroup>
            <SidebarGroupLabel render={<h2 />}>{t('sidebar.workspaces')}</SidebarGroupLabel>
            <SidebarMenu>
              {workspaces === null && !error && (
                <>
                  <SidebarMenuItem aria-hidden="true">
                    <SidebarMenuSkeleton showIcon />
                  </SidebarMenuItem>
                  <SidebarMenuItem aria-hidden="true">
                    <SidebarMenuSkeleton showIcon />
                  </SidebarMenuItem>
                </>
              )}
              {workspaces?.map((w) => {
                const current = w.id === workspaceId;
                return (
                  <SidebarMenuItem key={w.id}>
                    <SidebarMenuButton
                      isActive={current}
                      aria-current={current ? 'page' : undefined}
                      tooltip={w.name}
                      render={<AppLink to={`/w/${w.id}`} onClick={closeSheet} />}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          '-m-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm text-xs font-semibold',
                          current
                            ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                            : 'border border-sidebar-border text-sidebar-foreground',
                        )}
                      >
                        {letter(w.name)}
                      </span>
                      <span>{w.name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
              <SidebarMenuItem ref={newItem}>
                <SidebarMenuButton
                  tooltip={t('newWorkspace.title')}
                  onClick={() => {
                    created.current = false;
                    setCreating(true);
                  }}
                >
                  <Plus aria-hidden="true" />
                  <span>{t('newWorkspace.title')}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            {error && (
              <>
                <p
                  role={announceErrors ? 'alert' : undefined}
                  className="px-2 pt-2 text-xs text-destructive group-data-[collapsible=icon]:sr-only"
                >
                  {error}
                </p>
                <SidebarMenu className="pt-1">
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip={t('workspaces.reload')} onClick={() => void reload()}>
                      <RotateCw aria-hidden="true" />
                      <span>{t('workspaces.reload')}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </>
            )}
          </SidebarGroup>
        </SidebarContent>
      </nav>
      <SidebarFooter>
        <AccountMenu session={session} profile={profile} />
      </SidebarFooter>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent finalFocus={() => !created.current && newItem.current?.querySelector('button')}>
          <DialogHeader>
            <DialogTitle>{t('newWorkspace.title')}</DialogTitle>
            <DialogDescription>{t('newWorkspace.description')}</DialogDescription>
          </DialogHeader>
          <NewWorkspaceForm
            autoFocus
            onCreated={() => {
              created.current = true;
              setCreating(false);
              closeSheet();
            }}
          />
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
