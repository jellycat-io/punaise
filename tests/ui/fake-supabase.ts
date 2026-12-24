// A stand-in for the web app's Supabase client (src/lib/supabase.ts): a session to read, and
// Realtime channels that never fire. Imported before any app module, so none loads the real one.
import { mock } from 'bun:test';

export const ME_ID = '00000000-0000-4000-8000-000000000001';

const session = { user: { id: ME_ID, email: 'max@test.local' }, access_token: 'test' };
/** The signed-in session the fake client reports; null signs the person out. */
export const auth = { session: session as typeof session | null };

/** A Realtime channel that never fires: the tests reload by hand where they need to. */
const channel = { on: () => channel, subscribe: () => channel };

mock.module('@/lib/supabase.ts', () => ({
  supabaseUrl: 'http://127.0.0.1:54321',
  supabaseKey: 'test',
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: auth.session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    channel: () => channel,
    removeChannel: async () => 'ok',
  },
}));
