// The board's reads and writes, shared by the web app and the MCP server. Each call runs
// with the caller's own token, so Postgres RLS decides what it may see and do.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from './database.types.ts';
import { linkLabel, parseGithubLink, type GithubLink } from '../domain/github-link.ts';
import { handoffBody, type Handoff } from '../domain/handoff.ts';

export type Db = SupabaseClient<Database>;
type Tables = Database['public']['Tables'];
export type Workspace = Tables['workspaces']['Row'];
export type Column = Tables['columns']['Row'];
export type Card = Tables['cards']['Row'];
export type Profile = Pick<Tables['profiles']['Row'], 'id' | 'display_name' | 'avatar_url'>;
export type Comment = Tables['comments']['Row'] & { author: Profile | null };
export type Activity = Tables['activity']['Row'] & { actor: Profile | null };
export type CardLink = Tables['card_links']['Row'] & { author: Profile | null };
/** A card as the board draws it: with its links' refs, for the tile's badge. */
export type BoardCard = Card & { links: Pick<CardLink, 'ref'>[] };
export type CardDetail = Card & {
  column: Pick<Column, 'id' | 'name'> | null;
  comments: Comment[];
  links: CardLink[];
  activity: Activity[];
};

/** Thrown for anything the database refused or could not find; the message is safe to show. */
export class BoardError extends Error {}

/** No row came back: it does not exist, or RLS hides it from this caller. */
export class NotFoundError extends BoardError {}

/** The database's checks, said in words a person reads instead of a constraint name. */
const REFUSED: Record<string, string> = {
  comments_body_not_blank: 'a comment needs some text',
  cards_title_not_blank: 'a card needs a title',
  workspaces_name_not_blank: 'a workspace needs a name',
  workspaces_name_check: 'a workspace name is 1 to 80 characters',
  columns_name_not_blank: 'a column needs a name',
  card_links_owner_valid: 'not a GitHub account name',
  card_links_repo_valid: 'not a GitHub repository name',
  card_links_kind_supported: 'only pull request links for now',
  card_links_ref_valid: 'not a pull request number',
  card_links_unique: 'this link is already on the card',
};

function words(message: string): string {
  if (message.includes('violates row-level security policy')) return 'not granted';
  const known = Object.keys(REFUSED).find((name) => message.includes(`"${name}"`));
  return known ? (REFUSED[known] ?? message) : message;
}

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) throw new BoardError(`${what}: ${words(result.error.message)}`);
  if (result.data === null) throw new NotFoundError(`${what}: not found, or not granted`);
  return result.data;
}

const AUTHOR = 'author:profiles!comments_author_id_fkey(id, display_name, avatar_url)';
const ACTOR = 'actor:profiles!activity_actor_id_fkey(id, display_name, avatar_url)';
const LINK_AUTHOR = 'author:profiles!card_links_created_by_fkey(id, display_name, avatar_url)';

export async function listWorkspaces(db: Db): Promise<Workspace[]> {
  return must(await db.from('workspaces').select('*').order('created_at'), 'list workspaces');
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
  if (row.error) throw new BoardError(`read membership: ${words(row.error.message)}`);
  return row.data?.role ?? null;
}

export async function createWorkspace(db: Db, name: string): Promise<Workspace> {
  return must(await db.from('workspaces').insert({ name }).select().single(), 'create workspace');
}

/** The longest workspace name the database accepts (`workspaces_name_check`). */
export const WORKSPACE_NAME_MAX = 80;

/** A workspace's new name: the web's own, by a workspace owner. The rename leaves an activity row. */
export async function renameWorkspace(db: Db, workspaceId: string, name: string): Promise<Workspace> {
  return must(
    await db.from('workspaces').update({ name }).eq('id', workspaceId).select().maybeSingle(),
    'rename workspace',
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
  return must(await db.from('columns').select('*').eq('workspace_id', workspaceId).order('position'), 'list columns');
}

export async function listCards(db: Db, workspaceId: string): Promise<BoardCard[]> {
  return must(
    await db
      .from('cards')
      .select('*, links:card_links(ref)')
      .eq('workspace_id', workspaceId)
      .is('archived_at', null)
      .order('position')
      .order('created_at', { referencedTable: 'card_links' }),
    'list cards',
  );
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

/** Title and description, case-insensitive; `%` and `_` in the query are literal. Archived cards are left out. */
export async function searchCards(db: Db, query: string, workspaceId?: string): Promise<Card[]> {
  const term = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  let q = db
    .from('cards')
    .select('*')
    .or(`title.ilike.${JSON.stringify(term)},description.ilike.${JSON.stringify(term)}`)
    .is('archived_at', null);
  if (workspaceId) q = q.eq('workspace_id', workspaceId);
  return must(await q.order('updated_at', { ascending: false }).limit(50), 'search cards');
}

export async function readCard(db: Db, cardId: string): Promise<CardDetail> {
  const card: Card & { column: CardDetail['column'] } = must(
    await db.from('cards').select('*, column:columns(id, name)').eq('id', cardId).maybeSingle(),
    'read card',
  );
  const comments = must(
    await db.from('comments').select(`*, ${AUTHOR}`).eq('card_id', cardId).order('created_at'),
    'read comments',
  );
  const links = must(
    await db.from('card_links').select(`*, ${LINK_AUTHOR}`).eq('card_id', cardId).order('created_at'),
    'read links',
  );
  const activity = must(
    await db.from('activity').select(`*, ${ACTOR}`).eq('card_id', cardId).order('created_at'),
    'read activity',
  );
  return { ...card, comments, links, activity };
}

export async function createCard(
  db: Db,
  card: { workspaceId: string; title: string; description?: string; columnId?: string },
): Promise<Card> {
  const columnId = card.columnId ?? (await listColumns(db, card.workspaceId))[0]?.id;
  if (!columnId) throw new BoardError('create card: this workspace has no column, or is not granted');
  return must(
    await db
      .from('cards')
      .insert({
        workspace_id: card.workspaceId,
        column_id: columnId,
        title: card.title,
        description: card.description ?? '',
      })
      .select()
      .single(),
    'create card',
  );
}

async function comment(db: Db, cardId: string, body: string, kind: 'note' | 'handoff', data: Json): Promise<Comment> {
  return must(
    await db.rpc('add_comment', { card: cardId, body, kind, data }).select(`*, ${AUTHOR}`).maybeSingle(),
    kind === 'handoff' ? 'handoff' : 'comment',
  );
}

export function addComment(db: Db, cardId: string, body: string): Promise<Comment> {
  return comment(db, cardId, body, 'note', {});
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
    throw new BoardError(`handoff: ${length} characters once written out, over the ${COMMENT_MAX} limit`);
  const added = await comment(db, cardId, body, 'handoff', handoff);
  for (const text of handoff.links) {
    const parsed = parseGithubLink(text);
    if (!parsed.ok) continue;
    const { error } = await linkRpc(db, cardId, parsed.link);
    // 23505: the link is already on the card.
    if (error && error.code !== '23505')
      throw new BoardError(`handoff saved, but not its link ${linkLabel(parsed.link)}: ${words(error.message)}`);
  }
  return added;
}

/** Pins a pull request to a card; the workspace, author and client come from the card and the token. */
export async function addLink(db: Db, cardId: string, link: GithubLink): Promise<CardLink> {
  return must(await linkRpc(db, cardId, link), 'add link');
}

/** Removes a link; an MCP client may remove only the links it added. */
export async function removeLink(db: Db, linkId: string): Promise<CardLink> {
  return must(
    await db.from('card_links').delete().eq('id', linkId).select(`*, ${LINK_AUTHOR}`).maybeSingle(),
    'remove link',
  );
}

/**
 * The position for a card dropped between `before` and `after` (the neighbours' positions, absent
 * at either end). Positions are epoch seconds, so a card dropped last gets now, as a new card does;
 * between two cards it takes the midpoint, and above the first one, one less than it.
 */
export function positionBetween(before: number | undefined, after: number | undefined, now: number): number {
  if (after === undefined) return before === undefined ? now : Math.max(now, before + 1);
  if (before === undefined) return after - 1;
  return (before + after) / 2;
}

/**
 * The position for `card` dropped at `index` among the column's other cards (`inColumn` is the
 * column in order, with the card when it is already there), or null when that is where it is.
 * Midpoints halve the gap each time: about a dozen drops into the same slot exhaust a double's
 * precision near epoch seconds, and the card then ties with a neighbour.
 */
export function dropPosition(
  inColumn: Pick<Card, 'id' | 'position'>[],
  cardId: string,
  index: number,
  now: number,
): number | null {
  if (inColumn.findIndex((c) => c.id === cardId) === index) return null;
  const others = inColumn.filter((c) => c.id !== cardId);
  return positionBetween(others[index - 1]?.position, others[index]?.position, now);
}

/** Moves a card to a column, at `position` or else last: positions are epoch seconds, so now sorts last. */
export async function moveCard(db: Db, cardId: string, columnId: string, position?: number): Promise<Card> {
  return must(
    await db
      .from('cards')
      .update({ column_id: columnId, position: position ?? Date.now() / 1000 })
      .eq('id', cardId)
      .select()
      .maybeSingle(),
    'move card',
  );
}

/** The longest card description the database accepts (`cards_description_length`). */
export const DESCRIPTION_MAX = 20000;

/** Title and description: the web's own edit; the database refuses it to an MCP client. */
export async function editCard(db: Db, cardId: string, edit: { title?: string; description?: string }): Promise<Card> {
  if (edit.description !== undefined && [...edit.description].length > DESCRIPTION_MAX)
    throw new BoardError(`edit card: the description is over the ${DESCRIPTION_MAX} character limit`);
  return must(await db.from('cards').update(edit).eq('id', cardId).select().maybeSingle(), 'edit card');
}

/** Hides a card from the board; the database stamps the time. An MCP client needs `move`. */
export async function archiveCard(db: Db, cardId: string): Promise<Card> {
  return must(
    await db.from('cards').update({ archived_at: new Date().toISOString() }).eq('id', cardId).select().maybeSingle(),
    'archive card',
  );
}

/** Puts an archived card back on the board, in the column it left; the web's own. */
export async function restoreCard(db: Db, cardId: string): Promise<Card> {
  return must(
    await db.from('cards').update({ archived_at: null }).eq('id', cardId).select().maybeSingle(),
    'restore card',
  );
}

/** Deletes a card for good, with its comments and links: the web's own, by its author or an owner. */
export async function deleteCard(db: Db, cardId: string): Promise<Card> {
  return must(await db.from('cards').delete().eq('id', cardId).select().maybeSingle(), 'delete card');
}
