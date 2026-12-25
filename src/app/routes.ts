// The app's routes, matched from the path alone so a card link opens the card directly. A board's
// query string is its filter and sort, kept as the board opens and closes its cards.
import { DOC_SLUGS, type DocSlug } from '@/features/docs/slugs.ts';

export type Route =
  | { name: 'home' }
  | { name: 'sign-in' }
  | { name: 'board'; workspaceId: string; cardId: string | null }
  | { name: 'workspace-settings'; workspaceId: string }
  | { name: 'consent'; authorizationId: string | null }
  | { name: 'connections' }
  | { name: 'account' }
  | { name: 'privacy' }
  | { name: 'legal' }
  | { name: 'doc'; slug: DocSlug }
  | { name: 'not-found' };

const query = (search: string) => (search.replace(/^\?/, '') ? `?${search.replace(/^\?/, '')}` : '');

/** A board's path, with its filter and sort. */
export const boardPath = (workspaceId: string, search = '') => `/w/${workspaceId}${query(search)}`;

/** A card's path on its board, keeping the board's filter and sort. */
export const cardPath = (workspaceId: string, cardId: string, search = '') =>
  `/w/${workspaceId}/c/${cardId}${query(search)}`;

export function matchRoute(pathname: string, search = ''): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'home' };
  if (path === '/sign-in') return { name: 'sign-in' };
  if (path === '/oauth/consent')
    return { name: 'consent', authorizationId: new URLSearchParams(search).get('authorization_id') };
  if (path === '/connections') return { name: 'connections' };
  if (path === '/account') return { name: 'account' };
  if (path === '/privacy') return { name: 'privacy' };
  if (path === '/legal') return { name: 'legal' };
  const doc = DOC_SLUGS.find((slug) => path === `/docs/${slug}`);
  if (doc) return { name: 'doc', slug: doc };
  const settings = /^\/w\/([0-9a-f-]{36})\/settings$/i.exec(path);
  if (settings?.[1]) return { name: 'workspace-settings', workspaceId: settings[1] };
  const board = /^\/w\/([0-9a-f-]{36})(?:\/c\/([0-9a-f-]{36}))?$/i.exec(path);
  if (board?.[1]) return { name: 'board', workspaceId: board[1], cardId: board[2] ?? null };
  return { name: 'not-found' };
}
