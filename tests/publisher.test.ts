import { describe, expect, test } from 'bun:test';
import { PUBLISHER_ENV, missingPublisherEnv, requirePublisherInProduction } from '../build/publisher.ts';

const full = Object.fromEntries(PUBLISHER_ENV.map((key) => [key, 'set']));

describe('the publisher variables', () => {
  test('lists the unset and the blank ones', () => {
    expect(missingPublisherEnv({ ...full, VITE_PUBLISHER_PHONE: '  ', VITE_PUBLISHER_NAME: undefined })).toEqual([
      'VITE_PUBLISHER_NAME',
      'VITE_PUBLISHER_PHONE',
    ]);
    expect(missingPublisherEnv(full)).toEqual([]);
  });

  test('a production build without one of them fails, naming it', () => {
    expect(() => requirePublisherInProduction({ ...full, VITE_PUBLISHER_EMAIL: '', VERCEL_ENV: 'production' })).toThrow(
      'VITE_PUBLISHER_EMAIL',
    );
    expect(() => requirePublisherInProduction({ ...full, VERCEL_ENV: 'production' })).not.toThrow();
  });

  test('a preview or local build shows blanks instead', () => {
    expect(() => requirePublisherInProduction({ VERCEL_ENV: 'preview' })).not.toThrow();
    expect(() => requirePublisherInProduction({})).not.toThrow();
  });
});

test('the build requires exactly the variables the legal pages read', async () => {
  const source = await Bun.file(new URL('../src/features/legal/publisher.ts', import.meta.url)).text();
  const read = [...source.matchAll(/import\.meta\.env\.(VITE_\w+)/g)].map((m) => m[1]);
  expect(read.toSorted()).toEqual([...PUBLISHER_ENV].toSorted());
});
