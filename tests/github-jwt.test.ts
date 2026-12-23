// The GitHub App's JWT: RS256, issued by the client ID, back-dated and short-lived.
import { generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'bun:test';
import { appJwt } from '../server/github-auth.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const part = (jwt: string, i: number) => JSON.parse(Buffer.from(jwt.split('.')[i] ?? '', 'base64url').toString());

test('a JWT GitHub accepts: header, claims and a signature the public key verifies', async () => {
  const jwt = await appJwt(pem, 'Iv23liTest', 1_800_000_000);
  expect(part(jwt, 0)).toEqual({ alg: 'RS256', typ: 'JWT' });
  expect(part(jwt, 1)).toEqual({ iat: 1_800_000_000 - 60, exp: 1_800_000_000 + 540, iss: 'Iv23liTest' });
  const [header, payload, signature] = jwt.split('.');
  const key = await crypto.subtle.importKey(
    'spki',
    publicKey.export({ type: 'spki', format: 'der' }),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    Buffer.from(signature ?? '', 'base64url'),
    new TextEncoder().encode(`${header}.${payload}`),
  );
  expect(ok).toBe(true);
});

test('a key kept on one line with escaped newlines works; a PKCS#1 key is refused in words', async () => {
  expect(await appJwt(pem.replace(/\n/g, '\\n'), 'Iv23liTest', 1_800_000_000)).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  const pkcs1 = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  await expect(appJwt(pkcs1, 'Iv23liTest', 1_800_000_000)).rejects.toThrow(/PKCS#8/);
});
