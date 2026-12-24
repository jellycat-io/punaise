// The catalogue's namespaces, one per area of the UI. `common` is on every page.
export const NAMESPACES = ['common', 'landing', 'board', 'card', 'settings', 'words', 'refusals'] as const;
export type Namespace = (typeof NAMESPACES)[number];

/** What each entry chunk needs before its first render. */
export const ENTRY_NAMESPACES = {
  landing: ['common', 'landing'],
  app: ['common', 'board', 'card', 'settings', 'words', 'refusals'],
} as const satisfies Record<string, readonly Namespace[]>;
