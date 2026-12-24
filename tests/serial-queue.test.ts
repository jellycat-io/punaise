import { describe, expect, test } from 'bun:test';
import { serialQueue } from '../src/lib/serial-queue.ts';

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('serialQueue', () => {
  test('a job starts only after the jobs added before it have finished', async () => {
    const add = serialQueue();
    const seen: string[] = [];
    const slow = add(async () => {
      await later(20);
      seen.push('slow');
    });
    const fast = add(async () => {
      seen.push('fast');
    });
    await Promise.all([slow, fast]);
    expect(seen).toEqual(['slow', 'fast']);
  });

  test('a failed job does not stop the ones after it', async () => {
    const add = serialQueue();
    const failed = add(async () => {
      throw new Error('no');
    });
    const next = add(async () => 'ran');
    await expect(failed).rejects.toThrow('no');
    expect(await next).toBe('ran');
  });
});
