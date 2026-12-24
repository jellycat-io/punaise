// A workspace's "GitHub App" settings, owners only: the installations linked to it, connecting
// GitHub to link more, and the installations GitHub showed after a connection, to pick from. The
// server routes and the database decide who may link what (docs/plans/github-app.md).
import { ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { Bone, Loading } from '@/components/loading';
import { navigate, useSearch } from '@/app/navigation.ts';
import {
  cancelGithubLink,
  githubLinkChoices,
  linkGithubRepositories,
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

export function GithubAppSettings({ workspaceId, repository }: { workspaceId: string; repository: string | null }) {
  const ids = { heading: useId(), error: useId() };
  const search = useSearch();
  const query = new URLSearchParams(search);
  const nonce = query.get('github');
  const choosing = nonce !== null && UUID.test(nonce);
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
          {choosing ? (
            <Choices
              nonce={nonce}
              repository={repository}
              onLinked={async ({ covered, unlinked }) => {
                notifySuccess(
                  [
                    covered > 0 ? `Linked ${repositories(covered)}.` : '',
                    unlinked.length > 0 ? `Unlinked ${unlinked.join(', ')}.` : '',
                  ]
                    .filter(Boolean)
                    .join(' '),
                );
                await load();
                void askGithubRefresh({ workspace: workspaceId });
              }}
              onClose={() => {
                navigate(`/w/${workspaceId}/settings`, { replace: true });
                heading.current?.focus();
              }}
            />
          ) : links === null ? (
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
          {!choosing && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void run(() => connect(workspaceId))}>Connect GitHub</Button>
              <Button variant="outline" onClick={() => void run(() => connect(workspaceId, true))}>
                Install on GitHub
              </Button>
            </div>
          )}
          {!choosing && links && links.length > 0 && (
            <p className="text-sm text-muted-foreground">
              To change which repositories this workspace reads, choose Update repositories. To give the App more, add
              them on GitHub first.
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

/** A repository's key in the choice: its installation and its id. */
type RepoItem = { key: string; label: string };

const keyOf = (installation: number, repo: number) => `${installation}:${repo}`;

/**
 * What GitHub showed after a connection: the repositories of each installation to pick, then
 * "Link selected". Linking shows a repository's pull request status to every member, so only the
 * workspace's own repository and those it covers already start picked.
 */
function Choices(props: {
  nonce: string;
  /** The workspace's own GitHub repository, `owner/name`, if set. */
  repository: string | null;
  onLinked: (saved: { covered: number; unlinked: string[] }) => Promise<void>;
  onClose: () => void;
}) {
  const { nonce, repository, onLinked, onClose } = props;
  const ids = { heading: useId(), hint: useId(), error: useId(), why: useId(), drop: useId() };
  const heading = useRef<HTMLHeadingElement>(null);
  const [choices, setChoices] = useState<GithubLinkChoice[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The panel replaces the section's controls, so focus starts on it.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    let live = true;
    const own = repository?.toLowerCase();
    githubLinkChoices(supabase, nonce).then(
      (found) => {
        if (!live) return;
        setChoices(found);
        // The workspace's own repository starts picked only where picking it changes nothing else:
        // an installation not linked yet. In a linked one, what it covers is the start.
        setPicked(
          new Set(
            found.flatMap((c) =>
              c.repos
                .filter((r) => r.covered || (!c.linked && `${r.owner}/${r.name}`.toLowerCase() === own))
                .map((r) => keyOf(c.installationId, r.id)),
            ),
          ),
        );
      },
      (e: Error) => live && setLoadError(e.message),
    );
    return () => {
      live = false;
    };
  }, [nonce, repository]);

  const picksIn = (c: GithubLinkChoice) => c.repos.filter((r) => picked.has(keyOf(c.installationId, r.id)));
  // An installation is sent when its picks change what the workspace covers there: one not linked
  // with something picked, one linked whose picks differ. One linked with nothing picked is
  // unlinked. A save replaces the coverage, so one left as it was keeps another owner's.
  const toSend = (choices ?? []).filter((c) => {
    const picks = picksIn(c);
    if (!c.linked) return picks.length > 0;
    return picks.length !== c.repos.filter((r) => r.covered).length || picks.some((r) => !r.covered);
  });
  const unchanged = (choices ?? []).some((c) => c.linked);

  async function link() {
    if (busy || !choices) return;
    if (toSend.length === 0) {
      // Cleared first, so pressing again announces it again.
      setError(null);
      queueMicrotask(() => setError(unchanged ? 'Nothing has changed.' : 'Pick a repository to link.'));
      return;
    }
    setBusy(true);
    setError(null);
    const done: number[] = [];
    const saved = { covered: 0, unlinked: [] as string[] };
    let failed = false;
    try {
      for (const choice of toSend) {
        const repos = picksIn(choice).map((r) => r.id);
        const covered = await linkGithubRepositories(supabase, nonce, choice.installationId, repos);
        saved.covered += covered;
        if (covered === 0 && choice.linked) saved.unlinked.push(choice.account);
        done.push(choice.installationId);
      }
    } catch (e) {
      failed = true;
      setError((e as Error).message);
    }
    // What went through stays linked even when a later one failed.
    if (done.length > 0) await onLinked(saved);
    setBusy(false);
    // Done: an installation nothing was picked in stays unlinked, and the linking goes.
    if (!failed) return close();
    setChoices(choices.filter((c) => !done.includes(c.installationId)));
  }

  async function close() {
    // Drops the linking and what GitHub showed with it; it would expire anyway.
    await cancelGithubLink(supabase, nonce).catch(() => undefined);
    onClose();
  }

  return (
    <div
      role="group"
      aria-labelledby={ids.heading}
      aria-describedby={ids.hint}
      className="space-y-3 rounded-xl border p-4"
    >
      <h3 id={ids.heading} ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">
        Choose what to link
      </h3>
      <p id={ids.hint} className="text-sm text-muted-foreground">
        Punaise reads pull request status from the repositories you pick, for every member of this workspace.
      </p>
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
          GitHub showed no installation of the App you can reach. Close this, then install it with Install on GitHub.
        </p>
      ) : (
        <RepositoryPicker
          choices={choices}
          picked={picked}
          dropping={toSend.filter((c) => c.linked && c.others > 0)}
          dropId={ids.drop}
          describedBy={error ? `${ids.hint} ${ids.error}` : ids.hint}
          onChange={(next) => {
            setError(null);
            setPicked(next);
          }}
        />
      )}
      {!error && choices && choices.length > 0 && toSend.length === 0 && (
        <p id={ids.why} className="text-sm text-muted-foreground">
          {unchanged ? 'Nothing has changed.' : 'Pick a repository to link.'}
        </p>
      )}
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {choices && choices.length > 0 && (
          // Kept in place on a failure, so focus stays on it.
          <Button
            onClick={() => void link()}
            aria-disabled={toSend.length === 0 || undefined}
            aria-describedby={
              error
                ? ids.error
                : toSend.length === 0
                  ? ids.why
                  : toSend.some((c) => c.linked && c.others > 0)
                    ? ids.drop
                    : undefined
            }
          >
            Link selected
          </Button>
        )}
        <Button variant="outline" onClick={() => void close()}>
          {loadError || choices?.length === 0 ? 'Close' : 'Cancel'}
        </Button>
      </div>
    </div>
  );
}

/** The repositories GitHub showed, grouped by installation, picked as chips in one search box. */
function RepositoryPicker(props: {
  choices: GithubLinkChoice[];
  picked: Set<string>;
  /** Linked installations this save replaces that cover repositories another owner linked. */
  dropping: GithubLinkChoice[];
  dropId: string;
  describedBy: string;
  onChange: (picked: Set<string>) => void;
}) {
  const { choices, picked, dropping, dropId, describedBy, onChange } = props;
  const ids = { input: useId(), count: useId() };
  const anchor = useComboboxAnchor();
  const groups = choices
    .filter((c) => c.repos.length > 0)
    .map((c) => ({
      value: c.account,
      items: c.repos.map((r): RepoItem => ({ key: keyOf(c.installationId, r.id), label: `${r.owner}/${r.name}` })),
    }));
  const selected = groups.flatMap((g) => g.items).filter((i) => picked.has(i.key));
  const empty = choices.filter((c) => c.repos.length === 0).map((c) => c.account);
  return (
    <div className="space-y-2">
      <Label htmlFor={ids.input}>Repositories</Label>
      <Combobox
        multiple
        items={groups}
        value={selected}
        onValueChange={(value: RepoItem[]) => onChange(new Set(value.map((i) => i.key)))}
        itemToStringLabel={(i: RepoItem) => i.label}
        isItemEqualToValue={(a: RepoItem, b: RepoItem) => a.key === b.key}
      >
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(value: RepoItem[]) => (
              <>
                {value.map((i) => (
                  <ComboboxChip key={i.key} removeLabel={`Remove ${i.label}`}>
                    {i.label}
                  </ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={ids.input}
                  placeholder={value.length === 0 ? 'Search repositories' : ''}
                  aria-describedby={`${ids.count} ${describedBy}`}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>No repository matches.</ComboboxEmpty>
          <ComboboxList>
            {(group: (typeof groups)[number]) => (
              <ComboboxGroup key={group.value} items={group.items}>
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(item: RepoItem) => (
                    <ComboboxItem key={item.key} value={item}>
                      <span className="wrap-anywhere">{item.label}</span>
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p id={ids.count} aria-live="polite" className="text-sm text-muted-foreground">
        {selected.length === 0 ? 'None picked' : repositories(selected.length) + ' picked'}
      </p>
      <div id={dropId} aria-live="polite">
        {dropping.map((c) => (
          <p key={c.installationId} className="text-sm text-muted-foreground">
            Saving unlinks {repositories(c.others)} another owner linked in {c.account}, which GitHub does not show you.
          </p>
        ))}
      </div>
      {empty.length > 0 && (
        <p className="text-sm text-muted-foreground">GitHub showed you no repository in {empty.join(', ')}.</p>
      )}
    </div>
  );
}
