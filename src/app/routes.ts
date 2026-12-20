// The app's routes, matched from the path alone so a card link opens the card directly.
export type Route =
  | { name: 'home' }
  | { name: 'board'; workspaceId: string; cardId: string | null }
  | { name: 'consent'; authorizationId: string | null }
  | { name: 'connections' }
  | { name: 'not-found' };

export function matchRoute(pathname: string, search = ''): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'home' };
  if (path === '/oauth/consent')
    return { name: 'consent', authorizationId: new URLSearchParams(search).get('authorization_id') };
  if (path === '/connections') return { name: 'connections' };
  const board = /^\/w\/([0-9a-f-]{36})(?:\/c\/([0-9a-f-]{36}))?$/i.exec(path);
  if (board?.[1]) return { name: 'board', workspaceId: board[1], cardId: board[2] ?? null };
  return { name: 'not-found' };
}
