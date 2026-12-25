// A chunk that no longer exists, as after a deploy when the page came from the old HTML: the page
// reloads once, which brings the new HTML and its chunks, and a second failure is kept, for the
// root's failure page. Offline, nothing reloads: the failure is the network's, and is thrown. Vite's `vite:preloadError` is raised from the same rejected import, so
// catching the import covers it, a missing CSS or preloaded dependency included.

/** Set by a reload for a missing chunk; cleared once a page has rendered, so a later deploy reloads too. */
const RELOADED = 'punaise.chunk-reload';

/**
 * `load`, reloading the page once if it fails online. A load that fails after its reload, or with
 * no storage, throws and is kept as the chunk failure: a catalogue's failure is swallowed by
 * i18next, which would render the page with its keys.
 */
export function chunk<A extends unknown[], T>(load: (...args: A) => Promise<T>): (...args: A) => Promise<T> {
  return (...args) =>
    load(...args).catch((error: unknown) => {
      // The page is going: nothing renders in the meantime, the chunks failing with this one included.
      if (reloading) return new Promise<T>(() => {});
      if (navigator.onLine === false) throw error;
      if (!reloadOnce()) {
        keep(error);
        throw error;
      }
      return new Promise<T>(() => {});
    });
}

/** Set once this page has asked to reload. */
let reloading = false;

let failure: { error: unknown } | null = null;
const listeners = new Set<() => void>();

function keep(error: unknown) {
  failure ??= { error };
  for (const listener of listeners) listener();
}

/** The chunk failure kept since the page loaded, for useSyncExternalStore. */
export const chunkFailure = (): { error: unknown } | null => failure;

export function onChunkFailure(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A page rendered: the chunks of this load are all there. */
export function pageRendered() {
  try {
    sessionStorage.removeItem(RELOADED);
  } catch {
    // Nothing could be stored.
  }
}

/** Reloads unless this tab already did for a chunk, or cannot remember that it did. */
function reloadOnce(): boolean {
  try {
    if (sessionStorage.getItem(RELOADED)) return false;
    sessionStorage.setItem(RELOADED, '1');
  } catch {
    return false;
  }
  reloading = true;
  location.reload();
  return true;
}
