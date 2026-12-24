// Linking a GitHub App installation to a workspace: `/github/start` opens a linking for the owner,
// `/github/callback` asks GitHub, with the person's own short-lived token, which installations and
// repositories they reach, records that, and sends them back to the workspace's settings.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../src/db/database.types.ts';
import { GithubError, githubHeaders } from './github-auth.ts';
import { repoOf, type Repo } from './github-events.ts';

/** The cookie that ties a callback to the browser that started it. */
export const LINK_COOKIE = '__Host-punaise-github';
const COOKIE_ATTRIBUTES = 'HttpOnly; Secure; SameSite=Lax; Path=/';
/** A linking's life, as `start_github_link` sets it. */
const LINK_SECONDS = 600;
/** GitHub's page size, and the most pages read: 1,000 repositories per installation. */
const PAGE = 100;
const MAX_PAGES = 10;

export type LinkConfig = {
  appOrigin: string;
  apiUrl: string;
  webUrl: string;
  appSlug: string;
  clientId: string;
  clientSecret: string;
  ingestSecret: string;
};

type Db = SupabaseClient<Database>;
type Note = (s: string) => void;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clearCookie = `${LINK_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`;

/** A plain page for a callback that cannot go on; the cookie is cleared either way. */
const failed = (message: string, status = 400) =>
  new Response(`${message}\n`, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'set-cookie': clearCookie, 'cache-control': 'no-store' },
  });

function cookieOf(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return null;
}

/**
 * `POST /github/start` with the owner's web session token and `{workspace, install}`: opens a
 * linking in the database (owner and web checked there), sets the cookie, and answers with the
 * GitHub page to go to: the authorize page, which lists every installation the person reaches,
 * or, with `install: true`, the page that installs the App on another account. GitHub sends an
 * account that has the App already from the install page to its settings, which never come back.
 */
export async function startLink(
  req: Request,
  config: LinkConfig,
  userDb: (token: string) => Db,
  note: Note,
): Promise<Response> {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const from = req.headers.get('origin');
  if (from && from !== config.appOrigin) return new Response('forbidden origin', { status: 403 });
  const token = /^Bearer (\S{1,4096})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return new Response(null, { status: 401 });
  let asked: { workspace?: unknown; install?: unknown };
  try {
    asked = (await req.json()) as typeof asked;
  } catch {
    return new Response(null, { status: 400 });
  }
  const ws = typeof asked.workspace === 'string' && UUID.test(asked.workspace) ? asked.workspace : null;
  if (!ws) return Response.json({ error: 'name a workspace' }, { status: 400 });

  const { data: nonce, error } = await userDb(token).rpc('start_github_link', { ws });
  if (error) {
    if (error.code === 'PGRST301' || /JWT/i.test(error.message)) return new Response(null, { status: 401 });
    // The database's refusal (not an owner, not the web, too many open) is the person's to read.
    if (error.code === 'P0001') return Response.json({ error: error.message }, { status: 403 });
    throw new Error(`start_github_link: ${error.message}`);
  }
  note(`workspace=${ws} linking started`);
  const state = encodeURIComponent(nonce);
  const url =
    asked.install === true
      ? `${config.webUrl}/apps/${encodeURIComponent(config.appSlug)}/installations/new?state=${state}`
      : `${config.webUrl}/login/oauth/authorize?client_id=${encodeURIComponent(config.clientId)}&state=${state}`;
  return Response.json(
    { url },
    {
      headers: {
        'set-cookie': `${LINK_COOKIE}=${nonce}; ${COOKIE_ATTRIBUTES}; Max-Age=${LINK_SECONDS}`,
        'cache-control': 'no-store',
      },
    },
  );
}

type Verified = { id: number; account: string; account_type: 'User' | 'Organization'; repos: Repo[] };

/** Reads every page of a GitHub list, up to MAX_PAGES. */
async function pages<T>(f: typeof fetch, url: string, token: string, pick: (body: unknown) => T[]): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await f(`${url}${url.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`, {
      headers: githubHeaders(token),
    });
    if (!res.ok) throw GithubError.of(res, 'user installations');
    const items = pick(await res.json());
    all.push(...items);
    if (items.length < PAGE) break;
  }
  return all;
}

/** What GitHub shows the person: this App's installations they reach, and the repositories in each. */
async function verifiedFor(f: typeof fetch, config: LinkConfig, token: string): Promise<Verified[]> {
  const installations = await pages(f, `${config.apiUrl}/user/installations`, token, (body) => {
    const list = (body as { installations?: unknown }).installations;
    return Array.isArray(list) ? list : [];
  });
  const verified: Verified[] = [];
  for (const raw of installations.slice(0, 100)) {
    const i = raw as { id?: unknown; account?: { login?: unknown; type?: unknown } };
    const type = i.account?.type;
    if (typeof i.id !== 'number' || !Number.isSafeInteger(i.id) || typeof i.account?.login !== 'string') continue;
    if (type !== 'User' && type !== 'Organization') continue;
    const repos = await pages(f, `${config.apiUrl}/user/installations/${i.id}/repositories`, token, (body) => {
      const list = (body as { repositories?: unknown }).repositories;
      return Array.isArray(list) ? list : [];
    });
    verified.push({
      id: i.id,
      account: i.account.login,
      account_type: type,
      repos: repos.map(repoOf).filter((r): r is Repo => r !== null),
    });
  }
  return verified;
}

/**
 * `GET /github/callback?code&state`: the cookie must match `state`, or, from GitHub's install
 * page, which drops `state`, the person is sent through the authorize page first. The code becomes
 * a user token that only reads which installations and repositories the person reaches, and is
 * revoked before the answer. The person goes back to the workspace's settings to pick what to link.
 */
export async function linkCallback(
  req: Request,
  config: LinkConfig,
  ingestDb: Db,
  f: typeof fetch,
  note: Note,
): Promise<Response> {
  if (req.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
  const url = new URL(req.url);
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  // The cookie holds the linking's nonce, then `<nonce>.<installation>` once bounced (below).
  const raw = cookieOf(req, LINK_COOKIE) ?? '';
  const dot = raw.indexOf('.');
  const nonce = dot < 0 ? raw : raw.slice(0, dot);
  const bounced = dot < 0 ? undefined : raw.slice(dot + 1);
  if (!UUID.test(nonce)) {
    note('no linking cookie');
    return failed('This GitHub link was not started here, or has expired. Start again from the workspace settings.');
  }
  // GitHub's install page drops `state` when it asks for authorization on the way back. That
  // callback's code is never used, since nothing ties it to this browser: the person goes once
  // through the authorize page, which keeps `state`, and comes back here with a code that is.
  if (!state && url.searchParams.has('setup_action') && bounced === undefined) {
    const installation = /^\d{1,20}$/.exec(url.searchParams.get('installation_id') ?? '')?.[0] ?? '0';
    note('install without state: bounced to authorize');
    const authorize = `${config.webUrl}/login/oauth/authorize?client_id=${encodeURIComponent(config.clientId)}&state=${nonce}`;
    return new Response(null, {
      status: 303,
      headers: {
        location: authorize,
        'set-cookie': `${LINK_COOKIE}=${nonce}.${installation}; ${COOKIE_ATTRIBUTES}; Max-Age=${LINK_SECONDS}`,
        'cache-control': 'no-store',
      },
    });
  }
  if (state !== nonce) {
    note('state refused');
    return failed('This GitHub link was not started here, or has expired. Start again from the workspace settings.');
  }
  // RFC 9207: GitHub names itself as the issuer; a code from any other is refused.
  const iss = url.searchParams.get('iss');
  if (iss !== null && iss !== `${config.webUrl}/login/oauth`) {
    note('issuer refused');
    return failed('This GitHub link was not started here, or has expired. Start again from the workspace settings.');
  }
  // The installation the install page named, carried over the bounce: the one the settings tick
  // first. Only one of the person's own verified installations can match it.
  const preselect = bounced && bounced !== '0' && /^\d{1,20}$/.test(bounced) ? bounced : null;
  if (!/^[\w-]{1,200}$/.test(code)) {
    note('no code');
    return failed('GitHub did not authorize Punaise. Start again from the workspace settings.');
  }

  let exchange: Response;
  let granted: { access_token?: unknown; error?: unknown };
  try {
    exchange = await f(`${config.webUrl}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'punaise' },
      body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code }),
    });
    granted = exchange.ok ? ((await exchange.json()) as typeof granted) : {};
  } catch (failure) {
    // No token exists yet, so nothing to revoke.
    note(String(failure).slice(0, 120));
    return failed('GitHub could not be reached just now. Start again from the workspace settings.', 502);
  }
  const token = typeof granted.access_token === 'string' && granted.access_token ? granted.access_token : null;
  if (!token) {
    note(`code refused: ${exchange.status} ${typeof granted.error === 'string' ? granted.error.slice(0, 40) : ''}`);
    return failed('GitHub refused the authorization. Start again from the workspace settings.');
  }

  let verified: Verified[];
  let ws: string;
  try {
    try {
      verified = await verifiedFor(f, config, token);
    } finally {
      // Revoked whatever happened above: the token's only use is this one read.
      const revoked = await f(`${config.apiUrl}/applications/${encodeURIComponent(config.clientId)}/token`, {
        method: 'DELETE',
        headers: {
          ...githubHeaders(token),
          authorization: `Basic ${btoa(`${config.clientId}:${config.clientSecret}`)}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ access_token: token }),
      }).catch(() => null);
      if (!revoked || (revoked.status !== 204 && revoked.status !== 404)) note(`revoke ${revoked?.status ?? 'failed'}`);
    }
    const { data, error } = await ingestDb.rpc('github_verified', {
      secret: config.ingestSecret,
      nonce: state,
      installations: verified,
    });
    if (error?.code === 'P0001') {
      note(`not recorded: ${error.message.slice(0, 80)}`);
      return failed('This GitHub link has expired or was already used. Start again from the workspace settings.');
    }
    if (error) throw new Error(`github_verified: ${error.message}`);
    ws = data;
  } catch (failure) {
    // The person is in a browser, not a delivery log: a page that says what to do, the cookie gone.
    note(String(failure).slice(0, 120));
    return failed('GitHub could not be reached just now. Start again from the workspace settings.', 502);
  }
  note(`installations=${verified.length} verified`);
  return new Response(null, {
    status: 303,
    headers: {
      location: `${config.appOrigin}/w/${ws}/settings?github=${state}${preselect ? `&installation=${preselect}` : ''}`,
      'set-cookie': clearCookie,
      'cache-control': 'no-store',
    },
  });
}
