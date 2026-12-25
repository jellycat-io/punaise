// The query cache's keys: a person's own data under `me`, a workspace's under `workspace`, so a
// prefix invalidates everything a change can touch.
export const keys = {
  workspaces: (userId: string) => ['me', userId, 'workspaces'] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
  board: (workspaceId: string) => ['workspace', workspaceId, 'board'] as const,
  card: (workspaceId: string, cardId: string) => ['workspace', workspaceId, 'card', cardId] as const,
  archived: (workspaceId: string) => ['workspace', workspaceId, 'archived'] as const,
};
