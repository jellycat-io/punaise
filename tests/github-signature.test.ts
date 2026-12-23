// The webhook's signature check: GitHub's HMAC-SHA256 of the raw body, nothing else accepted.
import { createHmac } from 'node:crypto';
import { expect, test } from 'bun:test';
import { verifySignature } from '../server/github-auth.ts';

const SECRET = 'test-webhook-secret';
const body = new TextEncoder().encode(
  await Bun.file(`${import.meta.dir}/fixtures/github/pull_request.opened.json`).text(),
);
const sign = (bytes: Uint8Array, secret = SECRET) =>
  `sha256=${createHmac('sha256', secret).update(bytes).digest('hex')}`;

test('GitHub’s signature of the raw body passes', async () => {
  expect(await verifySignature(SECRET, body, sign(body))).toBe(true);
  expect(await verifySignature(SECRET, body, sign(body).toUpperCase().replace('SHA256=', 'sha256='))).toBe(true);
});

test('a flipped byte, another secret or a re-encoded body is refused', async () => {
  const flipped = body.slice();
  flipped[10] = (flipped[10] ?? 0) ^ 1;
  expect(await verifySignature(SECRET, flipped, sign(body))).toBe(false);
  expect(await verifySignature(SECRET, body, sign(body, 'another-secret'))).toBe(false);
  const reencoded = new TextEncoder().encode(JSON.stringify(JSON.parse(new TextDecoder().decode(body))));
  expect(reencoded).not.toEqual(body);
  expect(await verifySignature(SECRET, reencoded, sign(body))).toBe(false);
});

test('a malformed header is refused before any comparison', async () => {
  const hex = sign(body).slice('sha256='.length);
  for (const header of [
    null,
    '',
    hex,
    `sha1=${hex}`,
    `sha256=${hex.slice(2)}`,
    `sha256=${hex}00`,
    `sha256=${'z'.repeat(64)}`,
  ])
    expect(await verifySignature(SECRET, body, header)).toBe(false);
  expect(await verifySignature('', body, sign(body, ''))).toBe(false);
});
