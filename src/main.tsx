import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './app/root.tsx';
import { entryFor, storageKeys } from './app/entry.ts';
import { startI18n } from './i18n/i18n.ts';
import { startLocale } from './app/navigation.ts';
import { entryLocale, storedLocale } from './i18n/locale.ts';
import { ENTRY_NAMESPACES } from './i18n/namespaces.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');

// Before anything renders: a public page moves to its French twin for a reader who wants French, an
// old `/fr` app link to its unprefixed path, French for the visit (src/i18n/locale.ts).
const entry = entryLocale(location.pathname, storedLocale(), navigator.languages ?? [navigator.language]);
if (entry.path) history.replaceState(history.state, '', entry.path + location.search + location.hash);
startLocale(entry.locale, { forced: entry.forced });

await startI18n(entry.locale, ENTRY_NAMESPACES[entryFor(location, storageKeys())]);

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
