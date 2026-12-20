// A handoff is the comment a session leaves so the next one can pick up without the chat:
// what changed, what was decided, the branch or PR, and the next step.

export type Handoff = {
  changed: string[];
  decided: string[];
  links: string[];
  next: string;
};

const section = (title: string, items: string[]): string =>
  items.length ? `**${title}**\n${items.map((item) => `- ${item}`).join('\n')}` : '';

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

/**
 * The summary a handoff body leads with, blank lines included: the body less the sections
 * `handoffBody` writes from `handoff`. A body written in another layout keeps only its first
 * paragraph.
 */
export function handoffSummary(body: string, handoff: Handoff): string {
  const sections = handoffBody('', handoff);
  return body.endsWith(sections) ? body.slice(0, -sections.length).trim() : (body.split('\n\n')[0] ?? '');
}

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

export function isHandoff(data: unknown): data is Handoff {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return strings(d.changed) && strings(d.decided) && strings(d.links) && typeof d.next === 'string';
}
