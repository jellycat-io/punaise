// The MCP endpoint's HTTP surface, before any token reaches Supabase: methods, origins, CORS
// and the 401 that starts discovery. The flows past authentication are in integration/.
import { expect, test } from 'bun:test';
import { createMcpHandler } from '../server/mcp.ts';

const handle = createMcpHandler({
  supabaseUrl: 'http://supabase.test',
  supabaseKey: 'unused',
  appUrl: 'http://app.test',
});
const BASE = 'http://mcp.test';
const rpc = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
const post = (headers: Record<string, string> = {}) =>
  handle(
    new Request(`${BASE}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify(rpc),
    }),
  );

test('a request from a browser page on another origin is refused before authentication', async () => {
  const res = await post({ origin: 'https://evil.test', authorization: 'Bearer x' });
  expect(res.status).toBe(403);
  expect(res.headers.get('access-control-allow-origin')).toBeNull();
});

test('a request from the server’s own origin gets past the check; a null origin does not', async () => {
  expect((await post({ origin: BASE })).status).toBe(401);
  expect((await post({ origin: 'null' })).status).toBe(403);
});

test('without a token the endpoint answers 401 and points at its metadata', async () => {
  const res = await post();
  expect(res.status).toBe(401);
  expect(res.headers.get('www-authenticate')).toContain(`${BASE}/.well-known/oauth-protected-resource/mcp`);
});

test('the endpoint takes POST only', async () => {
  for (const method of ['GET', 'DELETE', 'OPTIONS']) {
    const res = await handle(new Request(`${BASE}/mcp`, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  }
});

test('the metadata is public: readable from any origin, GET and HEAD only', async () => {
  const path = `${BASE}/.well-known/oauth-protected-resource/mcp`;
  const res = await handle(new Request(path));
  expect(res.status).toBe(200);
  expect(res.headers.get('access-control-allow-origin')).toBe('*');
  expect(((await res.json()) as { resource: string }).resource).toBe(`${BASE}/mcp`);
  const preflight = await handle(new Request(path, { method: 'OPTIONS' }));
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-headers')).toContain('mcp-protocol-version');
  expect((await handle(new Request(path, { method: 'POST' }))).status).toBe(405);
});

test('any other path is not found', async () => {
  expect((await handle(new Request(`${BASE}/admin`))).status).toBe(404);
});
