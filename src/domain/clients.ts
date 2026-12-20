// Known MCP clients by the name they registered with. The name is self-declared, so it only picks
// a colour for a client the person already granted, never at consent (docs/decisions.md,
// "Client colours after consent, no marks").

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
