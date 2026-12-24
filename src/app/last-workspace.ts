// The workspace a signed-in `/` opens: the last one this person opened in this browser, kept in
// local storage under their user id, else their first.

const key = (userId: string) => `punaise.lastWorkspace.${userId}`;

/** Remembers `workspaceId` as the last workspace `userId` opened. */
export function rememberWorkspace(userId: string, workspaceId: string): void {
  try {
    localStorage.setItem(key(userId), workspaceId);
  } catch {
    // A privacy mode or a full storage: `/` falls back to the first workspace.
  }
}

/** Forgets `userId`'s last workspace, as their account goes. */
export function forgetWorkspace(userId: string): void {
  try {
    localStorage.removeItem(key(userId));
  } catch {
    // Nothing could be stored either.
  }
}

/** The last workspace `userId` opened here, or null where none is stored or storage cannot be read. */
export function rememberedWorkspace(userId: string): string | null {
  try {
    return localStorage.getItem(key(userId));
  } catch {
    return null;
  }
}

/** The remembered workspace while the person still has it, else the first; null for none at all. */
export function pickWorkspace(workspaces: readonly { id: string }[], remembered: string | null): string | null {
  return workspaces.find((w) => w.id === remembered)?.id ?? workspaces[0]?.id ?? null;
}
