// Linking an installation through the GitHub App's routes, with GitHub and the database replaced
// by a fake fetch: the start's cookie and GitHub URL, and the callback's checks, its reads with the
// person's token, the token's revocation and the redirect.
import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, expect, test } from 'bun:test';
import { createGithubHandler, type GithubConfig } from '../server/github.ts';

const NONCE = '11111111-2222-4333-8444-555555555555';
const WS = '99999999-8888-4777-8666-555555555555';
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

type Call = { host: string; path: string; method: string; body: unknown; auth: string | null };
let calls: Call[];
let rpc: Record<string, unknown>;
let github: Record<string, { status: number; body?: unknown }>;

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const headers = new Headers(init?.headers);
  calls.push({
    host: url.host,
    path: url.pathname + url.search,
    method: init?.method ?? 'GET',
    body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    auth: headers.get('authorization'),
  });
  if (url.host === 'supabase.test') {
    const fn = url.pathname.replace('/rest/v1/rpc/', '');
    const answer = rpc[fn];
    if (answer === undefined) return Response.json({ message: `no ${fn}` }, { status: 404 });
    return answer instanceof Response ? answer : Response.json(answer);
  }
  const reply = github[`${url.host}${url.pathname}`] ?? { status: 404 };
  return reply.status === 204 ? new Response(null, { status: 204 }) : Response.json(reply.body ?? {}, reply);
}) as typeof fetch;

const config: GithubConfig = {
  supabaseUrl: 'http://supabase.test',
  supabaseKey: 'publishable',
  appUrl: 'http://app.test',
  clientId: 'Iv23liTest',
  clientSecret: 'client-secret',
  privateKey: pem,
  webhookSecret: 'webhook',
  ingestSecret: 'ingest-secret',
  appSlug: 'punaise-test',
  apiUrl: 'http://api.test',
  webUrl: 'http://web.test',
  fetch: fakeFetch,
};
const handle = createGithubHandler(config);

beforeEach(() => {
  calls = [];
  rpc = { start_github_link: NONCE, github_verified: WS };
  github = {
    'web.test/login/oauth/access_token': { status: 200, body: { access_token: 'ghu_person' } },
    'api.test/user/installations': {
      status: 200,
      body: {
        installations: [
          { id: 9200000001, account: { login: 'salty-max', type: 'User' } },
          { id: 9200000002, account: { login: 'some-enterprise', type: 'Enterprise' } },
        ],
      },
    },
    'api.test/user/installations/9200000001/repositories': {
      status: 200,
      body: {
        repositories: [
          { id: 9100000001, name: 'marrow', owner: { login: 'salty-max' } },
          { id: 9100000002, name: '..', owner: { login: 'salty-max' } },
        ],
      },
    },
    'api.test/applications/Iv23liTest/token': { status: 204 },
  };
});

const start = (body: unknown, headers: Record<string, string> = {}) =>
  handle(
    new Request('http://app.test/github/start', {
      method: 'POST',
      headers: { authorization: 'Bearer user-token', 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );

const callback = (query: string, cookie: string | null = `__Host-punaise-github=${NONCE}`) =>
  handle(new Request(`http://app.test/github/callback?${query}`, { headers: cookie ? { cookie } : {} }));

test('a start opens a linking with the owner’s token, sets the cookie and names GitHub’s page', async () => {
  const res = await start({ workspace: WS });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    url: `http://web.test/login/oauth/authorize?client_id=Iv23liTest&state=${NONCE}`,
  });
  expect(res.headers.get('set-cookie')).toBe(
    `__Host-punaise-github=${NONCE}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,
  );
  expect(calls).toEqual([
    {
      host: 'supabase.test',
      path: '/rest/v1/rpc/start_github_link',
      method: 'POST',
      body: { ws: WS },
      auth: 'Bearer user-token',
    },
  ]);
  // Installing on another account is asked for by name; anything else authorizes.
  const install = await start({ workspace: WS, install: true });
  expect(await install.json()).toEqual({ url: `http://web.test/apps/punaise-test/installations/new?state=${NONCE}` });
  const old = await start({ workspace: WS, existing: false });
  expect(((await old.json()) as { url: string }).url).toStartWith('http://web.test/login/oauth/authorize?');
});

test('a start wants a token, a workspace, our origin, and passes on the database’s refusal', async () => {
  expect((await start({ workspace: WS }, { authorization: '' })).status).toBe(401);
  expect((await start({ workspace: 'nope' })).status).toBe(400);
  expect((await start({ workspace: WS }, { origin: 'https://evil.test' })).status).toBe(403);
  expect(calls).toEqual([]);
  rpc.start_github_link = Response.json(
    { code: 'P0001', message: 'only a workspace owner links the GitHub App' },
    { status: 400 },
  );
  const refused = await start({ workspace: WS });
  expect(refused.status).toBe(403);
  expect(await refused.json()).toEqual({ error: 'only a workspace owner links the GitHub App' });
  expect(refused.headers.get('set-cookie')).toBeNull();
});

test('a callback reads what the person reaches, revokes their token and sends them back', async () => {
  const res = await callback(`code=abc123&installation_id=9200000001&setup_action=install&state=${NONCE}`);
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe(`http://app.test/w/${WS}/settings?github=${NONCE}`);
  expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(calls.find((c) => c.path === '/login/oauth/access_token')?.body).toEqual({
    client_id: 'Iv23liTest',
    client_secret: 'client-secret',
    code: 'abc123',
  });
  expect(
    calls.filter((c) => c.host === 'api.test' && c.method === 'GET').every((c) => c.auth === 'Bearer ghu_person'),
  ).toBe(true);
  const revoke = calls.find((c) => c.method === 'DELETE');
  expect(revoke?.path).toBe('/applications/Iv23liTest/token');
  expect(revoke?.auth).toBe(`Basic ${btoa('Iv23liTest:client-secret')}`);
  expect(revoke?.body).toEqual({ access_token: 'ghu_person' });
  // Only a user or organization account, and only names GitHub would allow, are recorded.
  expect(calls.find((c) => c.path.endsWith('github_verified'))?.body).toEqual({
    secret: 'ingest-secret',
    nonce: NONCE,
    installations: [
      {
        id: 9200000001,
        account: 'salty-max',
        account_type: 'User',
        repos: [{ id: 9100000001, owner: 'salty-max', name: 'marrow' }],
      },
    ],
  });
  // The revocation comes before anything is recorded.
  const order = calls.map((c) =>
    c.method === 'DELETE' ? 'revoke' : c.path.endsWith('github_verified') ? 'record' : null,
  );
  expect(order.filter(Boolean)).toEqual(['revoke', 'record']);
});

test('a callback without the cookie that started it, or without a code, calls nothing', async () => {
  for (const res of [
    await callback(`code=abc&state=${NONCE}`, null),
    await callback(`code=abc&state=${NONCE}`, '__Host-punaise-github=00000000-0000-4000-8000-000000000000'),
    await callback(`code=abc&state=not-a-uuid`, '__Host-punaise-github=not-a-uuid'),
    await callback(`error=access_denied&state=${NONCE}`),
  ]) {
    expect(res.status).toBe(400);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  }
  expect(calls).toEqual([]);
});

test('a refused code records nothing; a failed read still revokes the token', async () => {
  github['web.test/login/oauth/access_token'] = { status: 200, body: { error: 'bad_verification_code' } };
  expect((await callback(`code=abc&state=${NONCE}`)).status).toBe(400);
  expect(calls.some((c) => c.host !== 'web.test')).toBe(false);
  calls = [];
  github['web.test/login/oauth/access_token'] = { status: 200, body: { access_token: 'ghu_person' } };
  github['api.test/user/installations'] = { status: 502 };
  const failed = await callback(`code=abc&state=${NONCE}`);
  expect(failed.status).toBe(502);
  expect(await failed.text()).toContain('Start again');
  expect(failed.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  expect(calls.some((c) => c.path.endsWith('github_verified'))).toBe(false);
});

test('an install that comes back without state goes through the authorize page, its code unused', async () => {
  const bounce = await callback('code=attacker&installation_id=9200000001&setup_action=install');
  expect(bounce.status).toBe(303);
  expect(bounce.headers.get('location')).toBe(
    `http://web.test/login/oauth/authorize?client_id=Iv23liTest&state=${NONCE}`,
  );
  expect(bounce.headers.get('set-cookie')).toBe(
    `__Host-punaise-github=${NONCE}.9200000001; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,
  );
  expect(calls).toEqual([]);
  // Back from authorize, with state: the installation the install page named is ticked first.
  const back = await callback(`code=abc&state=${NONCE}`, `__Host-punaise-github=${NONCE}.9200000001`);
  expect(back.headers.get('location')).toBe(`http://app.test/w/${WS}/settings?github=${NONCE}&installation=9200000001`);
  calls = [];
  // Never twice, and never without the cookie or the install page's mark.
  for (const res of [
    await callback('code=x&setup_action=install', `__Host-punaise-github=${NONCE}.9200000001`),
    await callback('code=x&setup_action=install', null),
    await callback('code=x'),
  ]) {
    expect(res.status).toBe(400);
  }
  expect(calls).toEqual([]);
});

test('a callback after a bounce names no installation when the install page named none, and a database failure answers a page', async () => {
  const res = await callback(`code=abc&state=${NONCE}`, `__Host-punaise-github=${NONCE}.0`);
  expect(res.headers.get('location')).toBe(`http://app.test/w/${WS}/settings?github=${NONCE}`);
  // GitHub's issuer passes; any other is refused before the code is used.
  calls = [];
  const named = await callback(`code=abc&state=${NONCE}&iss=${encodeURIComponent('http://web.test/login/oauth')}`);
  expect(named.status).toBe(303);
  calls = [];
  const mixedUp = await callback(`code=abc&state=${NONCE}&iss=${encodeURIComponent('https://evil.test/login/oauth')}`);
  expect(mixedUp.status).toBe(400);
  expect(calls).toEqual([]);
  // A tampered mark preselects nothing.
  for (const mark of ['abc', '1.2', '']) {
    const tampered = await callback(`code=abc&state=${NONCE}`, `__Host-punaise-github=${NONCE}.${mark}`);
    expect(tampered.headers.get('location')).toBe(`http://app.test/w/${WS}/settings?github=${NONCE}`);
  }
  rpc.github_verified = Response.json({ code: '57014', message: 'canceling statement' }, { status: 500 });
  const failed = await callback(`code=abc&state=${NONCE}&installation_id=../x`);
  expect(failed.status).toBe(502);
  expect(await failed.text()).toContain('Start again');
});

test('an expired or used linking answers a page that says so', async () => {
  rpc.github_verified = Response.json(
    { code: 'P0001', message: 'that linking has expired or was already verified' },
    { status: 400 },
  );
  const res = await callback(`code=abc&state=${NONCE}`);
  expect(res.status).toBe(400);
  expect(await res.text()).toContain('expired or was already used');
});

test('without the App’s URL name, linking says the App is not set up', async () => {
  const noSlug: GithubConfig = { ...config };
  delete noSlug.appSlug;
  const bare = createGithubHandler(noSlug);
  expect((await bare(new Request('http://app.test/github/start', { method: 'POST' }))).status).toBe(503);
  expect((await bare(new Request(`http://app.test/github/callback?state=${NONCE}`))).status).toBe(503);
});
