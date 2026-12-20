// A GitHub link on a card, kept as its parts and rebuilt into one canonical URL. Only pull requests
// for now (docs/decisions.md); the kind is kept so issues, branches and commits can follow. The
// same rules hold in Postgres (`card_links`' checks), so a direct insert cannot store a link this
// parser refuses.

/** The database's `link_kind`; only `pr` is accepted for now. */
export type LinkKind = 'issue' | 'pr' | 'branch' | 'commit';

export type GithubLink = { owner: string; repo: string; kind: LinkKind; ref: string };

export type ParsedLink = { ok: true; link: GithubLink } | { ok: false; error: string };

// GitHub's own rules: an account name is letters, digits and single inner hyphens, at most 39
// characters; a repository name is letters, digits, `.`, `_` and `-`, at most 100.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const SHORT = /^([^/\s#]+)\/([^/\s#]+)#([0-9]+)$/;

export const isOwner = (owner: string): boolean => OWNER.test(owner) && !owner.includes('--');
export const isRepo = (repo: string): boolean => REPO.test(repo) && repo !== '.' && repo !== '..';

const refused = (error: string): ParsedLink => ({ ok: false, error });

function pullRequest(owner: string, repo: string, ref: string): ParsedLink {
  if (!isOwner(owner)) return refused(`"${owner}" is not a GitHub account name`);
  if (!isRepo(repo)) return refused(`"${repo}" is not a GitHub repository name`);
  if (!NUMBER.test(ref)) return refused(`"${ref}" is not a pull request number`);
  return { ok: true, link: { owner, repo, kind: 'pr', ref } };
}

const NOT_GITHUB = 'not a GitHub pull request link';
export const ONLY_PULL_REQUESTS = 'only pull request links for now';

/**
 * Reads a pasted pull request link: `https://github.com/<owner>/<repo>/pull/<n>` with any suffix
 * (`/files`, `/commits/…`), or `owner/repo#12`, read as a pull request. A missing scheme is read as
 * https; the query string and fragment are dropped. Any other host or scheme is refused, and so are
 * GitHub's issue, branch and commit pages.
 */
export function parseGithubLink(input: string): ParsedLink {
  const text = input.trim();
  if (text.length === 0) return refused('paste a pull request link');
  if (text.length > 2000) return refused('that link is too long');

  const short = SHORT.exec(text);
  if (short) return pullRequest(short[1] ?? '', short[2] ?? '', short[3] ?? '');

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

  if (type === 'pull' && rest.length >= 1) return pullRequest(owner, repo, rest[0] ?? '');
  if (type === 'issues' || type === 'tree' || type === 'commit') return refused(ONLY_PULL_REQUESTS);
  return refused(NOT_GITHUB);
}

/**
 * The canonical URL, as Postgres's `private.github_url` builds it for `card_links.url`: '' for a
 * kind not admitted yet, as there. Admitting a kind adds its case in both; the compiler holds this
 * switch exhaustive.
 */
export function githubUrl(link: GithubLink): string {
  switch (link.kind) {
    case 'pr':
      return `https://github.com/${link.owner}/${link.repo}/pull/${link.ref}`;
    case 'issue':
    case 'branch':
    case 'commit':
      return '';
    default: {
      const unknown: never = link.kind;
      return unknown;
    }
  }
}

/** `owner/repo#12`, as GitHub writes a reference. */
export const linkLabel = (link: Pick<GithubLink, 'owner' | 'repo' | 'ref'>): string =>
  `${link.owner}/${link.repo}#${link.ref}`;
