// GitHub links on cards (pull requests only for now, kept as parts and rebuilt into one URL) and a
// workspace's repository (`owner/name`). Postgres holds the same rules in its checks, so a direct
// insert cannot store what these parsers refuse (docs/decisions.md, "GitHub"). A refusal carries its English
// words for the MCP server's agents and a code the UI says in the viewer's language.
import type { TFunction } from 'i18next';

/** The database's `link_kind`; only `pr` is accepted for now. */
export type LinkKind = 'issue' | 'pr' | 'branch' | 'commit';

export type GithubLink = { owner: string; repo: string; kind: LinkKind; ref: string };

/** Why a link or a repository was refused, with the text it was refused for. */
export type Refusal = {
  code:
    'empty' | 'tooLong' | 'fullUrl' | 'notGithub' | 'onlyPullRequests' | 'owner' | 'repo' | 'number' | 'notRepository';
  value?: string;
};

export type ParsedLink = { ok: true; link: GithubLink } | { ok: false; error: string; refusal: Refusal };

// GitHub's own rules: an account name is letters, digits and single inner hyphens, at most 39
// characters; a repository name is letters, digits, `.`, `_` and `-`, at most 100.
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;
const SHORT = /^[^/\s#]+\/[^/\s#]+#[0-9]+$/;

export const isOwner = (owner: string): boolean => OWNER.test(owner) && !owner.includes('--');
export const isRepo = (repo: string): boolean => REPO.test(repo) && repo !== '.' && repo !== '..';

const refused = (error: string, refusal: Refusal) => ({ ok: false as const, error, refusal });

function pullRequest(owner: string, repo: string, ref: string): ParsedLink {
  if (!isOwner(owner)) return refused(`"${owner}" is not a GitHub account name`, { code: 'owner', value: owner });
  if (!isRepo(repo)) return refused(`"${repo}" is not a GitHub repository name`, { code: 'repo', value: repo });
  if (!NUMBER.test(ref)) return refused(`"${ref}" is not a pull request number`, { code: 'number', value: ref });
  return { ok: true, link: { owner, repo, kind: 'pr', ref } };
}

/**
 * The decoded path segments of a github.com URL, without a trailing empty one, or null for any
 * other host or scheme, a port or credentials. A missing scheme is read as https; the query string
 * and fragment are dropped.
 */
function githubPath(text: string): string[] | null {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    (host !== 'github.com' && host !== 'www.github.com') ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== ''
  )
    return null;
  try {
    const segments = url.pathname.split('/').slice(1).map(decodeURIComponent);
    if (segments.at(-1) === '') segments.pop();
    return segments;
  } catch {
    return null;
  }
}

const NOT_GITHUB = 'not a GitHub pull request link';
export const ONLY_PULL_REQUESTS = 'only pull request links for now';
export const FULL_URL = 'paste the pull request URL';

/**
 * Reads a pasted pull request link: `https://github.com/<owner>/<repo>/pull/<n>` with any suffix
 * (`/files`, `/commits/…`). The short `owner/repo#12` is refused: it may name an issue. A missing scheme is read as
 * https; the query string and fragment are dropped. Any other host or scheme is refused, and so are
 * GitHub's issue, branch and commit pages.
 */
export function parseGithubLink(input: string): ParsedLink {
  const text = input.trim();
  if (text.length === 0) return refused('paste a pull request link', { code: 'empty' });
  if (text.length > 2000) return refused('that link is too long', { code: 'tooLong' });

  if (SHORT.test(text)) return refused(FULL_URL, { code: 'fullUrl' });

  const segments = githubPath(text);
  if (!segments) return refused(NOT_GITHUB, { code: 'notGithub' });
  const [owner = '', repo = '', type, ...rest] = segments;

  if (type === 'pull' && rest.length >= 1) return pullRequest(owner, repo, rest[0] ?? '');
  if (type === 'issues' || type === 'tree' || type === 'commit')
    return refused(ONLY_PULL_REQUESTS, { code: 'onlyPullRequests' });
  return refused(NOT_GITHUB, { code: 'notGithub' });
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

export type ParsedRepository = { ok: true; repository: string } | { ok: false; error: string; refusal: Refusal };

const NOT_A_REPOSITORY = 'not a GitHub repository: use owner/name or its GitHub URL';
const BARE = /^[^/\s]+\/[^/\s]+$/;
const notRepository = () => refused(NOT_A_REPOSITORY, { code: 'notRepository' });

/**
 * Reads a workspace's repository as `owner/name`: typed as such, or pasted as its GitHub URL
 * (`https://github.com/owner/name`, with or without the scheme, `.git` or a trailing slash). A
 * deeper page (`/tree/main`, `/pull/12`) is refused, so a pasted link never names the wrong thing.
 * `workspaces_repository_valid` holds the same rules in Postgres.
 */
export function parseGithubRepository(input: string): ParsedRepository {
  const text = input.trim();
  if (text.length === 0 || text.length > 2000) return notRepository();
  const host = text.split('/')[0]?.toLowerCase();
  const segments =
    BARE.test(text) && host !== 'github.com' && host !== 'www.github.com' ? text.split('/') : githubPath(text);
  if (!segments || segments.length !== 2) return notRepository();
  const owner = segments[0] ?? '';
  const repo = (segments[1] ?? '').replace(/\.git$/i, '');
  if (repo === '') return notRepository();
  if (!isOwner(owner)) return refused(`"${owner}" is not a GitHub account name`, { code: 'owner', value: owner });
  if (!isRepo(repo)) return refused(`"${repo}" is not a GitHub repository name`, { code: 'repo', value: repo });
  return { ok: true, repository: `${owner}/${repo}` };
}

/** The repository's page on GitHub, from a stored `owner/name`. */
export const repositoryUrl = (repository: string): string => `https://github.com/${repository}`;

/** A refusal as a sentence to show next to the field: "Paste a pull request link." */
export const refusalWords = (t: TFunction<'words'>, refusal: Refusal): string =>
  t(`githubLink.${refusal.code}`, { value: refusal.value ?? '' });
