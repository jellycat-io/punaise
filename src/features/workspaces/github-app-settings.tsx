// A workspace's "GitHub App" settings, owners only: the installations linked to it, connecting
// GitHub to link more, and the installations GitHub showed after a connection, to pick from. The
// server routes and the database decide who may link what (docs/plans/github-app.md).
import { ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Bone, Loading } from '@/components/loading';
import { navigate, useSearch } from '@/app/navigation.ts';
import {
  cancelGithubLink,
  githubLinkChoices,
  linkGithubInstallation,
  listGithubInstallations,
  unlinkGithubInstallation,
  type GithubInstallationLink,
  type GithubLinkChoice,
} from '@/db/board.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { sentence } from '@/lib/utils.ts';
import { askGithubRefresh, GITHUB_APP_SLUG, sessionToken } from '@/lib/github-app.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const repositories = (n: number) => (n === 1 ? '1 repository' : `${n} repositories`);

/** GitHub's page for the App: for an account that has it, the installation's settings. */
const appOnGithub = (slug = '') => `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;

/**
 * Asks the server for a linking and goes to GitHub: its authorize page, which comes back with every
 * installation the person reaches, or with `install`, the page installing the App on an account.
 */
async function connect(workspaceId: string, install = false): Promise<void> {
  const res = await fetch('/github/start', {
    method: 'POST',
    headers: { authorization: `Bearer ${await sessionToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ workspace: workspaceId, install }),
  });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (res.status === 401) throw new Error('You are signed out. Sign in again.');
  if (!res.ok || !body.url)
    throw new Error(body.error ? sentence(body.error) : 'GitHub could not be reached. Try again.');
  location.assign(body.url);
}

export function GithubAppSettings({ workspaceId }: { workspaceId: string }) {
  const ids = { heading: useId(), error: useId() };
  const search = useSearch();
  const query = new URLSearchParams(search);
  const nonce = query.get('github');
  const named = Number(query.get('installation')) || null;
  const [links, setLinks] = useState<GithubInstallationLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Where focus goes when what held it leaves: the picked installations, a disconnected one.
  const heading = useRef<HTMLHeadingElement>(null);

  /** Reads the links again after a change. */
  const load = useCallback(
    () =>
      listGithubInstallations(supabase, workspaceId).then(setLinks, (e: Error) => {
        setError(e.message);
      }),
    [workspaceId],
  );
  useEffect(() => {
    if (!GITHUB_APP_SLUG) return;
    let live = true;
    listGithubInstallations(supabase, workspaceId).then(
      (found) => live && setLinks(found),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [workspaceId]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="space-y-3">
      <h2 id={ids.heading} ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">
        GitHub App
      </h2>
      {!GITHUB_APP_SLUG ? (
        <p className="text-sm text-muted-foreground">The GitHub App is not set up on this server.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Shows the live state and checks of the pull requests cards link. Punaise only reads them.
          </p>
          {nonce && UUID.test(nonce) && (
            <Choices
              nonce={nonce}
              named={named}
              onLinked={async (linked) => {
                notifySuccess(linked === 1 ? 'Linked 1 installation.' : `Linked ${linked} installations.`);
                await load();
                void askGithubRefresh({ workspace: workspaceId });
              }}
              onClose={() => {
                navigate(`/w/${workspaceId}/settings`, { replace: true });
                heading.current?.focus();
              }}
            />
          )}
          {links === null ? (
            error ? null : (
              <Loading label="Loading the GitHub installations">
                <Bone className="h-12 w-full" />
              </Loading>
            )
          ) : links.length === 0 ? (
            <p className="text-sm">No installation is linked.</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {links.map((link) => (
                <li key={link.installationId} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-medium">{link.account}</p>
                    <p className="text-sm text-muted-foreground">
                      {link.suspended ? 'Suspended on GitHub' : repositories(link.repositories)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={appOnGithub(GITHUB_APP_SLUG)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-sm py-1 text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Change on GitHub
                      <ExternalLink aria-hidden="true" className="ml-1 inline size-3.5 align-[-2px]" />
                      <span className="sr-only"> for {link.account} (opens GitHub in a new tab)</span>
                    </a>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Update repositories for ${link.account}`}
                      onClick={() => void run(() => connect(workspaceId))}
                    >
                      Update repositories
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Disconnect ${link.account}`}
                      onClick={() =>
                        void run(async () => {
                          await unlinkGithubInstallation(supabase, workspaceId, link.installationId);
                          notifySuccess(`Disconnected ${link.account}.`);
                          heading.current?.focus();
                          await load();
                        })
                      }
                    >
                      Disconnect
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void run(() => connect(workspaceId))}>Connect GitHub</Button>
            <Button variant="outline" onClick={() => void run(() => connect(workspaceId, true))}>
              Install on GitHub
            </Button>
          </div>
          {links && links.length > 0 && (
            <p className="text-sm text-muted-foreground">
              To add or remove repositories, change them on GitHub, then choose Update repositories.
            </p>
          )}
          {error && (
            <p id={ids.error} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The installations GitHub showed after a connection, each to tick, and "Link". Only the one GitHub
 * named on its way back starts ticked: linking shows its repositories' status to every member.
 */
function Choices(props: {
  nonce: string;
  named: number | null;
  onLinked: (linked: number) => Promise<void>;
  onClose: () => void;
}) {
  const { nonce, named, onLinked, onClose } = props;
  const ids = { heading: useId(), error: useId() };
  const [choices, setChoices] = useState<GithubLinkChoice[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    githubLinkChoices(supabase, nonce).then(
      (found) => {
        if (!live) return;
        setChoices(found);
        setPicked(new Set(found.filter((c) => c.installationId === named).map((c) => c.installationId)));
      },
      (e: Error) => live && setLoadError(e.message),
    );
    return () => {
      live = false;
    };
  }, [nonce, named]);

  async function link() {
    if (busy || !choices) return;
    if (picked.size === 0) {
      // Cleared first, so pressing again announces it again.
      setError(null);
      queueMicrotask(() => setError('Tick an installation to link.'));
      return;
    }
    setBusy(true);
    setError(null);
    const done: number[] = [];
    try {
      for (const choice of choices) {
        if (!picked.has(choice.installationId)) continue;
        await linkGithubInstallation(supabase, nonce, choice.installationId);
        done.push(choice.installationId);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    // What went through stays linked even when a later one failed.
    if (done.length > 0) await onLinked(done.length);
    setBusy(false);
    const left = choices.filter((c) => !done.includes(c.installationId));
    if (done.length > 0 && left.length === 0) return onClose();
    setChoices(left);
    setPicked((s) => new Set([...s].filter((id) => !done.includes(id))));
  }

  async function close() {
    // Drops the linking and what GitHub showed with it; it would expire anyway.
    await cancelGithubLink(supabase, nonce).catch(() => undefined);
    onClose();
  }

  return (
    <div role="group" aria-labelledby={ids.heading} className="space-y-3 rounded-xl border p-4">
      <h3 id={ids.heading} className="text-sm font-semibold">
        Installations GitHub showed you
      </h3>
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : choices === null ? (
        <Loading label="Loading what GitHub showed">
          <Bone className="h-6 w-full" />
        </Loading>
      ) : choices.length === 0 ? (
        <p className="text-sm">
          GitHub showed no installation of the App you can reach. Install it with Install on GitHub.
        </p>
      ) : (
        <ul className="space-y-2">
          {choices.map((choice) => {
            const id = `${ids.heading}-${choice.installationId}`;
            return (
              <li key={choice.installationId} className="flex items-start gap-3">
                <Checkbox
                  id={id}
                  aria-labelledby={`${id}-label`}
                  className="mt-0.5"
                  checked={picked.has(choice.installationId)}
                  onCheckedChange={(on) => {
                    setError(null);
                    setPicked((s) => {
                      const next = new Set(s);
                      if (on) next.add(choice.installationId);
                      else next.delete(choice.installationId);
                      return next;
                    });
                  }}
                />
                <Label id={`${id}-label`} htmlFor={id} className="block font-normal">
                  <span className="font-medium">{choice.account}</span>
                  <span className="block text-muted-foreground">
                    {repositories(choice.repos.length)}
                    {choice.linked ? ', linked: its repositories are replaced' : ''}
                  </span>
                </Label>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        {choices && choices.length > 0 && (
          // Kept in place on a failure, so focus stays on it.
          <Button
            onClick={() => void link()}
            aria-disabled={picked.size === 0 || undefined}
            aria-describedby={error ? ids.error : undefined}
          >
            Link
          </Button>
        )}
        <Button variant="outline" onClick={() => void close()}>
          {loadError || choices?.length === 0 ? 'Close' : 'Cancel'}
        </Button>
      </div>
    </div>
  );
}
