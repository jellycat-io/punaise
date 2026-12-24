// Whether Supabase Auth takes new accounts, and plain words for its refusals. The setting lives in
// Supabase alone (`disable_signup`); the sign-in page reads it rather than keeping a copy. The two
// constants below are the English texts and also mark those cases: the page shows them in its
// language (`signInText` in sign-in.tsx).

export const SIGN_UPS_CLOSED = 'New accounts are closed for now. Existing accounts sign in as usual.';
export const SIGN_IN_FAILED = 'Sign-in failed. Try again.';

// Supabase Auth's codes for a sign-in that would create an account while sign-ups are off, from
// GitHub or an email link: `signup_disabled`, and `otp_disabled` for an email-only refusal.
const CLOSED = new Set(['signup_disabled', 'otp_disabled']);

/** The words to show for a failed sign-in: the closed notice for a refused new account. */
export function signInErrorText(code: string | undefined, message: string): string {
  return code && CLOSED.has(code) ? SIGN_UPS_CLOSED : message;
}

/**
 * The error Supabase Auth sent back in the address after a provider sign-in (query string or
 * fragment), as words, or null when there is none.
 */
export function signInErrorFromUrl(href: string): string | null {
  const url = new URL(href);
  for (const params of [url.searchParams, new URLSearchParams(url.hash.slice(1))]) {
    if (params.has('error')) {
      return signInErrorText(params.get('error_code') ?? undefined, params.get('error_description') ?? SIGN_IN_FAILED);
    }
  }
  return null;
}

/** The address without Supabase Auth's error parameters, to send the next sign-in back to. */
export function withoutSignInError(href: string): string {
  const url = new URL(href);
  for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key);
  if (new URLSearchParams(url.hash.slice(1)).has('error')) url.hash = '';
  return url.href;
}

/** Whether new accounts are refused, from Supabase Auth's public settings; null when unknown. */
export async function signUpsClosed(supabaseUrl: string, publishableKey: string): Promise<boolean | null> {
  try {
    const res = await fetch(new URL('auth/v1/settings', supabaseUrl.endsWith('/') ? supabaseUrl : `${supabaseUrl}/`), {
      headers: { apikey: publishableKey },
    });
    if (!res.ok) return null;
    const settings = (await res.json()) as { disable_signup?: unknown };
    return typeof settings.disable_signup === 'boolean' ? settings.disable_signup : null;
  } catch {
    return null;
  }
}
