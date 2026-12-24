// The GitHub App's routes: the webhook GitHub delivers to, and the refresh the board and the MCP
// server ask for. Neither holds a service-role key. Writes go through the database's `github_*`
// functions with the ingest secret; the caller's own token only chooses what a refresh reads.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../src/db/database.types.ts';
import { GithubError, githubHeaders, installationToken, verifySignature, type GithubApi } from './github-auth.ts';
import { linkCallback, startLink, type LinkConfig } from './github-linking.ts';
import {
  pullRequestOf,
  readDelivery,
  summarizeChecks,
  type ChecksSummary,
  type Ingest,
  type Repo,
} from './github-events.ts';

/** The largest delivery read; GitHub's `pull_request` and check payloads are tens of KB. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Every GitHub and database call of one request shares this; GitHub gives a delivery 10 s. */
const DEADLINE_MS = 8000;
/** A status read this recently is not read again by a refresh. */
const FRESH_MS = 60_000;
/** A refresh stops starting links this close to the deadline, to answer in time. */
const REFRESH_RESERVE_MS = 1500;
/** The most check runs counted on one commit: one page. */
const CHECK_RUNS_PAGE = 100;

export type GithubConfig = {
  supabaseUrl: string;
  supabaseKey: string;
  /** The web app's origin: the one browser origin the refresh answers. */
  appUrl: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
  ingestSecret: string;
  /** The App's URL name, for the install link; linking is off without it. */
  appSlug?: string;
  /** GitHub's REST API and web roots; tests point them elsewhere. */
  apiUrl?: string;
  webUrl?: string;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
};

type Db = SupabaseClient<Database>;

/** Echoes at most this much of untrusted text in the log. */
const quote = (input: string) => JSON.stringify(input.length > 80 ? `${input.slice(0, 80)}…` : input);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A fetch whose every call ends by the request's deadline. */
function withDeadline(base: typeof fetch, deadline: number): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    base(input, { ...init, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) })) as typeof fetch;
}

/** Reads a body up to `max` bytes; null past it. */
async function readCapped(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > max) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** The repository id in GitHub's redirect to its own address for it, the only redirect taken. */
function idOf(apiUrl: string, location: string | null): number | null {
  const prefix = `${apiUrl}/repositories/`;
  const rest = location?.startsWith(prefix) ? location.slice(prefix.length) : '';
  return /^\d{1,20}$/.test(rest) ? Number(rest) : null;
}

/** The database calls the App makes, each with the ingest secret. */
function ingestOf(db: Db, secret: string) {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(fn as never, { secret, ...args } as never);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  return {
    seen: (delivery: string) => call<boolean>('github_seen', { delivery }),
    done: (delivery: string, event: string) => call<null>('github_done', { delivery, event }),
    installation: (i: Extract<Ingest, { kind: 'installation' }>) =>
      call<null>('github_installation', {
        installation: i.installation,
        action: i.action,
        account: i.account,
        account_type: i.accountType,
        repos: i.repos,
      }),
    status: (
      installation: number,
      repo: Repo,
      pr: { number: number; state: string; headSha: string; updatedAt: string },
    ) =>
      call<boolean>('github_pr_status', {
        installation,
        repo_id: repo.id,
        owner: repo.owner,
        repo: repo.name,
        number: pr.number,
        state: pr.state,
        head_sha: pr.headSha,
        pr_updated_at: pr.updatedAt,
      }),
    nameResolved: (ws: string, owner: string, repo: string, repoId: number | null) =>
      call<number>('github_name_resolved', { ws, owner, repo, repo_id: repoId }),
    wantsChecks: (installation: number, repoId: number, headSha: string) =>
      call<boolean>('github_wants_checks', { installation, repo_id: repoId, head_sha: headSha }),
    checks: (installation: number, repoId: number, headSha: string, observedAt: string, c: ChecksSummary) =>
      call<number>('github_checks', {
        installation,
        repo_id: repoId,
        head_sha: headSha,
        observed_at: observedAt,
        passed: c.passed,
        failed: c.failed,
        running: c.running,
      }),
    gone: (installation: number, repoId: number, number: number) =>
      call<null>('github_pr_gone', { installation, repo_id: repoId, number }),
  };
}

type IngestCalls = ReturnType<typeof ingestOf>;

export function createGithubHandler(config: GithubConfig): (req: Request) => Promise<Response> {
  const baseFetch = config.fetch ?? fetch;
  const now = config.now ?? Date.now;
  const apiUrl = (config.apiUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  const appOrigin = new URL(config.appUrl).origin;
  const linking: LinkConfig | null = config.appSlug
    ? {
        appOrigin,
        apiUrl,
        webUrl: (config.webUrl ?? 'https://github.com').replace(/\/+$/, ''),
        appSlug: config.appSlug,
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        ingestSecret: config.ingestSecret,
      }
    : null;

  const client = (f: typeof fetch, token?: string): Db =>
    createClient<Database>(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: f, ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) },
    });

  /**
   * Asks GitHub, once, where the names links use that match no covered repository lead: each name
   * through every installation the workspace links, with a token reaching only the repositories it
   * covers there, metadata alone. GitHub answers a moved repository with a 301 to its id; that id
   * is written when the workspace covers it. Anything else, a failure included, is the same miss,
   * asked again after an hour, so the answer tells nothing about repositories outside the
   * workspace and a name that keeps failing does not hold the others back. Returns how many links
   * took an id.
   */
  async function resolveNames(
    api: GithubApi,
    ingest: ReturnType<typeof ingestOf>,
    rows: { workspace_id: string; owner: string; repo: string; installation_id: number; repo_ids: number[] }[],
    deadline: number,
    note: (s: string) => void,
  ): Promise<number> {
    const byName = new Map<string, typeof rows>();
    for (const r of rows)
      byName.set(`${r.workspace_id} ${r.owner}/${r.repo}`, [
        ...(byName.get(`${r.workspace_id} ${r.owner}/${r.repo}`) ?? []),
        r,
      ]);
    // A token per installation, or null once minting it failed in this refresh.
    const tokens = new Map<number, string | null>();
    let moved = 0;
    for (const tries of byName.values()) {
      if (deadline - Date.now() < 2 * REFRESH_RESERVE_MS) break;
      const [{ workspace_id: ws, owner, repo }] = tries as [(typeof rows)[number]];
      let found: number | null = null;
      for (const t of tries) {
        if (t.repo_ids.length === 0 || tokens.get(t.installation_id) === null) continue;
        try {
          let token = tokens.get(t.installation_id);
          if (!token) {
            tokens.set(t.installation_id, null);
            token = await installationToken(api, t.installation_id, t.repo_ids, 'metadata');
            tokens.set(t.installation_id, token);
          }
          const res = await api.fetch(`${apiUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
            headers: githubHeaders(token),
            redirect: 'manual',
          });
          if (res.status === 301 || res.status === 307) {
            const id = idOf(apiUrl, res.headers.get('location'));
            if (id !== null && t.repo_ids.includes(id)) found = id;
          } else if (res.ok) {
            const id = ((await res.json().catch(() => null)) as { id?: unknown } | null)?.id;
            if (typeof id === 'number' && t.repo_ids.includes(id)) found = id;
          } else if (res.status !== 404) {
            throw GithubError.of(res, 'repository');
          }
        } catch (failure) {
          if (failure instanceof GithubError && failure.status === 429) throw failure;
          note(`resolve ${quote(String(failure))}`);
        }
        if (found) break;
      }
      moved += await ingest.nameResolved(ws, owner, repo, found);
    }
    return moved;
  }

  /**
   * Reads a commit's check runs and stores the counts, with the token given (a refresh's, which
   * may read checks) or a new checks-only one.
   */
  async function readChecks(
    api: GithubApi,
    ingest: IngestCalls,
    installation: number,
    repo: Repo,
    headSha: string,
    token?: string,
  ) {
    token ??= await installationToken(api, installation, repo.id, 'checks');
    const url = `${apiUrl}/repos/${repo.owner}/${repo.name}/commits/${headSha}/check-runs?filter=latest&per_page=${CHECK_RUNS_PAGE}`;
    const res = await api.fetch(url, { headers: githubHeaders(token) });
    if (!res.ok) throw GithubError.of(res, 'check runs');
    const { check_runs } = (await res.json()) as { check_runs?: unknown };
    const observedAt = new Date(now()).toISOString();
    return ingest.checks(installation, repo.id, headSha, observedAt, summarizeChecks(check_runs));
  }

  async function webhook(req: Request, f: typeof fetch, note: (s: string) => void): Promise<Response> {
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const delivery = req.headers.get('x-github-delivery') ?? '';
    const event = req.headers.get('x-github-event') ?? '';
    const signature = req.headers.get('x-hub-signature-256');
    const type = (req.headers.get('content-type') ?? '').split(';')[0]?.trim();
    if (type !== 'application/json') return new Response(null, { status: 415 });
    if (!UUID.test(delivery) || !/^[a-z_]{1,60}$/.test(event) || !signature) return new Response(null, { status: 400 });
    note(`delivery=${delivery} event=${event}`);
    const body = await readCapped(req, MAX_BODY_BYTES);
    if (!body) return new Response(null, { status: 413 });
    if (!(await verifySignature(config.webhookSecret, body, signature))) {
      note('signature refused');
      return new Response(null, { status: 401 });
    }
    let payload: unknown;
    try {
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    } catch {
      return new Response(null, { status: 400 });
    }
    const asked = readDelivery(event, payload);
    if ('ignore' in asked) {
      note(`ignored: ${asked.ignore}`);
      return new Response(null, { status: 204 });
    }

    const ingest = ingestOf(client(f), config.ingestSecret);
    if (await ingest.seen(delivery)) {
      note('repeat');
      return new Response(null, { status: 200 });
    }
    const api: GithubApi = { apiUrl, clientId: config.clientId, privateKey: config.privateKey, fetch: f, now };

    if (asked.kind === 'installation') {
      await ingest.installation(asked);
      note(`installation=${asked.installation} ${asked.action}`);
    } else if (asked.kind === 'pull_request') {
      const changed = await ingest.status(asked.installation, asked.repo, asked);
      note(`repo=${asked.repo.id} #${asked.number} ${asked.action} ${asked.state}${changed ? '' : ' unchanged'}`);
      // A new head, or a pull request newly kept: its checks are read now, not left at the
      // previous commit's.
      if (changed && (asked.state === 'open' || asked.state === 'draft'))
        await readChecks(api, ingest, asked.installation, asked.repo, asked.headSha);
    } else if (await ingest.wantsChecks(asked.installation, asked.repo.id, asked.headSha)) {
      const updated = await readChecks(api, ingest, asked.installation, asked.repo, asked.headSha);
      note(`repo=${asked.repo.id} checks ${asked.headSha.slice(0, 7)} rows=${updated}`);
    } else {
      note(`repo=${asked.repo.id} checks not kept`);
    }
    await ingest.done(delivery, event);
    return new Response(null, { status: 200 });
  }

  async function refresh(
    req: Request,
    f: typeof fetch,
    note: (s: string) => void,
    deadline: number,
  ): Promise<Response> {
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
    const from = req.headers.get('origin');
    if (from && from !== appOrigin) return new Response('forbidden origin', { status: 403 });
    const token = /^Bearer (\S{1,4096})$/.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!token) return new Response(null, { status: 401 });
    const body = await readCapped(req, 4096);
    let asked: { card?: unknown; workspace?: unknown } = {};
    try {
      asked = body && body.length > 0 ? (JSON.parse(new TextDecoder().decode(body)) as typeof asked) : {};
    } catch {
      return new Response(null, { status: 400 });
    }
    const card = typeof asked.card === 'string' && UUID.test(asked.card) ? asked.card : null;
    const ws = typeof asked.workspace === 'string' && UUID.test(asked.workspace) ? asked.workspace : null;
    if (!card === !ws) return Response.json({ error: 'name one card or one workspace' }, { status: 400 });

    const api: GithubApi = { apiUrl, clientId: config.clientId, privateKey: config.privateKey, fetch: f, now };
    const ingest = ingestOf(client(f), config.ingestSecret);
    const target = card ? { card } : { ws: ws! };
    const names = await client(f, token).rpc('github_names_to_resolve', target);
    if (names.error) {
      // 42501: a token that is no signed-in person's, which may not list links.
      const status =
        names.error.code === 'PGRST301' || /JWT/i.test(names.error.message)
          ? 401
          : names.error.code === '42501'
            ? 403
            : 502;
      return new Response(null, { status });
    }
    const moved = await resolveNames(api, ingest, names.data ?? [], deadline, note);
    const { data, error } = await client(f, token).rpc('github_links_to_refresh', target);
    if (error) {
      // 42501: a token that is no signed-in person's, which may not list links.
      const status = error.code === 'PGRST301' || /JWT/i.test(error.message) ? 401 : error.code === '42501' ? 403 : 502;
      return new Response(null, { status });
    }
    const stale = (data ?? []).filter((l) => !l.fetched_at || now() - Date.parse(l.fetched_at) >= FRESH_MS);
    let refreshed = 0;
    let missing = 0;
    let failed = 0;
    let unread = 0;
    // One link failing (a repository the App lost, GitHub's rate limit) leaves the others to
    // read; it is not written, so the next refresh asks again. Links the deadline leaves are
    // left for the next refresh too.
    for (const link of stale) {
      if (deadline - Date.now() < REFRESH_RESERVE_MS) {
        unread = stale.length - refreshed - missing - failed;
        break;
      }
      const repo: Repo = { id: link.repo_id, owner: link.owner, name: link.repo };
      try {
        const pulls = await installationToken(api, link.installation_id, repo.id, 'pulls');
        const res = await f(`${apiUrl}/repos/${repo.owner}/${repo.name}/pulls/${link.number}`, {
          headers: githubHeaders(pulls),
        });
        if (res.status === 404) {
          await ingest.gone(link.installation_id, repo.id, link.number);
          missing++;
          continue;
        }
        if (!res.ok) throw GithubError.of(res, 'pull request');
        const pr = pullRequestOf(await res.json());
        if (!pr) throw new GithubError(502, 'pull request');
        await ingest.status(link.installation_id, repo, pr);
        // Closed and merged pull requests show no checks.
        if (pr.state === 'open' || pr.state === 'draft')
          await readChecks(api, ingest, link.installation_id, repo, pr.headSha, pulls);
        refreshed++;
      } catch (failure) {
        // A rate limit stops the refresh: every later call would be refused too, and the caller
        // gets GitHub's wait as a 503.
        if (failure instanceof GithubError && failure.status === 429) throw failure;
        failed++;
        note(`repo=${repo.id} #${link.number} ${quote(String(failure))}`);
      }
    }
    note(
      `${card ? `card=${card}` : `workspace=${ws}`} links=${data?.length ?? 0} moved=${moved} refreshed=${refreshed} missing=${missing} failed=${failed} unread=${unread}`,
    );
    return Response.json({ refreshed, missing, failed, unread });
  }

  return async (req: Request) => {
    const url = new URL(req.url);
    // vercel.json rewrites /github/<route> to /api/github?route=<route>; the dev server and tests
    // call /github/<route> itself.
    const route = url.pathname === '/api/github' ? `/github/${url.searchParams.get('route') ?? ''}` : url.pathname;
    const started = performance.now();
    const notes: string[] = [];
    const note = (s: string) => notes.push(s);
    const done = (res: Response) => {
      config.log?.(
        `${req.method} ${quote(route)} ${res.status} ${Math.round(performance.now() - started)}ms ${notes.join(' ')}`.trim(),
      );
      return res;
    };
    const deadline = Date.now() + DEADLINE_MS;
    const f = withDeadline(baseFetch, deadline);
    try {
      if (route === '/github/webhook') return done(await webhook(req, f, note));
      if (route === '/github/refresh') return done(await refresh(req, f, note, deadline));
      if (route === '/github/start' || route === '/github/callback') {
        if (!linking) return done(notSetUp());
        if (route === '/github/start') return done(await startLink(req, linking, (token) => client(f, token), note));
        return done(await linkCallback(req, linking, client(f), f, note));
      }
      return done(new Response('not found', { status: 404 }));
    } catch (error) {
      // A 500 records nothing, so GitHub's delivery log shows it failed and a redelivery is
      // processed. The detail goes to the log only.
      note(quote(String(error)));
      if (error instanceof GithubError && error.status === 429)
        return done(
          new Response(null, {
            status: 503,
            headers: error.retryAfter ? { 'retry-after': String(error.retryAfter) } : {},
          }),
        );
      return done(new Response(null, { status: 500 }));
    }
  };
}

/** The handler's settings from the environment, or null when the App is not set up here. */
export function configFromEnv(
  env: Record<string, string | undefined>,
  log?: (line: string) => void,
): GithubConfig | null {
  const keys = [
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'APP_URL',
    'GITHUB_APP_CLIENT_ID',
    'GITHUB_APP_CLIENT_SECRET',
    'GITHUB_APP_PRIVATE_KEY',
    'GITHUB_WEBHOOK_SECRET',
    'GITHUB_INGEST_SECRET',
  ] as const;
  if (keys.some((k) => !env[k])) return null;
  const get = (k: (typeof keys)[number]) => env[k] as string;
  return {
    supabaseUrl: get('SUPABASE_URL'),
    supabaseKey: get('SUPABASE_PUBLISHABLE_KEY'),
    appUrl: get('APP_URL'),
    clientId: get('GITHUB_APP_CLIENT_ID'),
    clientSecret: get('GITHUB_APP_CLIENT_SECRET'),
    privateKey: get('GITHUB_APP_PRIVATE_KEY'),
    webhookSecret: get('GITHUB_WEBHOOK_SECRET'),
    ingestSecret: get('GITHUB_INGEST_SECRET'),
    ...(env.VITE_GITHUB_APP_SLUG ? { appSlug: env.VITE_GITHUB_APP_SLUG } : {}),
    ...(log ? { log } : {}),
  };
}

/** The answer on a server where the App is not set up: every route says so and does nothing. */
export const notSetUp = (): Response => new Response('The GitHub App is not set up on this server.', { status: 503 });
