import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/db/database.types.ts';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
if (!url || !key) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set (see .env.example)');

/** The project's URL and publishable key, for the few calls made outside the client. */
export const supabaseUrl: string = url;
export const supabaseKey: string = key;

/** The web app's client: the signed-in user's session, no OAuth client, so RLS treats it as the web. */
export const supabase = createClient<Database>(url, key, { auth: { flowType: 'pkce' } });
