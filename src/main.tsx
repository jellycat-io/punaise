import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './app/root.tsx';
import { entryFor, storageKeys } from './app/entry.ts';
import { startI18n } from './i18n/i18n.ts';
import { firstVisitMove, localeOf, storedLocale } from './i18n/locale.ts';
import { ENTRY_NAMESPACES } from './i18n/namespaces.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');

// An unprefixed address goes to its French twin for someone who chose French, or a French browser
// with no choice yet, before anything renders (src/i18n/locale.ts).
const moved = firstVisitMove(location.pathname, storedLocale(), navigator.languages ?? [navigator.language]);
if (moved) history.replaceState(history.state, '', moved + location.search + location.hash);

await startI18n(localeOf(location.pathname), ENTRY_NAMESPACES[entryFor(location, storageKeys())]);

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
