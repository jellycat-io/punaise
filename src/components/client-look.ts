// The known clients' colours, as Tailwind classes: the app's client badge and tile, and the landing
// page's badges, read them here, so a retuned colour changes every one.
export const CLIENT_LOOK = {
  claude: 'bg-client-claude text-client-claude-foreground',
  codex: 'bg-client-codex text-client-codex-foreground',
} as const;
