// The landing screenshots' workspace on the local stack: Stargate Command's dialing computer, with a
// claimed card, its criteria, a dependency, a pull request reported by the GitHub ingest and two
// connected clients. Its words are English on both pages; only the app around it changes language.
import { SQL } from 'bun';
import type { Session } from '@supabase/supabase-js';
import * as board from '../../src/db/board.ts';
import type { Locale } from '../../src/i18n/locale.ts';
import {
  adminClient,
  cleanUp,
  consentedClient,
  coverRepos,
  DB_URL,
  GITHUB_INGEST_SECRET,
  githubId,
  githubInstallation,
  useIngestSecret as storeIngestSecret,
  userClient,
} from '../../tests/integration/oauth-fixture.ts';
import { SHOTS_ACCOUNT } from './paths.ts';

/** Marks the seeded account, so a run that stopped half way is cleaned up by the next. */
export const SHOTS_MARK = 'landing_shots';
const REPO = { owner: 'sgc', name: 'dialing-computer' };
const PR = 214;

/** One seeded board, as the capture opens it: the session to sign in with, and where to go. */
export type Seeded = { locale: Locale; session: Session; workspaceId: string; cardTitle: string };

/** Every word on the board: the dialing computer's cards, labels and the handoff. */
const BOARD = {
  workspace: 'Stargate Command',
  milestone: 'First mission to Abydos',
  labels: { dialing: 'dialing', iris: 'iris', hardware: 'hardware' },
  cards: {
    claimed: 'Check GDO codes before the iris opens',
    claimedBody:
      'Teams coming home send their code from the GDO. Today the iris opens for any code the computer has ever seen, revoked ones included.',
    criteria: [
      'An unknown code keeps the iris shut',
      'The control room sees which team sent the code',
      'A test covers a revoked code',
    ],
    evidence: 'commit 7f3a9c2',
    power: 'Fix the power draw when the seventh chevron engages',
    chevron: 'Lock chevron 7',
    dhd: 'Dial from the DHD when the computer is down',
    addresses: 'Import the gate address database',
    cartouche: 'Add the addresses from the Abydos cartouche',
    alarm: 'Sound the alarm on an unscheduled off-world activation',
    log: 'Log how long every wormhole stays open',
  },
  handoff: {
    summary: 'Codes now checked against the active list; the control room display is next.',
    changed: ['GDO codes are checked against the active list, not the history'],
    decided: ['A revoked code counts as unknown, so the iris stays shut'],
    next: 'Show the sending team’s designation on the control room display.',
  },
} as const;

/** A confirmed, marked account and its web session, signed in by a magic link the admin API makes. */
async function person(locale: Locale): Promise<{ id: string; session: Session; db: board.Db }> {
  const admin = adminClient();
  const email = `carter-${locale}-${crypto.randomUUID().slice(0, 8)}@shots.test`;
  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { user_name: 'carter', [SHOTS_MARK]: true },
  });
  if (created.error) throw created.error;
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const db = userClient() as board.Db;
  const signed = await db.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
  if (signed.error || !signed.data.session) throw signed.error ?? new Error('no session from the magic link');
  return { id: created.data.user.id, session: signed.data.session, db };
}

const column = (columns: board.Column[], position: number): string => {
  const found = columns.find((c) => c.position === position) ?? columns[position];
  if (!found) throw new Error(`no column at ${position}`);
  return found.id;
};

/** The pull request's state and checks, as the GitHub App's deliveries would report them. */
async function reportPullRequest(
  installation: number,
  repoId: number,
  number: number,
  passed: number,
  running: number,
) {
  const head = crypto.randomUUID().replaceAll('-', '').padEnd(40, '0').slice(0, 40);
  const anon = userClient();
  const at = new Date().toISOString();
  const status = await anon.rpc('github_pr_status', {
    secret: GITHUB_INGEST_SECRET,
    installation,
    repo_id: repoId,
    owner: REPO.owner,
    repo: REPO.name,
    number,
    state: 'open',
    head_sha: head,
    pr_updated_at: at,
  });
  if (status.error) throw status.error;
  const checks = await anon.rpc('github_checks', {
    secret: GITHUB_INGEST_SECRET,
    installation,
    repo_id: repoId,
    head_sha: head,
    observed_at: at,
    passed,
    failed: 0,
    running,
  });
  if (checks.error) throw checks.error;
}

/** Seeds one board, for the page in `locale`, and returns how to open it. */
export async function seed(locale: Locale): Promise<Seeded> {
  const me = await person(locale);
  const db = me.db;
  const ws = await board.createWorkspace(db, BOARD.workspace, `${REPO.owner}/${REPO.name}`, 'en');
  // Backlog, In progress, Review, Done: Review goes, so four columns fit a laptop's width, and a
  // Ready column goes in after Backlog, where next_card reads.
  const defaults = await board.listColumns(db, ws.id);
  await board.deleteColumn(db, column(defaults, 2));
  const ready = await board.createColumn(db, ws.id, 'Ready', column(defaults, 0));
  await board.setReadyColumn(db, ws.id, ready.id);
  await board.setDoneColumn(db, ws.id, column(defaults, 3));
  const [backlog, progress, done] = [0, 1, 3].map((p) => column(defaults, p)) as [string, string, string];

  const labels = {
    dialing: await board.createLabel(db, ws.id, { name: BOARD.labels.dialing, color: 'blue' }),
    iris: await board.createLabel(db, ws.id, { name: BOARD.labels.iris, color: 'red' }),
    hardware: await board.createLabel(db, ws.id, { name: BOARD.labels.hardware, color: 'orange' }),
  };
  const abydos = await board.createMilestone(db, ws.id, { name: BOARD.milestone });
  const c = BOARD.cards;
  const card = (
    title: string,
    columnId: string,
    labelIds: string[] = [],
    extra: Partial<Parameters<typeof board.createCard>[1]> = {},
  ) => board.createCard(db, { workspaceId: ws.id, title, columnId, labelIds, ...extra });

  // Oldest first, so each column reads top to bottom in this order.
  await card(c.cartouche, backlog, [labels.dialing.id]);
  await card(c.log, backlog, [], { priority: 'low' });
  // Urgent and due before the claimed card, so only its open blocker keeps next_card off it.
  const chevron = await card(c.chevron, ready.id, [labels.dialing.id], {
    priority: 'urgent',
    milestoneId: abydos.id,
    dueOn: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
  });
  await card(c.dhd, ready.id, [labels.hardware.id], { priority: 'high', milestoneId: abydos.id });
  const power = await card(c.power, progress, [labels.hardware.id], { milestoneId: abydos.id });
  // In Ready until Claude Code takes it, so its activity shows the move.
  const claimed = await card(c.claimed, ready.id, [labels.iris.id], {
    description: c.claimedBody,
    criteria: [...c.criteria],
    priority: 'urgent',
    milestoneId: abydos.id,
    assigneeId: me.id,
    dueOn: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10),
  });
  await card(c.addresses, done, [labels.dialing.id]);
  await card(c.alarm, done, [labels.iris.id]);
  await board.addDependency(db, ws.id, chevron.id, power.id);

  // The GitHub App on the repository, the workspace covering it, and the pull request's status.
  await storeIngestSecret();
  const repoId = githubId();
  const installation = await githubInstallation([{ id: repoId, ...REPO }], SHOTS_ACCOUNT);
  await coverRepos(ws.id, installation, me.id, [repoId]);

  // Codex, connected to the same workspace with its own grants, which the Connections crop shows
  // beside Claude Code's: no create, as a client gets only what its consent ticked. It has not
  // acted yet, so Connections lists it under Claude Code.
  await consentedClient({ db }, 'Codex', ws.id, ['read', 'comment', 'manage_cards', 'claim']);

  // Claude Code, consented to this workspace, claims the card and does the work the criteria record.
  const agent = userClient(
    (await consentedClient({ db }, 'Claude Code', ws.id, ['read', 'comment', 'manage_cards', 'create', 'claim'])).token,
  ) as board.Db;
  await board.claimCard(agent, claimed.id, 240);
  await board.moveCard(agent, claimed.id, progress);
  const criteria = (await board.readCard(agent, claimed.id)).criteria;
  await board.updateChecklistItem(agent, criteria[0]!.id, { done: true, evidence: { note: c.evidence } });
  await board.updateChecklistItem(agent, criteria[2]!.id, {
    done: true,
    evidence: { url: `https://github.com/${REPO.owner}/${REPO.name}/pull/${PR}` },
  });
  await board.addLink(agent, claimed.id, { kind: 'pr', owner: REPO.owner, repo: REPO.name, ref: String(PR) });
  await board.addHandoff(agent, claimed.id, BOARD.handoff.summary, {
    changed: [...BOARD.handoff.changed],
    decided: [...BOARD.handoff.decided],
    links: [],
    next: BOARD.handoff.next,
  });
  // The MCP server stamps a client's use as it serves its calls; the seed calls the board directly.
  await board.touchClient(agent);
  await reportPullRequest(installation, repoId, PR, 7, 2);

  return { locale, session: me.session, workspaceId: ws.id, cardTitle: c.claimed };
}

/**
 * Removes everything an earlier or this run seeded: the marked accounts with their workspaces, the
 * OAuth clients they consented to or registered, Auth's audit rows naming them, and the marked
 * installations with the pull request statuses reported for their repositories. A seed that
 * failed half way leaves only rows these reach.
 */
export async function unseed(): Promise<void> {
  const db = new SQL(DB_URL);
  try {
    await db.begin(async (tx) => {
      const users = (await tx`select id from auth.users where raw_user_meta_data ->> ${SHOTS_MARK} = 'true'`).map(
        (u: { id: string }) => u.id,
      );
      const installations = (
        await tx`select id from public.github_installations where account_login = ${SHOTS_ACCOUNT}`
      ).map((r: { id: string }) => r.id);
      const clients = (
        await tx`select client_id from auth.oauth_authorizations where user_id = any(${users}::uuid[])
          union select client_id from auth.oauth_consents where user_id = any(${users}::uuid[])`
      ).map((r: { client_id: string }) => r.client_id);
      await tx`delete from public.github_pr_status s where s.repo_id in (
        select repo_id from public.github_installation_repos where installation_id = any(${installations}::bigint[]))`;
      await tx`delete from public.workspaces w where exists (
        select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = any(${users}::uuid[]))`;
      await tx`delete from public.github_installations i where i.id = any(${installations}::bigint[])`;
      await tx`delete from auth.audit_log_entries a where a.payload ->> 'actor_id' = any(${users}::text[])
        or a.payload -> 'traits' ->> 'user_id' = any(${users}::text[])`;
      await tx`delete from auth.users where id = any(${users}::uuid[])`;
      await tx`delete from auth.oauth_clients c where c.id = any(${clients}::uuid[])`;
    });
  } finally {
    await db.close();
  }
  // Clients registered in this run whose authorization never finished: the fixture tracked them.
  await cleanUp();
}
