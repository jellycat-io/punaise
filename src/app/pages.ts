// The two chunks a page load can start with, each declared once, so the app and the entry share
// one lazy part per page and a page already loaded never suspends again.
import { lazy } from 'react';

export const App = lazy(() => import('./app.tsx').then((m) => ({ default: m.App })));
export const Landing = lazy(() => import('@/features/landing/landing.tsx').then((m) => ({ default: m.Landing })));
