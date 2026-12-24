// Which bundle a page load starts with: the landing page alone, or the app. Decided before
// anything renders, from the address and the keys in local storage, so a signed-in person never
// sees the landing page flash and a visitor never downloads the app.

import { stripLocale } from '@/i18n/locale.ts';

export type Entry = 'landing' | 'app';

/** supabase-js keeps the session under `sb-<project ref>-auth-token`; its PKCE verifiers carry a suffix. */
const SESSION_KEY = /^sb-.+-auth-token$/;

/** Supabase Auth's parameters on a sign-in that came back to the address. */
const AUTH_QUERY = ['code', 'error', 'error_code'];
const AUTH_FRAGMENT = ['access_token', 'error'];

/**
 * The landing page for `/` with no stored session and no sign-in coming back; the app for
 * everything else. A stored session is only a hint: the app still asks Supabase, and renders the
 * landing page itself when that session is dead.
 */
export function entryFor(location: { pathname: string; search: string; hash: string }, keys: readonly string[]): Entry {
  if (stripLocale(location.pathname.replace(/\/+$/, '') || '/') !== '/') return 'app';
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (AUTH_QUERY.some((key) => query.has(key)) || AUTH_FRAGMENT.some((key) => fragment.has(key))) return 'app';
  return keys.some((key) => SESSION_KEY.test(key)) ? 'app' : 'landing';
}

/** The keys in local storage, or none where it cannot be read (a privacy mode, a sandbox). */
export function storageKeys(): string[] {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
}
