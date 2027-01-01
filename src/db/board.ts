// The board's reads and writes, shared by the web app and the MCP server. Each call runs
// with the caller's own token, so Postgres RLS decides what it may see and do.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from './database.types.ts';
import { linkLabel, parseGithubLink, parseGithubRepository, type GithubLink } from '../domain/github-link.ts';
import { handoffBody, type Handoff } from '../domain/handoff.ts';
import { EMPTY_VIEW, filterCards, sortCards, type CardView } from '../domain/card-filter.ts';
import { BoardError, notFound, refused, refusedBy } from './refusal.ts';

export type Db = SupabaseClient<Database>;
type Tables = Database['public']['Tables'];
export type Workspace = Tables['workspaces']['Row'];
export type Column = Tables['columns']['Row'];
export type Card = Tables['cards']['Row'];
export type Profile = Pick<Tables['profiles']['Row'], 'id' | 'display_name' | 'avatar_url'>;
export type Priority = Database['public']['Enums']['card_priority'];
export type Comment = Tables['comments']['Row'] & { author: Profile | null };
export type Activity = Tables['activity']['Row'] & { actor: Profile | null };
/** A pull request's state and checks as the App last read them. */
export type LinkStatus = {
  state: Database['public']['Enums']['pr_state'];
  checks: Database['public']['Enums']['checks_state'] | null;
  checks_passed: number;
  checks_failed: number;
  checks_running: number;
  fetched_at: string;
};
/**
 * A link with its live status: null until the App has read it, and `covered` false where the
 * workspace has not linked the App to the link's repository, so no status will come.
 */
export type CardLink = Tables['card_links']['Row'] & {
  author: Profile | null;
  status: LinkStatus | null;
  covered: boolean;
};
/** A card as the board draws it: with its links' refs, for the tile's badge. */
export type Label = Tables['labels']['Row'];
export type LabelColor = Database['public']['Enums']['label_color'];
/** The labels a card carries, by id; the workspace's palette names and paints them. */
export type CardLabelRef = { label_id: string };
export type ChecklistItem = Tables['checklist_items']['Row'];
export type Milestone = Tables['milestones']['Row'];
/** A milestone with its progress: the cards in the done column, out of those that count. */
export type MilestoneWithProgress = Milestone & { done: number; total: number };
export type ChecklistKind = Database['public']['Enums']['checklist_kind'];
/**
 * A card's checklist and criteria counts as the board shows them; absent when the card has no item
 * of either kind. `done` and `total` count tasks only.
 */
export type ChecklistProgress = { done: number; total: number; criteria_met: number; criteria_total: number };
/** A met criterion's evidence: a short note, an https link, or both. */
export type Evidence = { note: string | null; url: string | null };
/** The other card of a dependency, as the board and the tools show it. */
export type DependencyRef = { id: string; title: string; open: boolean; archived: boolean };
/** A card's links both ways: the cards it waits on, and the cards that wait on it. */
export type Dependencies = { blocked_by: DependencyRef[]; blocks: DependencyRef[] };
export type DependencyRow = Database['public']['Views']['card_dependency_state']['Row'];
export type BoardCard = Card &
  Dependencies & {
    /** Each link's number, and its state and checks where the GitHub App keeps them. */
    links: (Pick<CardLink, 'ref'> & { status: Pick<LinkStatus, 'state' | 'checks'> | null })[];
    labels: CardLabelRef[];
    checklist: ChecklistProgress[];
  };
/** A live claim on a card, with its holder's profile (null once the account is gone). */
export type Claim = Tables['card_claims']['Row'] & { holder: Profile | null };
export type CardDetail = Card &
  Dependencies & {
    column: Pick<Column, 'id' | 'name'> | null;
    claim: Claim | null;
    labels: CardLabelRef[];
    /** The checklist's tasks, in order. */
    checklist: ChecklistItem[];
    /** The acceptance criteria, in order. */
    criteria: ChecklistItem[];
    comments: Comment[];
    links: CardLink[];
    activity: Activity[];
  };

export { BoardError, NotFoundError } from './refusal.ts';

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw refusedBy(what, result.error.message);
  if (result.data === null) throw notFound(what);
  return result.data;
}

const AUTHOR = 'author:profiles!comments_author_id_fkey(id, display_name, avatar_url)';
const ACTOR = 'actor:profiles!activity_actor_id_fkey(id, display_name, avatar_url)';
const LINK_AUTHOR = 'author:profiles!card_links_created_by_fkey(id, display_name, avatar_url)';

export async function listWorkspaces(db: Db): Promise<Workspace[]> {
  return must(await db.from('workspaces').select('*').order('created_at').order('id'), 'list workspaces');
}

/** The caller's role in a workspace, or null when not a member. */
export async function myRole(
  db: Db,
  workspaceId: string,
  userId: string,
): Promise<Tables['memberships']['Row']['role'] | null> {
  const row = await db
    .from('memberships')
    .select('role')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .maybeSingle();
  if (row.error) throw refusedBy('read membership', row.error.message);
  return row.data?.role ?? null;
}

/**
 * `owner/name` from what a person typed or pasted (`parseGithubRepository`), or null for a blank
 * field, which leaves the workspace without one.
 */
export function repositoryFrom(input: string | null | undefined, what: string): string | null {
  if (input == null || input.trim() === '') return null;
  const parsed = parseGithubRepository(input);
  if (!parsed.ok) throw new BoardError(`${what}: ${parsed.error}`, { code: 'workspacesRepositoryValid', values: {} });
  return parsed.repository;
}

/**
 * A new workspace, with its GitHub repository when one is given (`owner/name` or its URL). Its
 * default columns are named in `language`, sent as the insert's Accept-Language, which the
 * database reads; always sent, so a browser's own header never picks the names. A client gets back
 * the workspace of that name it already opened for this person, if there is one.
 */
export async function createWorkspace(
  db: Db,
  name: string,
  repository?: string | null,
  language: 'en' | 'fr' = 'en',
  id?: string,
): Promise<Workspace> {
  const repo = repositoryFrom(repository, 'create workspace');
  const args = { name, ...(repo ? { repository: repo } : {}), ...(id ? { id } : {}) };
  const insert = db.rpc('create_workspace', args).setHeader('Accept-Language', language);
  return must(await insert.maybeSingle(), 'create workspace');
}

/** The longest workspace name the database accepts (`workspaces_name_check`). */
export const WORKSPACE_NAME_MAX = 80;

/**
 * Changes a workspace's name, its GitHub repository (`owner/name` or its URL, null or blank to clear
 * it), or both in one write: by a workspace owner, and for a client with the `manage_workspace`
 * grant. Each change leaves an activity row.
 */
export async function updateWorkspace(
  db: Db,
  workspaceId: string,
  change: { name?: string | undefined; repository?: string | null | undefined },
  what = 'update workspace',
): Promise<Workspace> {
  const fields = {
    ...(change.name === undefined ? {} : { name: change.name }),
    ...(change.repository === undefined ? {} : { repository: repositoryFrom(change.repository, what) }),
  };
  return must(await db.from('workspaces').update(fields).eq('id', workspaceId).select().maybeSingle(), what);
}

export const renameWorkspace = (db: Db, workspaceId: string, name: string): Promise<Workspace> =>
  updateWorkspace(db, workspaceId, { name }, 'rename workspace');

export const setWorkspaceRepository = (db: Db, workspaceId: string, repository: string | null): Promise<Workspace> =>
  updateWorkspace(db, workspaceId, { repository }, 'set the repository');

/** The activity kinds that make a workspace's history: its creation, its names and its repositories. */
export const WORKSPACE_HISTORY = ['workspace.created', 'workspace.renamed', 'workspace.repository_changed'] as const;

/** How many entries a workspace's history shows. */
export const HISTORY_MAX = 50;

/** The workspace's latest history entries, newest first, each with who made it and through which client. */
export async function listWorkspaceHistory(db: Db, workspaceId: string): Promise<Activity[]> {
  return must(
    await db
      .from('activity')
      .select(`*, ${ACTOR}`)
      .eq('workspace_id', workspaceId)
      .in('kind', [...WORKSPACE_HISTORY])
      .order('id', { ascending: false })
      .limit(HISTORY_MAX),
    'read the history',
  );
}

/**
 * Deletes a workspace for good, with its columns, cards, comments, links, activity, memberships
 * and MCP grants: the web's own, by a workspace owner.
 */
export async function deleteWorkspace(db: Db, workspaceId: string): Promise<Workspace> {
  return must(await db.from('workspaces').delete().eq('id', workspaceId).select().maybeSingle(), 'delete workspace');
}

export async function listColumns(db: Db, workspaceId: string): Promise<Column[]> {
  return must(
    await db.from('columns').select('*').eq('workspace_id', workspaceId).order('position').order('id'),
    'list columns',
  );
}

/** The longest column name the database accepts (`columns_name_check`). */
export const COLUMN_NAME_MAX = 40;

/**
 * A new column, after `afterId` or else last. A client needs `manage_board`. With `id`, a retry
 * of the same addition returns the column the first attempt made (each create below does too).
 */
export async function createColumn(
  db: Db,
  workspaceId: string,
  name: string,
  afterId?: string | null,
  id?: string,
): Promise<Column> {
  return must(
    await db
      .rpc('create_column', { ws: workspaceId, name, ...(afterId ? { after: afterId } : {}), ...(id ? { id } : {}) })
      .maybeSingle(),
    'create column',
  );
}

export async function renameColumn(db: Db, columnId: string, name: string): Promise<Column> {
  return must(await db.from('columns').update({ name }).eq('id', columnId).select().maybeSingle(), 'rename column');
}

/**
 * Moves a column between two others, named by id, either null at an end. As for cards, the
 * database takes the midpoint of their current positions and renumbers when no room is left.
 */
export async function moveColumnBetween(
  db: Db,
  columnId: string,
  slot: { above: string | null; below: string | null },
): Promise<Column> {
  return must(
    await db
      .rpc('move_column_between', {
        moved: columnId,
        ...(slot.above ? { above: slot.above } : {}),
        ...(slot.below ? { below: slot.below } : {}),
      })
      .maybeSingle(),
    'move column',
  );
}

/**
 * Marks a column as the workspace's done column, or none with null; the one marked before is
 * cleared. Returns the done column, or null when there is none.
 */
export async function setDoneColumn(db: Db, workspaceId: string, columnId: string | null): Promise<Column | null> {
  const result = await db.rpc('set_done_column', { ws: workspaceId, ...(columnId ? { target: columnId } : {}) });
  if (result.error) throw refusedBy('mark the done column', result.error.message);
  const done = result.data[0] ?? null;
  if (columnId && done?.id !== columnId) throw notFound('mark the done column');
  return done;
}

/**
 * Deletes an empty column: the database refuses one with live cards, and a workspace's last
 * column. Its archived cards lose their column and are restored to one the person picks.
 */
export async function deleteColumn(db: Db, columnId: string): Promise<Column> {
  return must(await db.from('columns').delete().eq('id', columnId).select().maybeSingle(), 'delete column');
}

/** Who is looking, and their today (`YYYY-MM-DD`): what the `me` assignee and the due filters judge by. */
export type ViewContext = { me: string; today: string };

/**
 * A workspace's live cards in manual order or, given a view, filtered and sorted by
 * `src/domain/card-filter.ts` after the one fetch, so the web and MCP share one implementation.
 */
export async function listCards(
  db: Db,
  workspaceId: string,
  filter?: { view: CardView } & ViewContext,
): Promise<BoardCard[]> {
  const [rows, dependencies, statuses] = await Promise.all([
    db
      .from('cards')
      .select(
        '*, links:card_links(id, ref), labels:card_labels(label_id), checklist:checklist_progress(done, total, criteria_met, criteria_total)',
      )
      .eq('workspace_id', workspaceId)
      .is('archived_at', null)
      .order('position')
      // Ties, if any, in the order the column's renumber keeps them.
      .order('id')
      .order('created_at', { referencedTable: 'card_links' })
      .order('id', { referencedTable: 'card_links' })
      .order('created_at', { referencedTable: 'card_labels' })
      .order('label_id', { referencedTable: 'card_labels' }),
    listDependencies(db, workspaceId),
    db
      .from('card_link_status')
      .select('link_id, state, checks')
      .eq('workspace_id', workspaceId)
      .eq('card_archived', false)
      .not('state', 'is', null),
  ]);
  const byLink = new Map(must(statuses, 'list cards').map((r) => [r.link_id, r]));
  const cards = must(rows, 'list cards').map(({ links, ...c }) => ({
    ...c,
    links: links.map(({ id, ref }) => {
      const r = byLink.get(id);
      return { ref, status: r?.state ? { state: r.state, checks: r.checks } : null };
    }),
    ...dependenciesOf(c.id, dependencies),
  }));
  if (!filter) return cards;
  // A list, not a single row: a workspace may have no done column.
  const [done] = must(
    await db.from('columns').select('id').eq('workspace_id', workspaceId).eq('done', true),
    'list cards',
  );
  // Sorted as one list: grouped by column afterwards, each column keeps the sort.
  return sortCards(
    filterCards(cards, filter.view, { me: filter.me, today: filter.today, doneColumn: done?.id ?? null }),
    filter.view.sort,
  );
}

/** The most cards one search returns. */
export const SEARCH_MAX = 50;

/**
 * Cards whose title or description contains `query`, case ignored, with the view's other filters,
 * in one workspace or every one the caller can read: the latest change first, then cut to
 * `SEARCH_MAX`, so the cap comes after every filter. Archived cards are left out.
 */
export async function searchCards(
  db: Db,
  query: string,
  context: ViewContext & { view?: CardView; workspaceId?: string },
): Promise<BoardCard[]> {
  const view = { ...(context.view ?? EMPTY_VIEW), q: query };
  const workspaces = context.workspaceId ? [context.workspaceId] : (await listWorkspaces(db)).map((w) => w.id);
  const found = await Promise.all(workspaces.map((ws) => listCards(db, ws, { ...context, view })));
  return found
    .flat()
    .toSorted((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at) || (a.id < b.id ? -1 : 1))
    .slice(0, SEARCH_MAX);
}

/** A workspace's archived cards, the latest archived first. */
export async function listArchivedCards(db: Db, workspaceId: string): Promise<Card[]> {
  return must(
    await db
      .from('cards')
      .select('*')
      .eq('workspace_id', workspaceId)
      .not('archived_at', 'is', null)
      .order('archived_at', { ascending: false }),
    'list archived cards',
  );
}

export async function readCard(db: Db, cardId: string): Promise<CardDetail> {
  const card: Card & { column: CardDetail['column']; labels: CardLabelRef[] } = must(
    await db
      .from('cards')
      .select('*, column:columns(id, name), labels:card_labels(label_id)')
      .eq('id', cardId)
      .order('created_at', { referencedTable: 'card_labels' })
      .order('label_id', { referencedTable: 'card_labels' })
      .maybeSingle(),
    'read card',
  );
  const comments = must(
    await db.from('comments').select(`*, ${AUTHOR}`).eq('card_id', cardId).order('created_at').order('id'),
    'read comments',
  );
  const items = must(
    await db.from('checklist_items').select('*').eq('card_id', cardId).order('position').order('id'),
    'read checklist',
  );
  const checklist = items.filter((i) => i.kind === 'task');
  const criteria = items.filter((i) => i.kind === 'criterion');
  const rows = must(
    await db.from('card_links').select(`*, ${LINK_AUTHOR}`).eq('card_id', cardId).order('created_at').order('id'),
    'read links',
  );
  const links = await withStatus(db, cardId, rows);
  const activity = must(
    // One statement's rows share its time; the identity id keeps the order they were written in.
    await db.from('activity').select(`*, ${ACTOR}`).eq('card_id', cardId).order('created_at').order('id'),
    'read activity',
  );
  const [claim] = await listClaims(db, card.workspace_id, cardId);
  const dependencies = dependenciesOf(cardId, await listDependencies(db, card.workspace_id, cardId));
  return { ...card, ...dependencies, claim: claim ?? null, checklist, criteria, comments, links, activity };
}

/** A workspace's dependencies, or only those `cardId` takes part in, either way round. */
export async function listDependencies(db: Db, workspaceId: string, cardId?: string): Promise<DependencyRow[]> {
  const query = () => db.from('card_dependency_state').select('*').eq('workspace_id', workspaceId);
  const ordered = (q: ReturnType<typeof query>) => q.order('created_at').order('card_id').order('blocker_id');
  if (!cardId) return must(await ordered(query()), 'list dependencies');
  const [waits, blocks] = await Promise.all([
    ordered(query().eq('card_id', cardId)),
    ordered(query().eq('blocker_id', cardId)),
  ]);
  return [...must(waits, 'list dependencies'), ...must(blocks, 'list dependencies')];
}

const dependencyRef = (
  id: string | null,
  title: string | null,
  archived: string | null,
  open: boolean | null,
): DependencyRef[] => (id && title !== null ? [{ id, title, open: open === true, archived: archived !== null }] : []);

/** A card's links with each one's live status, where the App has read it. */
async function withStatus(
  db: SupabaseClient<Database>,
  cardId: string,
  links: Omit<CardLink, 'status' | 'covered'>[],
): Promise<CardLink[]> {
  if (links.length === 0) return [];
  const rows = must(
    await db
      .from('card_link_status')
      .select('link_id, state, checks, checks_passed, checks_failed, checks_running, fetched_at, covered')
      .eq('card_id', cardId),
    'read link status',
  );
  const byLink = new Map(rows.map((r) => [r.link_id, r]));
  return links.map((l) => {
    const r = byLink.get(l.id);
    const status: LinkStatus | null =
      r?.state && r.fetched_at
        ? {
            state: r.state,
            checks: r.checks,
            checks_passed: r.checks_passed ?? 0,
            checks_failed: r.checks_failed ?? 0,
            checks_running: r.checks_running ?? 0,
            fetched_at: r.fetched_at,
          }
        : null;
    return { ...l, status, covered: r?.covered === true };
  });
}

/** One card's links both ways, from a workspace's rows, in the order they were added. */
export function dependenciesOf(cardId: string, rows: readonly DependencyRow[]): Dependencies {
  return {
    blocked_by: rows.flatMap((d) =>
      d.card_id === cardId ? dependencyRef(d.blocker_id, d.blocker_title, d.blocker_archived_at, d.open) : [],
    ),
    // A waiter is never "open"; `open` here says whether the link still holds it back.
    blocks: rows.flatMap((d) =>
      d.blocker_id === cardId ? dependencyRef(d.card_id, d.card_title, d.card_archived_at, d.open) : [],
    ),
  };
}

/**
 * How an addition treats what is already there. `existingCounts`: the web's retry of an answer it
 * lost, where a link or dependency already there, whoever added it, is what was asked. Agents keep
 * the refusal, which tells them it was there.
 */
type AddOptions = { existingCounts?: boolean };

/**
 * Makes `cardId` wait on `blockerId`: both cards in one workspace, no loop, card management. The
 * guard takes the workspace from the card, whatever `workspaceId` says.
 */
export async function addDependency(
  db: Db,
  workspaceId: string,
  cardId: string,
  blockerId: string,
  { existingCounts = false }: AddOptions = {},
): Promise<void> {
  // No row back: a client may manage cards without reading them.
  const { error } = await db
    .from('card_dependencies')
    .insert({ workspace_id: workspaceId, card_id: cardId, blocker_id: blockerId });
  if (error && !(existingCounts && error.code === '23505')) throw refusedBy('add dependency', error.message);
}

/** Ends `cardId`'s wait on `blockerId`. */
export async function removeDependency(db: Db, cardId: string, blockerId: string): Promise<void> {
  // The delete finds its row through the read policy, so the caller needs `read` too.
  const { error, count } = await db
    .from('card_dependencies')
    .delete({ count: 'exact' })
    .eq('card_id', cardId)
    .eq('blocker_id', blockerId);
  if (error) throw refusedBy('remove dependency', error.message);
  if (!count) throw notFound('remove dependency', 'noDependency');
}

/** A workspace's live claims, or the one on `cardId`, with each holder's profile. */
export async function listClaims(db: Db, workspaceId: string, cardId?: string): Promise<Claim[]> {
  let query = db.from('live_claims').select('*').eq('workspace_id', workspaceId);
  if (cardId) query = query.eq('card_id', cardId);
  const claims = must(await query.order('claimed_at').order('card_id'), 'list claims');
  const ids = [...new Set(claims.flatMap((k) => (k.user_id ? [k.user_id] : [])))];
  const profiles =
    ids.length === 0
      ? []
      : must(await db.from('profiles').select('id, display_name, avatar_url').in('id', ids), 'list claims');
  return claims.flatMap((k) =>
    k.card_id && k.id && k.workspace_id && k.user_id && k.claimed_at && k.expires_at && k.lease
      ? [
          {
            ...k,
            card_id: k.card_id,
            id: k.id,
            workspace_id: k.workspace_id,
            user_id: k.user_id,
            claimed_at: k.claimed_at,
            expires_at: k.expires_at,
            lease: k.lease,
            holder: profiles.find((p) => p.id === k.user_id) ?? null,
          },
        ]
      : [],
  );
}

/** The default claim, in minutes: what the web claims for and what `minutes` falls back to. */
export const CLAIM_MINUTES = 240;
/** The shortest and longest claim a caller may ask for (`card_claims_lease_bounds`). */
export const CLAIM_MINUTES_MIN = 15;
export const CLAIM_MINUTES_MAX = 720;

type ClaimRow = Tables['card_claims']['Row'];

function oneClaim(result: { data: ClaimRow[] | null; error: { message: string } | null }, what: string): ClaimRow {
  const [row] = must(result, what);
  if (!row) throw notFound(what);
  return row;
}

/** Claims a live card; refused, with its holder, when someone holds it, the caller included. */
export async function claimCard(db: Db, cardId: string, minutes?: number): Promise<ClaimRow> {
  return oneClaim(
    await db.rpc('claim_card', { card: cardId, ...(minutes === undefined ? {} : { minutes }) }),
    'claim card',
  );
}

/**
 * Claims a live card from the web: as `claimCard`, except that a live claim already held by the
 * caller on the web, with no OAuth client, is the claim asked for, as when a lost answer is retried.
 * A claim of theirs through an agent stays a refusal.
 */
export async function claimCardOnWeb(db: Db, cardId: string, me: string): Promise<ClaimRow> {
  try {
    return await claimCard(db, cardId);
  } catch (refusal) {
    const { data } = await db.from('live_claims').select('*').eq('card_id', cardId).maybeSingle();
    if (data?.card_id && data.user_id === me && data.client_id === null) return data as ClaimRow;
    throw refusal;
  }
}

/** Extends the caller's own live claim, named by its id, by `minutes` or its own lease. */
export async function renewClaim(db: Db, cardId: string, claimId: string, minutes?: number): Promise<ClaimRow> {
  return oneClaim(
    await db.rpc('renew_claim', { card: cardId, claim: claimId, ...(minutes === undefined ? {} : { minutes }) }),
    'renew claim',
  );
}

/** Releases the caller's own claim, named by its id; on the web, with no id, anyone's. */
export async function releaseClaim(db: Db, cardId: string, claimId?: string): Promise<ClaimRow> {
  return oneClaim(
    await db.rpc('release_claim', { card: cardId, ...(claimId ? { claim: claimId } : {}) }),
    'release claim',
  );
}

/** The web's own: replaces anyone's live claim with the caller's, or claims a free card. */
export async function takeOverClaim(db: Db, cardId: string): Promise<ClaimRow> {
  return oneClaim(await db.rpc('take_over_claim', { card: cardId }), 'take over claim');
}

/** Which rule chose `next_card`'s column: the one named, the marked ready one, or one named Ready. */
export type ColumnRule = 'named' | 'marked' | 'by_name';

/**
 * Claims the top card the caller may pick up (`public.next_card`), or null when none is left.
 * Parallel callers each get a different card.
 */
export async function nextCard(
  db: Db,
  workspaceId: string,
  options: { columnId?: string; milestoneId?: string; labelId?: string; mine?: boolean; minutes?: number } = {},
): Promise<{ cardId: string; claimId: string; expiresAt: string; columnId: string; columnRule: ColumnRule } | null> {
  const [row] = must(
    await db.rpc('next_card', {
      ws: workspaceId,
      ...(options.columnId ? { col: options.columnId } : {}),
      ...(options.milestoneId ? { milestone: options.milestoneId } : {}),
      ...(options.labelId ? { label: options.labelId } : {}),
      ...(options.mine ? { mine: true } : {}),
      ...(options.minutes === undefined ? {} : { minutes: options.minutes }),
    }),
    'next card',
  );
  if (!row) return null;
  return {
    cardId: row.card_id,
    claimId: row.claim_id,
    expiresAt: row.expires_at,
    columnId: row.column_id,
    columnRule: row.column_rule as ColumnRule,
  };
}

/** Marks the workspace's ready column, or none for null; board management. */
export async function setReadyColumn(db: Db, workspaceId: string, columnId: string | null): Promise<Column | null> {
  const result = await db.rpc('set_ready_column', { ws: workspaceId, ...(columnId ? { target: columnId } : {}) });
  if (result.error) throw refusedBy('mark the ready column', result.error.message);
  const ready = result.data[0] ?? null;
  if (columnId && ready?.id !== columnId) throw notFound('mark the ready column');
  return ready;
}

/** Priorities from none to urgent, the order the database sorts them in. */
export const PRIORITIES: readonly Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

/** The longest block reason the database accepts (`cards_blocked_reason_length`). */
export const BLOCKED_REASON_MAX = 500;

/** A card's fields beyond its title and description, as callers give them. */
export type CardFields = {
  priority?: Priority;
  /** A calendar date, `YYYY-MM-DD`, or null for none. */
  dueOn?: string | null;
  /** A member of the card's workspace, or null for nobody. */
  assigneeId?: string | null;
  /** Blocking stamps the time from the database's clock; unblocking clears the reason. */
  blocked?: boolean;
  blockedReason?: string | null;
  /** An open milestone of the card's workspace, or null for none. */
  milestoneId?: string | null;
};

/**
 * Pins a card with its fields in one transaction (`public.create_card`), in the first column
 * unless one is named. A reason blocks the card.
 */
export async function createCard(
  db: Db,
  card: {
    workspaceId: string;
    title: string;
    description?: string;
    columnId?: string;
    labelIds?: string[];
    /** The checklist's items, in order. */
    checklist?: string[];
    /** The acceptance criteria, in order. */
    criteria?: string[];
    /** The new card's id: a retry with it returns the card the first attempt made. */
    id?: string;
  } & CardFields,
): Promise<Card> {
  refuseContradiction('create card', card);
  const checklist = (card.checklist ?? []).map((item) => item.trim());
  if (checklist.length > CHECKLIST_MAX) throw refused('create card', 'checklistFull', { max: String(CHECKLIST_MAX) });
  const criteria = (card.criteria ?? []).map((item) => item.trim());
  if (criteria.length > CRITERIA_MAX) throw refused('create card', 'criteriaFull', { max: String(CRITERIA_MAX) });
  if (card.labelIds && new Set(card.labelIds).size > LABELS_PER_CARD)
    throw refused('create card', 'labelsFull', { max: String(LABELS_PER_CARD) });
  return must(
    await db
      .rpc('create_card', {
        ws: card.workspaceId,
        title: card.title,
        ...(card.description !== undefined ? { description: card.description } : {}),
        ...(card.columnId ? { col: card.columnId } : {}),
        ...(card.priority ? { priority: card.priority } : {}),
        ...(card.dueOn ? { due_on: card.dueOn } : {}),
        ...(card.assigneeId ? { assignee: card.assigneeId } : {}),
        ...(card.blocked ? { blocked: true } : {}),
        ...(card.blockedReason ? { blocked_reason: card.blockedReason } : {}),
        ...(card.labelIds?.length ? { labels: card.labelIds } : {}),
        ...(checklist.length ? { checklist } : {}),
        ...(criteria.length ? { criteria } : {}),
        ...(card.milestoneId ? { milestone: card.milestoneId } : {}),
        ...(card.id ? { id: card.id } : {}),
      })
      .maybeSingle(),
    'create card',
  );
}

/** An unblocked card has no block reason: asked for both at once, neither wins. */
function refuseContradiction(what: string, fields: CardFields): void {
  if (fields.blocked === false && fields.blockedReason) throw refused(what, 'blockReasonNeedsBlock');
}

/** A workspace's members, the longest-standing first: for the assignee field and filter. */
export async function listMembers(db: Db, workspaceId: string): Promise<Profile[]> {
  const rows = must(
    await db
      .from('memberships')
      .select('member:profiles!memberships_user_id_fkey(id, display_name, avatar_url)')
      .eq('workspace_id', workspaceId)
      .order('created_at')
      .order('user_id'),
    'list members',
  );
  return rows.flatMap((r) => (r.member ? [r.member] : []));
}

async function comment(
  db: Db,
  cardId: string,
  body: string,
  kind: 'note' | 'handoff',
  data: Json,
  id?: string,
): Promise<Comment> {
  return must(
    await db
      .rpc('add_comment', { card: cardId, body, kind, data, ...(id ? { id } : {}) })
      .select(`*, ${AUTHOR}`)
      .maybeSingle(),
    kind === 'handoff' ? 'handoff' : 'comment',
  );
}

/** A comment; with `id`, a retry returns the comment the first attempt posted, as it was posted. */
export function addComment(db: Db, cardId: string, body: string, id?: string): Promise<Comment> {
  return comment(db, cardId, body, 'note', {}, id);
}

/** The longest comment body the database accepts (`comments.body`). */
export const COMMENT_MAX = 20000;

const linkRpc = (db: Db, cardId: string, link: GithubLink) =>
  db
    .rpc('add_card_link', { card: cardId, kind: link.kind, owner: link.owner, repo: link.repo, ref: link.ref })
    .select(`*, ${LINK_AUTHOR}`)
    .maybeSingle();

/**
 * A handoff comment, then a card link for each of its links that reads as a pull request; the
 * others stay text in the comment only. A link already on the card is left as it is.
 */
export async function addHandoff(db: Db, cardId: string, summary: string, handoff: Handoff): Promise<Comment> {
  const body = handoffBody(summary, handoff);
  // Counted in code points, as Postgres's length() does.
  const length = [...body].length;
  if (length > COMMENT_MAX)
    throw refused('handoff', 'handoffTooLong', { length: String(length), max: String(COMMENT_MAX) });
  const added = await comment(db, cardId, body, 'handoff', handoff);
  for (const text of handoff.links) {
    const parsed = parseGithubLink(text);
    if (!parsed.ok) continue;
    const { error } = await linkRpc(db, cardId, parsed.link);
    // 23505: the link is already on the card.
    if (error && error.code !== '23505')
      throw refusedBy(`handoff saved, but not its link ${linkLabel(parsed.link)}`, error.message);
  }
  return added;
}

/**
 * Pins a pull request to a card; the workspace, author and client come from the card and the token.
 * A new link has no status until the GitHub App reads it; whether one will come is known at once.
 */
export async function addLink(
  db: Db,
  cardId: string,
  link: GithubLink,
  { existingCounts = false }: AddOptions = {},
): Promise<CardLink> {
  const result = await linkRpc(db, cardId, link);
  const row =
    existingCounts && result.error?.code === '23505' ? await existingLink(db, cardId, link) : must(result, 'add link');
  const [added] = await withStatus(db, cardId, [row]);
  if (!added) throw refused('add link', 'nothingCameBack');
  return added;
}

/** The card's link to `link`, matched as the database's unique index matches it. */
async function existingLink(db: Db, cardId: string, link: GithubLink) {
  const rows = must(
    await db
      .from('card_links')
      .select(`*, ${LINK_AUTHOR}`)
      .eq('card_id', cardId)
      .eq('kind', link.kind)
      .ilike('owner', link.owner.replace(/[\\%_]/g, '\\$&'))
      .ilike('repo', link.repo.replace(/[\\%_]/g, '\\$&'))
      .eq('ref', link.ref),
    'add link',
  );
  const [row] = rows;
  if (!row) throw notFound('add link');
  return row;
}

/** Removes a link; an MCP client may remove only the links it added. */
export async function removeLink(db: Db, linkId: string): Promise<CardLink> {
  const removed = must<Omit<CardLink, 'status' | 'covered'>>(
    await db.from('card_links').delete().eq('id', linkId).select(`*, ${LINK_AUTHOR}`).maybeSingle(),
    'remove link',
  );
  return { ...removed, status: null, covered: false };
}

/** An installation of the GitHub App linked to a workspace, with how many repositories it covers. */
export type GithubInstallationLink = {
  installationId: number;
  account: string;
  accountType: string;
  suspended: boolean;
  repositories: number;
  linkedBy: string;
  linkedAt: string;
};

/** A verified installation a workspace owner may link, with the repositories GitHub showed them. */
export type GithubLinkChoice = {
  installationId: number;
  account: string;
  accountType: string;
  /** What GitHub showed the person in it, and whether the workspace covers each now. */
  repos: { id: number; owner: string; name: string; covered: boolean }[];
  linked: boolean;
  /** Repositories the workspace covers there that GitHub did not show the person; a save drops them. */
  others: number;
};

/** The installations linked to a workspace, for its settings. */
export async function listGithubInstallations(db: Db, workspaceId: string): Promise<GithubInstallationLink[]> {
  const links = must(
    await db
      .from('workspace_github_installations')
      .select(
        'installation_id, linked_by, created_at, installation:github_installations(account_login, account_type, suspended_at)',
      )
      .eq('workspace_id', workspaceId)
      .order('created_at'),
    'list GitHub installations',
  );
  const repos = must(
    await db.from('workspace_github_repos').select('installation_id').eq('workspace_id', workspaceId),
    'list GitHub repositories',
  );
  return links.map((l) => ({
    installationId: l.installation_id,
    account: l.installation?.account_login ?? '',
    accountType: l.installation?.account_type ?? '',
    suspended: Boolean(l.installation?.suspended_at),
    repositories: repos.filter((r) => r.installation_id === l.installation_id).length,
    linkedBy: l.linked_by,
    linkedAt: l.created_at,
  }));
}

/** What GitHub showed the caller during a linking they started, ready to link. */
export async function githubLinkChoices(db: Db, nonce: string): Promise<GithubLinkChoice[]> {
  const rows = must(await db.rpc('github_link_choices', { nonce }), 'read the GitHub installations');
  return rows.map((r) => ({
    installationId: r.installation_id,
    account: r.account,
    accountType: r.account_type,
    repos: r.repos as GithubLinkChoice['repos'],
    linked: r.linked,
    others: r.others,
  }));
}

/** Drops a linking the caller started, with what GitHub showed them. */
export async function cancelGithubLink(db: Db, nonce: string): Promise<void> {
  const { error } = await db.rpc('cancel_github_link', { nonce });
  if (error) throw refusedBy('cancel the GitHub linking', error.message);
}

/**
 * Links the chosen repositories of one verified installation to the linking's workspace: it covers
 * there exactly those of them GitHub showed, as the caller's proof; none chosen unlinks the
 * installation. Returns how many repositories it covers there now.
 */
export async function linkGithubRepositories(
  db: Db,
  nonce: string,
  installationId: number,
  repoIds: number[],
): Promise<number> {
  const { data, error } = await db.rpc('link_github_repositories', {
    nonce,
    installation: installationId,
    repos: repoIds,
  });
  if (error) throw refusedBy('link the GitHub repositories', error.message);
  return data;
}

/** Unlinks an installation from a workspace the caller owns; the installation stays on GitHub. */
export async function unlinkGithubInstallation(db: Db, workspaceId: string, installationId: number): Promise<void> {
  const { error } = await db.rpc('unlink_github_installation', { ws: workspaceId, installation: installationId });
  if (error) throw refusedBy('unlink the GitHub installation', error.message);
}

/**
 * The position for a card between `before` and `after` (the neighbours' positions, absent at
 * either end), as `move_card_between` computes it: last gets now, as a new card does, first one
 * less than the first card, and between two cards the midpoint. The board sorts by it until the
 * database's own position arrives.
 */
export function positionBetween(before: number | undefined, after: number | undefined, now: number): number {
  if (after === undefined) return before === undefined ? now : Math.max(now, before + 1);
  if (before === undefined) return after - 1;
  return (before + after) / 2;
}

export type Slot<C> = { above: C | undefined; below: C | undefined };

/**
 * The neighbours of `cardId` dropped at `index` among the column's other cards (`inColumn` is the
 * column in order, with the card when it is already there), or null when that is where it is.
 */
export function dropSlot<C extends { id: string }>(inColumn: C[], cardId: string, index: number): Slot<C> | null {
  if (inColumn.findIndex((c) => c.id === cardId) === index) return null;
  const others = inColumn.filter((c) => c.id !== cardId);
  return { above: others[index - 1], below: others[index] };
}

/** Moves a card to the end of a column: positions are epoch seconds, so now sorts last. */
export async function moveCard(db: Db, cardId: string, columnId: string): Promise<Card> {
  return must(
    await db
      .from('cards')
      .update({ column_id: columnId, position: Date.now() / 1000 })
      .eq('id', cardId)
      .select()
      .maybeSingle(),
    'move card',
  );
}

/**
 * Moves a card into a column between two of its cards, named by id, either null at an end. The
 * database takes the position from their current ones, so a board with stale positions still puts
 * the card where it was dropped, and renumbers the column when no room is left between them.
 * `force` lets an MCP client move a card with unmet criteria into the done column.
 */
export async function moveCardBetween(
  db: Db,
  cardId: string,
  columnId: string,
  slot: { above: string | null; below: string | null },
  options: { force?: boolean } = {},
): Promise<Card> {
  return must(
    await db
      .rpc('move_card_between', {
        moved: cardId,
        target: columnId,
        ...(slot.above ? { above: slot.above } : {}),
        ...(slot.below ? { below: slot.below } : {}),
        ...(options.force ? { force: true } : {}),
      })
      .maybeSingle(),
    'move card',
  );
}

/** The longest card description the database accepts (`cards_description_length`). */
export const DESCRIPTION_MAX = 20000;

/**
 * Changes a card's title, description or fields; only what is given changes. An MCP client needs
 * `manage_cards`. Each change leaves its own activity row.
 */
/**
 * Changes a card's title, description, fields and labels in one transaction (`public.update_card`):
 * all of it lands or none of it does. Only what `patch` and `labels` name changes; null clears.
 */
export async function updateCard(
  db: Db,
  cardId: string,
  patch: { title?: string; description?: string } & CardFields,
  labels: { add?: string[]; remove?: string[] } = {},
  /** The acceptance criteria as they should be, matched by text (`private.set_criteria`). */
  criteria?: string[],
): Promise<Card & { labels: CardLabelRef[] }> {
  refuseContradiction('update card', patch);
  if (patch.description !== undefined && [...patch.description].length > DESCRIPTION_MAX)
    throw refused('update card', 'descriptionTooLong', { max: String(DESCRIPTION_MAX) });
  const fields = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.dueOn !== undefined ? { due_on: patch.dueOn } : {}),
    ...(patch.assigneeId !== undefined ? { assignee_id: patch.assigneeId } : {}),
    // The guard keeps the first block's time, or stamps its own clock.
    ...(patch.blocked !== undefined ? { blocked: patch.blocked } : {}),
    ...(patch.blockedReason !== undefined ? { blocked_reason: patch.blockedReason } : {}),
    ...(patch.milestoneId !== undefined ? { milestone_id: patch.milestoneId } : {}),
  };
  const add = labels.add ?? [];
  const remove = labels.remove ?? [];
  if (Object.keys(fields).length === 0 && add.length === 0 && remove.length === 0 && criteria === undefined)
    throw refused('update card', 'nothingToChange');
  if (criteria && criteria.length > CRITERIA_MAX)
    throw refused('update card', 'criteriaFull', { max: String(CRITERIA_MAX) });
  const card: Card = must(
    await db
      .rpc('update_card', {
        card: cardId,
        fields,
        add_labels: add,
        remove_labels: remove,
        ...(criteria !== undefined ? { criteria: criteria.map((c) => c.trim()) } : {}),
      })
      .maybeSingle(),
    'update card',
  );
  // Read after the call: an embedded select would see the statement's snapshot, from before it.
  const carried = must(
    await db.from('card_labels').select('label_id').eq('card_id', cardId).order('created_at').order('label_id'),
    'update card',
  );
  return { ...card, labels: carried };
}

/** Hides a card from the board; the database stamps the time. An MCP client needs `manage_cards`. */
export async function archiveCard(db: Db, cardId: string): Promise<Card> {
  return must(
    await db.from('cards').update({ archived_at: new Date().toISOString() }).eq('id', cardId).select().maybeSingle(),
    'archive card',
  );
}

/**
 * Puts an archived card back on the board: in the column it left, or in `columnId`, which a card
 * whose column was deleted needs. The web's own.
 */
export async function restoreCard(db: Db, cardId: string, columnId?: string): Promise<Card> {
  return must(
    await db
      .from('cards')
      .update({ archived_at: null, ...(columnId ? { column_id: columnId } : {}) })
      .eq('id', cardId)
      .select()
      .maybeSingle(),
    'restore card',
  );
}

/** Deletes a card for good, with its comments and links: the web's own, by its author or an owner. */
export async function deleteCard(db: Db, cardId: string): Promise<Card> {
  return must(await db.from('cards').delete().eq('id', cardId).select().maybeSingle(), 'delete card');
}

/** The longest label name the database accepts (`labels_name_length`). */
export const LABEL_NAME_MAX = 30;
/** The most labels one card carries (`private.guard_card_label_insert`). */
export const LABELS_PER_CARD = 10;

/** A workspace's labels, by name. */
export async function listLabels(db: Db, workspaceId: string): Promise<Label[]> {
  return must(
    await db.from('labels').select('*').eq('workspace_id', workspaceId).order('name').order('id'),
    'list labels',
  );
}

/** A new label in the workspace's palette; board management. */
export async function createLabel(
  db: Db,
  workspaceId: string,
  label: { name: string; color: LabelColor; id?: string },
): Promise<Label> {
  return must(
    await db
      .rpc('create_label', {
        ws: workspaceId,
        name: label.name.trim(),
        color: label.color,
        ...(label.id ? { id: label.id } : {}),
      })
      .maybeSingle(),
    'create label',
  );
}

/** Renames or recolours a label; board management. */
export async function updateLabel(
  db: Db,
  labelId: string,
  change: { name?: string; color?: LabelColor },
): Promise<Label> {
  const row = {
    ...(change.name !== undefined ? { name: change.name.trim() } : {}),
    ...(change.color !== undefined ? { color: change.color } : {}),
  };
  if (Object.keys(row).length === 0) throw refused('update label', 'nothingToChange');
  return must(await db.from('labels').update(row).eq('id', labelId).select().maybeSingle(), 'update label');
}

/** Deletes a label and takes it off every card; board management. */
export async function deleteLabel(db: Db, labelId: string): Promise<Label> {
  return must(await db.from('labels').delete().eq('id', labelId).select().maybeSingle(), 'delete label');
}

/**
 * Puts labels on a card and takes others off, in one transaction; card management. A label
 * already there, or not there to take off, is left as it is. Returns the labels the card carries.
 */
export async function setCardLabels(
  db: Db,
  cardId: string,
  change: { add?: string[]; remove?: string[] },
): Promise<CardLabelRef[]> {
  const result = await db.rpc('set_card_labels', { card: cardId, add: change.add ?? [], remove: change.remove ?? [] });
  if (result.error) throw refusedBy('set labels', result.error.message);
  return result.data.map((k) => ({ label_id: k.label_id }));
}

/** How many cards carry the label, archived ones included. */
export async function countLabelUses(db: Db, labelId: string): Promise<number> {
  const { count, error } = await db
    .from('card_labels')
    .select('card_id', { count: 'exact', head: true })
    .eq('label_id', labelId);
  if (error) throw refusedBy('count label uses', error.message);
  return count ?? 0;
}

/** The longest milestone name the database accepts (`milestones_name_length`). */
export const MILESTONE_NAME_MAX = 40;

/**
 * A workspace's milestones with their progress: the open ones in their order, then the closed
 * ones, the latest closed first.
 */
export async function listMilestones(db: Db, workspaceId: string): Promise<MilestoneWithProgress[]> {
  const [milestones, progress] = await Promise.all([
    db.from('milestones').select('*').eq('workspace_id', workspaceId).order('position').order('id'),
    db.from('milestone_progress').select('milestone_id, done, total').eq('workspace_id', workspaceId),
  ]);
  const rows = must(milestones, 'list milestones');
  const counts = must(progress, 'list milestones');
  const withProgress = rows.map((m) => {
    const p = counts.find((c) => c.milestone_id === m.id);
    return { ...m, done: p?.done ?? 0, total: p?.total ?? 0 };
  });
  const open = withProgress.filter((m) => m.closed_at === null);
  const closed = withProgress
    .filter((m) => m.closed_at !== null)
    .toSorted((a, b) => Date.parse(b.closed_at ?? '') - Date.parse(a.closed_at ?? ''));
  return [...open, ...closed];
}

/** A new milestone, after `after` or else last; board management. */
export async function createMilestone(
  db: Db,
  workspaceId: string,
  milestone: { name: string; dueOn?: string | null; after?: string | null; id?: string },
): Promise<Milestone> {
  return must(
    await db
      .rpc('create_milestone', {
        ws: workspaceId,
        name: milestone.name.trim(),
        ...(milestone.dueOn ? { due_on: milestone.dueOn } : {}),
        ...(milestone.after ? { after: milestone.after } : {}),
        ...(milestone.id ? { id: milestone.id } : {}),
      })
      .maybeSingle(),
    'create milestone',
  );
}

/** Renames, re-dates, closes or reopens a milestone; board management. Null clears the date. */
export async function updateMilestone(
  db: Db,
  milestoneId: string,
  change: { name?: string; dueOn?: string | null; closed?: boolean },
): Promise<Milestone> {
  const row = {
    ...(change.name !== undefined ? { name: change.name.trim() } : {}),
    ...(change.dueOn !== undefined ? { due_on: change.dueOn } : {}),
    // Any time closes it: the guard stamps its own clock, or keeps the first close's.
    ...(change.closed !== undefined ? { closed_at: change.closed ? new Date().toISOString() : null } : {}),
  };
  if (Object.keys(row).length === 0) throw refused('update milestone', 'nothingToChange');
  return must(await db.from('milestones').update(row).eq('id', milestoneId).select().maybeSingle(), 'update milestone');
}

/** Moves a milestone between two others, either null at an end; board management. */
export async function moveMilestoneBetween(
  db: Db,
  milestoneId: string,
  slot: { above: string | null; below: string | null },
): Promise<Milestone> {
  return must(
    await db
      .rpc('move_milestone_between', {
        moved: milestoneId,
        ...(slot.above ? { above: slot.above } : {}),
        ...(slot.below ? { below: slot.below } : {}),
      })
      .maybeSingle(),
    'move milestone',
  );
}

/** Deletes a milestone; its cards lose it. The web's own, by any member. */
export async function deleteMilestone(db: Db, milestoneId: string): Promise<Milestone> {
  return must(await db.from('milestones').delete().eq('id', milestoneId).select().maybeSingle(), 'delete milestone');
}

/** The cards, archived ones included, carrying any of the labels, with the labels each carries. */
export async function cardsCarryingLabels(
  db: Db,
  labelIds: string[],
): Promise<{ id: string; title: string; labelIds: string[] }[]> {
  if (labelIds.length === 0) return [];
  const rows = must(
    await db.from('card_labels').select('label_id, card:cards(id, title)').in('label_id', labelIds),
    'list labelled cards',
  );
  const byCard = new Map<string, { id: string; title: string; labelIds: string[] }>();
  for (const row of rows) {
    if (!row.card) continue;
    const card = byCard.get(row.card.id) ?? { id: row.card.id, title: row.card.title, labelIds: [] };
    card.labelIds.push(row.label_id);
    byCard.set(card.id, card);
  }
  return [...byCard.values()].toSorted((a, b) => a.title.localeCompare(b.title));
}

/**
 * Turns labels named like milestones into milestones, in one transaction: one per label, each card
 * in its lowest-numbered one, the labels deleted when asked. The web's own; a workspace with no
 * milestone only.
 */
export async function convertLabelsToMilestones(
  db: Db,
  workspaceId: string,
  options: { labelIds: string[]; deleteLabels: boolean },
): Promise<Milestone[]> {
  return must(
    await db.rpc('convert_labels_to_milestones', {
      ws: workspaceId,
      labels: options.labelIds,
      delete_labels: options.deleteLabels,
    }),
    'convert labels',
  );
}

/** How many cards the workspace holds, archived ones included. */
export async function countCards(db: Db, workspaceId: string): Promise<number> {
  const { count, error } = await db
    .from('cards')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId);
  if (error) throw refusedBy('count cards', error.message);
  return count ?? 0;
}

/** How many cards, archived ones included, carry the milestone: the ones a delete takes it off. */
export async function countMilestoneUses(db: Db, milestoneId: string): Promise<number> {
  const { count, error } = await db
    .from('cards')
    .select('id', { count: 'exact', head: true })
    .eq('milestone_id', milestoneId);
  if (error) throw refusedBy('count milestone uses', error.message);
  return count ?? 0;
}

/** The most checklist items one card holds (`private.guard_checklist_insert`). */
export const CHECKLIST_MAX = 100;
/** The longest checklist item the database accepts (`checklist_items_body_length`). */
export const CHECKLIST_ITEM_MAX = 500;

/** The most acceptance criteria one card holds (`private.guard_checklist_insert`). */
export const CRITERIA_MAX = 20;
/** The longest evidence note the database accepts (`checklist_items_evidence_note_length`). */
export const EVIDENCE_NOTE_MAX = 500;
/** The longest evidence link the database accepts (`checklist_items_evidence_url`). */
export const EVIDENCE_URL_MAX = 2048;

/** A new item on a card's checklist or criteria, after `after` or last; card management. */
export async function addChecklistItem(
  db: Db,
  cardId: string,
  body: string,
  after?: string | null,
  kind?: ChecklistKind,
  id?: string,
): Promise<ChecklistItem> {
  return must(
    await db
      .rpc('add_checklist_item', {
        card: cardId,
        body: body.trim(),
        ...(after ? { after } : {}),
        ...(kind ? { kind } : {}),
        ...(id ? { id } : {}),
      })
      .maybeSingle(),
    kind === 'criterion' ? 'add criterion' : 'add checklist item',
  );
}

/**
 * Changes an item's text, ticks it, or sets a met criterion's evidence (both fields at once: a
 * field left out is cleared, null clears both); card management. Unticking clears the evidence.
 */
export async function updateChecklistItem(
  db: Db,
  itemId: string,
  change: { body?: string; done?: boolean; evidence?: Partial<Evidence> | null },
): Promise<ChecklistItem> {
  if (change.done === false && change.evidence) throw refused('update checklist item', 'checklistItemsEvidenceWhenMet');
  const note = change.evidence?.note?.trim() || null;
  const url = change.evidence?.url?.trim() || null;
  const row = {
    ...(change.body !== undefined ? { body: change.body.trim() } : {}),
    // Any time ticks it: the guard stamps its own clock, or keeps the first tick's.
    ...(change.done !== undefined ? { done_at: change.done ? new Date().toISOString() : null } : {}),
    ...(change.evidence !== undefined ? { evidence_note: note, evidence_url: url } : {}),
  };
  if (Object.keys(row).length === 0) throw refused('update checklist item', 'nothingToChange');
  return must(
    await db.from('checklist_items').update(row).eq('id', itemId).select().maybeSingle(),
    'update checklist item',
  );
}

/** Moves an item between `above` and `below` on its card, either null at an end; card management. */
export async function moveChecklistItemBetween(
  db: Db,
  itemId: string,
  neighbours: { above: string | null; below: string | null },
): Promise<ChecklistItem> {
  return must(
    await db
      .rpc('move_checklist_item_between', {
        moved: itemId,
        ...(neighbours.above ? { above: neighbours.above } : {}),
        ...(neighbours.below ? { below: neighbours.below } : {}),
      })
      .maybeSingle(),
    'move checklist item',
  );
}

/** Removes an item from its card's checklist; card management. */
export async function removeChecklistItem(db: Db, itemId: string): Promise<ChecklistItem> {
  return must(
    await db.from('checklist_items').delete().eq('id', itemId).select().maybeSingle(),
    'remove checklist item',
  );
}

/**
 * Records that the calling MCP client acted for its person now. The database keeps the time and
 * writes at most once per five minutes per client, and only while the client holds a grant.
 */
export async function touchClient(db: Db): Promise<void> {
  const { error } = await db.rpc('touch_client');
  if (error) throw refusedBy('record client use', error.message);
}
