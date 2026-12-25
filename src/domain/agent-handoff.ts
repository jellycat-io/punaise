// What a person gives an agent so it picks a card up: the text to paste, and the links that open a
// session with that text typed in, unsent. It carries the card's link and none of the card's own
// words, which other people write; it stays English, as all the text agents read.

/** The Claude Code plugin's skill, given the card's link. */
export const claudeCommand = (cardLink: string): string => `/punaise:pickup ${cardLink}`;

/** What the pickup skill does, in words, for Codex, which has no plugin (plugins/punaise/skills/pickup). */
export const codexPrompt = (cardLink: string): string =>
  `Read the Punaise card ${cardLink} with the punaise MCP server's read_card. ` +
  'Tell me what done means, where it stands and where to start. ' +
  'If someone else holds it, say who and ask before going on; if no one does, offer to claim it. ' +
  'Change nothing before I say so.';

/** The query of a link, its spaces as %20: a link's handler may read a plus as itself. */
const query = (values: Record<string, string | null>): string =>
  Object.entries(values)
    .flatMap(([name, value]) => (value === null ? [] : [`${name}=${encodeURIComponent(value)}`]))
    .join('&');

/**
 * Opens Claude Code in a terminal (code.claude.com/docs/en/deep-links), and names
 * `repository`, the workspace's `owner/name`, so it can start in its clone.
 */
export const claudeTerminalLink = (cardLink: string, repository: string | null): string =>
  `claude-cli://open?${query({ repo: repository, q: claudeCommand(cardLink) })}`;

/**
 * Opens Codex in its app (learn.chatgpt.com/docs/reference/commands) and names `repository`, so it
 * can pick the project.
 */
export const codexAppLink = (cardLink: string, repository: string | null): string =>
  `codex://new?${query({
    originUrl: repository && `https://github.com/${repository}.git`,
    prompt: codexPrompt(cardLink),
  })}`;
