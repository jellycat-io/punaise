import { Suspense, useEffect, useState } from 'react';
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
  return <Suspense fallback={null}>{entry === 'landing' ? <Landing /> : <App handedOver={handedOver} />}</Suspense>;
}
