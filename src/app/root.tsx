import { Component, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import i18next from 'i18next';
import { PageFailedView } from '@/components/page-failed.tsx';
import { pageFailed } from '@/i18n/page-failed.ts';
import { currentLocale } from './navigation.ts';
import { chunkFailure, onChunkFailure, pageRendered } from './chunks.ts';
import { entryFor, storageKeys } from './entry.ts';
import { App, Landing } from './pages.ts';

// Two chunks: a visitor at `/` downloads the landing page alone; everyone else gets the app,
// which renders the landing page itself at `/` once it knows nobody is signed in.

/** Picks the page load's bundle, then hands over to the app on the first move away from `/`. */
export function Root() {
  const [entry, setEntry] = useState(() => entryFor(location, storageKeys()));
  // Set once the app took over from the landing page: its first page is then a navigation, not
  // the page load, and gets focus like any other.
  const [handedOver, setHandedOver] = useState(false);
  // Leaving the landing page for any other address hands over to the app, which keeps every
  // route from then on, `/` included.
  useEffect(() => {
    if (entry === 'app') return;
    const onChange = () => {
      if (entryFor(location, storageKeys()) === 'landing') return;
      setHandedOver(true);
      setEntry('app');
    };
    addEventListener('popstate', onChange);
    return () => removeEventListener('popstate', onChange);
  }, [entry]);
  return (
    <RootBoundary>
      <ChunkFailure />
      <Suspense fallback={null}>
        {entry === 'landing' ? <Landing /> : <App handedOver={handedOver} />}
        <Rendered />
      </Suspense>
    </RootBoundary>
  );
}

/**
 * Whatever fails to render, a page's chunk that stayed missing after its reload included, shows the
 * failure page instead of an empty root. It sits in the entry chunk, with its strings, so it is there
 * when a lazy chunk is not; Try again reloads, since a failed lazy part keeps its failure.
 */
class RootBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    // Its words, should the `common` catalogue be a chunk that failed too; loaded words stay.
    const locale = currentLocale();
    i18next.addResourceBundle(locale, 'common', { pageState: { failed: pageFailed[locale] } }, true, false);
    return (
      <main id="main" tabIndex={-1} className="flex min-h-dvh flex-col outline-none">
        <Suspense fallback={null}>
          <PageFailedView onRetry={reload} />
        </Suspense>
      </main>
    );
  }
}

/** A chunk that stayed missing, a catalogue included, is thrown for the boundary to show. */
function ChunkFailure() {
  const failure = useSyncExternalStore(onChunkFailure, chunkFailure);
  if (failure) throw failure.error;
  return null;
}

/**
 * Mounts with the page once the chunks of its first render are in: the next missing chunk may
 * reload again. A part the page loads later itself (the landing page the app shows at `/` for a
 * dead session) counts as such a next chunk.
 */
function Rendered() {
  useEffect(pageRendered, []);
  return null;
}

function reload() {
  location.reload();
  return new Promise<never>(() => {});
}
