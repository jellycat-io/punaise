// Known MCP clients by the name they registered with. The name is self-declared, so it only picks
// a colour for a client the person already granted, never at consent (docs/decisions.md,
// "Client colours after consent, no marks").
import type { TFunction } from 'i18next';

export type KnownClient = 'claude' | 'codex';

/**
 * The known client a stored `client_name` names, or null. Case is ignored. Claude Code registers
 * as "Claude Code (<server name>)", so a parenthesised suffix is allowed after its name.
 */
export function knownClient(name: string): KnownClient | null {
  const n = name.trim().toLowerCase();
  if (/^claude code(?: \([^()]*\))?$/.test(n)) return 'claude';
  if (n === 'codex') return 'codex';
  return null;
}

/**
 * The name a claim shows: Claude Code's without the plugin it connects through, "(plugin:…)". Any
 * other name is whole; the Connections page keeps the full one, which tells two clients apart.
 */
export const clientShortName = (name: string): string => name.replace(/^(claude code) \(plugin:[^()]*\)$/i, '$1');

/** The callbacks Anthropic documents for Claude.ai's connectors, which Claude Desktop shares. */
const CLAUDE_WEB_CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);

/**
 * "Claude.ai or Desktop" when every redirect URI the client registered is Claude.ai's callback,
 * since a code sent there reaches only Claude.ai; otherwise null. Nothing else is certain: a
 * client on the person's machine can register under any name. `redirectUris` is Supabase's
 * comma-separated list.
 */
export function clientSource(t: TFunction<'words'>, redirectUris: string | null): string | null {
  const uris = (redirectUris ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  return uris.length > 0 && uris.every((u) => CLAUDE_WEB_CALLBACKS.has(u)) ? t('clients.claudeWeb') : null;
}
