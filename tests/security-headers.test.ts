// The headers vercel.json sends and the policy the build writes into index.html: together
// they are the web app's Content-Security-Policy and transport rules.
import { expect, test } from 'bun:test';
import { contentSecurityPolicy, withContentSecurityPolicy } from '../build/csp.ts';
import vercel from '../vercel.json';

const headers = Object.fromEntries(
  (vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]),
);

test('every response carries the transport and framing headers', () => {
  expect(headers['strict-transport-security']).toMatch(/max-age=\d{8,}/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
});

test('the page policy allows the Supabase origin for fetch and websocket, and nothing else outside', () => {
  const policy = contentSecurityPolicy('https://abc.supabase.co/');
  expect(policy).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('unsafe');
  expect(policy).not.toContain('*');
});

test('the policy goes in before any script', () => {
  const html = '<head>\n    <meta charset="UTF-8" />\n    <script src="/a.js"></script>';
  const out = withContentSecurityPolicy(html, 'http://127.0.0.1:54321');
  expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<script'));
  expect(() => withContentSecurityPolicy('<head></head>', 'http://x.test')).toThrow();
});
