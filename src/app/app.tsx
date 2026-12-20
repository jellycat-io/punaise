import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { SignIn } from '@/features/auth/sign-in.tsx';
import { Board } from '@/features/board/board.tsx';
import { Connections } from '@/features/oauth/connections.tsx';
import { Consent } from '@/features/oauth/consent.tsx';
import { ThemeControl } from '@/features/theme.tsx';
import { WorkspaceList } from '@/features/workspaces/workspace-list.tsx';
import { supabase } from '@/lib/supabase.ts';
import { navigate, useRoute } from './navigation.ts';
import { useSession } from './session.ts';

function Link({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={to}
      className="text-sm text-muted-foreground hover:text-foreground"
      onClick={(e) => {
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function App() {
  const session = useSession();
  const route = useRoute();

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-4 border-b px-6 py-2.5">
        <a
          href="/"
          className="flex items-center gap-2 font-semibold"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
        >
          <img src="/assets/pin.svg" alt="" className="size-5" /> Punaise
        </a>
        {session && <Link to="/">Workspaces</Link>}
        {session && <Link to="/connections">Connections</Link>}
        <div className="ml-auto flex items-center gap-3">
          <ThemeControl />
          {session && (
            <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void supabase.auth.signOut()}>
              <LogOut />
            </Button>
          )}
        </div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        {session === undefined ? null : session === null ? (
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
        ) : (
          <p className="p-8 text-sm text-muted-foreground">Nothing here.</p>
        )}
      </main>
    </div>
  );
}
