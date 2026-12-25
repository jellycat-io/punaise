// The two chunks a page load can start with, each declared once, so the app and the entry share
// one lazy part per page and a page already loaded never suspends again. A chunk gone since the
// page loaded reloads the page once (chunks.ts).
import { lazy } from 'react';
import { chunk } from './chunks.ts';

export const App = lazy(chunk(() => import('./app.tsx').then((m) => ({ default: m.App }))));
export const Landing = lazy(
  chunk(() => import('@/features/landing/landing.tsx').then((m) => ({ default: m.Landing }))),
);
