import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/db/database.types.ts';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
if (!url || !key) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set (see .env.example)');

/** The project's URL and publishable key, for the few calls made outside the client. */
export const supabaseUrl: string = url;
export const supabaseKey: string = key;

/**
 * How long a request (the database, a token refresh) may take, answer included, before it fails.
 * A fetch has no bound of its own: one lost with the network or to a machine's sleep would
 * otherwise keep its page loading for good.
 */
const REQUEST_TIMEOUT = 30_000;

const boundedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const bound = new AbortController();
  // An abort with no reason of its own reads as an `AbortError`, which postgrest-js never retries:
  // the query's one retry is the only one.
  const timer = setTimeout(() => bound.abort(), REQUEST_TIMEOUT);
  const signal = init?.signal ? AbortSignal.any([init.signal, bound.signal]) : bound.signal;
  try {
    const response = await fetch(input, { ...init, signal });
    // The answer's body is read later, still under the bound: the timer stops once it is in.
    const body = await response.arrayBuffer();
    // A status with no body, a write's 204 among them, takes none back.
    const bodiless = response.status === 204 || response.status === 205 || response.status === 304;
    return new Response(bodiless ? null : body, response);
  } finally {
    clearTimeout(timer);
  }
};

/** The web app's client: the signed-in user's session, no OAuth client, so RLS treats it as the web. */
export const supabase = createClient<Database>(url, key, {
  auth: { flowType: 'pkce' },
  // Bun's types add `preconnect` to `typeof fetch`; the browser's fetch, which this calls, has none.
  global: { fetch: boundedFetch as typeof fetch },
});
