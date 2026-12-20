// A GitHub link on a card: an issue, a pull request, a branch or a commit, kept as its parts and
// rebuilt into one canonical URL. The same rules hold in Postgres (`card_links`' checks), so a
// direct insert cannot store a link this parser refuses.

/** `number` is the short `owner/repo#12` form, which does not say whether 12 is an issue or a PR. */
export type LinkKind = 'issue' | 'pr' | 'branch' | 'commit' | 'number';

export type GithubLink = { owner: string; repo: string; kind: LinkKind; ref: string };

export type ParsedLink = { ok: true; link: GithubLink } | { ok: false; error: string };

// GitHub's own rules: an account name is letters, digits and single inner hyphens, at most 39
// characters; a repository name is letters, digits, `.`, `_` and `-`, at most 100.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const SHA = /^[0-9a-f]{7,40}$/i;
const SHORT = /^([^/\s#]+)\/([^/\s#]+)#([0-9]+)$/;

export const isOwner = (owner: string): boolean => OWNER.test(owner) && !owner.includes('--');
export const isRepo = (repo: string): boolean => REPO.test(repo) && repo !== '.' && repo !== '..';

/** Git's ref-name rules (`git check-ref-format`), at most 255 characters. */
export function isBranch(name: string): boolean {
  return (
    // Counted in code points, as Postgres's length() does; C0 and C1 controls, as `[[:cntrl:]]`.
    [...name].length >= 1 &&
    [...name].length <= 255 &&
    ![...name].some((c) => c <= ' ' || (c >= '\u007f' && c <= '\u009f')) &&
    !/[~^:?*[\\]/.test(name) &&
    !name.includes('..') &&
    !name.includes('@{') &&
    name !== '@' &&
    !/^\/|\/$|\/\//.test(name) &&
    !/(^|\/)\./.test(name) &&
    !/\.lock(\/|$)/.test(name) &&
    !name.endsWith('.')
  );
}

const refused = (error: string): ParsedLink => ({ ok: false, error });

function checked(owner: string, repo: string, kind: LinkKind, ref: string): ParsedLink {
  if (!isOwner(owner)) return refused(`"${owner}" is not a GitHub account name`);
  if (!isRepo(repo)) return refused(`"${repo}" is not a GitHub repository name`);
  if ((kind === 'issue' || kind === 'pr' || kind === 'number') && !NUMBER.test(ref))
    return refused(`"${ref}" is not an issue or pull request number`);
  if (kind === 'commit' && !SHA.test(ref)) return refused(`"${ref}" is not a commit sha (7 to 40 hex digits)`);
  if (kind === 'branch' && !isBranch(ref)) return refused('that is not a valid branch name');
  return { ok: true, link: { owner, repo, kind, ref: kind === 'commit' ? ref.toLowerCase() : ref } };
}

const NOT_GITHUB = 'not a GitHub issue, pull request, branch or commit link';

/**
 * Reads a pasted GitHub link: `https://github.com/<owner>/<repo>/issues/<n>`, `/pull/<n>` with any
 * suffix (`/files`, `/commits/…`), `/tree/<branch>` (a branch may hold `/`), `/commit/<sha>`, or
 * `owner/repo#12`. A missing scheme is read as https; the query string and fragment are dropped.
 * Any other host or scheme is refused.
 */
export function parseGithubLink(input: string): ParsedLink {
  const text = input.trim();
  if (text.length === 0) return refused('paste a GitHub link');
  if (text.length > 2000) return refused('that link is too long');

  const short = SHORT.exec(text);
  if (short) return checked(short[1] ?? '', short[2] ?? '', 'number', short[3] ?? '');

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return refused(NOT_GITHUB);
  }
  const host = url.hostname.toLowerCase();
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    (host !== 'github.com' && host !== 'www.github.com') ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== ''
  )
    return refused(NOT_GITHUB);

  let segments: string[];
  try {
    segments = url.pathname.split('/').slice(1).map(decodeURIComponent);
  } catch {
    return refused(NOT_GITHUB);
  }
  if (segments.at(-1) === '') segments.pop();
  const [owner = '', repo = '', type, ...rest] = segments;

  if (type === 'issues' && rest.length === 1) return checked(owner, repo, 'issue', rest[0] ?? '');
  if (type === 'pull' && rest.length >= 1) return checked(owner, repo, 'pr', rest[0] ?? '');
  if (type === 'commit' && rest.length === 1) return checked(owner, repo, 'commit', rest[0] ?? '');
  if (type === 'tree' && rest.length >= 1) return checked(owner, repo, 'branch', rest.join('/'));
  return refused(NOT_GITHUB);
}

/**
 * The canonical URL, as Postgres's `private.github_url` builds it for `card_links.url`. The short
 * form opens `/issues/<n>`, which GitHub redirects to the pull request when it is one.
 */
export function githubUrl(link: GithubLink): string {
  const base = `https://github.com/${link.owner}/${link.repo}`;
  switch (link.kind) {
    case 'issue':
    case 'number':
      return `${base}/issues/${link.ref}`;
    case 'pr':
      return `${base}/pull/${link.ref}`;
    case 'commit':
      return `${base}/commit/${link.ref}`;
    case 'branch':
      return `${base}/tree/${link.ref.split('/').map(encodeURIComponent).join('/')}`;
  }
}

/** The word a kind reads as, after the link's label. */
export const KIND_LABEL: Record<LinkKind, string> = {
  issue: 'Issue',
  pr: 'PR',
  branch: 'Branch',
  commit: 'Commit',
  number: 'Issue or PR',
};

/** `owner/repo#12`, `owner/repo@<branch>` or `owner/repo@<sha, 7 digits>`. */
export function linkLabel(link: GithubLink): string {
  const repo = `${link.owner}/${link.repo}`;
  if (link.kind === 'branch') return `${repo}@${link.ref}`;
  if (link.kind === 'commit') return `${repo}@${link.ref.slice(0, 7)}`;
  return `${repo}#${link.ref}`;
}

/** The ref alone, for a board tile: `#12`, the branch name, or the short sha. */
export function shortRef(link: Pick<GithubLink, 'kind' | 'ref'>): string {
  if (link.kind === 'branch') return link.ref;
  if (link.kind === 'commit') return link.ref.slice(0, 7);
  return `#${link.ref}`;
}
