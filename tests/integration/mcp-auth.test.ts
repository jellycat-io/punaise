// Tokens /mcp must refuse: tampered, unsigned, expired, signed by another project's key, a web
// session's, and a revoked client's. Each gets the same fixed 401 with nothing from the token
// or from Supabase in it; the reason goes to the log only. Skipped unless PUNAISE_DB=1.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import * as board from '../../src/db/board.ts';
import { revokeClient } from '../../src/db/grants.ts';
import { createMcpHandler } from '../../server/mcp.ts';
import {
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  claims,
  cleanUp,
  consentedClient,
  jwtPart,
  jwtSecret,
  signHs256,
  testUser,
} from './oauth-fixture.ts';

const REFUSAL = { error: 'invalid_token', error_description: 'authorization required' };
const LIST_TOOLS = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };

/** A user with a workspace and a client granted on it, as the consent page leaves them. */
async function granted() {
  const user = await testUser('max');
  const ws = await board.createWorkspace(user.db, 'Marrow');
  return { user, ...(await consentedClient(user, 'Claude Code', ws.id, ['read'])) };
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('MCP authentication', () => {
  let server: ReturnType<typeof Bun.serve>;
  let base: string;
  const logs: string[] = [];

  beforeAll(() => {
    const handle = createMcpHandler({
      supabaseUrl: SUPABASE_URL,
      supabaseKey: PUBLISHABLE_KEY,
      appUrl: 'http://app.test',
      log: (l) => logs.push(l),
    });
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handle });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(() => server.stop(true));
  afterEach(cleanUp);

  const post = (token: string) =>
    fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(LIST_TOOLS),
    });

  /** Asserts the fixed refusal, that nothing of `secrets` reaches the caller, and the logged reason. */
  async function expectRefused(res: Response, reason: RegExp, secrets: string[]) {
    const body = await res.text();
    expect(res.status).toBe(401);
    expect(JSON.parse(body)).toEqual(REFUSAL);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toBe(
      `Bearer error="invalid_token", error_description="authorization required", resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
    );
    for (const s of secrets) {
      expect(body).not.toContain(s);
      expect(challenge).not.toContain(s);
    }
    expect(logs.at(-1)).toMatch(reason);
  }

  test('the control: a token minted with the local signing key is accepted, so the refusals below are for their reason', async () => {
    const { token } = await granted();
    const now = Math.floor(Date.now() / 1000);
    const res = await post(await signHs256({ ...claims(token), iat: now, exp: now + 600 }, jwtSecret()));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { result: { tools: unknown[] } }).result.tools.length).toBeGreaterThan(20);
  });

  test("a tampered token, another user's id under the original signature, is refused", async () => {
    const { token } = await granted();
    const other = await testUser('other');
    const [head, , sig] = token.split('.');
    const body = jwtPart({ ...claims(token), sub: other.id, email: other.email });
    await expectRefused(await post(`${head}.${body}.${sig}`), /token refused by Supabase Auth: .*signature/i, [
      other.id,
      other.email,
    ]);
  });

  test('an unsigned token (alg none) is refused', async () => {
    const { user, token } = await granted();
    const unsigned = `${jwtPart({ alg: 'none', typ: 'JWT' })}.${jwtPart(claims(token))}.`;
    await expectRefused(await post(unsigned), /token refused by Supabase Auth: /, [user.id, user.email]);
  });

  test('an expired token signed with the right key is refused', async () => {
    const { user, token } = await granted();
    const now = Math.floor(Date.now() / 1000);
    const expired = await signHs256({ ...claims(token), iat: now - 7200, exp: now - 3600 }, jwtSecret());
    await expectRefused(await post(expired), /token refused by Supabase Auth: .*expired/i, [user.id, user.email]);
  });

  test("a token signed with another project's key is refused", async () => {
    const { user, token } = await granted();
    const now = Math.floor(Date.now() / 1000);
    const foreign = await signHs256(
      { ...claims(token), iat: now, exp: now + 600 },
      `another-project-${crypto.randomUUID()}-${crypto.randomUUID()}`,
    );
    await expectRefused(await post(foreign), /token refused by Supabase Auth: .*signature/i, [user.id, user.email]);
  });

  test("a web session's token, which names no client, is refused", async () => {
    const user = await testUser('max');
    await expectRefused(await post(user.token), /not an OAuth client token/, [user.id, user.email]);
  });

  test("a revoked client's token is refused at the next request", async () => {
    const { user, clientId, token } = await granted();
    expect((await post(token)).status).toBe(200);
    await revokeClient(user.db, clientId);
    await expectRefused(await post(token), /token refused by Supabase Auth: .*session/i, [user.id, user.email]);
  });

  test('a request with no bearer token is refused', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(LIST_TOOLS),
    });
    await expectRefused(res, /no bearer token/, []);
  });
});
