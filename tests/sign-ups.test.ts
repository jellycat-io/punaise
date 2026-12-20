import { afterEach, describe, expect, test } from 'bun:test';
import {
  SIGN_UPS_CLOSED,
  signInErrorFromUrl,
  signInErrorText,
  signUpsClosed,
  withoutSignInError,
} from '../src/features/auth/sign-ups.ts';

describe('sign-in refusals', () => {
  test('a refused new account reads as the closed notice, whichever way it came', () => {
    expect(signInErrorText('signup_disabled', 'Signups not allowed for this instance')).toBe(SIGN_UPS_CLOSED);
    expect(signInErrorText('otp_disabled', 'Signups not allowed for otp')).toBe(SIGN_UPS_CLOSED);
    expect(signInErrorText('over_email_send_rate_limit', 'Too many emails')).toBe('Too many emails');
    expect(signInErrorText(undefined, 'Network error')).toBe('Network error');
  });

  test('an error Supabase sends back in the address, in the query or the fragment', () => {
    const query =
      'https://app.test/?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed';
    expect(signInErrorFromUrl(query)).toBe(SIGN_UPS_CLOSED);
    expect(signInErrorFromUrl('https://app.test/#error=server_error&error_description=Bad+gateway')).toBe(
      'Bad gateway',
    );
    expect(signInErrorFromUrl('https://app.test/w/1?card=2')).toBeNull();
  });

  test('the next sign-in goes back without the error', () => {
    expect(withoutSignInError('https://app.test/w/1?card=2&error=access_denied&error_code=signup_disabled')).toBe(
      'https://app.test/w/1?card=2',
    );
    expect(withoutSignInError('https://app.test/#error=x')).toBe('https://app.test/');
    expect(withoutSignInError('https://app.test/w/1#top')).toBe('https://app.test/w/1#top');
  });
});

describe('whether sign-ups are closed', () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
  const answer = (body: unknown, status = 200) => {
    globalThis.fetch = Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        expect(String(input)).toBe('https://x.test/auth/v1/settings');
        expect(new Headers(init?.headers).get('apikey')).toBe('k');
        return new Response(JSON.stringify(body), { status });
      },
      { preconnect: real.preconnect },
    );
  };

  test("reads Supabase Auth's public setting", async () => {
    answer({ disable_signup: true });
    expect(await signUpsClosed('https://x.test', 'k')).toBe(true);
    answer({ disable_signup: false });
    expect(await signUpsClosed('https://x.test/', 'k')).toBe(false);
  });

  test('is unknown when the answer is missing or broken', async () => {
    answer({}, 200);
    expect(await signUpsClosed('https://x.test', 'k')).toBeNull();
    answer({ disable_signup: true }, 500);
    expect(await signUpsClosed('https://x.test', 'k')).toBeNull();
  });
});
