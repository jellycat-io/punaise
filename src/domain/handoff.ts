// A handoff is the comment a session leaves so the next one can pick up without the chat:
// what changed, what was decided, the branch or PR, and the next step.

export type Handoff = {
  changed: string[];
  decided: string[];
  links: string[];
  next: string;
};

const section = (title: string, items: string[]): string =>
  items.length ? `**${title}**\n${items.map((item) => `- ${item}`).join('\n')}\n` : '';

/** The comment body the board shows for a handoff; the structured fields stay in `data`. */
export function handoffBody(summary: string, handoff: Handoff): string {
  return [
    summary.trim(),
    section('Changed', handoff.changed),
    section('Decided', handoff.decided),
    section('Branch / PR', handoff.links),
    `**Next step**\n${handoff.next.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

export function isHandoff(data: unknown): data is Handoff {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return strings(d.changed) && strings(d.decided) && strings(d.links) && typeof d.next === 'string';
}
