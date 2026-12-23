import { describe, expect, test } from 'bun:test';
import { coalesce } from '../src/lib/coalesce.ts';

/** A run that waits until released, counting its starts. */
function gated() {
  let starts = 0;
  const releases: (() => void)[] = [];
  const run = () => {
    starts++;
    return new Promise<void>((resolve) => releases.push(resolve));
  };
  const release = async () => {
    releases.shift()?.();
    await Bun.sleep(0);
  };
  return { run, release, starts: () => starts };
}

describe('coalesce', () => {
  test('a burst costs one run and one more after it', async () => {
    const g = gated();
    const c = coalesce(g.run);
    for (let i = 0; i < 10; i++) c.request();
    expect(g.starts()).toBe(1);
    await g.release();
    expect(g.starts()).toBe(2);
    await g.release();
    expect(g.starts()).toBe(2);
  });

  test('a failed run does not stop the next one', async () => {
    let starts = 0;
    const c = coalesce(() => {
      starts++;
      return Promise.reject(new Error('down'));
    });
    c.request();
    await Bun.sleep(0);
    c.request();
    await Bun.sleep(0);
    expect(starts).toBe(2);
  });

  test('nothing starts once stopped, not even the waiting run', async () => {
    const g = gated();
    const c = coalesce(g.run);
    c.request();
    c.request();
    c.stop();
    await g.release();
    c.request();
    expect(g.starts()).toBe(1);
  });
});
