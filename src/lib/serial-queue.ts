// A queue that runs async jobs one after another, in the order they were added.

/**
 * Returns `add`: each job starts once every job added before it has settled, whether that one
 * resolved or threw. `add` resolves with the job's own outcome.
 */
export function serialQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job);
    tail = run.catch(() => undefined);
    return run;
  };
}
