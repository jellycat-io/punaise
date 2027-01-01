import { Suspense, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SIDEBAR_SHORTCUT_LABEL, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { Tip } from '@/components/tip';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Account } from '@/features/account/account.tsx';
import { SignIn } from '@/features/auth/sign-in.tsx';
import { signInErrorFromUrl } from '@/features/auth/sign-ups.ts';
import { Board } from '@/features/board/board.tsx';
import { Connections } from '@/features/oauth/connections.tsx';
import { Consent } from '@/features/oauth/consent.tsx';
import { Notifications } from '@/features/notifications/notifications.tsx';
import { DocPage } from '@/features/docs/doc-page.tsx';
import { LegalNotice } from '@/features/legal/legal-notice.tsx';
import { PrivacyNotice } from '@/features/legal/privacy-notice.tsx';
import { CommandPalette } from '@/features/palette/command-palette.tsx';
import { GlobalKeys, ShortcutsSheet } from '@/features/palette/shortcuts-sheet.tsx';
import { ThemeControl } from '@/features/theme.tsx';
import { Home } from '@/features/workspaces/home.tsx';
import { WorkspaceSettings } from '@/features/workspaces/workspace-settings.tsx';
import { cn } from '@/lib/utils.ts';
import { QueryProvider } from '@/query/provider.tsx';
import { PageNotFound, PageReconnecting } from '@/components/page-state.tsx';
import { AppSidebar } from './app-sidebar.tsx';
import { RealtimeStatus } from './realtime-status.tsx';
import { buttonVariants } from '@/components/ui/button';
import { LanguageControl } from './language-control.tsx';
import { Footer } from './footer.tsx';
import { AppLink } from './link.tsx';
import { exitTo, navigate, useRoute } from './navigation.ts';
import type { Route } from './routes.ts';
import { useMyProfile } from './my-profile.ts';
import { Landing } from './pages.ts';
import { useSession } from './session.ts';
import { useSidebarState } from './sidebar-state.ts';
import { MeContext } from './me.ts';

/** The sidebar's toggle: a button named "Sidebar" with aria-expanded, its shortcut in a tooltip. */
function SidebarToggle() {
  const { t } = useTranslation();
  return (
    <Tip
      label={t('shell.sidebar', { shortcut: SIDEBAR_SHORTCUT_LABEL })}
      render={<SidebarTrigger className="-ml-2" />}
    />
  );
}

/**
 * Until the person chooses, the sidebar starts expanded only where the board's four default
 * columns still fit beside it (4 × 280 px + gaps and padding + 256 px); below, it starts as the
 * 48 px rail (docs/decisions.md, "App shell").
 */
const sidebarOpenByDefault = () => matchMedia('(min-width: 1472px)').matches;

/** The page a route shows; a card opening or closing keeps the same page. */
const pageKey = (route: Route) => (route.name === 'board' ? `board:${route.workspaceId}` : route.name);

/** `handedOver`: the app took over from the landing page, so its first page is a navigation. */
export function App({ handedOver = false }: { handedOver?: boolean }) {
  return (
    <QueryProvider>
      <Shell handedOver={handedOver} />
    </QueryProvider>
  );
}

function Shell({ handedOver }: { handedOver: boolean }) {
  const { t } = useTranslation();
  const { session: stored, reconnecting } = useSession();
  // While a stored session waits for an answer, every page reads as still loading: no landing
  // page and no sign-in, and the page the person was on comes back by itself. The sign-in page
  // itself stays open to anyone who chose it over waiting.
  const route = useRoute();
  const session = reconnecting && route.name !== 'sign-in' ? undefined : stored;
  const page = pageKey(route);
  const main = useRef<HTMLElement>(null);
  // The page the document loaded on keeps the browser's own focus; it is forgotten once left.
  const loadedPage = useRef(handedOver ? '' : page);

  // A new page moves focus to its content, as a full page load would put a screen reader there.
  useEffect(() => {
    if (page === loadedPage.current) return;
    loadedPage.current = '';
    // Pages other than a board scroll the window, which would otherwise keep the last page's offset.
    scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [page]);

  // A signed-in `/` loaded here forwards to a board: that board is still the page load.
  const keepLoadFocus = useCallback((workspaceId: string) => {
    if (loadedPage.current === 'home') loadedPage.current = pageKey({ name: 'board', workspaceId, cardId: null });
  }, []);

  // A board fills the window and scrolls inside itself; every other page scrolls as a whole.
  // While the session loads, a board route keeps the board shell, so it does not jump.
  const board = route.name === 'board' && session !== null;
  // Signed in, every page but the consent screen sits beside the sidebar; the consent screen is
  // one decision an MCP client is waiting on, so nothing leads away from it.
  const shell = session && route.name !== 'consent' ? session : null;
  const [sidebarOpen, setSidebarOpen] = useSidebarState(sidebarOpenByDefault);
  const profile = useMyProfile(shell?.user.id ?? null);

  // The sign-in page has nothing to offer a signed-in person, and must not come back on Back:
  // a sign-in that returns here (GitHub, a magic link) goes on to `/`, which opens a workspace.
  const signedInOnSignIn = route.name === 'sign-in' && !!session;
  useEffect(() => {
    if (!signedInOnSignIn) return;
    // A sign-in that returned to the page the document loaded on is still that page load: the
    // workspace `/` opens takes its place and keeps the browser's own focus.
    if (loadedPage.current === 'sign-in') loadedPage.current = 'home';
    // Opened from the landing page in this tab: Back to its entry, so no second `/` stacks up.
    if (exitTo(history.state, '/') === 'back') history.back();
    else navigate('/', { replace: true });
  }, [signedInOnSignIn]);

  // Signed out, `/` is the landing page, with its own header and footer, unless a sign-in came
  // back to `/` with an error, which the sign-in page says. While the session loads, the shell.
  const landing = route.name === 'home' && session === null && !signInErrorFromUrl(location.href);

  // Without the sidebar there is no account menu, so the header holds the languages, as the landing
  // page's does. Not while a session may still load: its account menu is about to show.
  const languages = !shell && (session !== undefined || reconnecting);
  // A signed-out reader of a docs page gets the landing page's Sign in too.
  const visitor = session === null && route.name === 'doc';

  const content = (
    <div className={cn('flex min-w-0 flex-1 flex-col', board ? 'h-dvh' : 'min-h-dvh')}>
      {/* One line down to 320 px: tighter padding and gaps below sm. */}
      <header className="flex items-center gap-3 border-b px-4 py-2.5 sm:gap-4 sm:px-6">
        {shell && <SidebarToggle />}
        {/* With the sidebar, its own logo leads home from md up; the sheet hides it below. */}
        <AppLink
          to="/"
          className={cn('wordmark block h-7 w-[6.125rem] shrink-0 rounded-sm font-semibold', shell && 'md:hidden')}
        >
          <span className="sr-only forced-colors:not-sr-only">{t('shell.home')}</span>
        </AppLink>
        {/* Where they do not fit beside Sign in, the language and theme controls wrap below it. */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
          {visitor && (
            <AppLink to="/sign-in" className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
              {t('signIn.link')}
            </AppLink>
          )}
          {shell && <Notifications userId={shell.user.id} />}
          <div className="flex items-center gap-2 sm:gap-3">
            {languages && <LanguageControl />}
            <ThemeControl />
          </div>
        </div>
      </header>
      {shell && <RealtimeStatus />}
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={cn('flex flex-1 flex-col outline-none', board ? 'min-h-0' : 'pb-(--toast-clearance)')}
      >
        {/* The notices and the docs are public: anyone may read them before signing in. */}
        {route.name === 'privacy' ? (
          <PrivacyNotice />
        ) : route.name === 'legal' ? (
          <LegalNotice />
        ) : route.name === 'doc' ? (
          <DocPage slug={route.slug} />
        ) : session === undefined ? (
          reconnecting && <PageReconnecting />
        ) : route.name === 'not-found' ? (
          // Signed in or not: an address that leads nowhere says so, with the way back that fits.
          <PageNotFound signedIn={session !== null} />
        ) : session === null ? (
          <SignIn {...(route.name === 'consent' ? { reason: t('signIn.consentReason') } : {})} />
        ) : route.name === 'sign-in' ? null : route.name === 'home' ? (
          <Home userId={session.user.id} onForward={keepLoadFocus} />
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
          <PageNotFound signedIn />
        )}
      </main>
      <Footer route={route} />
    </div>
  );

  // One toaster in one place for every branch: a message sent as the page swaps (an account
  // deleted, then the landing page) keeps its toast and its announcement.
  return (
    <>
      {landing ? (
        <Suspense fallback={null}>
          <Landing />
        </Suspense>
      ) : (
        <TooltipProvider>
          <a
            href="#main"
            className="sr-only rounded-md border bg-background text-sm focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
          >
            {t('shell.skip')}
          </a>
          {shell ? (
            <MeContext value={shell.user.id}>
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
            </MeContext>
          ) : (
            <div className="flex min-h-dvh">{content}</div>
          )}
        </TooltipProvider>
      )}
      <Toaster />
    </>
  );
}
