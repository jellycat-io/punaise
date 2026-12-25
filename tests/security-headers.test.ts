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
  // Every directive is pinned whole, so no source slips into one. Inline styles are the one
  // exception to 'self' (docs/decisions.md, "Security").
  expect(policy.split('; ')).toEqual([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https://avatars.githubusercontent.com",
    "font-src 'self'",
    "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ]);
});

test('the policy goes in before any script', () => {
  const html = '<head>\n    <meta charset="UTF-8" />\n    <script src="/a.js"></script>';
  const out = withContentSecurityPolicy(html, 'http://127.0.0.1:54321');
  expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<script'));
  expect(() => withContentSecurityPolicy('<head></head>', 'http://x.test')).toThrow();
});

test('the GitHub App’s routes reach their function before the site’s catch-all', () => {
  const sources = vercel.rewrites.map((r) => r.source);
  const github = sources.indexOf('/github/:path*');
  expect(github).toBeGreaterThanOrEqual(0);
  expect(vercel.rewrites[github]?.destination).toBe('/api/github?route=:path*');
  expect(github).toBeLessThan(sources.findIndex((s) => s.startsWith('/((?!api/')));
});

test('search engines index the landing page, the two notices and the docs pages, and nothing else', () => {
  const rule = vercel.headers.find((h) => h.headers.some((x) => x.key === 'X-Robots-Tag'));
  expect(rule?.headers).toEqual([{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]);
  // Vercel matches a source against the whole path.
  const hidden = (path: string) => new RegExp(`^${rule!.source}$`).test(path);
  for (const path of [
    '/',
    '/privacy',
    '/legal',
    '/docs/setup',
    '/docs/permissions',
    '/fr',
    '/fr/privacy',
    '/fr/legal',
    '/fr/docs/setup',
    '/fr/docs/permissions',
  ])
    expect(hidden(path)).toBe(false);
  for (const path of [
    '/sign-in',
    '/oauth/consent',
    '/account',
    '/connections',
    '/w/abc',
    '/mcp',
    '/github/setup',
    '/fr/sign-in',
    '/fr/oauth/consent',
    '/fr/w/abc',
    '/france',
    '/docs',
    '/docs/setup/x',
  ])
    expect(hidden(path)).toBe(true);
});

const link = (path: string) => vercel.headers.find((h) => h.source === path)?.headers.find((x) => x.key === 'Link');

test('each indexed page names itself canonical, and its English, French and default addresses', () => {
  for (const [en, fr] of [
    ['/', '/fr'],
    ['/legal', '/fr/legal'],
    ['/privacy', '/fr/privacy'],
    ['/docs/setup', '/fr/docs/setup'],
    ['/docs/permissions', '/fr/docs/permissions'],
  ] as const) {
    const site = 'https://punaise.jellycat.fr';
    const expected = `<${site}${en}>; rel="alternate"; hreflang="en", <${site}${fr}>; rel="alternate"; hreflang="fr", <${site}${en}>; rel="alternate"; hreflang="x-default"`;
    expect(link(en)?.value).toBe(`<${site}${en}>; rel="canonical", ${expected}`);
    expect(link(fr)?.value).toBe(`<${site}${fr}>; rel="canonical", ${expected}`);
  }
});

/** Where Vercel's first matching rewrite sends a path. */
const destination = (path: string) =>
  vercel.rewrites.find((r) => new RegExp(`^${r.source.replace(':path*', '.*')}$`).test(path))?.destination;

test('the French landing page, the docs pages, the French paths and every other path each get their own HTML', () => {
  expect(destination('/')).toBe('/index.html');
  expect(destination('/fr')).toBe('/fr.html');
  expect(destination('/fr/legal')).toBe('/app-fr.html');
  expect(destination('/docs/setup')).toBe('/docs-setup.html');
  expect(destination('/fr/docs/permissions')).toBe('/docs-permissions-fr.html');
  expect(destination('/privacy')).toBe('/app.html');
  expect(destination('/w/abc')).toBe('/app.html');
  expect(destination('/assets/x.js')).toBeUndefined();
});
