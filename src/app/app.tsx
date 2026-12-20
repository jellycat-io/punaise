import { LogOut } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Account } from '@/features/account/account.tsx';
import { SignIn } from '@/features/auth/sign-in.tsx';
import { Board } from '@/features/board/board.tsx';
import { Connections } from '@/features/oauth/connections.tsx';
import { Consent } from '@/features/oauth/consent.tsx';
import { LegalNotice } from '@/features/legal/legal-notice.tsx';
import { PrivacyNotice } from '@/features/legal/privacy-notice.tsx';
import { ThemeControl } from '@/features/theme.tsx';
import { WorkspaceList } from '@/features/workspaces/workspace-list.tsx';
import { supabase } from '@/lib/supabase.ts';
import { cn } from '@/lib/utils.ts';
import { Footer } from './footer.tsx';
import { AppLink } from './link.tsx';
import { useRoute } from './navigation.ts';
import type { Route } from './routes.ts';
import { useSession } from './session.ts';
import { useTitle } from './title.ts';

function NavLink({ to, current, children }: { to: string; current: boolean; children: ReactNode }) {
  return (
    <AppLink
      to={to}
      aria-current={current ? 'page' : undefined}
      className="rounded-sm text-sm text-muted-foreground hover:text-foreground aria-[current=page]:text-foreground"
    >
      {children}
    </AppLink>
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

  return (
    <div className={board ? 'flex h-dvh flex-col' : 'flex min-h-dvh flex-col'}>
      <a
        href="#main"
        className="sr-only rounded-md border bg-background text-sm focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-2.5">
        <AppLink to="/" className="wordmark block h-7 w-[6.125rem] rounded-sm font-semibold">
          <span className="sr-only forced-colors:not-sr-only">Punaise</span>
        </AppLink>
        {session && (
          <nav aria-label="Main" className="flex items-center gap-4">
            <NavLink to="/" current={route.name === 'home'}>
              Workspaces
            </NavLink>
            <NavLink to="/connections" current={route.name === 'connections'}>
              Connections
            </NavLink>
            <NavLink to="/account" current={route.name === 'account'}>
              Account
            </NavLink>
          </nav>
        )}
        <div className="ml-auto flex items-center gap-3">
          <ThemeControl />
          {session && (
            <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void supabase.auth.signOut()}>
              <LogOut />
            </Button>
          )}
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className={cn('flex flex-1 flex-col outline-none', board && 'min-h-0')}>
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
      <Footer route={route} signedIn={Boolean(session)} slim={board} />
    </div>
  );
}
