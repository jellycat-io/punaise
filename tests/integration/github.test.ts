// The GitHub App's status cache against local Supabase (`bun run test:db`): the ingest secret, the
// installation's repositories, coverage and the read policy, ordering, purges, signals and the
// activity stamped GitHub. GitHub itself is never called. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { createGithubHandler } from '../../server/github.ts';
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
    expect((await eve.db.from('card_link_status').select('*')).data).toEqual([]);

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

  test('coverage follows the repository id, not a name someone else takes after a rename', async () => {
    const max = await testUser('max');
    const repo = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const installation = await githubInstallation([repo]);
    const { ws, card } = await linked(max, 'salty-max', 'marrow');
    await coverRepos(ws.id, installation, max.id, [repo.id]);
    await status(installation, repo, 12, 'open', '2026-12-24T10:00:00Z');

    // GitHub reports the repository under its new name; the old link no longer matches it.
    await status(installation, { ...repo, name: 'marrow-app' }, 12, 'draft', '2026-12-24T10:01:00Z');
    expect((await board.readCard(max.db, card.id)).links[0]?.status).toBeNull();
    // Someone else's installation now holds a repository called marrow: still not covered here.
    const squatter = { id: githubId(), owner: 'salty-max', name: 'marrow' };
    const theirs = await githubInstallation([squatter], 'someone-else');
    await status(theirs, squatter, 12, 'merged', '2026-12-24T10:02:00Z');
    expect((await board.readCard(max.db, card.id)).links[0]?.status).toBeNull();
    // Nothing covered links it any more, so the stale row went; a link under the new name shows
    // the next state read.
    expect(await statusRow(repo.id, 12)).toBeUndefined();
    await board.addLink(max.db, card.id, { kind: 'pr', owner: 'salty-max', repo: 'marrow-app', ref: '12' });
    await status(installation, { ...repo, name: 'marrow-app' }, 12, 'draft', '2026-12-24T10:03:00Z');
    const links = (await board.readCard(max.db, card.id)).links;
    expect(links.map((l) => l.status?.state ?? null)).toEqual([null, 'draft']);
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
  });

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
