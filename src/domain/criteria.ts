// Acceptance criteria as the board and the tools show them: which are unmet, the counts in words,
// and an evidence link's short label. The database holds the rules (`checklist_items` checks).
import { linkLabel, parseGithubLink } from './github-link.ts';

/** The criteria not met yet, in their order. */
export function unmetCriteria<T extends { done_at: string | null }>(criteria: readonly T[]): T[] {
  return criteria.filter((c) => c.done_at === null);
}

/** "2 of 5 met", as the sheet's heading and announcements say it. */
export const criteriaWords = (met: number, total: number): string => `${met} of ${total} met`;

/** The longest label `evidenceLabel` writes for a link that is not GitHub's. */
const LABEL_MAX = 48;
const COMMIT = /^https:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)\/commit\/([0-9a-f]{7,40})(?:[/?#]|$)/i;

/** Whether `text` is a link the database accepts as evidence: https, no space, at most 2048 characters. */
export function isEvidenceUrl(text: string): boolean {
  if (text.length > 2048 || !/^https:\/\/\S+$/.test(text)) return false;
  try {
    return new URL(text).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * An evidence link in a few words: a GitHub pull request as `owner/repo#12`, a commit as
 * `owner/repo@abc1234`, any other link as its host and path, shortened.
 */
export function evidenceLabel(url: string): string {
  const pull = parseGithubLink(url);
  if (pull.ok) return linkLabel(pull.link);
  const commit = COMMIT.exec(url);
  if (commit) return `${commit[1]}/${commit[2]}@${(commit[3] ?? '').slice(0, 7)}`;
  let text = url.replace(/^https:\/\//, '');
  try {
    const parsed = new URL(url);
    text = `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    // Kept as written, less the scheme.
  }
  return text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text;
}
