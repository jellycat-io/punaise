// The text a person gives an agent so it picks a card up. It carries the card's link and none of the
// card's own words, which other people write; it stays English, as all the text agents read.

/** The Claude Code plugin's skill, given the card's link. */
export const claudeCommand = (cardLink: string): string => `/punaise:pickup ${cardLink}`;

/** What the pickup skill does, in words, for Codex, which has no plugin (plugins/punaise/skills/pickup). */
export const codexPrompt = (cardLink: string): string =>
  `Read the Punaise card ${cardLink} with the punaise MCP server's read_card. ` +
  'Tell me what done means, where it stands and where to start. ' +
  'If someone else holds it, say who and ask before going on; if no one does, offer to claim it. ' +
  'Change nothing before I say so.';
