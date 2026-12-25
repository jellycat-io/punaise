import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase.ts';

export type SessionState = {
  /** The web session; undefined while the stored one (or a sign-in callback) is read. */
  session: Session | null | undefined;
  /**
   * A stored session whose refresh got no answer: auth-js keeps it and its auto-refresh tries
   * again, so the page waits for it rather than asking to sign in. A refresh token the server
   * refused ends the session instead (SIGNED_OUT).
   */
  reconnecting: boolean;
};

export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ session: undefined, reconnecting: false });
  // A sign-out seen before the first read answers (from another tab, say) is newer than it.
  const signedOut = useRef(false);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data, error }) =>
      setState((now) =>
        // A session or a sign-out an event brought meanwhile is newer than this read.
        now.session || signedOut.current
          ? now
          : { session: data.session, reconnecting: !data.session && isAuthRetryableFetchError(error) },
      ),
    );
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') signedOut.current = true;
      if (next) signedOut.current = false;
      setState((now) =>
        next || event === 'SIGNED_OUT'
          ? { session: next, reconnecting: false }
          : // No session on an event that does not end it (the first one, after a refresh with no
            // answer): a wait for the stored session goes on.
            { session: null, reconnecting: now.reconnecting },
      );
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return state;
}
