// The Content-Security-Policy the build writes into index.html: it names the Supabase origin,
// which only the build's environment knows. vercel.json sends the rest as headers, with
// frame-ancestors, which a <meta> policy cannot carry.

/** The policy for the web app, allowing Supabase's API and its Realtime websocket and nothing else. */
export function contentSecurityPolicy(supabaseUrl: string): string {
  const api = new URL(supabaseUrl).origin;
  const realtime = api.replace(/^http/, 'ws');
  return [
    "default-src 'self'",
    "script-src 'self'",
    // Inline styles are allowed: Base UI's select injects a <style> element, and an injected
    // style is far less dangerous than an injected script. Scripts stay 'self' only.
    "style-src 'self' 'unsafe-inline'",
    // GitHub's avatar host, for the header's account menu; src/domain/avatar.ts admits no other.
    "img-src 'self' https://avatars.githubusercontent.com",
    "font-src 'self'",
    `connect-src 'self' ${api} ${realtime}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

/** index.html with the policy as the first element after the charset, before any script loads. */
export function withContentSecurityPolicy(html: string, supabaseUrl: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(supabaseUrl)}" />`;
  const charset = /<meta charset="[^"]*"\s*\/?>/i;
  if (!charset.test(html)) throw new Error('index.html has no <meta charset> to put the policy after');
  return html.replace(charset, (tag) => `${tag}\n    ${meta}`);
}
