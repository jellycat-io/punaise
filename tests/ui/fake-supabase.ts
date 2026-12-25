// A stand-in for the web app's Supabase client (src/lib/supabase.ts): a session to read, and
// Realtime channels the test drives. Imported before any app module, so none loads the real one.
import { mock } from 'bun:test';

export const ME_ID = '00000000-0000-4000-8000-000000000001';

const session = { user: { id: ME_ID, email: 'max@test.local' }, access_token: 'test' };
/** The signed-in session the fake client reports; null signs the person out. */
export const auth = { session: session as typeof session | null };

type FakeSession = typeof session;
type AuthListener = (event: string, next: FakeSession | null) => void;
const authListeners = new Set<AuthListener>();

/** Signs `next` in (or out, with null) as Supabase's client would tell its listeners. */
export function emitAuth(event: 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED', next: FakeSession | null): void {
  auth.session = next;
  for (const listener of authListeners) listener(event, next);
}

type Status = 'SUBSCRIBED' | 'TIMED_OUT' | 'CHANNEL_ERROR' | 'CLOSED';
type Handler = { table: string; listener: (payload: { new: Record<string, unknown> }) => void };

/** A Realtime channel the test drives: it reports a status, or delivers a row, when told to. */
export class FakeChannel {
  readonly handlers: Handler[] = [];
  onStatus: ((status: Status, error?: Error) => void) | null = null;
  constructor(readonly name: string) {}
  on(_type: string, filter: { table: string }, listener: Handler['listener']) {
    this.handlers.push({ table: filter.table, listener });
    return this;
  }
  subscribe(callback?: (status: Status, error?: Error) => void) {
    this.onStatus = callback ?? null;
    return this;
  }
  /** Reports `status` as the server would. */
  report(status: Status) {
    this.onStatus?.(status, status === 'CHANNEL_ERROR' ? new Error('test') : undefined);
  }
  /** Delivers an INSERT of `row` into `table`. */
  insert(table: string, row: Record<string, unknown>) {
    for (const h of this.handlers) if (h.table === table) h.listener({ new: row });
  }
}

/** The channels open now, by name. */
export const channels = new Map<string, FakeChannel>();

mock.module('@/lib/supabase.ts', () => ({
  supabaseUrl: 'http://127.0.0.1:54321',
  supabaseKey: 'test',
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: auth.session }, error: null }),
      onAuthStateChange: (listener: AuthListener) => {
        authListeners.add(listener);
        listener('INITIAL_SESSION', auth.session);
        return { data: { subscription: { unsubscribe: () => authListeners.delete(listener) } } };
      },
    },
    channel: (name: string) => {
      const made = new FakeChannel(name);
      channels.set(name, made);
      return made;
    },
    // As Supabase does: the channel reports CLOSED once the server has seen it leave.
    removeChannel: async (channel: FakeChannel) => {
      if (channels.get(channel.name) === channel) channels.delete(channel.name);
      await Promise.resolve();
      channel.report('CLOSED');
      return 'ok';
    },
  },
}));
