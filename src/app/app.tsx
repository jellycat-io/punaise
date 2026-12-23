import { useEffect, useRef } from 'react';
import { SIDEBAR_SHORTCUT_LABEL, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Account } from '@/features/account/account.tsx';
import { SignIn } from '@/features/auth/sign-in.tsx';
import { Board } from '@/features/board/board.tsx';
import { Connections } from '@/features/oauth/connections.tsx';
import { Consent } from '@/features/oauth/consent.tsx';
import { Notifications } from '@/features/notifications/notifications.tsx';
import { LegalNotice } from '@/features/legal/legal-notice.tsx';
import { PrivacyNotice } from '@/features/legal/privacy-notice.tsx';
import { CommandPalette } from '@/features/palette/command-palette.tsx';
import { GlobalKeys, ShortcutsSheet } from '@/features/palette/shortcuts-sheet.tsx';
import { ThemeControl } from '@/features/theme.tsx';
import { WorkspaceList } from '@/features/workspaces/workspace-list.tsx';
import { WorkspaceSettings } from '@/features/workspaces/workspace-settings.tsx';
import { cn } from '@/lib/utils.ts';
import { AppSidebar } from './app-sidebar.tsx';
import { Footer } from './footer.tsx';
import { AppLink } from './link.tsx';
import { useRoute } from './navigation.ts';
import type { Route } from './routes.ts';
import { useMyProfile } from './my-profile.ts';
import { useSession } from './session.ts';
import { useSidebarState } from './sidebar-state.ts';
import { useTitle } from './title.ts';
import { WorkspacesProvider } from './workspaces-provider.tsx';

/** The sidebar's toggle: a button named "Sidebar" with aria-expanded, its shortcut in a tooltip. */
function SidebarToggle() {
  return (
    <Tooltip>
      <TooltipTrigger render={<SidebarTrigger className="-ml-2" />} />
      <TooltipContent side="bottom">Sidebar ({SIDEBAR_SHORTCUT_LABEL})</TooltipContent>
    </Tooltip>
  );
}

function NotFound() {
  useTitle('Not found');
  return (
    <div className="p-8">
      <h1 className="text-lg font-semibold">Nothing here</h1>
      <p className="text-sm text-muted-foreground">This address matches no page.</p>
    </div>
  );
}

/**
 * Until the person chooses, the sidebar starts expanded only where the board's four default
 * columns still fit beside it (4 × 280 px + gaps and padding + 256 px); below, it starts as the
 * 48 px rail (docs/decisions.md, "The sidebar").
 */
const sidebarOpenByDefault = () => matchMedia('(min-width: 1472px)').matches;

/** The page a route shows; a card opening or closing keeps the same page. */
const pageKey = (route: Route) => (route.name === 'board' ? `board:${route.workspaceId}` : route.name);

export function App() {
  const session = useSession();
  const route = useRoute();
  const page = pageKey(route);
  const main = useRef<HTMLElement>(null);
  // The page the document loaded on keeps the browser's own focus; it is forgotten once left.
  const landingPage = useRef(page);

  // A new page moves focus to its content, as a full page load would put a screen reader there.
  useEffect(() => {
    if (page === landingPage.current) return;
    landingPage.current = '';
    // Pages other than a board scroll the window, which would otherwise keep the last page's offset.
    scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [page]);

  // A board fills the window and scrolls inside itself; every other page scrolls as a whole.
  // While the session loads, a board route keeps the board shell, so it does not jump.
  const board = route.name === 'board' && session !== null;
  // Signed in, every page but the consent screen sits beside the sidebar; the consent screen is
  // one decision an MCP client is waiting on, so nothing leads away from it.
  const shell = session && route.name !== 'consent' ? session : null;
  const [sidebarOpen, setSidebarOpen] = useSidebarState(sidebarOpenByDefault);
  const profile = useMyProfile(shell?.user.id ?? null);

  const content = (
    <div className={cn('flex min-w-0 flex-1 flex-col', board ? 'h-dvh' : 'min-h-dvh')}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-2.5">
        {shell && <SidebarToggle />}
        {/* With the sidebar, its own logo leads home from md up; the sheet hides it below. */}
        <AppLink
          to="/"
          className={cn('wordmark block h-7 w-[6.125rem] rounded-sm font-semibold', shell && 'md:hidden')}
        >
          <span className="sr-only forced-colors:not-sr-only">Punaise</span>
        </AppLink>
        <div className="ml-auto flex items-center gap-3">
          {shell && <Notifications userId={shell.user.id} />}
          <ThemeControl />
        </div>
      </header>
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={cn('flex flex-1 flex-col outline-none', board ? 'min-h-0' : 'pb-(--toast-clearance)')}
      >
        {/* The notices are public: anyone may read them before signing in. */}
        {route.name === 'privacy' ? (
          <PrivacyNotice />
        ) : route.name === 'legal' ? (
          <LegalNotice />
        ) : session === undefined ? null : session === null ? (
          <SignIn
            {...(route.name === 'consent' ? { reason: 'An MCP client is asking for access to your board.' } : {})}
          />
        ) : route.name === 'home' ? (
          <WorkspaceList />
        ) : route.name === 'board' ? (
          <Board workspaceId={route.workspaceId} cardId={route.cardId} />
        ) : route.name === 'workspace-settings' ? (
          <WorkspaceSettings key={route.workspaceId} workspaceId={route.workspaceId} />
        ) : route.name === 'consent' ? (
          <Consent authorizationId={route.authorizationId} />
        ) : route.name === 'connections' ? (
          <Connections />
        ) : route.name === 'account' ? (
          <Account session={session} />
        ) : (
          <NotFound />
        )}
      </main>
      <Footer route={route} />
    </div>
  );

  return (
    <TooltipProvider>
      <a
        href="#main"
        className="sr-only rounded-md border bg-background text-sm focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      {shell ? (
        <WorkspacesProvider userId={shell.user.id}>
          <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen}>
            <AppSidebar
              session={shell}
              profile={profile}
              workspaceId={route.name === 'board' || route.name === 'workspace-settings' ? route.workspaceId : null}
              announceErrors={route.name !== 'home'}
            />
            {content}
          </SidebarProvider>
          <GlobalKeys />
          <CommandPalette userId={shell.user.id} />
          <ShortcutsSheet />
        </WorkspacesProvider>
      ) : (
        <div className="flex min-h-dvh">{content}</div>
      )}
      <Toaster />
    </TooltipProvider>
  );
}
