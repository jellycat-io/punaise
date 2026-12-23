// Coalesced reloads: one write can log a hundred activity rows at once, each arriving over
// Realtime, and a reload per row would hammer the database.

export type Coalesced = {
  /** Runs now, or once more after the run under way when one is. */
  request: () => void;
  /** No run starts after this; the one under way finishes. */
  stop: () => void;
};

/**
 * At most one run at a time and one waiting, so a burst of requests costs two runs and the
 * waiting one sees everything the burst wrote. `run` handles its own failures; a rejection is
 * dropped so the next request still runs.
 */
export function coalesce(run: () => Promise<unknown>): Coalesced {
  let running = false;
  let waiting = false;
  let stopped = false;
  const request = () => {
    if (stopped) return;
    if (running) {
      waiting = true;
      return;
    }
    running = true;
    run()
      .catch(() => undefined)
      .finally(() => {
        running = false;
        if (waiting && !stopped) {
          waiting = false;
          request();
        }
      });
  };
  return {
    request,
    stop: () => {
      stopped = true;
    },
  };
}
