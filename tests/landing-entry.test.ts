import { expect, test } from 'bun:test';
import { entryFor } from '../src/app/entry.ts';

const at = (href: string) => {
  const url = new URL(href, 'https://punaise.test');
  return { pathname: url.pathname, search: url.search, hash: url.hash };
};

test('a visitor at / with nothing stored gets the landing page', () => {
  expect(entryFor(at('/'), [])).toBe('landing');
  expect(entryFor(at('/fr'), [])).toBe('landing');
  expect(entryFor(at('/fr/'), [])).toBe('landing');
  expect(entryFor(at('/fr/legal'), [])).toBe('app');
  expect(entryFor(at('/'), ['punaise.theme', 'sb-abc-auth-token-code-verifier'])).toBe('landing');
});

test('a stored session at / loads the app, which checks it', () => {
  expect(entryFor(at('/'), ['sb-abc-auth-token'])).toBe('app');
});

test('a sign-in coming back to / loads the app, which reads it', () => {
  for (const href of ['/?code=x', '/?error=access_denied', '/?error_code=otp_expired', '/#access_token=x', '/#error=x'])
    expect(entryFor(at(href), [])).toBe('app');
});

test('every other path loads the app', () => {
  for (const href of ['/sign-in', '/privacy', '/oauth/consent?authorization_id=x', '/w/abc'])
    expect(entryFor(at(href), [])).toBe('app');
});
