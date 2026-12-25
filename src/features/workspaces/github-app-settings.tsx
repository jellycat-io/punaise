// A workspace's "GitHub App" settings, owners only: the installations linked to it, connecting
// GitHub to link more, and the installations GitHub showed after a connection, to pick from. The
// server routes and the database decide who may link what (docs/plans/github-app.md).
import { ExternalLink } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { MultiSelect } from '@/components/multi-select';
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
import { askGithubRefresh, GITHUB_APP_SLUG, sessionToken } from '@/lib/github-app.ts';
import { ShownError, useErrorMessage } from '@/lib/errors.ts';
import { refusedBy } from '@/db/refusal.ts';
import { keys } from '@/query/keys.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** GitHub's page for the App: for an account that has it, the installation's settings. */
const appOnGithub = (slug = '') => `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;

/**
 * Asks the server for a linking and goes to GitHub: its authorize page, which comes back with every
 * installation the person reaches, or with `install`, the page installing the App on an account.
 */
async function connect(t: TFunction<'settings'>, workspaceId: string, install = false): Promise<void> {
  const res = await fetch('/github/start', {
    method: 'POST',
    headers: { authorization: `Bearer ${await sessionToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ workspace: workspaceId, install }),
  });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (res.status === 401) throw new ShownError(t('github.signedOut'));
  // A refusal from the database comes back as its own words, which say a code (src/db/refusal.ts).
  if (!res.ok || !body.url)
    throw body.error ? refusedBy('connect GitHub', body.error) : new ShownError(t('github.unreachable'));
  location.assign(body.url);
}

export function GithubAppSettings({ workspaceId, repository }: { workspaceId: string; repository: string | null }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const ids = { heading: useId(), error: useId() };
  const search = useSearch();
  const query = new URLSearchParams(search);
  const nonce = query.get('github');
  const choosing = nonce !== null && UUID.test(nonce);
  const client = useQueryClient();
  const linksQuery = useQuery({
    queryKey: keys.github(workspaceId),
    queryFn: () => listGithubInstallations(supabase, workspaceId),
    enabled: !!GITHUB_APP_SLUG,
  });
  const links: GithubInstallationLink[] | null = linksQuery.data ?? null;
  const [failure, setError] = useState<string | null>(null);
  const error = failure ?? (linksQuery.error ? sayError(linksQuery.error) : null);
  const [busy, setBusy] = useState(false);
  // Where focus goes when what held it leaves: the picked installations, a disconnected one.
  const heading = useRef<HTMLHeadingElement>(null);

  /** Reads the links again after a change. */
  const load = () => client.refetchQueries({ queryKey: keys.github(workspaceId) });

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="space-y-3">
      <h2 id={ids.heading} ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">
        {t('github.heading')}
      </h2>
      {!GITHUB_APP_SLUG ? (
        <p className="text-sm text-muted-foreground">{t('github.notSetUp')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('github.intro')}</p>
          {choosing ? (
            <Choices
              nonce={nonce}
              repository={repository}
              onLinked={async ({ covered, unlinked }) => {
                notifySuccess(
                  [
                    covered > 0 ? t('github.linked', { count: covered }) : '',
                    unlinked.length > 0 ? t('github.unlinked', { accounts: unlinked.join(', ') }) : '',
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
              <Loading label={t('github.loading')}>
                <Bone className="h-12 w-full" />
              </Loading>
            )
          ) : links.length === 0 ? (
            <p className="text-sm">{t('github.none')}</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {links.map((link) => (
                <li key={link.installationId} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-medium">{link.account}</p>
                    <p className="text-sm text-muted-foreground">
                      {link.suspended ? t('github.suspended') : t('github.repositories', { count: link.repositories })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={appOnGithub(GITHUB_APP_SLUG)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-sm py-1 text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t('github.change')}
                      <ExternalLink aria-hidden="true" className="ml-1 inline size-3.5 align-[-2px]" />
                      <span className="sr-only"> {t('github.changeFor', { account: link.account })}</span>
                    </a>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t('github.updateFor', { account: link.account })}
                      onClick={() => void run(() => connect(t, workspaceId))}
                    >
                      {t('github.update')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t('github.disconnectFrom', { account: link.account })}
                      onClick={() =>
                        void run(async () => {
                          await unlinkGithubInstallation(supabase, workspaceId, link.installationId);
                          notifySuccess(t('github.disconnected', { account: link.account }));
                          heading.current?.focus();
                          await load();
                        })
                      }
                    >
                      {t('github.disconnect')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!choosing && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void run(() => connect(t, workspaceId))}>{t('github.connect')}</Button>
              <Button variant="outline" onClick={() => void run(() => connect(t, workspaceId, true))}>
                {t('github.install')}
              </Button>
            </div>
          )}
          {!choosing && links && links.length > 0 && (
            <p className="text-sm text-muted-foreground">{t('github.howToChange')}</p>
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
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { nonce, repository, onLinked, onClose } = props;
  const ids = { heading: useId(), hint: useId(), error: useId(), why: useId(), drop: useId() };
  const heading = useRef<HTMLHeadingElement>(null);
  // Read once per return from GitHub: the nonce names that return, and the panel then keeps its own
  // copy, which a save trims.
  const choicesQuery = useQuery({
    queryKey: keys.githubChoices(nonce),
    queryFn: () => githubLinkChoices(supabase, nonce),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [choices, setChoices] = useState<GithubLinkChoice[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const loadError = choicesQuery.error ? sayError(choicesQuery.error) : null;
  if (choices === null && choicesQuery.data) {
    const found = choicesQuery.data;
    const own = repository?.toLowerCase();
    setChoices(found);
    // The workspace's own repository starts picked only where picking it changes nothing else: an
    // installation not linked yet. In a linked one, what it covers is the start.
    setPicked(
      new Set(
        found.flatMap((c) =>
          c.repos
            .filter((r) => r.covered || (!c.linked && `${r.owner}/${r.name}`.toLowerCase() === own))
            .map((r) => keyOf(c.installationId, r.id)),
        ),
      ),
    );
  }
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The panel replaces the section's controls, so focus starts on it.
  useEffect(() => {
    heading.current?.focus();
  }, []);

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
      queueMicrotask(() => setError(unchanged ? t('github.unchanged') : t('github.pickOne')));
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
      setError(sayError(e));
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
        {t('github.chooseHeading')}
      </h3>
      <p id={ids.hint} className="text-sm text-muted-foreground">
        {t('github.chooseHint')}
      </p>
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : choices === null ? (
        <Loading label={t('github.loadingChoices')}>
          <Bone className="h-6 w-full" />
        </Loading>
      ) : choices.length === 0 ? (
        <p className="text-sm">{t('github.noInstallation')}</p>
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
          {unchanged ? t('github.unchanged') : t('github.pickOne')}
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
            {t('github.linkSelected')}
          </Button>
        )}
        <Button variant="outline" onClick={() => void close()}>
          {loadError || choices?.length === 0 ? t('github.close') : t('github.cancel')}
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
  const { t } = useTranslation('settings');
  const { choices, picked, dropping, dropId, describedBy, onChange } = props;
  const input = useId();
  const options = choices.flatMap((c) =>
    c.repos.map((r) => ({ value: keyOf(c.installationId, r.id), label: `${r.owner}/${r.name}`, group: c.account })),
  );
  const empty = choices.filter((c) => c.repos.length === 0).map((c) => c.account);
  return (
    <div className="space-y-2">
      <Label htmlFor={input}>{t('github.repositoriesLabel')}</Label>
      <MultiSelect
        id={input}
        options={options}
        value={[...picked]}
        onChange={(value) => onChange(new Set(value))}
        count={(n) => (n === 0 ? t('github.nonePicked') : t('github.picked', { count: n }))}
        placeholder={t('github.search')}
        empty={t('github.noMatch')}
        describedBy={describedBy}
      />
      <div id={dropId} aria-live="polite">
        {dropping.map((c) => (
          <p key={c.installationId} className="text-sm text-muted-foreground">
            {t('github.dropping', { count: c.others, account: c.account })}
          </p>
        ))}
      </div>
      {empty.length > 0 && (
        <p className="text-sm text-muted-foreground">{t('github.emptyIn', { accounts: empty.join(', ') })}</p>
      )}
    </div>
  );
}
