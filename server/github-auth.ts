// The GitHub App's credentials, used server-side only: the webhook signature check, the App's
// JWT and the installation tokens minted from it. Tokens live for one request, never stored.

import { timingSafeEqual } from 'node:crypto';

const encoder = new TextEncoder();

const hexToBytes = (hex: string): Uint8Array | null => {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
};

/**
 * Whether `header` (`X-Hub-Signature-256`, `sha256=<hex>`) is GitHub's HMAC-SHA256 of the raw body
 * with the webhook secret. The body is the bytes as received, never a re-encoded parse.
 */
export async function verifySignature(
  secret: string,
  body: Uint8Array<ArrayBuffer>,
  header: string | null,
): Promise<boolean> {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const given = hexToBytes(header.slice('sha256='.length));
  if (!given || given.length !== 32) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, body));
  return timingSafeEqual(expected, given);
}

const base64url = (bytes: Uint8Array | string): string =>
  Buffer.from(typeof bytes === 'string' ? encoder.encode(bytes) : bytes).toString('base64url');

/** The DER bytes of a PKCS#8 PEM private key, or null for anything else (a PKCS#1 key included). */
function pkcs8Der(pem: string): Uint8Array<ArrayBuffer> | null {
  const match = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(pem.replace(/\\n/g, '\n'));
  if (!match?.[1]) return null;
  return new Uint8Array(Buffer.from(match[1].replace(/\s+/g, ''), 'base64'));
}

/**
 * The App's JWT: RS256, issued by the App's client ID, back-dated 60 s against clock drift and
 * valid for 9 minutes (GitHub allows at most 10).
 */
export async function appJwt(privateKeyPem: string, clientId: string, nowSeconds: number): Promise<string> {
  const der = pkcs8Der(privateKeyPem);
  if (!der) throw new Error('GITHUB_APP_PRIVATE_KEY is not a PKCS#8 PEM key (openssl pkcs8 -topk8 -nocrypt)');
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: clientId }));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

/** What a token reads: pull requests and checks, checks alone, or repositories' names alone. */
export type TokenScope = 'pulls' | 'checks' | 'metadata';

export type GithubApi = {
  /** GitHub's REST API root. */
  apiUrl: string;
  clientId: string;
  privateKey: string;
  fetch: typeof fetch;
  now: () => number;
};

export const githubHeaders = (token: string): Record<string, string> => ({
  accept: 'application/vnd.github+json',
  authorization: `Bearer ${token}`,
  'user-agent': 'punaise',
  'x-github-api-version': '2022-11-28',
});

/**
 * An installation token for some of an installation's repositories (one, for pull requests and
 * checks), read only, for this request. Its format and length are GitHub's to change, so nothing
 * here reads it.
 */
export async function installationToken(
  api: GithubApi,
  installation: number,
  repoIds: number | number[],
  scope: TokenScope,
): Promise<string> {
  const jwt = await appJwt(api.privateKey, api.clientId, Math.floor(api.now() / 1000));
  const res = await api.fetch(`${api.apiUrl}/app/installations/${installation}/access_tokens`, {
    method: 'POST',
    headers: { ...githubHeaders(jwt), 'content-type': 'application/json' },
    body: JSON.stringify({
      repository_ids: Array.isArray(repoIds) ? repoIds : [repoIds],
      permissions:
        scope === 'pulls'
          ? { pull_requests: 'read', checks: 'read' }
          : scope === 'checks'
            ? { checks: 'read' }
            : { metadata: 'read' },
    }),
  });
  if (!res.ok) throw GithubError.of(res, 'installation token');
  const { token } = (await res.json()) as { token?: unknown };
  if (typeof token !== 'string' || !token) throw new GithubError(502, 'installation token');
  return token;
}

/** A GitHub call that did not answer as hoped; the status says how, 429 for any rate limit. */
export class GithubError extends Error {
  constructor(
    readonly status: number,
    what: string,
    /** Seconds GitHub asks to wait, when it says. */
    readonly retryAfter?: number,
  ) {
    super(`${what}: GitHub answered ${status}`);
  }

  /** GitHub answers a rate limit with 429, or with 403 and a header that says so. */
  static of(res: Response, what: string): GithubError {
    const wait = Number(res.headers.get('retry-after'));
    const retryAfter = Number.isFinite(wait) && wait > 0 ? Math.min(wait, 3600) : undefined;
    const limited =
      res.status === 429 ||
      (res.status === 403 && (retryAfter !== undefined || res.headers.get('x-ratelimit-remaining') === '0'));
    return new GithubError(limited ? 429 : res.status, what, retryAfter);
  }
}
