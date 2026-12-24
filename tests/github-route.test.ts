// The GitHub App's routes with GitHub and the database replaced by a fake fetch: the checks before
// anything is called, what each delivery asks of the database, the refresh, and failures.
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { beforeEach, expect, test } from 'bun:test';
import { createGithubHandler, type GithubConfig } from '../server/github.ts';

const SECRET = 'test-webhook-secret';
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();
const fixture = (name: string) => Bun.file(`${import.meta.dir}/fixtures/github/${name}.json`).text();

type Call = { url: string; method: string; body: unknown; auth: string | null };
let calls: Call[];
/** What each database function answers; a function missing here answers 404. */
let rpc: Record<string, unknown>;
/** What GitHub answers, by path. */
let github: Record<string, { status: number; body?: unknown; headers?: Record<string, string> }>;
let hang = false;

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const headers = new Headers(init?.headers);
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  calls.push({
    url: url.pathname + url.search,
    method: init?.method ?? 'GET',
    body,
    auth: headers.get('authorization'),
  });
  if (hang)
    return new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
    );
  if (url.host === 'supabase.test') {
    const fn = url.pathname.replace('/rest/v1/rpc/', '');
    if (!(fn in rpc)) return Response.json({ message: `no ${fn}` }, { status: 404 });
    const answer = rpc[fn];
    if (answer instanceof Response) return answer;
    return Response.json(answer);
  }
  const reply = github[url.pathname] ?? { status: 404 };
  return Response.json(reply.body ?? {}, { status: reply.status, headers: reply.headers ?? {} });
}) as typeof fetch;

const config: GithubConfig = {
  supabaseUrl: 'http://supabase.test',
  supabaseKey: 'publishable',
  appUrl: 'http://app.test',
  clientId: 'Iv23liTest',
  clientSecret: 'client-secret',
  privateKey: pem,
  webhookSecret: SECRET,
  ingestSecret: 'ingest-secret',
  apiUrl: 'http://github.test',
  fetch: fakeFetch,
  now: () => Date.parse('2026-12-24T12:00:00Z'),
};
const handle = createGithubHandler(config);

const rpcCalls = () =>
  calls.filter((c) => c.url.startsWith('/rest/v1/rpc/')).map((c) => c.url.slice('/rest/v1/rpc/'.length));

async function deliver(
  event: string,
  body: string,
  opts: { signature?: string | null; delivery?: string; type?: string } = {},
) {
  const signature =
    opts.signature === undefined ? `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}` : opts.signature;
  return handle(
    new Request('http://app.test/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': opts.type ?? 'application/json',
        'x-github-event': event,
        'x-github-delivery': opts.delivery ?? '11111111-2222-4333-8444-555555555555',
        ...(signature ? { 'x-hub-signature-256': signature } : {}),
      },
      body,
    }),
  );
}

beforeEach(() => {
  calls = [];
  hang = false;
  rpc = {
    github_seen: false,
    github_done: null,
    github_installation: null,
    github_pr_status: true,
    github_wants_checks: true,
    github_checks: 1,
    github_pr_gone: null,
    github_names_to_resolve: [],
    github_name_resolved: 1,
  };
  github = {
    '/app/installations/9200000001/access_tokens': { status: 201, body: { token: 'ghs_test' } },
    [`/repos/salty-max/marrow/commits/${'1'.repeat(40)}/check-runs`]: {
      status: 200,
      body: { check_runs: [{ status: 'completed', conclusion: 'success' }, { status: 'in_progress' }] },
    },
  };
});

test('nothing reaches the database or GitHub before the method, headers, size and signature pass', async () => {
  const body = await fixture('pull_request.opened');
  expect((await handle(new Request('http://app.test/github/webhook'))).status).toBe(405);
  expect((await deliver('pull_request', body, { type: 'text/plain' })).status).toBe(415);
  expect((await deliver('pull_request', body, { delivery: 'not-a-uuid' })).status).toBe(400);
  expect((await deliver('pull_request', body, { signature: null })).status).toBe(400);
  expect((await deliver('pull_request', body, { signature: `sha256=${'0'.repeat(64)}` })).status).toBe(401);
  const big = JSON.stringify({ pad: 'x'.repeat(1024 * 1024) });
  expect((await deliver('pull_request', big)).status).toBe(413);
  expect(calls).toEqual([]);
});

test('an ignored event answers 204 and calls nothing', async () => {
  const opened = JSON.parse(await fixture('pull_request.opened'));
  expect((await deliver('push', JSON.stringify(opened))).status).toBe(204);
  expect((await deliver('pull_request', JSON.stringify({ ...opened, action: 'labeled' }))).status).toBe(204);
  expect(calls).toEqual([]);
});

test('an opening stores the state, reads the head’s checks with a checks-only token, then records the delivery', async () => {
  const res = await deliver('pull_request', await fixture('pull_request.opened'));
  expect(res.status).toBe(200);
  expect(rpcCalls()).toEqual(['github_seen', 'github_pr_status', 'github_checks', 'github_done']);
  const status = calls.find((c) => c.url.endsWith('github_pr_status'))?.body;
  expect(status).toEqual({
    secret: 'ingest-secret',
    installation: 9200000001,
    repo_id: 9100000001,
    owner: 'salty-max',
    repo: 'marrow',
    number: 12,
    state: 'open',
    head_sha: '1'.repeat(40),
    pr_updated_at: '2026-12-24T10:00:00Z',
  });
  const token = calls.find((c) => c.url.endsWith('/access_tokens'));
  expect(token?.body).toEqual({ repository_ids: [9100000001], permissions: { checks: 'read' } });
  expect(token?.auth).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  expect(calls.find((c) => c.url.includes('/check-runs'))?.auth).toBe('Bearer ghs_test');
  expect(calls.find((c) => c.url.endsWith('github_checks'))?.body).toMatchObject({
    passed: 1,
    failed: 0,
    running: 1,
    observed_at: '2026-12-24T12:00:00.000Z',
  });
});

test('a merge or an unchanged state reads no checks; a pull request nobody links costs no GitHub call', async () => {
  await deliver('pull_request', await fixture('pull_request.closed-merged'));
  expect(rpcCalls()).toEqual(['github_seen', 'github_pr_status', 'github_done']);
  calls = [];
  rpc.github_pr_status = false;
  await deliver('pull_request', await fixture('pull_request.opened'));
  expect(rpcCalls()).toEqual(['github_seen', 'github_pr_status', 'github_done']);
  expect(calls.some((c) => c.url.includes('github.test') || c.url.includes('/app/'))).toBe(false);
});

test('checks are read only for a commit a stored pull request has as its head', async () => {
  await deliver('check_suite', await fixture('check_suite.completed'));
  expect(rpcCalls()).toEqual(['github_seen', 'github_wants_checks', 'github_checks', 'github_done']);
  calls = [];
  rpc.github_wants_checks = false;
  await deliver('check_suite', await fixture('check_suite.completed'));
  expect(rpcCalls()).toEqual(['github_seen', 'github_wants_checks', 'github_done']);
  expect(calls.some((c) => c.url.includes('/access_tokens'))).toBe(false);
});

test('an installation event goes to the database as it came', async () => {
  await deliver('installation', await fixture('installation.created'));
  expect(calls.find((c) => c.url.endsWith('github_installation'))?.body).toEqual({
    secret: 'ingest-secret',
    installation: 9200000001,
    action: 'created',
    account: 'salty-max',
    account_type: 'User',
    repos: [{ id: 9100000001, owner: 'salty-max', name: 'marrow' }],
  });
});

test('a repeat answers 200 and does nothing more', async () => {
  rpc.github_seen = true;
  expect((await deliver('pull_request', await fixture('pull_request.opened'))).status).toBe(200);
  expect(rpcCalls()).toEqual(['github_seen']);
});

test('a failure answers 500 and records nothing, so a redelivery is processed', async () => {
  github['/app/installations/9200000001/access_tokens'] = { status: 500 };
  expect((await deliver('pull_request', await fixture('pull_request.opened'))).status).toBe(500);
  expect(rpcCalls()).not.toContain('github_done');
  calls = [];
  rpc.github_pr_status = Response.json({ message: 'that repository is not in this installation' }, { status: 400 });
  expect((await deliver('pull_request', await fixture('pull_request.opened'))).status).toBe(500);
  expect(rpcCalls()).not.toContain('github_done');
});

test('a call past the deadline is cut and the delivery fails', async () => {
  hang = true;
  const started = Date.now();
  const res = await deliver('pull_request', await fixture('pull_request.opened'));
  expect(res.status).toBe(500);
  expect(Date.now() - started).toBeLessThan(9500);
}, 12_000);

const refresh = (body: unknown, headers: Record<string, string> = {}) =>
  handle(
    new Request('http://app.test/github/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer user-token', ...headers },
      body: JSON.stringify(body),
    }),
  );

test('a refresh reads what the caller’s token lists and writes it with the ingest secret', async () => {
  const card = '11111111-2222-4333-8444-555555555555';
  rpc.github_links_to_refresh = [
    {
      installation_id: 9200000001,
      repo_id: 9100000001,
      owner: 'salty-max',
      repo: 'marrow',
      number: 12,
      fetched_at: null,
    },
    {
      installation_id: 9200000001,
      repo_id: 9100000001,
      owner: 'salty-max',
      repo: 'marrow',
      number: 13,
      fetched_at: null,
    },
  ];
  github['/repos/salty-max/marrow/pulls/12'] = {
    status: 200,
    body: JSON.parse(await fixture('pull_request.opened')).pull_request,
  };
  const res = await refresh({ card });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ refreshed: 1, missing: 1, failed: 0, unread: 0 });
  const list = calls.find((c) => c.url.endsWith('github_links_to_refresh'));
  expect(list?.auth).toBe('Bearer user-token');
  expect(list?.body).toEqual({ card });
  expect(rpcCalls()).toEqual([
    'github_names_to_resolve',
    'github_links_to_refresh',
    'github_pr_status',
    'github_checks',
    'github_pr_gone',
  ]);
  const writes = calls.filter((c) => /github_(pr_status|checks|pr_gone)$/.test(c.url));
  expect(writes.every((c) => (c.body as { secret: string }).secret === 'ingest-secret')).toBe(true);
  expect(writes.every((c) => c.auth === 'Bearer publishable')).toBe(true);
  // One token per link, read-only, reused for the checks.
  const tokens = calls.filter((c) => c.url.endsWith('/access_tokens'));
  expect(tokens.map((c) => c.body)).toEqual([
    { repository_ids: [9100000001], permissions: { pull_requests: 'read', checks: 'read' } },
    { repository_ids: [9100000001], permissions: { pull_requests: 'read', checks: 'read' } },
  ]);
});

const link = (number: number) => ({
  installation_id: 9200000001,
  repo_id: 9100000001,
  owner: 'salty-max',
  repo: 'marrow',
  number,
  fetched_at: null,
});

test('a link that fails leaves the others to read, and a merged one reads no checks', async () => {
  rpc.github_links_to_refresh = [link(12), link(13)];
  github['/repos/salty-max/marrow/pulls/12'] = { status: 502 };
  github['/repos/salty-max/marrow/pulls/13'] = {
    status: 200,
    body: JSON.parse(await fixture('pull_request.closed-merged')).pull_request,
  };
  const res = await refresh({ workspace: '11111111-2222-4333-8444-555555555555' });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ refreshed: 1, missing: 0, failed: 1, unread: 0 });
  expect(rpcCalls()).toEqual(['github_names_to_resolve', 'github_links_to_refresh', 'github_pr_status']);
});

test('GitHub’s rate limit, as 429 or as 403 with its header, answers 503 with its wait', async () => {
  github['/app/installations/9200000001/access_tokens'] = { status: 403, headers: { 'retry-after': '30' } };
  const res = await deliver('pull_request', await fixture('pull_request.opened'));
  expect(res.status).toBe(503);
  expect(res.headers.get('retry-after')).toBe('30');
  github['/app/installations/9200000001/access_tokens'] = { status: 403, headers: { 'x-ratelimit-remaining': '0' } };
  expect((await deliver('pull_request', await fixture('pull_request.opened'))).status).toBe(503);
  github['/app/installations/9200000001/access_tokens'] = { status: 403 };
  expect((await deliver('pull_request', await fixture('pull_request.opened'))).status).toBe(500);
});

test('a rate limit stops a refresh and answers 503 with GitHub’s wait', async () => {
  rpc.github_links_to_refresh = [link(12), link(13)];
  github['/app/installations/9200000001/access_tokens'] = {
    status: 403,
    headers: { 'x-ratelimit-remaining': '0', 'retry-after': '60' },
  };
  const res = await refresh({ workspace: '11111111-2222-4333-8444-555555555555' });
  expect(res.status).toBe(503);
  expect(res.headers.get('retry-after')).toBe('60');
  expect(calls.filter((c) => c.url.endsWith('/access_tokens'))).toHaveLength(1);
});

test('a token that is no signed-in person’s may not refresh', async () => {
  rpc.github_links_to_refresh = Response.json({ code: '42501', message: 'permission denied' }, { status: 401 });
  expect((await refresh({ card: '11111111-2222-4333-8444-555555555555' })).status).toBe(403);
});

test('a delivery naming a repository GitHub would not allow is ignored', async () => {
  const checks = JSON.parse(await fixture('check_suite.completed'));
  checks.repository.name = '..';
  expect((await deliver('check_suite', JSON.stringify(checks))).status).toBe(204);
  checks.repository.name = 'marrow';
  checks.repository.owner.login = 'a/../b';
  expect((await deliver('check_suite', JSON.stringify(checks))).status).toBe(204);
  checks.repository.owner.login = 'a--b';
  expect((await deliver('check_suite', JSON.stringify(checks))).status).toBe(204);
  expect(calls).toEqual([]);
});

test('the route also comes from Vercel’s rewrite', async () => {
  rpc.github_links_to_refresh = [];
  const res = await handle(
    new Request('http://app.test/api/github?route=refresh', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token' },
      body: JSON.stringify({ card: '11111111-2222-4333-8444-555555555555' }),
    }),
  );
  expect(res.status).toBe(200);
  expect((await handle(new Request('http://app.test/api/github?route=nope', { method: 'POST' }))).status).toBe(404);
});

test('a refresh wants a token, one card or workspace, and no foreign origin', async () => {
  const card = '11111111-2222-4333-8444-555555555555';
  expect((await refresh({ card }, { authorization: '' })).status).toBe(401);
  expect((await refresh({})).status).toBe(400);
  expect((await refresh({ card, workspace: card })).status).toBe(400);
  expect((await refresh({ card: 'nope' })).status).toBe(400);
  expect((await refresh({ card }, { origin: 'https://evil.test' })).status).toBe(403);
  expect(calls).toEqual([]);
  rpc.github_links_to_refresh = [];
  expect((await refresh({ card }, { origin: 'http://app.test' })).status).toBe(200);
});

test('a name no covered repository has is asked of GitHub once, through each installation, metadata alone', async () => {
  const ws = '11111111-2222-4333-8444-555555555555';
  rpc.github_links_to_refresh = [];
  const row = (installation_id: number, repo_ids: number[]) => ({
    workspace_id: ws,
    owner: 'salty-max',
    repo: 'marrow',
    installation_id,
    repo_ids,
  });
  rpc.github_names_to_resolve = [row(9200000002, [9100000005]), row(9200000001, [9100000001, 9100000002])];
  github['/app/installations/9200000002/access_tokens'] = { status: 201, body: { token: 'ghs_other' } };
  // The repository moved to jellycat-io/marrow: GitHub's redirect names its id.
  github['/repos/salty-max/marrow'] = {
    status: 301,
    headers: { location: 'http://github.test/repositories/9100000001' },
  };
  const res = await refresh({ workspace: ws });
  expect(res.status).toBe(200);
  const tokens = calls.filter((c) => c.url.endsWith('/access_tokens')).map((c) => [c.url, c.body]);
  expect(tokens).toEqual([
    [
      '/app/installations/9200000002/access_tokens',
      { repository_ids: [9100000005], permissions: { metadata: 'read' } },
    ],
    [
      '/app/installations/9200000001/access_tokens',
      { repository_ids: [9100000001, 9100000002], permissions: { metadata: 'read' } },
    ],
  ]);
  const resolved = () => calls.filter((c) => c.url.endsWith('github_name_resolved')).map((c) => c.body);
  // The first installation's token does not reach 9100000001, so its redirect is not taken.
  expect(resolved()).toEqual([
    { secret: 'ingest-secret', ws, owner: 'salty-max', repo: 'marrow', repo_id: 9100000001 },
  ]);

  // A redirect anywhere else, a foreign id or a 404 is the same miss.
  for (const reply of [
    { status: 301, headers: { location: 'https://evil.test/repositories/9100000001' } },
    { status: 301, headers: { location: 'http://github.test/repositories/9100000009' } },
    { status: 200, body: { id: 9100000009 } },
    { status: 404 },
  ]) {
    calls = [];
    github['/repos/salty-max/marrow'] = reply;
    rpc.github_names_to_resolve = [row(9200000001, [9100000001])];
    expect((await refresh({ workspace: ws })).status).toBe(200);
    expect(resolved()).toEqual([{ secret: 'ingest-secret', ws, owner: 'salty-max', repo: 'marrow', repo_id: null }]);
  }
  // A failure is the same miss, so a name that keeps failing waits an hour like any other.
  calls = [];
  github['/repos/salty-max/marrow'] = { status: 502 };
  expect((await refresh({ workspace: ws })).status).toBe(200);
  expect(resolved()).toEqual([{ secret: 'ingest-secret', ws, owner: 'salty-max', repo: 'marrow', repo_id: null }]);
  // A token GitHub refuses is asked for once per refresh, whatever the names.
  calls = [];
  github['/app/installations/9200000001/access_tokens'] = { status: 422 };
  rpc.github_names_to_resolve = [row(9200000001, [9100000001]), { ...row(9200000001, [9100000001]), repo: 'other' }];
  expect((await refresh({ workspace: ws })).status).toBe(200);
  expect(calls.filter((c) => c.url.endsWith('/access_tokens'))).toHaveLength(1);
  expect(resolved().map((r) => (r as { repo: string }).repo)).toEqual(['marrow', 'other']);
});

test('other paths are not found', async () => {
  expect((await handle(new Request('http://app.test/github/nope', { method: 'POST' }))).status).toBe(404);
});

test('a fetch that takes no redirect reads GitHub’s 301 and its location, as the resolve needs', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(null, { status: 301, headers: { location: 'https://api.github.com/repositories/1' } }),
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/repos/o/r`, { redirect: 'manual' });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://api.github.com/repositories/1');
  } finally {
    await server.stop(true);
  }
});
