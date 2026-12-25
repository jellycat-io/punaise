// The query cache's keys: a person's own data under `me`, a workspace's under `workspace`, so a
// prefix invalidates everything a change can touch.
export const keys = {
  workspaces: (userId: string) => ['me', userId, 'workspaces'] as const,
};
