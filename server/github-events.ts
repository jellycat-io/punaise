// What a GitHub webhook delivery asks of Punaise, read from its payload: an installation change,
// a pull request's state, or the checks on a commit to read again. Pure, so fixtures test it.

export type Repo = { id: number; owner: string; name: string };
export type PrState = 'open' | 'draft' | 'merged' | 'closed';

export type Ingest =
  | {
      kind: 'installation';
      installation: number;
      action: 'created' | 'deleted' | 'suspend' | 'unsuspend' | 'new_permissions_accepted' | 'added' | 'removed';
      account: string;
      accountType: 'User' | 'Organization';
      repos: Repo[];
    }
  | {
      kind: 'pull_request';
      installation: number;
      action: string;
      repo: Repo;
      number: number;
      state: PrState;
      headSha: string;
      updatedAt: string;
    }
  | { kind: 'checks'; installation: number; repo: Repo; headSha: string };

/** The events the App subscribes to, and the pull request actions that can change what is kept. */
export const EVENTS = new Set([
  'pull_request',
  'check_suite',
  'check_run',
  'installation',
  'installation_repositories',
]);
const PR_ACTIONS = new Set(['opened', 'reopened', 'closed', 'ready_for_review', 'converted_to_draft', 'synchronize']);
const INSTALLATION_ACTIONS = new Set(['created', 'deleted', 'suspend', 'unsuspend', 'new_permissions_accepted']);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
const str = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const SHA = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
/** GitHub's owner and repository name rules, as the database holds them; names go into API paths. */
const OWNER = /^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/** A repository from a payload's `repository` object, or from an installation's list (`full_name`). */
export function repoOf(v: unknown): Repo | null {
  const r = obj(v);
  if (!r) return null;
  const id = int(r.id);
  const name = str(r.name, 100);
  const owner = str(obj(r.owner)?.login, 39) ?? str(r.full_name, 140)?.split('/')[0] ?? null;
  return id &&
    name &&
    owner &&
    OWNER.test(owner) &&
    !owner.includes('--') &&
    NAME.test(name) &&
    name !== '.' &&
    name !== '..'
    ? { id, owner, name }
    : null;
}

const reposOf = (v: unknown): Repo[] | null => {
  if (!Array.isArray(v)) return [];
  if (v.length > 1000) return null;
  const repos = v.map(repoOf);
  return repos.every((r): r is Repo => r !== null) ? repos : null;
};

/** The pull request's state as Punaise shows it: merged and draft are states of their own. */
export function prState(pr: {
  state?: unknown;
  merged?: unknown;
  merged_at?: unknown;
  draft?: unknown;
}): PrState | null {
  if (pr.state === 'closed') return pr.merged === true || typeof pr.merged_at === 'string' ? 'merged' : 'closed';
  if (pr.state === 'open') return pr.draft === true ? 'draft' : 'open';
  return null;
}

/** The pull request a REST read or a payload describes, for one repository. */
export function pullRequestOf(
  pr: unknown,
): { number: number; state: PrState; headSha: string; updatedAt: string } | null {
  const p = obj(pr);
  if (!p) return null;
  const number = int(p.number);
  const state = prState(p);
  const headSha = str(obj(p.head)?.sha, 64);
  const updatedAt = str(p.updated_at, 40);
  if (!number || !state || !headSha || !SHA.test(headSha) || !updatedAt || Number.isNaN(Date.parse(updatedAt)))
    return null;
  return { number, state, headSha, updatedAt };
}

/**
 * What one delivery asks for, or why it asks nothing: an event or action Punaise ignores, or a
 * payload missing what it needs.
 */
export function readDelivery(event: string, payload: unknown): Ingest | { ignore: string } {
  const p = obj(payload);
  if (!p || !EVENTS.has(event)) return { ignore: 'event' };
  const action = str(p.action, 60);
  const installation = int(obj(p.installation)?.id);
  if (!action || !installation) return { ignore: 'no action or installation' };

  if (event === 'installation' || event === 'installation_repositories') {
    const account = obj(obj(p.installation)?.account);
    const login = str(account?.login, 39);
    const type = account?.type;
    if (!login || (type !== 'User' && type !== 'Organization')) return { ignore: 'account' };
    if (event === 'installation') {
      if (!INSTALLATION_ACTIONS.has(action)) return { ignore: 'action' };
      const repos = reposOf(p.repositories);
      if (!repos) return { ignore: 'repositories' };
      return {
        kind: 'installation',
        installation,
        action: action as 'created',
        account: login,
        accountType: type,
        repos,
      };
    }
    if (action !== 'added' && action !== 'removed') return { ignore: 'action' };
    const repos = reposOf(action === 'added' ? p.repositories_added : p.repositories_removed);
    if (!repos) return { ignore: 'repositories' };
    return { kind: 'installation', installation, action, account: login, accountType: type, repos };
  }

  const repo = repoOf(p.repository);
  if (!repo) return { ignore: 'repository' };

  if (event === 'pull_request') {
    if (!PR_ACTIONS.has(action)) return { ignore: 'action' };
    const pr = pullRequestOf(p.pull_request);
    if (!pr) return { ignore: 'pull request' };
    return { kind: 'pull_request', installation, action, repo, ...pr };
  }

  // check_suite and check_run: the commit whose checks to read again. The payload's own
  // `pull_requests` is empty for a fork, so the commit is the key.
  const subject = obj(event === 'check_suite' ? p.check_suite : p.check_run);
  const headSha = str(subject?.head_sha, 64);
  if (!headSha || !SHA.test(headSha)) return { ignore: 'head' };
  return { kind: 'checks', installation, repo, headSha };
}

/** A commit's check runs, counted. */
export type ChecksSummary = { passed: number; failed: number; running: number };

const PASSED = new Set(['success', 'neutral', 'skipped']);
const FAILED = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure']);

/**
 * Counts check runs as the badge reads them: passed, failed, or still running (anything not
 * completed, and a stale run waiting to be run again).
 */
export function summarizeChecks(runs: unknown): ChecksSummary {
  const summary = { passed: 0, failed: 0, running: 0 };
  if (!Array.isArray(runs)) return summary;
  for (const run of runs) {
    const r = obj(run);
    if (!r) continue;
    if (r.status !== 'completed') summary.running++;
    else if (typeof r.conclusion === 'string' && PASSED.has(r.conclusion)) summary.passed++;
    else if (typeof r.conclusion === 'string' && FAILED.has(r.conclusion)) summary.failed++;
    else summary.running++;
  }
  return summary;
}
