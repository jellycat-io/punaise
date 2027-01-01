// The query cache's keys: a person's own data under `me`, a workspace's under `workspace`, so a
// prefix invalidates everything a change can touch.
export const keys = {
  workspaces: (userId: string) => ['me', userId, 'workspaces'] as const,
  notifications: (userId: string) => ['me', userId, 'notifications'] as const,
  profile: (userId: string) => ['me', userId, 'profile'] as const,
  connections: (userId: string) => ['me', userId, 'connections'] as const,
  measuredCards: (userId: string) => ['me', userId, 'measured-cards'] as const,
  search: (userId: string, term: string, today: string) => ['me', userId, 'search', term, today] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
  board: (workspaceId: string) => ['workspace', workspaceId, 'board'] as const,
  card: (workspaceId: string, cardId: string) => ['workspace', workspaceId, 'card', cardId] as const,
  archived: (workspaceId: string) => ['workspace', workspaceId, 'archived'] as const,
  labels: (workspaceId: string) => ['workspace', workspaceId, 'labels'] as const,
  /** Apart from `workspace`: a write waits for its pages to refresh, and never for an estimate. */
  allCosts: ['costs'] as const,
  costs: (workspaceId: string) => ['costs', workspaceId] as const,
  settings: (workspaceId: string) => ['workspace', workspaceId, 'settings'] as const,
  /** Under `settings`: what changes a workspace's name or repository adds to its history. */
  history: (workspaceId: string) => ['workspace', workspaceId, 'settings', 'history'] as const,
  github: (workspaceId: string) => ['workspace', workspaceId, 'github'] as const,
  githubChoices: (nonce: string) => ['github-choices', nonce] as const,
  consent: (authorizationId: string) => ['consent', authorizationId] as const,
  consentWorkspaces: (authorizationId: string) => ['consent', authorizationId, 'workspaces'] as const,
  signUpsClosed: ['sign-ups-closed'] as const,
};
