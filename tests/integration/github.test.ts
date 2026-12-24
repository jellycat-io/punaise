// The GitHub App's status cache against local Supabase (`bun run test:db`): the ingest secret, the
// installation's repositories, coverage and the read policy, ordering, purges, signals and the
// activity stamped GitHub. GitHub itself is never called. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { createGithubHandler } from '../../server/github.ts';
import { deleteMyAccount, exportMyData } from '../../src/db/account.ts';
import * as board from '../../src/db/board.ts';
import {
  DB_URL,
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  GITHUB_INGEST_SECRET,
  cleanUp,
  coverRepos,
  githubId,
  githubInstallation,
  grantedClient,
  join,
  testUser,
  useIngestSecret,
  userClient,
} from './oauth-fixture.ts';

type User = Awaited<ReturnType<typeof testUser>>;

const anon = () => userClient();
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

/** A pull request's state as a delivery or a refresh reports it. */
async function status(
  installation: number,
  repo: { id: number; owner: string; name: string },
  number: number,
  state: 'open' | 'draft' | 'merged' | 'closed',
  at: string,
  head = SHA_A,
) {
  const { data, error } = await anon().rpc('github_pr_status', {
    secret: GITHUB_INGEST_SECRET,
    installation,
    repo_id: repo.id,
    owner: repo.owner,
    repo: repo.name,
    number,
    state,
    head_sha: head,
    pr_updated_at: at,
  });
  if (error) throw error;
  return data as boolean;
}

async function checks(
  installation: number,
  repoId: number,
  head: string,
  at: string,
  counts: [number, number, number],
) {
  const { data, error } = await anon().rpc('github_checks', {
    secret: GITHUB_INGEST_SECRET,
    installation,
    repo_id: repoId,
    head_sha: head,
    observed_at: at,
    passed: counts[0],
    failed: counts[1],
    running: counts[2],
  });
  if (error) throw error;
  return data as number;
}

/** A workspace with a card linking `owner/name#number`. */
async function linked(user: User, owner: string, name: string, number = 12) {
  const ws = await board.createWorkspace(user.db, 'Marrow');
  const [backlog] = await board.listColumns(user.db, ws.id);
  if (!backlog) throw new Error('a new workspace has columns');
  const card = await board.createCard(user.db, { workspaceId: ws.id, title: 'Fix login', columnId: backlog.id });
  const link = await board.addLink(user.db, card.id, { kind: 'pr', owner, repo: name, ref: String(number) });
  return { ws, card, link };
}

async function sql<T>(run: (db: SQL) => Promise<T>): Promise<T> {
  const db = new SQL(DB_URL);
  try {
    return await run(db);
  } finally {
    await db.close();
  }
}

const statusRow = (repoId: number, number: number) =>
  sql(async (db) => {
    const [row] = await db`select * from public.github_pr_status where repo_id = ${repoId} and number = ${number}`;
    return row as Record<string, unknown> | undefined;
  });

/** A link's repository id as stored. */
const repoIdOf = async (id: string) =>
  (await sql((db) => db`select repo_id from public.card_links where id = ${id}`))[0].repo_id as string | null;

describe.skipIf(process.env.PUNAISE_DB !== '1')('github status cache', () => {
  beforeEach(useIngestSecret);
  afterEach(cleanUp);

  test('the ingest functions need the secret, and only anon may run them', async () => {
    const wrong = await anon().rpc('github_seen', { secret: 'x'.repeat(40), delivery: crypto.randomUUID() });
    expect(wrong.error?.message).toBe('not allowed');
    const none = await anon().rpc('github_seen', { secret: null as unknown as string, delivery: crypto.randomUUID() });
    expect(none.error?.message).toBe('not allowed');

    const max = await testUser('max');
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const asUser = await max.db.rpc('github_seen', { secret: GITHUB_INGEST_SECRET, delivery: crypto.randomUUID() });
    expect(asUser.error?.code).toBe('42501');
    const client = await grantedClient(max, ws.id);
    const asClient = await client.rpc('github_seen', { secret: GITHUB_INGEST_SECRET, delivery: crypto.randomUUID() });
    expect(asClient.error?.code).toBe('42501');
  });

  test('a delivery is a repeat only once recorded, and old deliveries are pruned', async () => {
    const delivery = crypto.randomUUID();
    const seen = async () => (await anon().rpc('github_seen', { secret: GITHUB_INGEST_SECRET, delivery })).data;
    expect(await seen()).toBe(false);
    expect(await seen()).toBe(false);
    const done = await anon().rpc('github_done', { secret: GITHUB_INGEST_SECRET, delivery, event: 'pull_request' });
    expect(done.error).toBeNull();
    expect(await seen()).toBe(true);

    const old = crypto.randomUUID();
    await sql(
      (db) => db`insert into public.github_deliveries (delivery, event, received_at)
      values (${old}, 'pull_request', now() - interval '8 days')`,
    );
    await anon().rpc('github_done', { secret: GITHUB_INGEST_SECRET, delivery: crypto.randomUUID(), event: 'ping' });
    const [left] = await sql(
      (db) => db`select count(*)::int as n from public.github_deliveries where delivery = ${old}`,
    );
    expect(left.n).toBe(0);
    await sql(
      (db) => db`delete from public.github_deliveries where event in ('pull_request', 'ping')
      and received_at > now() - interval '1 minute'`,
    );
  });

  test('a status is stored only for the installation’s repository and a covered link', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const other = { id: githubId(), owner: 'salty-max', name: 'other' };
    const installation = await githubInstallation([repo]);

    const outside = await anon().rpc('github_pr_status', {
      secret: GITHUB_INGEST_SECRET,
      installation,
      repo_id: other.id,
      owner: other.owner,
      repo: other.name,
      number: 1,
      state: 'open',
      head_sha: SHA_A,
      pr_updated_at: '2026-12-24T10:00:00Z',
    });
    expect(outside.error?.message).toBe('that repository is not in this installation');

    const { ws, card } = await linked(max, 'salty-max', 'Marrow');
    // Linked, but the workspace does not cover the repository yet: nothing is kept.
    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z')).toBe(false);
    expect(await statusRow(repo.id, 12)).toBeUndefined();

    await coverRepos(ws.id, installation, max.id, [repo.id]);
    // A pull request nobody links is not kept either.
    expect(await status(installation, repo, 13, 'open', '2026-12-24T10:00:00Z')).toBe(false);
    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z')).toBe(true);

    const read = await board.readCard(max.db, card.id);
    expect(read.links[0]?.status).toMatchObject({ state: 'open', checks: null });
  });

  test('older writes are ignored, equal ones applied, and a new head clears the checks', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);

    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:05Z')).toBe(true);
    expect(await status(installation, repo, 12, 'closed', '2026-12-24T10:00:04Z')).toBe(false);
    expect((await statusRow(repo.id, 12))?.state).toBe('open');
    // Same second: a close and a reopen both apply, in the order they arrive.
    expect(await status(installation, repo, 12, 'closed', '2026-12-24T10:00:05Z')).toBe(true);
    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:05Z')).toBe(true);
    // Nothing changed: not a change.
    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:05Z')).toBe(false);
    // The same state at a later time still moves the stored time, so a close sent between the two
    // and delivered last does not undo the later state.
    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:00:09Z')).toBe(false);
    expect(await status(installation, repo, 12, 'closed', '2026-12-24T10:00:07Z')).toBe(false);
    expect(await statusRow(repo.id, 12)).toMatchObject({ state: 'open' });

    expect(await checks(installation, repo.id, SHA_A, '2026-12-24T10:01:00Z', [3, 0, 1])).toBe(1);
    expect(await statusRow(repo.id, 12)).toMatchObject({ checks: 'running', checks_passed: 3, checks_running: 1 });
    // An earlier snapshot read late does not replace a later one.
    expect(await checks(installation, repo.id, SHA_A, '2026-12-24T10:00:30Z', [1, 0, 3])).toBe(0);
    expect(await checks(installation, repo.id, SHA_A, '2026-12-24T10:02:00Z', [3, 1, 0])).toBe(1);
    expect((await statusRow(repo.id, 12))?.checks).toBe('failing');
    const wants = async (head: string) =>
      (
        await anon().rpc('github_wants_checks', {
          secret: GITHUB_INGEST_SECRET,
          installation,
          repo_id: repo.id,
          head_sha: head,
        })
      ).data;
    expect(await wants(SHA_A)).toBe(true);
    expect(await wants(SHA_B)).toBe(false);
    // Checks for a head no stored pull request has change nothing.
    expect(await checks(installation, repo.id, SHA_B, '2026-12-24T10:03:00Z', [5, 0, 0])).toBe(0);

    expect(await status(installation, repo, 12, 'open', '2026-12-24T10:04:00Z', SHA_B)).toBe(true);
    expect(await statusRow(repo.id, 12)).toMatchObject({
      head_sha: SHA_B,
      checks: null,
      checks_passed: 0,
      checks_failed: 0,
      checks_sha: null,
    });
    expect(await checks(installation, repo.id, SHA_B, '2026-12-24T10:05:00Z', [5, 0, 0])).toBe(1);
    expect((await statusRow(repo.id, 12))?.checks).toBe('passing');
  });

  test('only readers of a workspace that covers the repository and links the pull request see it', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const secret = { id: githubId(), owner: 'salty-max', name: 'secret' };
    const installation = await githubInstallation([repo, secret]);
    const covered = await linked(max, 'salty-max', 'marrow');
    await coverRepos(covered.ws.id, installation, max.id, [repo.id]);
    await join(covered.ws.id, ana.id);
    // Eve's workspace links the installation too, for the other repository only, and links both
    // pull requests: she sees neither marrow's status nor anything about its repository.
    const eves = await linked(eve, 'salty-max', 'marrow');
    await board.addLink(eve.db, eves.card.id, { kind: 'pr', owner: 'salty-max', repo: 'secret', ref: '3' });
    await coverRepos(eves.ws.id, installation, eve.id, [secret.id]);
    await status(installation, repo, 12, 'merged', '2026-12-24T10:00:00Z');

    const rows = async (db: typeof max.db) => (await db.from('github_pr_status').select('repo_id, number')).data ?? [];
    expect(await rows(max.db)).toEqual([{ repo_id: repo.id, number: 12 }]);
    expect(await rows(ana.db)).toEqual([{ repo_id: repo.id, number: 12 }]);
    expect(await rows(eve.db)).toEqual([]);
    expect((await board.readCard(eve.db, eves.card.id)).links.map((l) => l.status)).toEqual([null, null]);
    expect((await eve.db.from('card_link_status').select('*').not('state', 'is', null)).data).toEqual([]);

    const reader = await grantedClient(max, covered.ws.id, ['read']);
    expect(await rows(reader)).toEqual([{ repo_id: repo.id, number: 12 }]);
    const commenter = await grantedClient(max, covered.ws.id, ['comment']);
    expect(await rows(commenter)).toEqual([]);
    expect((await anon().from('github_pr_status').select('*')).data ?? []).toEqual([]);
    expect((await max.db.from('github_installation_repos').select('*')).data ?? []).toEqual([]);
    expect((await max.db.from('github_deliveries').select('*')).data ?? []).toEqual([]);

    // A direct write is refused to everyone through the API.
    const forged = await max.db.from('github_pr_status').update({ state: 'closed' }).eq('repo_id', repo.id).select();
    expect(forged.data ?? []).toEqual([]);
    expect((await statusRow(repo.id, 12))?.state).toBe('merged');
  });

  test('a link keeps its repository through a rename, and a name someone else takes later never matches', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');

    // GitHub reports the repository under its new name; the link made under the old one keeps it.
    await status(installation, { ...repo, name: 'marrow-app' }, 12, 'draft', '2026-12-24T10:01:00Z');
    expect((await board.readCard(max.db, card.id)).links[0]?.status?.state).toBe('draft');
    // Someone else's installation now holds a repository called marrow: not this link's.
    const squatter = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const theirs = await githubInstallation([squatter], 'someone-else');
    await status(theirs, squatter, 12, 'merged', '2026-12-24T10:02:00Z');
    expect((await board.readCard(max.db, card.id)).links[0]?.status?.state).toBe('draft');
    expect(await statusRow(squatter.id, 12)).toBeUndefined();
    // A link under the new name is the same pull request.
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'marrow-app', ref: '12' });
    const links = (await board.readCard(max.db, card.id)).links;
    expect(links.map((l) => l.status?.state ?? null)).toEqual(['draft', 'draft']);
  });

  test('a rename pins a covered link that has no id yet under the name it used', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    // Made while the installation was suspended: no id.
    await sql((db) => db`update public.github_installations set suspended_at = now() where id = ${installation}`);
    const later = await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'marrow', ref: '7' });
    await sql((db) => db`update public.github_installations set suspended_at = null where id = ${installation}`);
    expect(await repoIdOf(later.id)).toBeNull();
    await status(installation, { ...repo, name: 'marrow-app' }, 7, 'open', '2026-12-24T10:00:00Z');
    expect(Number(await repoIdOf(later.id))).toBe(repo.id);
  });

  test('names never asked about go to GitHub before ones that missed', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'jellycat-io', name: 'marrow' };
    const installation = await githubInstallation([repo], 'jellycat-io');
    const { ws, card } = await linked(max, 'jellycat-io', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    for (const name of ['a', 'b', 'c', 'z'])
      await board.addLink(max.db, card.id, { kind: 'pr', owner: 'elsewhere', repo: name, ref: '1' });
    // a, b and c missed more than an hour ago; z was never asked.
    await sql(
      (db) => db`insert into private.github_name_misses (workspace_id, owner, repo, tried_at)
        select ${ws.id}, 'elsewhere', n, now() - interval '2 hours' from unnest(array['a', 'b', 'c']) n`,
    );
    const { data } = await max.db.rpc('github_names_to_resolve', { ws: ws.id });
    expect(data?.map((n: { repo: string }) => n.repo)).toEqual(['z', 'a', 'b']);
  });

  test('a link takes its repository’s id from a covered name only, never from the caller', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card, link } = await linked(max, 'salty-max', 'marrow');
    // Not covered yet: no id. Covering the repository pins the link already there.
    expect(await repoIdOf(link.id)).toBeNull();
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    expect(Number(await repoIdOf(link.id))).toBe(repo.id);
    // An id sent with a new link is replaced by what its name matches: here, nothing.
    const { data, error } = await max.db
      .from('card_links')
      .insert({ card_id: card.id, workspace_id: ws.id, kind: 'pr', owner: 'o', repo: 'r', ref: '3', repo_id: repo.id })
      .select('id')
      .single();
    expect(error).toBeNull();
    expect(await repoIdOf(data!.id)).toBeNull();
  });

  test('a name GitHub redirects to a covered repository takes its id once; any other answer is an hour’s miss', async () => {
    const max = await testUser('max');
    const moved = { id: githubId(), owner: 'jellycat-io', name: 'marrow' };
    const other = { id: githubId(), owner: 'jellycat-io', name: 'punaise' };
    const installation = await githubInstallation([moved, other], 'jellycat-io');
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'gone', ref: '1' });
    await coverRepos(ws.id, installation, max.id, [moved.id]);
    const names = async () =>
      (await max.db.rpc('github_names_to_resolve', { ws: ws.id })).data?.map(
        (n: { owner: string; repo: string; installation_id: number; repo_ids: number[] }) => [
          `${n.owner}/${n.repo}`,
          n.installation_id,
          n.repo_ids,
        ],
      );
    expect(await names()).toEqual([
      ['salty-max/gone', installation, [moved.id]],
      ['salty-max/marrow', installation, [moved.id]],
    ]);
    const resolve = (repo: string, repoId: number | null) =>
      anon().rpc('github_name_resolved', {
        secret: GITHUB_INGEST_SECRET,
        ws: ws.id,
        owner: 'salty-max',
        repo,
        repo_id: repoId,
      });
    // An id the workspace does not cover is a miss, like no id at all.
    expect((await resolve('marrow', other.id)).data).toBe(0);
    expect((await resolve('gone', null)).data).toBe(0);
    expect(await names()).toEqual([]);
    // Coverage changing clears the misses; then the redirect's id pins the link and signals its card.
    await coverRepos(ws.id, installation, max.id, [other.id]);
    expect((await resolve('marrow', moved.id)).data).toBe(1);
    const signals = await sql((db) => db`select card_id from public.github_card_signals where card_id = ${card.id}`);
    expect(signals.length).toBeGreaterThan(0);
    await status(installation, moved, 12, 'open', '2026-12-24T10:00:00Z');
    const links = (await board.readCard(max.db, card.id)).links;
    expect(links.map((l) => [l.owner + '/' + l.repo, l.covered, l.status?.state ?? null])).toEqual([
      ['salty-max/marrow', true, 'open'],
      ['salty-max/gone', false, null],
    ]);
    // A forged call needs the ingest secret.
    expect(
      (await anon().rpc('github_name_resolved', { secret: 'nope', ws: ws.id, owner: 'a', repo: 'b', repo_id: 1 }))
        .error,
    ).not.toBeNull();
  });

  test('statuses go with the last link, a removed repository, a suspension and an uninstall', async () => {
    const max = await testUser('max');
    const a = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const b = { id: githubId(), owner: 'salty-max', name: 'punaise' };
    const installation = await githubInstallation([a, b]);
    const { ws, card, link } = await linked(max, 'salty-max', 'marrow');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'punaise', ref: '4' });
    await coverRepos(ws.id, installation, max.id, [a.id, b.id]);
    await status(installation, a, 12, 'open', '2026-12-24T10:00:00Z');
    await status(installation, b, 4, 'open', '2026-12-24T10:00:00Z');

    await board.removeLink(max.db, link.id);
    expect(await statusRow(a.id, 12)).toBeUndefined();
    expect(await statusRow(b.id, 4)).toBeDefined();

    const install = (action: string, repos: unknown[] = []) =>
      anon().rpc('github_installation', {
        secret: GITHUB_INGEST_SECRET,
        installation,
        action,
        account: 'salty-max',
        account_type: 'User',
        repos,
      });
    expect((await install('suspend')).error).toBeNull();
    expect(await statusRow(b.id, 4)).toBeUndefined();
    const refused = await anon().rpc('github_pr_status', {
      secret: GITHUB_INGEST_SECRET,
      installation,
      repo_id: b.id,
      owner: b.owner,
      repo: b.name,
      number: 4,
      state: 'open',
      head_sha: SHA_A,
      pr_updated_at: '2026-12-24T10:01:00Z',
    });
    expect(refused.error?.message).toBe('that repository is not in this installation');
    expect((await install('unsuspend')).error).toBeNull();
    expect(await status(installation, b, 4, 'open', '2026-12-24T10:02:00Z')).toBe(true);

    expect((await install('removed', [b])).error).toBeNull();
    expect(await statusRow(b.id, 4)).toBeUndefined();
    expect((await max.db.from('workspace_github_repos').select('repo_id')).data).toEqual([{ repo_id: a.id }]);

    expect((await install('deleted')).error).toBeNull();
    expect((await max.db.from('workspace_github_installations').select('*')).data).toEqual([]);
    const { data: rows } = await max.db
      .from('activity')
      .select('kind, actor_id, client_id, source, data')
      .eq('workspace_id', ws.id)
      .like('kind', 'github.%')
      .order('id');
    expect(rows).toEqual([
      {
        kind: 'github.installation_removed',
        actor_id: null,
        client_id: null,
        source: 'github',
        data: { installation_id: installation, account: 'salty-max', reason: 'suspended' },
      },
      {
        kind: 'github.installation_removed',
        actor_id: null,
        client_id: null,
        source: 'github',
        data: { installation_id: installation, account: 'salty-max', reason: 'uninstalled' },
      },
    ]);
  });

  test('a status change signals each card it sits on, to that workspace only', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');
    await checks(installation, repo.id, SHA_A, '2026-12-24T10:01:00Z', [1, 0, 0]);

    const { data } = await max.db.from('github_card_signals').select('card_id').eq('workspace_id', ws.id);
    expect(data).toEqual([{ card_id: card.id }, { card_id: card.id }]);
    expect((await eve.db.from('github_card_signals').select('*')).data).toEqual([]);
  });

  test('no signed-in request is stamped GitHub, and a GitHub row names no one', async () => {
    const max = await testUser('max');
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    const source = await sql(async (db) =>
      db.begin(async (tx) => {
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: max.id, role: 'authenticated' })}, true)`;
        await tx`select set_config('punaise.source', 'github', true)`;
        const [row] = await tx`select private.request_source() as source`;
        return row.source as string | null;
      }),
    );
    expect(source).toBeNull();
    const mixed = sql(
      (db) => db`insert into public.activity (workspace_id, card_id, actor_id, kind, source)
      values (${ws.id}, ${card.id}, ${max.id}, 'card.moved', 'github')`,
    );
    await expect(mixed).rejects.toThrow(/activity_source_alone/);
  });

  test('a pull request number past 32 bits is read, refreshed and removed like any other', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card, link } = await linked(max, 'salty-max', 'marrow', 4_000_000_000);
    expect((await board.readCard(max.db, card.id)).links[0]?.status).toBeNull();
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    expect(await status(installation, repo, 4_000_000_000, 'open', '2026-12-24T10:00:00Z')).toBe(true);
    expect((await board.readCard(max.db, card.id)).links[0]?.status?.state).toBe('open');
    expect((await max.db.rpc('github_links_to_refresh', { card: card.id })).data).toEqual([]);
    await board.removeLink(max.db, link.id);
    expect(await statusRow(repo.id, 4_000_000_000)).toBeUndefined();
  });

  // Sixty links and their statuses: slow under the whole suite's load, so its own time limit.
  test('a refresh takes the links never read or read longest ago first, 50 at most', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow', 1);
    for (let n = 2; n <= 61; n++)
      await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'marrow', ref: String(n) });
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    // 1 to 10 were read just now and wait; 11 to 13 were read minutes ago, 13 longest ago.
    for (let n = 1; n <= 13; n++) await status(installation, repo, n, 'open', '2026-12-24T10:00:00Z');
    await sql(
      (db) => db`update public.github_pr_status set fetched_at = now() - (number - 10) * interval '5 minutes'
      where repo_id = ${repo.id} and number between 11 and 13`,
    );
    const { data } = await max.db.rpc('github_links_to_refresh', { card: card.id });
    const numbers = (data ?? []).map((l: { number: number }) => l.number);
    expect(numbers).toHaveLength(50);
    // 48 never read, then the oldest reads; 11, the 51st, waits for the next call.
    expect(numbers.slice(0, 48)).toEqual(Array.from({ length: 48 }, (_, i) => 14 + i));
    expect(numbers.slice(48)).toEqual([13, 12]);
  }, 20_000);

  test('a refresh lists the covered pull requests the caller can read, never others', async () => {
    const max = await testUser('max');
    const eve = await testUser('eve');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'Marrow');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'elsewhere', ref: '1' });
    await coverRepos(ws.id, installation, max.id, [repo.id]);

    const mine = await max.db.rpc('github_links_to_refresh', { card: card.id });
    expect(mine.data).toEqual([
      {
        installation_id: installation,
        repo_id: repo.id,
        owner: 'salty-max',
        repo: 'marrow',
        number: 12,
        fetched_at: null,
      },
    ]);
    expect((await max.db.rpc('github_links_to_refresh', { ws: ws.id })).data).toHaveLength(1);
    expect((await max.db.rpc('github_links_to_refresh', {})).data).toEqual([]);
    expect((await eve.db.rpc('github_links_to_refresh', { card: card.id })).data).toEqual([]);
  });

  test('the card and the board read each link’s status and whether its repository is covered', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'o', repo: 'r', ref: '3' });
    const before = await board.readCard(max.db, card.id);
    expect(before.links.map((l) => [l.covered, l.status])).toEqual([
      [false, null],
      [false, null],
    ]);
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    expect((await board.readCard(max.db, card.id)).links.map((l) => l.covered)).toEqual([true, false]);
    await status(installation, repo, 12, 'draft', '2026-12-24T10:00:00Z');
    await checks(installation, repo.id, SHA_A, '2026-12-24T10:01:00Z', [1, 1, 0]);
    const [first] = (await board.readCard(max.db, card.id)).links;
    expect(first?.status).toMatchObject({ state: 'draft', checks: 'failing', checks_passed: 1, checks_failed: 1 });
    const [tile] = await board.listCards(max.db, ws.id);
    expect(tile?.links).toEqual([
      { ref: '12', status: { state: 'draft', checks: 'failing' } },
      { ref: '3', status: null },
    ]);
  });

  test('a pull request GitHub cannot find is not asked again for ten minutes, unless it shows up', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    const listed = async () => ((await max.db.rpc('github_links_to_refresh', { card: card.id })).data ?? []).length;
    const gone = () =>
      anon().rpc('github_pr_gone', { secret: GITHUB_INGEST_SECRET, installation, repo_id: repo.id, number: 12 });

    expect((await gone()).error).toBeNull();
    expect(await listed()).toBe(0);
    await sql(
      (db) =>
        db`update private.github_pr_missing set checked_at = now() - interval '11 minutes' where repo_id = ${repo.id}`,
    );
    expect(await listed()).toBe(1);
    await gone();
    // Opened since: its status is newer than the miss, and ages like any other.
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');
    await sql(
      (db) =>
        db`update private.github_pr_missing set checked_at = now() - interval '3 minutes' where repo_id = ${repo.id}`,
    );
    await sql(
      (db) =>
        db`update public.github_pr_status set fetched_at = now() - interval '2 minutes' where repo_id = ${repo.id}`,
    );
    expect(await listed()).toBe(1);
    // Nobody reads the misses, and another installation's call notes none.
    expect(
      (
        await max.db
          .schema('private' as never)
          .from('github_pr_missing')
          .select('*')
      ).data ?? [],
    ).toEqual([]);
    const other = await githubInstallation([{ id: githubId(), owner: 'someone', name: 'else' }], 'someone');
    await anon().rpc('github_pr_gone', {
      secret: GITHUB_INGEST_SECRET,
      installation: other,
      repo_id: repo.id,
      number: 13,
    });
    const [row] = await sql(
      (db) => db`select count(*)::int as n from private.github_pr_missing where repo_id = ${repo.id} and number = 13`,
    );
    expect(row.n).toBe(0);
  });

  test('a signed delivery and a refresh reach the cache through the handler, GitHub faked', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    const head = 'c'.repeat(40);
    const pr = { number: 12, state: 'open', draft: true, updated_at: '2026-12-24T10:00:00Z', head: { sha: head } };
    const fakeGithub = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(SUPABASE_URL)) return fetch(input, init);
      const path = new URL(url).pathname;
      if (path.endsWith('/access_tokens')) return Response.json({ token: 'ghs_test' }, { status: 201 });
      if (path.endsWith('/check-runs'))
        return Response.json({ check_runs: [{ status: 'completed', conclusion: 'failure' }] });
      if (path.endsWith('/pulls/12')) return Response.json({ ...pr, draft: false, updated_at: '2026-12-24T10:05:00Z' });
      return Response.json({}, { status: 404 });
    }) as typeof fetch;
    const handle = createGithubHandler({
      supabaseUrl: SUPABASE_URL,
      supabaseKey: PUBLISHABLE_KEY,
      appUrl: 'http://127.0.0.1:5199',
      clientId: 'Iv23liTest',
      clientSecret: 'unused',
      privateKey: generateKeyPairSync('rsa', { modulusLength: 2048 })
        .privateKey.export({ type: 'pkcs8', format: 'pem' })
        .toString(),
      webhookSecret: 'webhook-secret',
      ingestSecret: GITHUB_INGEST_SECRET,
      apiUrl: 'http://github.test',
      fetch: fakeGithub,
    });

    const body = JSON.stringify({
      action: 'opened',
      pull_request: pr,
      repository: { id: repo.id, name: repo.name, owner: { login: repo.owner } },
      installation: { id: installation },
    });
    const delivery = crypto.randomUUID();
    const res = await handle(
      new Request('http://127.0.0.1:5199/github/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'pull_request',
          'x-github-delivery': delivery,
          'x-hub-signature-256': `sha256=${createHmac('sha256', 'webhook-secret').update(body).digest('hex')}`,
        },
        body,
      }),
    );
    expect(res.status).toBe(200);
    expect((await board.readCard(max.db, card.id)).links[0]?.status).toMatchObject({
      state: 'draft',
      checks: 'failing',
      checks_failed: 1,
    });
    expect((await anon().rpc('github_seen', { secret: GITHUB_INGEST_SECRET, delivery })).data).toBe(true);
    await sql((db) => db`delete from public.github_deliveries where delivery = ${delivery}`);

    // A minute later, the board asks for a refresh with the person's own token.
    await sql(
      (db) => db`update public.github_pr_status set fetched_at = now() - interval '2 minutes'
      where repo_id = ${repo.id}`,
    );
    const refreshed = await handle(
      new Request('http://127.0.0.1:5199/github/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${max.token}` },
        body: JSON.stringify({ card: card.id }),
      }),
    );
    expect(await refreshed.json()).toEqual({ refreshed: 1, missing: 0, failed: 0, unread: 0 });
    expect((await board.readCard(max.db, card.id)).links[0]?.status?.state).toBe('open');
  });
});

/** What `/github/start` does in the database: a linking for a workspace the caller owns. */
async function startLink(db: User['db'], ws: string): Promise<string> {
  const { data, error } = await db.rpc('start_github_link', { ws });
  if (error) throw new Error(error.message);
  return data;
}

/** Links every repository GitHub showed in an installation, as ticking them all would. */
async function linkAll(db: User['db'], nonce: string, installation: number) {
  const choice = (await board.githubLinkChoices(db, nonce)).find((c) => c.installationId === installation);
  return board.linkGithubRepositories(db, nonce, installation, choice?.repos.map((r) => r.id) ?? []);
}

/** The App's callback recording what GitHub showed the person, for a linking they started. */
async function verify(nonce: string, installations: { id: number; account: string; repos: unknown[] }[]) {
  return anon().rpc('github_verified', {
    secret: GITHUB_INGEST_SECRET,
    nonce,
    installations: installations.map((i) => ({
      account_type: i.account === 'jellycat-io' ? 'Organization' : 'User',
      ...i,
    })),
  });
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('linking github installations', () => {
  beforeEach(useIngestSecret);
  afterEach(cleanUp);

  test('an owner links the repositories GitHub showed them, and nothing else', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'jellycat-io', name: 'punaise' };
    const hidden = { id: githubId(), owner: 'jellycat-io', name: 'secret' };
    const installation = await githubInstallation([repo, hidden], 'jellycat-io');
    const { ws, card } = await linked(max, 'jellycat-io', 'punaise');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'jellycat-io', repo: 'secret', ref: '3' });

    const nonce = await startLink(max.db, ws.id);
    expect((await verify(nonce, [{ id: installation, account: 'jellycat-io', repos: [repo] }])).error).toBeNull();
    // The callback fills a linking once.
    expect(
      (await verify(nonce, [{ id: installation, account: 'jellycat-io', repos: [repo, hidden] }])).error?.message,
    ).toBe('that linking has expired or was already verified');
    expect(await board.githubLinkChoices(max.db, nonce)).toEqual([
      {
        installationId: installation,
        account: 'jellycat-io',
        accountType: 'Organization',
        repos: [{ ...repo, covered: false }],
        linked: false,
        others: 0,
      },
    ]);
    await linkAll(max.db, nonce, installation);
    expect((await max.db.from('workspace_github_repos').select('repo_id')).data).toEqual([{ repo_id: repo.id }]);
    const [link] = await board.listGithubInstallations(max.db, ws.id);
    expect(link).toMatchObject({
      installationId: installation,
      account: 'jellycat-io',
      repositories: 1,
      linkedBy: max.id,
    });

    // Used up: a second link from the same linking is refused.
    await expect(linkAll(max.db, nonce, installation)).rejects.toThrow(/expired/);
    // Only the repository GitHub showed is covered: the other link shows no status.
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');
    expect(await status(installation, hidden, 3, 'open', '2026-12-24T10:00:00Z')).toBe(false);
    const { data: rows } = await max.db
      .from('activity')
      .select('kind, actor_id, data')
      .eq('kind', 'github.installation_linked');
    expect(rows).toEqual([
      {
        kind: 'github.installation_linked',
        actor_id: max.id,
        data: { installation_id: installation, account: 'jellycat-io', updated: false, repositories: 1 },
      },
    ]);
  });

  test('linking again replaces the covered repositories with what GitHub shows now', async () => {
    const max = await testUser('max');
    const a = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const b = { id: githubId(), owner: 'salty-max', name: 'punaise' };
    const installation = await githubInstallation([a]);
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const first = await startLink(max.db, ws.id);
    await verify(first, [{ id: installation, account: 'salty-max', repos: [a] }]);
    await linkAll(max.db, first, installation);
    // The callback adds a repository the webhook has not reported yet.
    const second = await startLink(max.db, ws.id);
    await verify(second, [{ id: installation, account: 'salty-max', repos: [b] }]);
    expect((await board.githubLinkChoices(max.db, second))[0]?.linked).toBe(true);
    await linkAll(max.db, second, installation);
    expect((await max.db.from('workspace_github_repos').select('repo_id')).data).toEqual([{ repo_id: b.id }]);
  });

  test('one linking links each installation it verified, and goes with the last', async () => {
    const max = await testUser('max');
    const a = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const b = { id: githubId(), owner: 'jellycat-io', name: 'punaise' };
    const first = await githubInstallation([a]);
    const second = await githubInstallation([b], 'jellycat-io');
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const nonce = await startLink(max.db, ws.id);
    await verify(nonce, [
      { id: first, account: 'salty-max', repos: [a] },
      { id: second, account: 'jellycat-io', repos: [b] },
    ]);
    await linkAll(max.db, nonce, first);
    expect((await board.githubLinkChoices(max.db, nonce)).map((c) => c.installationId)).toEqual([second]);
    await expect(linkAll(max.db, nonce, first)).rejects.toThrow(/did not show/);
    await linkAll(max.db, nonce, second);
    expect(await board.listGithubInstallations(max.db, ws.id)).toHaveLength(2);
    await expect(board.githubLinkChoices(max.db, nonce)).rejects.toThrow(/expired/);
  });

  test('the callback may come before the installation webhook', async () => {
    const max = await testUser('max');
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const installation = githubId();
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const nonce = await startLink(max.db, ws.id);
    expect((await verify(nonce, [{ id: installation, account: 'salty-max', repos: [repo] }])).error).toBeNull();
    await linkAll(max.db, nonce, installation);
    expect(await board.listGithubInstallations(max.db, ws.id)).toHaveLength(1);
    await sql((db) => db`delete from public.github_installations where id = ${installation}`);
  });

  test('only the owner who started a linking, on the web, uses it, for an installation it lists', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const other = await githubInstallation([{ id: githubId(), owner: 'someone', name: 'else' }], 'someone');
    const { ws } = await linked(max, 'salty-max', 'marrow');
    await join(ws.id, ana.id);

    await expect(startLink(ana.db, ws.id)).rejects.toThrow(/only a workspace owner/);
    const client = await grantedClient(max, ws.id, ['read', 'manage_board']);
    expect((await client.rpc('start_github_link', { ws: ws.id })).error?.message).toBe(
      'link the GitHub App from the web app',
    );
    const nonce = await startLink(max.db, ws.id);
    await expect(linkAll(max.db, nonce, installation)).rejects.toThrow(/expired/);
    await verify(nonce, [{ id: installation, account: 'salty-max', repos: [repo] }]);
    await expect(board.githubLinkChoices(ana.db, nonce)).rejects.toThrow(/expired/);
    await expect(linkAll(ana.db, nonce, installation)).rejects.toThrow(/expired/);
    expect((await client.rpc('link_github_repositories', { nonce, installation, repos: [] })).error?.message).toBe(
      'link the GitHub App from the web app',
    );
    await expect(linkAll(max.db, nonce, other)).rejects.toThrow(/did not show that installation/);
    // Expired: refused, and pruned by the next start.
    await sql(
      (db) =>
        db`update private.github_link_requests set expires_at = now() - interval '1 second' where nonce = ${nonce}`,
    );
    await expect(linkAll(max.db, nonce, installation)).rejects.toThrow(/expired/);
    await startLink(max.db, ws.id);
    const [left] = await sql(
      (db) => db`select count(*)::int as n from private.github_link_requests where nonce = ${nonce}`,
    );
    expect(left.n).toBe(0);
    // Nobody reads the requests through the API.
    expect(
      (
        await max.db
          .schema('private' as never)
          .from('github_link_requests')
          .select('*')
      ).data ?? [],
    ).toEqual([]);
  });

  test('an owner unlinks; a linker who leaves takes their links; the export lists them', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws } = await linked(max, 'salty-max', 'marrow');
    await join(ws.id, ana.id);
    await sql(
      (db) => db`update public.memberships set role = 'owner' where workspace_id = ${ws.id} and user_id = ${ana.id}`,
    );

    const nonce = await startLink(ana.db, ws.id);
    await verify(nonce, [{ id: installation, account: 'salty-max', repos: [repo] }]);
    await linkAll(ana.db, nonce, installation);
    const exported = (await exportMyData(ana.db)) as { github_installations_linked: unknown[] };
    expect(exported.github_installations_linked).toEqual([
      expect.objectContaining({
        workspace_id: ws.id,
        installation_id: installation,
        account: 'salty-max',
        repositories: [{ id: repo.id, owner: 'salty-max', name: 'marrow' }],
      }),
    ]);

    await sql((db) => db`delete from public.memberships where workspace_id = ${ws.id} and user_id = ${ana.id}`);
    expect(await board.listGithubInstallations(max.db, ws.id)).toEqual([]);
    const { data: removed } = await max.db.from('activity').select('data').eq('kind', 'github.installation_removed');
    expect(removed).toEqual([{ data: { installation_id: installation, account: 'salty-max', reason: 'linker_left' } }]);

    const again = await startLink(max.db, ws.id);
    await verify(again, [{ id: installation, account: 'salty-max', repos: [repo] }]);
    await linkAll(max.db, again, installation);
    await expect(board.unlinkGithubInstallation(ana.db, ws.id, installation)).rejects.toThrow(/only a workspace owner/);
    await board.unlinkGithubInstallation(max.db, ws.id, installation);
    expect(await board.listGithubInstallations(max.db, ws.id)).toEqual([]);
    expect((await max.db.from('activity').select('kind').eq('kind', 'github.installation_unlinked')).data).toHaveLength(
      1,
    );
  });

  test('a cancelled linking goes with what GitHub showed; an expired one goes at the next callback', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const nonce = await startLink(max.db, ws.id);
    await verify(nonce, [{ id: installation, account: 'salty-max', repos: [repo] }]);
    const count = async (n: string) =>
      (await sql((db) => db`select count(*)::int as n from private.github_link_requests where nonce = ${n}`))[0].n;
    await board.cancelGithubLink(ana.db, nonce);
    expect(await count(nonce)).toBe(1);
    await board.cancelGithubLink(max.db, nonce);
    expect(await count(nonce)).toBe(0);

    const old = await startLink(max.db, ws.id);
    await sql(
      (db) => db`update private.github_link_requests set expires_at = now() - interval '1 second' where nonce = ${old}`,
    );
    await verify(await startLink(max.db, ws.id), []);
    expect(await count(old)).toBe(0);
  });

  test('a new linking replaces the person’s earlier ones still waiting on GitHub, never a verified one', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws } = await linked(max, 'salty-max', 'marrow');
    const other = await board.createWorkspace(ana.db, 'Other');
    const anas = await startLink(ana.db, other.id);
    const answered = await startLink(max.db, ws.id);
    expect((await verify(answered, [{ id: installation, account: 'salty-max', repos: [repo] }])).error).toBeNull();
    const nonces: string[] = [];
    for (let i = 0; i < 8; i++) nonces.push(await startLink(max.db, ws.id));
    const open = await sql(
      (db) => db`select nonce::text, user_id::text from private.github_link_requests
        where user_id in (${max.id}, ${ana.id}) order by nonce`,
    );
    expect(open.map((r: { nonce: string }) => r.nonce).toSorted()).toEqual([anas, answered, nonces.at(-1)].toSorted());
    const stale = await verify(nonces[0]!, [{ id: installation, account: 'salty-max', repos: [repo] }]);
    expect(stale.error?.message).toBe('that linking has expired or was already verified');
    await linkAll(max.db, answered, installation);
    expect((await board.listGithubInstallations(max.db, ws.id)).map((l) => l.installationId)).toEqual([installation]);
  });

  test('a workspace covers only the repositories its owner ticks, and an installation with none left goes', async () => {
    const max = await testUser('max');
    const marrow = { id: githubId(), owner: 'jellycat-io', name: 'marrow' };
    const punaise = { id: githubId(), owner: 'jellycat-io', name: 'punaise' };
    const installation = await githubInstallation([marrow, punaise], 'jellycat-io');
    const { ws, card } = await linked(max, 'jellycat-io', 'marrow');
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'jellycat-io', repo: 'punaise', ref: '4' });
    const first = await startLink(max.db, ws.id);
    await verify(first, [{ id: installation, account: 'jellycat-io', repos: [marrow, punaise] }]);
    // Ticked, and only what GitHub showed: an id it did not show is dropped.
    expect(await board.linkGithubRepositories(max.db, first, installation, [marrow.id, githubId()])).toBe(1);
    const covered = async () =>
      (await max.db.from('workspace_github_repos').select('repo_id').eq('workspace_id', ws.id)).data?.map(
        (r) => r.repo_id,
      );
    expect(await covered()).toEqual([marrow.id]);
    expect(await status(installation, punaise, 4, 'open', '2026-12-24T10:00:00Z')).toBe(false);
    // An update starts from what is covered, and none ticked unlinks the installation.
    const second = await startLink(max.db, ws.id);
    await verify(second, [{ id: installation, account: 'jellycat-io', repos: [marrow, punaise] }]);
    expect((await board.githubLinkChoices(max.db, second))[0]?.repos.map((r) => [r.name, r.covered])).toEqual([
      ['marrow', true],
      ['punaise', false],
    ]);
    expect(await board.linkGithubRepositories(max.db, second, installation, [])).toBe(0);
    expect(await board.listGithubInstallations(max.db, ws.id)).toEqual([]);
    // Logged once, as this owner's unlink.
    const kinds = async () =>
      (
        await max.db.from('activity').select('kind').like('kind', 'github.installation_%').order('created_at')
      ).data?.map((r) => r.kind);
    expect(await kinds()).toEqual(['github.installation_linked', 'github.installation_unlinked']);
    // A repository that leaves the installation on GitHub leaves the workspace, and the
    // installation with it once none is left.
    const third = await startLink(max.db, ws.id);
    await verify(third, [{ id: installation, account: 'jellycat-io', repos: [marrow] }]);
    await board.linkGithubRepositories(max.db, third, installation, [marrow.id]);
    const { error } = await anon().rpc('github_installation', {
      secret: GITHUB_INGEST_SECRET,
      installation,
      action: 'removed',
      account: 'jellycat-io',
      account_type: 'Organization',
      repos: [marrow],
    });
    expect(error).toBeNull();
    expect(await board.listGithubInstallations(max.db, ws.id)).toEqual([]);
    const { data: removed } = await max.db.from('activity').select('data').eq('kind', 'github.installation_removed');
    expect(removed).toEqual([
      { data: { installation_id: installation, account: 'jellycat-io', reason: 'no repository' } },
    ]);
  });

  test('a save that changes nothing writes nothing, and one that does drops what another owner linked', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const mine = { id: githubId(), owner: 'jellycat-io', name: 'marrow' };
    const hers = { id: githubId(), owner: 'jellycat-io', name: 'secret' };
    const installation = await githubInstallation([mine, hers], 'jellycat-io');
    const { ws } = await linked(max, 'jellycat-io', 'marrow');
    await join(ws.id, ana.id);
    await sql(
      (db) => db`update public.memberships set role = 'owner' where workspace_id = ${ws.id} and user_id = ${ana.id}`,
    );
    const hersFirst = await startLink(ana.db, ws.id);
    await verify(hersFirst, [{ id: installation, account: 'jellycat-io', repos: [mine, hers] }]);
    await board.linkGithubRepositories(ana.db, hersFirst, installation, [hers.id]);
    // The same picks again: no write, no log, still Ana's proof.
    const again = await startLink(ana.db, ws.id);
    await verify(again, [{ id: installation, account: 'jellycat-io', repos: [mine, hers] }]);
    expect(await board.linkGithubRepositories(ana.db, again, installation, [hers.id])).toBe(1);
    const { data: logs } = await ana.db.from('activity').select('kind').eq('kind', 'github.installation_linked');
    expect(logs).toHaveLength(1);
    // Max sees only his repository, told that saving drops hers.
    const nonce = await startLink(max.db, ws.id);
    await verify(nonce, [{ id: installation, account: 'jellycat-io', repos: [mine] }]);
    expect((await board.githubLinkChoices(max.db, nonce))[0]).toMatchObject({ linked: true, others: 1 });
    expect(await board.linkGithubRepositories(max.db, nonce, installation, [mine.id])).toBe(1);
    const covered = await sql(
      (db) => db`select repo_id from public.workspace_github_repos where workspace_id = ${ws.id}`,
    );
    expect(covered.map((r: { repo_id: string }) => Number(r.repo_id))).toEqual([mine.id]);
    expect((await board.listGithubInstallations(max.db, ws.id))[0]?.linkedBy).toBe(max.id);
  });

  test('deleting the workspace or the linker’s account with an installation linked goes through', async () => {
    const max = await testUser('max');
    const ana = await testUser('ana');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const linkTo = async (who: User, ws: string) => {
      const nonce = await startLink(who.db, ws);
      await verify(nonce, [{ id: installation, account: 'salty-max', repos: [repo] }]);
      await linkAll(who.db, nonce, installation);
    };
    const gone = await linked(max, 'salty-max', 'marrow');
    await linkTo(max, gone.ws.id);
    await board.deleteWorkspace(max.db, gone.ws.id);

    const shared = await linked(max, 'salty-max', 'marrow');
    await join(shared.ws.id, ana.id);
    await sql(
      (db) =>
        db`update public.memberships set role = 'owner' where workspace_id = ${shared.ws.id} and user_id = ${ana.id}`,
    );
    await linkTo(ana, shared.ws.id);
    await deleteMyAccount(ana.db);
    expect(await board.listGithubInstallations(max.db, shared.ws.id)).toEqual([]);
    const [left] = await sql(
      (db) =>
        db`select count(*)::int as n from public.workspace_github_installations where installation_id = ${installation}`,
    );
    expect(left.n).toBe(0);
  });
});
