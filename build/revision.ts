// The commit a build comes from, for the footer: Vercel's build environment gives it, a local
// build asks git, and a tree with uncommitted changes is marked so it is not taken for the commit.
import { execFileSync } from 'node:child_process';

type Git = (...args: string[]) => string;

const git: Git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/**
 * The short sha of the build's commit, `<sha>-dev` when the working tree has uncommitted changes,
 * or null when neither Vercel nor git can say.
 */
export function buildRevision(env: Record<string, string | undefined> = process.env, run: Git = git): string | null {
  const vercel = env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (vercel) return vercel.slice(0, 7);
  try {
    const sha = run('rev-parse', '--short=7', 'HEAD');
    // No optional locks: a build must not hold .git/index.lock while another tool commits.
    return run('--no-optional-locks', 'status', '--porcelain') ? `${sha}-dev` : sha;
  } catch {
    return null;
  }
}
