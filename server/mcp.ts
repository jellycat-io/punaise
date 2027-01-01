// The remote MCP server: one Streamable HTTP endpoint for Claude Code and Codex. It holds
// no state and no secret: each request carries the user's OAuth access token from
// Supabase's OAuth 2.1 server, and every query runs with that token, so RLS applies.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import app from '../package.json' with { type: 'json' };
import type { Database } from '../src/db/database.types.ts';
import * as board from '../src/db/board.ts';
import { claimTakesUsage, reportUsage, type ModelUsage } from '../src/db/usage.ts';
import { cardLink, parseCardRef, workspaceLink } from '../src/domain/card-ref.ts';
import { DUES, EMPTY_VIEW, PRIORITY_ORDER, SORTS, type CardView } from '../src/domain/card-filter.ts';
import { isEvidenceUrl, unmetCriteria } from '../src/domain/criteria.ts';
import { openBlockers } from '../src/domain/dependencies.ts';
import { isIsoDate } from '../src/domain/due.ts';
import { linkLabel, parseGithubLink, type GithubLink } from '../src/domain/github-link.ts';
import { LABEL_COLORS } from '../src/domain/label-palette.ts';

/** The largest JSON-RPC body read; the tools' own limits below keep a real call far under it. */
const MAX_BODY_BYTES = 256 * 1024;

// Input limits, at or under the database's own checks (supabase/migrations).
const cardInput = z.string().min(1).max(2000).describe('The card id or its board link');
const columnInput = z.string().min(1).max(100).describe('A column name or id');
const urlInput = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .describe('A GitHub pull request URL, https://github.com/<owner>/<repo>/pull/<n>');
const priorityInput = z.enum(board.PRIORITIES as [board.Priority, ...board.Priority[]]);
const dueInput = z.string().refine(isIsoDate, 'a calendar date, YYYY-MM-DD').describe('A calendar date, YYYY-MM-DD');
const assigneeInput = z.string().min(1).max(200).describe('`me`, or a member of the workspace by id or name');
const itemText = z.string().trim().min(1).max(board.CHECKLIST_ITEM_MAX);
const criteriaInput = z
  .array(itemText)
  .max(board.CRITERIA_MAX)
  .describe('The acceptance criteria, in order: what done means for this card, each one checkable');
const evidenceInput = z
  .object({
    note: z.string().trim().min(1).max(board.EVIDENCE_NOTE_MAX).optional().describe('What shows it is met'),
    url: z
      .string()
      .trim()
      .max(board.EVIDENCE_URL_MAX)
      .refine(isEvidenceUrl, 'an evidence link is an https URL')
      .optional()
      .describe('A link to it: a commit, a pull request, a CI run'),
  })
  .describe(
    "A met criterion's evidence. It replaces both fields: a field left out is cleared; null clears both. Only on a " +
      'criterion that is met, or ticked in the same call.',
  );
const labelsInput = z
  .array(z.string().min(1).max(100))
  .max(board.LABELS_PER_CARD)
  .describe('Labels of the workspace, by name or id');
const workspaceName = z.string().trim().min(1).max(board.WORKSPACE_NAME_MAX);
const repositoryInput = z.string().trim().min(1).max(2000).describe('The GitHub repository, as owner/name or its URL');
const reasonInput = z.string().trim().min(1).max(board.BLOCKED_REASON_MAX).describe('Why the card is blocked');
const handoffItems = (what: string) => z.array(z.string().trim().min(1).max(1000)).max(30).describe(what);

export type McpConfig = {
  supabaseUrl: string;
  supabaseKey: string;
  /** The web app's origin, for card links and the GitHub App's refresh. */
  appUrl: string;
  /** The refresh's fetch; tests replace it. */
  fetch?: typeof fetch;
  /** Logs one line per request and per tool call; see docs/debugging.md. */
  log?: (line: string) => void;
};

type Caller = { userId: string; clientId: string; db: board.Db; token: string };

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const failure = (message: string) => ({ ...text(message), isError: true });

/** Echoes at most this much of a caller's input in an error, which also goes to the log. */
const quote = (input: string) => JSON.stringify(input.length > 80 ? `${input.slice(0, 80)}…` : input);

/** The other card of a dependency, as the card lists give it. */
const dependencyBrief = (d: board.DependencyRef) => ({ id: d.id, title: d.title, open: d.open });

function cardRef(ref: string): string {
  const id = parseCardRef(ref);
  if (!id) throw new board.BoardError(`not a card id or card link: ${quote(ref)}`);
  return id;
}

function githubLink(url: string): GithubLink {
  const parsed = parseGithubLink(url);
  if (!parsed.ok) throw new board.BoardError(`${parsed.error}: ${quote(url)}`);
  return parsed.link;
}

const sameLink = (pinned: GithubLink, wanted: GithubLink): boolean =>
  pinned.kind === wanted.kind &&
  pinned.ref === wanted.ref &&
  pinned.owner.toLowerCase() === wanted.owner.toLowerCase() &&
  pinned.repo.toLowerCase() === wanted.repo.toLowerCase();

/** A link as the tools return it. */
const linkOut = (l: board.CardLink) => ({
  label: linkLabel(l),
  kind: l.kind,
  url: l.url,
  by: l.author?.display_name,
  via: l.client_name ?? 'web',
  // The GitHub App's last read of the pull request; null where it keeps none.
  status: l.status
    ? {
        state: l.status.state,
        checks: {
          state: l.status.checks ?? 'none',
          passed: l.status.checks_passed,
          failed: l.status.checks_failed,
          running: l.status.checks_running,
        },
        updated_at: l.status.fetched_at,
      }
    : null,
});

/** How long `link_card` waits for the GitHub App to read a new link before answering without it. */
const REFRESH_WAIT_MS = 2000;

/** A column named by id or by name, case ignored, among the workspace's columns in order. */
function findColumn(columns: board.Column[], column: string): board.Column {
  const found = columns.find((c) => c.id === column || c.name.toLowerCase() === column.trim().toLowerCase());
  if (!found)
    throw new board.BoardError(`no column ${quote(column)}; the columns are ${columns.map((c) => c.name).join(', ')}`);
  return found;
}

async function columnByName(db: board.Db, workspaceId: string, column: string): Promise<string> {
  return findColumn(await board.listColumns(db, workspaceId), column).id;
}

/** A claim as claim_card and renew_claim return it. */
const claimResult = (k: { id: string; expires_at: string }) => ({ claim: { id: k.id, until: k.expires_at } });

/** A column as the tools return it. */
const columnOut = (c: board.Column) => ({ id: c.id, name: c.name, done: c.done, ready: c.ready });

/** A member as the tools return it. */
const memberOut = (m: board.Profile) => ({ id: m.id, name: m.display_name });

/**
 * The board's progress row as the tools give it: `checklist` always (zero when no task), and
 * `criteria` when the card has any.
 */
const checklistCounts = (p: board.ChecklistProgress | undefined) => ({
  checklist: { done: p?.done ?? 0, total: p?.total ?? 0 },
  ...(p && p.criteria_total > 0 ? { criteria: { met: p.criteria_met, total: p.criteria_total } } : {}),
});
/** A checklist item as the tools return it. */
const itemOut = (i: board.ChecklistItem) => ({ id: i.id, text: i.body, done: i.done_at !== null });

/** An acceptance criterion as the tools return it, with its evidence once met. */
const criterionOut = (i: board.ChecklistItem) => ({
  id: i.id,
  text: i.body,
  met: i.done_at !== null,
  met_at: i.done_at,
  evidence: i.evidence_note || i.evidence_url ? { note: i.evidence_note, url: i.evidence_url } : null,
});

/** Either list of a card as the tools return it: the checklist's tasks, or the criteria. */
const listOut = (items: board.ChecklistItem[], kind: board.ChecklistKind) =>
  kind === 'criterion' ? items.map(criterionOut) : items.map(itemOut);

/** A label as the tools return it. */
const labelOut = (l: board.Label) => ({ id: l.id, name: l.name, color: l.color });

/** A label named by id or by name, case ignored (names are unique per workspace, case ignored). */
function findLabel(labels: board.Label[], label: string): board.Label {
  const found = labels.find((l) => l.id === label || l.name.toLowerCase() === label.trim().toLowerCase());
  if (!found)
    throw new board.BoardError(
      `no label ${quote(label)}; the labels are ${labels.map((l) => l.name).join(', ') || 'none yet'}`,
    );
  return found;
}

/** A milestone as the tools return it, with its progress. */
const milestoneOut = (m: board.MilestoneWithProgress) => ({
  id: m.id,
  name: m.name,
  due: m.due_on,
  closed: m.closed_at !== null,
  done: m.done,
  total: m.total,
});

/** A milestone named by id or by name, case ignored (names are unique per workspace, case ignored). */
function findMilestone<M extends board.Milestone>(milestones: M[], milestone: string): M {
  const found = milestones.find((m) => m.id === milestone || m.name.toLowerCase() === milestone.trim().toLowerCase());
  if (!found)
    throw new board.BoardError(
      `no milestone ${quote(milestone)}; the milestones are ${milestones.map((m) => m.name).join(', ') || 'none yet'}`,
    );
  return found;
}

const milestoneInput = z.string().min(1).max(100).describe('A milestone name or id');

/** The filters `list_cards` and `search_cards` share; the view the board's URL holds. */
const filterInput = {
  labels: z
    .array(z.string().min(1).max(100))
    .max(50)
    .optional()
    .describe('Cards carrying any of these labels, by name or id'),
  milestone: z.string().min(1).max(100).optional().describe('Cards in this milestone, by name or id, or `none`'),
  assignee: z.string().max(100).optional().describe('`me`, `none` (unassigned) or a member id'),
  priority: z.array(z.enum(PRIORITY_ORDER)).max(5).optional().describe('Cards with any of these priorities'),
  blocked: z.boolean().optional().describe('true: blocked cards only'),
  waiting: z.boolean().optional().describe('true: only cards that wait on an open blocker'),
  due: z
    .enum(DUES)
    .optional()
    .describe('overdue (before today, outside the done column), week (today to Sunday), none'),
  today: z.string().optional().describe('Your date, YYYY-MM-DD, for overdue and this week; defaults to the UTC date'),
};
/** `list_cards`' sort; a search keeps the latest change first. */
const sortInput = {
  sort: z
    .enum(SORTS)
    .optional()
    .describe(
      'Within each column: manual (the board order, default), priority (urgent first), due (soonest first), updated (latest first)',
    ),
};
type FilterArgs = {
  labels?: string[] | undefined;
  milestone?: string | undefined;
  assignee?: string | undefined;
  priority?: CardView['priorities'] | undefined;
  blocked?: boolean | undefined;
  waiting?: boolean | undefined;
  due?: CardView['due'] | undefined;
  sort?: CardView['sort'] | undefined;
  today?: string | undefined;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The view and today that the filter arguments name; a label is found among `palette` and a
 * milestone among `milestones`, by name or id.
 */
function viewOf(
  a: FilterArgs,
  palette: board.Label[],
  milestones: board.Milestone[],
  q = '',
): { view: CardView; today: string } {
  const today = a.today ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(today)) throw new board.BoardError(`today must be a date written YYYY-MM-DD, not ${quote(today)}`);
  const assignee = a.assignee?.trim().toLowerCase();
  if (assignee && assignee !== 'me' && assignee !== 'none' && !UUID.test(assignee))
    throw new board.BoardError(`assignee is me, none or a member id, not ${quote(a.assignee ?? '')}`);
  // A name may stand for a label in several workspaces: each of them counts.
  const labels = (a.labels ?? []).flatMap((wanted) => {
    const found = palette.filter((l) => l.id === wanted || l.name.toLowerCase() === wanted.trim().toLowerCase());
    return found.length ? found.map((l) => l.id) : [findLabel(palette, wanted).id];
  });
  let milestone: string | null = null;
  if (a.milestone?.trim().toLowerCase() === 'none') milestone = 'none';
  else if (a.milestone) {
    const named = milestones.filter(
      (m) => m.id === a.milestone || m.name.toLowerCase() === (a.milestone ?? '').trim().toLowerCase(),
    );
    // The input names one milestone: a name that several searched workspaces share needs one of them.
    if (named.length > 1)
      throw new board.BoardError(
        `${named.length} workspaces have a milestone ${quote(a.milestone)}; give workspace_id`,
      );
    milestone = findMilestone(milestones, a.milestone).id;
  }
  return {
    today,
    view: {
      ...EMPTY_VIEW,
      q,
      labels: [...new Set(labels)],
      milestones: milestone ? [milestone] : [],
      assignee: assignee ?? null,
      priorities: a.priority ?? [],
      blocked: a.blocked ?? false,
      waiting: a.waiting ?? false,
      due: a.due ?? null,
      sort: a.sort ?? 'manual',
    },
  };
}

/** `read`, called once per workspace id and remembered: one tool call's lookups. */
function once<T>(read: (ws: string) => Promise<T>): (ws: string) => Promise<T> {
  const seen = new Map<string, Promise<T>>();
  return (ws) => {
    let found = seen.get(ws);
    if (!found) seen.set(ws, (found = read(ws)));
    return found;
  };
}

/** A card's fields as the tools return them, its assignee named among the workspace's members. */
const fieldsOut = (c: board.Card, members: board.Profile[]) => {
  const assignee = c.assignee_id ? members.find((m) => m.id === c.assignee_id) : undefined;
  return {
    priority: c.priority,
    due: c.due_on,
    blocked: c.blocked_at !== null,
    blocked_reason: c.blocked_reason,
    assignee: c.assignee_id ? { id: c.assignee_id, name: assignee?.display_name ?? null } : null,
  };
};

function tools(server: McpServer, caller: Caller, config: McpConfig): void {
  const { db } = caller;
  const link = (c: { workspace_id: string; id: string }) => cardLink(config.appUrl, c.workspace_id, c.id);
  const summary = (c: board.Card) => ({ id: c.id, title: c.title, column_id: c.column_id, link: link(c) });
  /** The other card of a dependency with its link and archive, as read_card gives it. */
  const dependencyFull = (workspaceId: string) => (d: board.DependencyRef) => ({
    id: d.id,
    link: link({ workspace_id: workspaceId, id: d.id }),
    title: d.title,
    open: d.open,
    archived: d.archived,
  });
  // Each workspace's members and labels, read once per tool call.
  type Lookup = {
    members: (ws: string) => Promise<board.Profile[]>;
    labels: (ws: string) => Promise<board.Label[]>;
    milestones: (ws: string) => Promise<board.MilestoneWithProgress[]>;
    claims: (ws: string) => Promise<board.Claim[]>;
  };
  const lookup = (): Lookup => {
    return {
      members: once((ws) => board.listMembers(db, ws)),
      labels: once((ws) => board.listLabels(db, ws)),
      milestones: once((ws) => board.listMilestones(db, ws)),
      claims: once((ws) => board.listClaims(db, ws)),
    };
  };
  /** Whether a claim is this caller's own: the same person through this client. */
  const ownClaim = (k: board.Claim) => k.user_id === caller.userId && k.client_id === caller.clientId;
  /** A live claim as tools show it; its id, which renews and releases it, only to its own holder. */
  const claimOut = (k: board.Claim | null) =>
    k === null
      ? null
      : {
          holder: { id: k.user_id, name: k.holder?.display_name ?? null },
          client: k.client_name ?? 'web',
          since: k.claimed_at,
          until: k.expires_at,
          ...(ownClaim(k) ? { id: k.id, mine: true } : {}),
        };
  /** The caller's own claim, by id, that finishing its card has just released. */
  const releasedClaim = (k: board.Claim | null): { claim_released?: string } =>
    k !== null && ownClaim(k) ? { claim_released: k.id } : {};
  /** A card's milestone as `{id, name}`, or null. */
  const namedMilestone = async (c: board.Card, look: Lookup) => {
    if (!c.milestone_id) return null;
    const found = (await look.milestones(c.workspace_id)).find((m) => m.id === c.milestone_id);
    return { id: c.milestone_id, name: found?.name ?? null };
  };
  /** A card's labels, named from its workspace's palette, in the order they were put on. */
  const namedLabels = async (c: board.Card & { labels: board.CardLabelRef[] }, look: Lookup) => {
    const palette = await look.labels(c.workspace_id);
    return c.labels.flatMap((k) => palette.filter((l) => l.id === k.label_id)).map(labelOut);
  };
  /** A card with its fields and, when the card carries its label refs, its labels named. */
  const withFields = async (
    c: board.Card & {
      labels?: board.CardLabelRef[];
      checklist?: board.ChecklistProgress[];
      blocked_by?: board.DependencyRef[];
      blocks?: board.DependencyRef[];
    },
    look: Lookup,
  ) => {
    const members = await look.members(c.workspace_id);
    return {
      ...summary(c),
      ...fieldsOut(c, members),
      milestone: await namedMilestone(c, look),
      claim: claimOut((await look.claims(c.workspace_id)).find((k) => k.card_id === c.id) ?? null),
      ...(c.labels ? { labels: await namedLabels({ ...c, labels: c.labels }, look) } : {}),
      // From the board's progress rows: no row, no checklist.
      ...(c.checklist ? checklistCounts(c.checklist[0]) : {}),
      ...(c.blocked_by ? { blocked_by: c.blocked_by.map(dependencyBrief) } : {}),
      ...(c.blocks ? { blocks: c.blocks.map(dependencyBrief) } : {}),
    };
  };
  /** `me`, a member's id, or a member's name, case ignored; a name two members share is refused. */
  const assigneeId = async (workspaceId: string, who: string): Promise<string> => {
    if (who.trim().toLowerCase() === 'me') return caller.userId;
    const members = await board.listMembers(db, workspaceId);
    const byId = members.find((m) => m.id === who);
    if (byId) return byId.id;
    const named = members.filter((m) => m.display_name.toLowerCase() === who.trim().toLowerCase());
    if (named.length > 1)
      throw new board.BoardError(
        `${named.length} members are named ${quote(who)}; give one of their ids: ${named.map((m) => m.id).join(', ')}`,
      );
    if (!named[0])
      throw new board.BoardError(
        `no member ${quote(who)}; the members are ${members.map((m) => m.display_name).join(', ')}`,
      );
    return named[0].id;
  };
  const run =
    <A>(name: string, fn: (args: A) => Promise<unknown>) =>
    async (args: A) => {
      const started = performance.now();
      try {
        const result = await fn(args);
        config.log?.(`tool ${name} ok ${Math.round(performance.now() - started)}ms client=${caller.clientId}`);
        return text(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        config.log?.(`tool ${name} error "${message}" client=${caller.clientId}`);
        return failure(message);
      }
    };

  /** A card in full, as read_card returns it. */
  const cardOut = async (cardId: string) => {
    const c = await board.readCard(db, cardId);
    const look = lookup();
    return {
      id: c.id,
      link: link(c),
      title: c.title,
      // Null for an archived card whose column was deleted.
      column: c.column?.name ?? null,
      archived_at: c.archived_at,
      description: c.description,
      criteria: c.criteria.map(criterionOut),
      ...fieldsOut(c, await board.listMembers(db, c.workspace_id)),
      milestone: await namedMilestone(c, look),
      claim: claimOut(c.claim),
      labels: await namedLabels(c, look),
      blocked_by: c.blocked_by.map(dependencyFull(c.workspace_id)),
      blocks: c.blocks.map(dependencyFull(c.workspace_id)),
      checklist: c.checklist.map(itemOut),
      links: c.links.map(linkOut),
      comments: c.comments.map((m) => ({
        at: m.created_at,
        by: m.author?.display_name,
        via: m.client_name ?? 'web',
        kind: m.kind,
        body: m.body,
      })),
      activity: c.activity.map((a) => ({
        at: a.created_at,
        by: a.actor?.display_name,
        via: a.client_name ?? 'web',
        kind: a.kind,
      })),
    };
  };

  /** A workspace as the tools return it. */
  const workspaceOut = async (w: board.Workspace) => ({
    id: w.id,
    name: w.name,
    repository: w.repository,
    columns: (await board.listColumns(db, w.id)).map(columnOut),
    members: (await board.listMembers(db, w.id)).map(memberOut),
    labels: (await board.listLabels(db, w.id)).map(labelOut),
    milestones: (await board.listMilestones(db, w.id)).filter((m) => m.closed_at === null).map(milestoneOut),
  });

  server.registerTool(
    'list_workspaces',
    {
      description:
        'The workspaces this client was granted, with their columns in order (`done` marks the column whose cards ' +
        'count as finished, at most one), their members (for `assignee`), labels, open milestones with their progress ' +
        'and their GitHub repository (owner/name, or null).',
      annotations: { readOnlyHint: true },
    },
    run('list_workspaces', async () => Promise.all((await board.listWorkspaces(db)).map(workspaceOut))),
  );

  server.registerTool(
    'create_workspace',
    {
      description:
        'Creates a workspace (a board with its four default columns) in the name of the person, who owns it. This ' +
        'client can work in it at once, and rename it or change its repository with update_workspace. Returns the ' +
        'same fields as list_workspaces, with its `link` and `created`: false when this client had already opened a ' +
        'workspace of that name, which comes back as it stands. Create one only when the person asks for it. Needs ' +
        'the person to allow this client to create workspaces, in Connections.',
      inputSchema: {
        name: workspaceName,
        repository: repositoryInput.optional(),
        language: z
          .enum(['en', 'fr'])
          .optional()
          .describe("The default columns' language: the one the person writes in. English by default"),
      },
      annotations: { idempotentHint: true },
    },
    run(
      'create_workspace',
      async (a: { name: string; repository?: string | undefined; language?: 'en' | 'fr' | undefined }) => {
        const id = crypto.randomUUID();
        const wanted = board.repositoryFrom(a.repository, 'create workspace');
        const w = await board.createWorkspace(db, a.name, wanted, a.language, id);
        const created = w.id === id;
        const differs = !created && wanted !== null && wanted.toLowerCase() !== w.repository?.toLowerCase();
        return {
          ...(await workspaceOut(w)),
          link: workspaceLink(config.appUrl, w.id),
          created,
          ...(differs
            ? {
                note: `This workspace already existed and its repository is ${w.repository ?? 'not set'}, not ${wanted}.`,
              }
            : {}),
        };
      },
    ),
  );

  server.registerTool(
    'update_workspace',
    {
      description:
        'Renames a workspace, sets its GitHub repository, or both; `repository: null` clears it. Every member sees ' +
        'the change and who made it. Returns the same fields as list_workspaces. Needs the manage_workspace grant, in ' +
        'a workspace the person owns; this client gets it in the workspaces it opens.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        name: workspaceName.optional(),
        repository: repositoryInput.nullable().optional(),
      },
      annotations: { idempotentHint: true },
    },
    run(
      'update_workspace',
      async (a: { workspace_id: string; name?: string | undefined; repository?: string | null | undefined }) => {
        if (a.name === undefined && a.repository === undefined)
          throw new board.BoardError('update workspace: nothing to change');
        return workspaceOut(await board.updateWorkspace(db, a.workspace_id, a));
      },
    ),
  );

  server.registerTool(
    'list_cards',
    {
      description:
        'The cards of a workspace, grouped by column, with their priority, due date, block, assignee, labels, checklist ' +
        'progress, `criteria` (`{met, total}`, when the card has acceptance criteria), `blocked_by` (the cards each waits on) and `blocks` (the cards waiting on it), each `{id, title, ' +
        'open}`. Optional filters narrow them (`q` matches the title or description; `waiting: true` keeps cards with ' +
        'an open blocker) and `sort` orders each column.',
      inputSchema: { workspace_id: z.string().uuid(), q: z.string().max(200).optional(), ...filterInput, ...sortInput },
      annotations: { readOnlyHint: true },
    },
    run('list_cards', async (a: { workspace_id: string; q?: string | undefined } & FilterArgs) => {
      const look = lookup();
      const { view, today } = viewOf(
        a,
        await look.labels(a.workspace_id),
        a.milestone ? await look.milestones(a.workspace_id) : [],
        a.q ?? '',
      );
      const [columns, cards] = await Promise.all([
        board.listColumns(db, a.workspace_id),
        board.listCards(db, a.workspace_id, { view, today, me: caller.userId }),
      ]);
      return Promise.all(
        columns.map(async (c) => ({
          column: c.name,
          done: c.done,
          cards: await Promise.all(cards.filter((k) => k.column_id === c.id).map((k) => withFields(k, look))),
        })),
      );
    }),
  );

  server.registerTool(
    'search_cards',
    {
      description:
        'Cards whose title or description contains the query, case ignored, in one workspace or every one you can read, ' +
        `with the same filters as list_cards and the same fields (blocked_by and blocks included): the latest ` +
        `change first, at most ${board.SEARCH_MAX}.`,
      // No sort: a search's order is the latest change first.
      inputSchema: {
        query: z.string().trim().min(1).max(200),
        workspace_id: z.string().uuid().optional(),
        ...filterInput,
      },
      annotations: { readOnlyHint: true },
    },
    run('search_cards', async (a: { query: string; workspace_id?: string | undefined } & FilterArgs) => {
      const look = lookup();
      const workspaces = a.workspace_id ? [a.workspace_id] : (await board.listWorkspaces(db)).map((w) => w.id);
      const palette = a.labels?.length ? (await Promise.all(workspaces.map(look.labels))).flat() : [];
      const milestones = a.milestone ? (await Promise.all(workspaces.map(look.milestones))).flat() : [];
      const { view, today } = viewOf(a, palette, milestones);
      const found = await board.searchCards(db, a.query, {
        view,
        today,
        me: caller.userId,
        ...(a.workspace_id ? { workspaceId: a.workspace_id } : {}),
      });
      return Promise.all(found.map((c) => withFields(c, look)));
    }),
  );

  server.registerTool(
    'read_card',
    {
      description:
        'A card in full: description, `criteria` (its acceptance criteria, each `{id, text, met, met_at, evidence}`: ' +
        'what done means for the card), column, fields, its claim, `blocked_by` and `blocks` (each `{id, link, title, ' +
        'open, archived}`; an open blocker holds the card back), the checklist, GitHub links (each with its live status where the GitHub App reads it, else null), comments (handoffs ' +
        'included) and activity. ' +
        'Start here when given a card link as task context: the latest handoff says where to pick up. A claim held ' +
        'through this client shows its `id` (needed to renew and release it) and `mine: true`.',
      inputSchema: { card: cardInput },
      annotations: { readOnlyHint: true },
    },
    run('read_card', async ({ card }: { card: string }) => cardOut(cardRef(card))),
  );

  server.registerTool(
    'create_card',
    {
      description:
        'Pins a new card, in the first column unless one is named, with any of its fields: priority, due date, ' +
        'assignee, labels (existing ones, by name or id), an open milestone, a checklist, acceptance criteria (at most ' +
        `${board.CRITERIA_MAX}, each once) and a block (\`blocked\`, or a \`blocked_reason\`, which blocks it too).`,
      inputSchema: {
        workspace_id: z.string().uuid(),
        title: z.string().trim().min(1).max(200),
        description: z.string().max(board.DESCRIPTION_MAX).optional(),
        column: columnInput.optional(),
        priority: priorityInput.optional(),
        due: dueInput.optional(),
        assignee: assigneeInput.optional(),
        blocked: z.boolean().optional(),
        blocked_reason: reasonInput.optional(),
        labels: labelsInput.optional(),
        checklist: z.array(itemText).max(board.CHECKLIST_MAX).optional().describe('The checklist, in order'),
        criteria: criteriaInput.optional(),
        milestone: milestoneInput.optional(),
      },
    },
    run(
      'create_card',
      async (a: {
        workspace_id: string;
        title: string;
        description?: string | undefined;
        column?: string | undefined;
        priority?: board.Priority | undefined;
        due?: string | undefined;
        assignee?: string | undefined;
        blocked?: boolean | undefined;
        blocked_reason?: string | undefined;
        labels?: string[] | undefined;
        checklist?: string[] | undefined;
        criteria?: string[] | undefined;
        milestone?: string | undefined;
      }) => {
        const columnId = a.column ? await columnByName(db, a.workspace_id, a.column) : undefined;
        const look = lookup();
        const palette = a.labels?.length ? await look.labels(a.workspace_id) : [];
        const labelIds = [...new Set((a.labels ?? []).map((l) => findLabel(palette, l).id))];
        const assignee = a.assignee ? await assigneeId(a.workspace_id, a.assignee) : undefined;
        const milestoneId = a.milestone
          ? findMilestone(await look.milestones(a.workspace_id), a.milestone).id
          : undefined;
        const created = await board.createCard(db, {
          workspaceId: a.workspace_id,
          title: a.title,
          ...(a.description !== undefined ? { description: a.description } : {}),
          ...(columnId ? { columnId } : {}),
          ...(a.priority ? { priority: a.priority } : {}),
          ...(a.due ? { dueOn: a.due } : {}),
          ...(assignee ? { assigneeId: assignee } : {}),
          // Passed as given, so `blocked: false` with a reason meets the contradiction's refusal.
          ...(a.blocked !== undefined ? { blocked: a.blocked } : {}),
          ...(a.blocked_reason ? { blockedReason: a.blocked_reason } : {}),
          ...(labelIds.length ? { labelIds } : {}),
          ...(a.checklist?.length ? { checklist: a.checklist } : {}),
          ...(a.criteria?.length ? { criteria: a.criteria } : {}),
          ...(milestoneId ? { milestoneId } : {}),
        });
        // Labels put on in one call share their time, so they read back by id, as here.
        const labels = labelIds.toSorted().map((label_id) => ({ label_id }));
        return withFields({ ...created, labels }, look);
      },
    ),
  );

  server.registerTool(
    'comment_on_card',
    {
      description:
        'Adds a comment. To hand the task off, fill `handoff`: what changed, what was decided, the branch ' +
        'or PR links, and the next step, so a fresh session can pick up from the card alone. Each handoff ' +
        'link that is a GitHub pull request URL is also pinned to the card as a link.',
      inputSchema: {
        card: cardInput,
        body: z.string().trim().min(1).max(board.COMMENT_MAX).describe('The comment, or the handoff summary'),
        handoff: z
          .object({
            changed: handoffItems('What changed'),
            decided: handoffItems('What was decided'),
            links: handoffItems('Branch, issue or pull request URLs'),
            next: z.string().trim().min(1).max(2000),
          })
          .optional(),
      },
    },
    run(
      'comment_on_card',
      async (a: {
        card: string;
        body: string;
        handoff?: { changed: string[]; decided: string[]; links: string[]; next: string } | undefined;
      }) => {
        const id = cardRef(a.card);
        const c = a.handoff
          ? await board.addHandoff(db, id, a.body, a.handoff)
          : await board.addComment(db, id, a.body);
        return { id: c.id, kind: c.kind, by: c.author?.display_name, via: c.client_name };
      },
    ),
  );

  server.registerTool(
    'link_card',
    {
      description:
        'Pins a GitHub pull request to a card (only pull requests for now). It needs no GitHub permission. ' +
        'Where the workspace has linked the Punaise GitHub App to the repository, the link comes back with ' +
        'its live status (state and checks) when the client also has the read grant, else with status null.',
      inputSchema: { card: cardInput, url: urlInput },
    },
    run('link_card', async ({ card, url }: { card: string; url: string }) => {
      const id = cardRef(card);
      const added = await board.addLink(db, id, githubLink(url));
      if (!added.covered) return linkOut(added);
      // The App reads it now, best effort: the link is returned whatever happens.
      await (config.fetch ?? fetch)(`${config.appUrl}/github/refresh`, {
        method: 'POST',
        headers: { authorization: `Bearer ${caller.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ card: id }),
        signal: AbortSignal.timeout(REFRESH_WAIT_MS),
      }).catch(() => null);
      const fresh = (await board.readCard(db, id)).links.find((l) => l.id === added.id);
      return linkOut(fresh ?? added);
    }),
  );

  server.registerTool(
    'unlink_card',
    {
      description:
        'Removes a pull request link from a card, named by its URL. A client may remove ' +
        'only the links it added itself.',
      inputSchema: { card: cardInput, url: urlInput },
      annotations: { destructiveHint: true },
    },
    run('unlink_card', async ({ card, url }: { card: string; url: string }) => {
      const wanted = githubLink(url);
      const { links } = await board.readCard(db, cardRef(card));
      const found = links.find((l) => sameLink(l, wanted));
      if (!found) throw new board.BoardError(`no link ${linkLabel(wanted)} on this card`);
      return { removed: linkOut(await board.removeLink(db, found.id)) };
    }),
  );

  server.registerTool(
    'move_card',
    {
      description:
        'Moves a card to another column of its workspace, last in it. Moving a card into the done column while any ' +
        'of its acceptance criteria is unmet is refused, with the unmet ones named: tick each with evidence first ' +
        '(update_checklist_item). `force: true` moves it anyway, and the card records how many were unmet; use it only ' +
        'when the person asked for it. The done column also releases your claim on the card (`claim_released`). ' +
        'Needs the manage_cards grant.',
      inputSchema: {
        card: cardInput,
        column: columnInput,
        force: z.boolean().optional().describe('Move into the done column even with unmet acceptance criteria'),
      },
    },
    run('move_card', async ({ card, column, force }: { card: string; column: string; force?: boolean | undefined }) => {
      const current = await board.readCard(db, cardRef(card));
      const target = findColumn(await board.listColumns(db, current.workspace_id), column);
      try {
        const moved = await board.moveCardBetween(
          db,
          current.id,
          target.id,
          { above: null, below: null },
          { force: force === true },
        );
        return {
          ...summary(moved),
          ...(target.done && current.column_id !== target.id ? releasedClaim(current.claim) : {}),
        };
      } catch (e) {
        const unmet = unmetCriteria(current.criteria);
        if (
          !(e instanceof board.BoardError) ||
          !/acceptance criteria (?:is|are) unmet/.test(e.message) ||
          !unmet.length
        )
          throw e;
        throw new board.BoardError(
          `${e.message}. Unmet: ${unmet.map((c) => quote(c.body)).join(', ')}. ` +
            '`force: true` moves it anyway, and the card records the unmet count.',
        );
      }
    }),
  );

  const workspaceColumn = { workspace_id: z.string().uuid(), column: columnInput };

  server.registerTool(
    'create_column',
    {
      description: 'Adds a column to a workspace, last unless `after` names one. Needs the manage_board grant.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        name: z.string().trim().min(1).max(board.COLUMN_NAME_MAX),
        after: columnInput.optional(),
      },
    },
    run('create_column', async (a: { workspace_id: string; name: string; after?: string | undefined }) => {
      const after = a.after ? await columnByName(db, a.workspace_id, a.after) : null;
      return columnOut(await board.createColumn(db, a.workspace_id, a.name, after));
    }),
  );

  server.registerTool(
    'update_column',
    {
      description:
        'Renames a column, or marks it as the done column (`done: true`, which unmarks any other) or unmarks it ' +
        '(`done: false`); `ready` marks or unmarks the column next_card picks up from, the same way. Cards in the done ' +
        'column are never overdue; the done column is never the ready one. Needs the manage_board grant.',
      inputSchema: {
        ...workspaceColumn,
        name: z.string().trim().min(1).max(board.COLUMN_NAME_MAX).optional(),
        done: z.boolean().optional(),
        ready: z.boolean().optional(),
      },
    },
    run(
      'update_column',
      async (a: {
        workspace_id: string;
        column: string;
        name?: string | undefined;
        done?: boolean | undefined;
        ready?: boolean | undefined;
      }) => {
        if (a.name === undefined && a.done === undefined && a.ready === undefined)
          throw new board.BoardError('update column: nothing to change');
        const column = findColumn(await board.listColumns(db, a.workspace_id), a.column);
        // A column can't be both, so that refusal comes before any write.
        if (a.done === true && a.ready === true)
          throw new board.BoardError("update column: the ready column can't also be the done column");
        // Unmarks, then marks, then the name: a column may go from ready to done in one call. A
        // mark a race refuses leaves the unmark before it done; the error says what failed, and
        // the column a retry reads shows the rest.
        if (a.done === false && column.done) await board.setDoneColumn(db, a.workspace_id, null);
        if (a.ready === false && column.ready) await board.setReadyColumn(db, a.workspace_id, null);
        if (a.done === true) await board.setDoneColumn(db, a.workspace_id, column.id);
        if (a.ready === true) await board.setReadyColumn(db, a.workspace_id, column.id);
        if (a.name !== undefined) await board.renameColumn(db, column.id, a.name);
        return columnOut(findColumn(await board.listColumns(db, a.workspace_id), column.id));
      },
    ),
  );

  server.registerTool(
    'move_column',
    {
      description: 'Moves a column to just after `after`, or first when `after` is null. Needs the manage_board grant.',
      inputSchema: { ...workspaceColumn, after: columnInput.nullable() },
    },
    run('move_column', async (a: { workspace_id: string; column: string; after: string | null }) => {
      const columns = await board.listColumns(db, a.workspace_id);
      const moved = findColumn(columns, a.column);
      const others = columns.filter((c) => c.id !== moved.id);
      const at = a.after === null ? 0 : others.indexOf(findColumn(others, a.after)) + 1;
      await board.moveColumnBetween(db, moved.id, { above: others[at - 1]?.id ?? null, below: others[at]?.id ?? null });
      return (await board.listColumns(db, a.workspace_id)).map(columnOut);
    }),
  );

  server.registerTool(
    'delete_column',
    {
      description:
        'Deletes an empty column: refused while it holds live cards (move or archive them first) and for the ' +
        "workspace's last column. Archived cards in it keep their place in the archive, without a column. Needs " +
        'the manage_board grant.',
      inputSchema: workspaceColumn,
      annotations: { destructiveHint: true },
    },
    run('delete_column', async (a: { workspace_id: string; column: string }) => {
      const column = findColumn(await board.listColumns(db, a.workspace_id), a.column);
      return { deleted: columnOut(await board.deleteColumn(db, column.id)) };
    }),
  );

  const workspaceLabel = { workspace_id: z.string().uuid(), label: z.string().trim().min(1).max(100) };
  const labelColor = z.enum(LABEL_COLORS).describe(`One of ${LABEL_COLORS.join(', ')}`);

  server.registerTool(
    'create_label',
    {
      description:
        "Adds a label to the workspace's palette, for cards to carry. Names are unique per workspace, case " +
        'ignored, up to 30 characters. Needs the manage_board grant.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        name: z.string().trim().min(1).max(board.LABEL_NAME_MAX),
        color: labelColor.default('gray'),
      },
    },
    run('create_label', async (a: { workspace_id: string; name: string; color: board.LabelColor }) =>
      labelOut(await board.createLabel(db, a.workspace_id, { name: a.name, color: a.color })),
    ),
  );

  server.registerTool(
    'update_label',
    {
      description: 'Renames or recolours a label, named by id or by name. Needs the manage_board grant.',
      inputSchema: {
        ...workspaceLabel,
        name: z.string().trim().min(1).max(board.LABEL_NAME_MAX).optional(),
        color: labelColor.optional(),
      },
    },
    run(
      'update_label',
      async (a: {
        workspace_id: string;
        label: string;
        name?: string | undefined;
        color?: board.LabelColor | undefined;
      }) => {
        const label = findLabel(await board.listLabels(db, a.workspace_id), a.label);
        return labelOut(
          await board.updateLabel(db, label.id, {
            ...(a.name !== undefined ? { name: a.name } : {}),
            ...(a.color !== undefined ? { color: a.color } : {}),
          }),
        );
      },
    ),
  );

  server.registerTool(
    'delete_label',
    {
      description:
        'Deletes a label, named by id or by name, and takes it off every card that carries it. Needs the ' +
        'manage_board grant.',
      inputSchema: workspaceLabel,
      annotations: { destructiveHint: true },
    },
    run('delete_label', async (a: { workspace_id: string; label: string }) => {
      const label = findLabel(await board.listLabels(db, a.workspace_id), a.label);
      return { deleted: labelOut(await board.deleteLabel(db, label.id)) };
    }),
  );

  server.registerTool(
    'update_card',
    {
      description:
        "Changes a card's title, description or fields; give only what changes, null to clear a due date, an " +
        'assignee, a block reason or a milestone. A reason blocks the card; `blocked: false` unblocks it and clears the ' +
        'reason. `milestone` takes an open milestone by name or id. `add_labels` and `remove_labels` take existing labels by name or id. ' +
        '`criteria` is the whole list of acceptance criteria as it should be: a criterion whose text is in it keeps ' +
        'its tick and evidence, the others go, new texts are added, in that order; restating the list changes nothing, ' +
        'and an empty list removes them all. ' +
        'To reword one and keep its tick, use update_checklist_item. Needs the manage_cards ' +
        "grant. Each change is attributed to this client and shows in the card's activity.",
      inputSchema: {
        card: cardInput,
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(board.DESCRIPTION_MAX).optional(),
        priority: priorityInput.optional(),
        due: dueInput.nullable().optional(),
        assignee: assigneeInput.nullable().optional(),
        blocked: z.boolean().optional(),
        blocked_reason: reasonInput.nullable().optional(),
        add_labels: labelsInput.optional(),
        remove_labels: labelsInput.optional(),
        milestone: milestoneInput.nullable().optional(),
        criteria: criteriaInput.optional(),
      },
    },
    run(
      'update_card',
      async (a: {
        card: string;
        title?: string | undefined;
        description?: string | undefined;
        priority?: board.Priority | undefined;
        due?: string | null | undefined;
        assignee?: string | null | undefined;
        blocked?: boolean | undefined;
        blocked_reason?: string | null | undefined;
        add_labels?: string[] | undefined;
        remove_labels?: string[] | undefined;
        milestone?: string | null | undefined;
        criteria?: string[] | undefined;
      }) => {
        const id = cardRef(a.card);
        const { add_labels: adding = [], remove_labels: removing = [], card: _card, criteria, ...fields } = a;
        const labelled = adding.length > 0 || removing.length > 0;
        const hasFields = Object.values(fields).some((v) => v !== undefined);
        if (!labelled && !hasFields && criteria === undefined)
          throw new board.BoardError('update card: nothing to change');
        const current = await board.readCard(db, id);
        const look = lookup();
        const palette = labelled ? await look.labels(current.workspace_id) : [];
        // Resolved before any write, so a label that does not exist changes nothing.
        const add = adding.map((l) => findLabel(palette, l).id);
        const remove = removing.map((l) => findLabel(palette, l).id);
        let assignee: string | null | undefined = a.assignee === null ? null : undefined;
        if (a.assignee) assignee = await assigneeId(current.workspace_id, a.assignee);
        const milestone =
          a.milestone === null
            ? null
            : a.milestone
              ? findMilestone(await look.milestones(current.workspace_id), a.milestone).id
              : undefined;
        // One transaction: the fields and the labels land together, or none of it does.
        const edited = await board.updateCard(
          db,
          id,
          {
            ...(a.title !== undefined ? { title: a.title } : {}),
            ...(a.description !== undefined ? { description: a.description } : {}),
            ...(a.priority !== undefined ? { priority: a.priority } : {}),
            ...(a.due !== undefined ? { dueOn: a.due } : {}),
            ...(assignee !== undefined ? { assigneeId: assignee } : {}),
            // A reason given alone blocks the card, as it does at creation.
            ...(a.blocked !== undefined ? { blocked: a.blocked } : a.blocked_reason ? { blocked: true } : {}),
            ...(a.blocked_reason !== undefined ? { blockedReason: a.blocked_reason } : {}),
            ...(milestone !== undefined ? { milestoneId: milestone } : {}),
          },
          { add, remove },
          criteria,
        );
        return {
          ...(await withFields(edited, look)),
          description: edited.description,
          ...(criteria !== undefined ? { criteria: (await board.readCard(db, id)).criteria.map(criterionOut) } : {}),
        };
      },
    ),
  );

  /**
   * `report_usage: true` when a new claim takes token counts: what tells the Claude Code plugin to
   * count. The claim is made by then, so a failed lookup leaves the flag out rather than fail the call.
   */
  const usageFlag = async (claimId: string): Promise<{ report_usage?: true }> => {
    try {
      return (await claimTakesUsage(db, claimId)) ? { report_usage: true } : {};
    } catch (error) {
      config.log?.(`usage flag failed ${quote(String(error))}`);
      return {};
    }
  };

  const minutesInput = z
    .number()
    .int()
    .min(board.CLAIM_MINUTES_MIN)
    .max(board.CLAIM_MINUTES_MAX)
    .describe(
      `How long the claim lasts, in minutes: ${board.CLAIM_MINUTES_MIN} to ${board.CLAIM_MINUTES_MAX}, ${board.CLAIM_MINUTES} by default`,
    );
  const claimIdInput = z.string().uuid().describe('The claim id that claim_card or next_card returned');

  server.registerTool(
    'next_card',
    {
      description:
        'Claims the next card to work on and returns it in full, as read_card does. It picks from `column`, else the ' +
        "workspace's marked ready column, else a column named Ready (`column_rule` says which: named, marked or " +
        'by_name), the top card by priority, then due date, then the board order, skipping blocked cards, claimed ' +
        "cards (this client's own included), cards waiting on an open blocker (one outside the done column and not " +
        "archived) and cards assigned to someone else (with `assignee: me`, only the caller's own). Optional " +
        '`milestone` and `label` narrow it. Claim from the session that does the work, not from one that hands it ' +
        'out. Keep the returned claim id: renew_claim and release_card need it. With no ' +
        'card left, `card` is null and `skipped` counts why, each card once, in the order blocked, claimed, waiting, ' +
        'assigned_to_others (with `assignee: me`, `unassigned` too). Needs the read and claim grants.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        column: columnInput.optional(),
        milestone: milestoneInput.optional(),
        label: z.string().trim().min(1).max(100).optional().describe('A label name or id'),
        assignee: z.literal('me').optional().describe('`me`: only cards assigned to you'),
        minutes: minutesInput.optional(),
      },
    },
    run(
      'next_card',
      async (a: {
        workspace_id: string;
        column?: string | undefined;
        milestone?: string | undefined;
        label?: string | undefined;
        assignee?: 'me' | undefined;
        minutes?: number | undefined;
      }) => {
        const look = lookup();
        const columns = await board.listColumns(db, a.workspace_id);
        const named = a.column === undefined ? undefined : findColumn(columns, a.column);
        const milestone =
          a.milestone === undefined ? undefined : findMilestone(await look.milestones(a.workspace_id), a.milestone);
        const label = a.label === undefined ? undefined : findLabel(await look.labels(a.workspace_id), a.label);
        const picked = await board.nextCard(db, a.workspace_id, {
          ...(named ? { columnId: named.id } : {}),
          ...(milestone ? { milestoneId: milestone.id } : {}),
          ...(label ? { labelId: label.id } : {}),
          mine: a.assignee === 'me',
          ...(a.minutes === undefined ? {} : { minutes: a.minutes }),
        });
        if (picked) {
          const column = findColumn(columns, picked.columnId);
          return {
            card: await cardOut(picked.cardId),
            claim: { id: picked.claimId, until: picked.expiresAt },
            ...(await usageFlag(picked.claimId)),
            column: { id: column.id, name: column.name },
            column_rule: picked.columnRule,
          };
        }
        // Nothing left: the same column, by the same rule, to count what was passed over.
        const column =
          named ?? columns.find((c) => c.ready) ?? columns.find((c) => c.name.trim().toLowerCase() === 'ready');
        const claims = await look.claims(a.workspace_id);
        const cards = (await board.listCards(db, a.workspace_id)).filter(
          (c) =>
            c.column_id === column?.id &&
            (!milestone || c.milestone_id === milestone.id) &&
            (!label || c.labels.some((l) => l.label_id === label.id)),
        );
        const unclaimed = cards.filter((c) => c.blocked_at === null && !claims.some((k) => k.card_id === c.id));
        // Each card counted once, under the first reason that applies.
        const free = unclaimed.filter((c) => openBlockers(c) === 0);
        return {
          card: null,
          column: column ? { id: column.id, name: column.name } : null,
          skipped: {
            blocked: cards.filter((c) => c.blocked_at !== null).length,
            claimed: cards.filter((c) => c.blocked_at === null && claims.some((k) => k.card_id === c.id)).length,
            assigned_to_others: free.filter((c) => c.assignee_id !== null && c.assignee_id !== caller.userId).length,
            // With `assignee: me`, unassigned cards are passed over too.
            ...(a.assignee === 'me' ? { unassigned: free.filter((c) => c.assignee_id === null).length } : {}),
            waiting: unclaimed.length - free.length,
          },
        };
      },
    ),
  );

  server.registerTool(
    'claim_card',
    {
      description:
        'Claims a card so other sessions leave it alone, for `minutes` (4 hours by default). Refused, naming the ' +
        "holder, when the card is claimed, this client's own claims included. Returns the claim id, which " +
        'renew_claim and release_card need. Claim from the session that does the work, not from one that hands it ' +
        'out. Your own writes on the card renew the claim too. Needs the claim grant.',
      inputSchema: { card: cardInput, minutes: minutesInput.optional() },
    },
    run('claim_card', async (a: { card: string; minutes?: number | undefined }) => {
      const claim = await board.claimCard(db, cardRef(a.card), a.minutes);
      return { ...claimResult(claim), ...(await usageFlag(claim.id)) };
    }),
  );

  server.registerTool(
    'renew_claim',
    {
      description:
        'Extends your claim on a card from now, by `minutes` or by its own length. Refused when the claim is no ' +
        'longer yours, naming who holds the card now. Needs the claim grant.',
      inputSchema: { card: cardInput, claim_id: claimIdInput, minutes: minutesInput.optional() },
    },
    run('renew_claim', async (a: { card: string; claim_id: string; minutes?: number | undefined }) =>
      claimResult(await board.renewClaim(db, cardRef(a.card), a.claim_id, a.minutes)),
    ),
  );

  server.registerTool(
    'release_card',
    {
      description:
        'Releases your claim on a card, so another session may take it. Moving the card to the done column or ' +
        'archiving it releases it on its own. Needs the claim grant.',
      inputSchema: { card: cardInput, claim_id: claimIdInput },
    },
    run('release_card', async (a: { card: string; claim_id: string }) => {
      await board.releaseClaim(db, cardRef(a.card), a.claim_id);
      return { released: true };
    }),
  );

  // For the Claude Code plugin's own code, which counts while the session holds a claim. `visibility`
  // keeps it out of the model's tools in the clients that honour it; elsewhere it lists, and a call
  // stores nothing without the grant. The bounds are the database's (`private.usage_valid`), so a
  // report out of them answers `stored: false` like any other refusal.
  const tokens = z.number();
  server.registerTool(
    'report_usage',
    {
      description:
        "Called by Punaise's Claude Code plugin itself, not by the model: a claim's running token totals, by model.",
      inputSchema: {
        claim_id: claimIdInput,
        models: z.array(
          z.object({
            model: z.string(),
            input: tokens,
            output: tokens,
            cache_write_5m: tokens,
            cache_write_1h: tokens,
            cache_read: tokens,
          }),
        ),
        closing: z.boolean().optional().describe('The claim ended, and these are its totals as it ended.'),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    run('report_usage', (a: { claim_id: string; models: ModelUsage[]; closing?: boolean | undefined }) =>
      reportUsage(db, a.claim_id, a.models, a.closing),
    ),
  );

  const workspaceMilestone = { workspace_id: z.string().uuid(), milestone: milestoneInput };
  const milestoneName = z.string().trim().min(1).max(board.MILESTONE_NAME_MAX);
  /** A milestone of the workspace with its progress, read after a write. */
  const milestoneNow = async (ws: string, id: string) =>
    milestoneOut(findMilestone(await board.listMilestones(db, ws), id));

  server.registerTool(
    'list_milestones',
    {
      description:
        "A workspace's milestones in order, each with its due date and progress: `done` cards in the done column out " +
        'of `total`. Closed ones are left out unless `include_closed`.',
      inputSchema: { workspace_id: z.string().uuid(), include_closed: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    run('list_milestones', async (a: { workspace_id: string; include_closed?: boolean | undefined }) =>
      (await board.listMilestones(db, a.workspace_id))
        .filter((m) => a.include_closed || m.closed_at === null)
        .map(milestoneOut),
    ),
  );

  server.registerTool(
    'create_milestone',
    {
      description:
        'Adds a milestone to a workspace, last unless `after` names one, with an optional due date. Names are unique ' +
        'per workspace, case ignored, up to 40 characters. Needs the manage_board grant.',
      inputSchema: {
        workspace_id: z.string().uuid(),
        name: milestoneName,
        due: dueInput.optional(),
        after: milestoneInput.optional(),
      },
    },
    run(
      'create_milestone',
      async (a: { workspace_id: string; name: string; due?: string | undefined; after?: string | undefined }) => {
        const after = a.after ? findMilestone(await board.listMilestones(db, a.workspace_id), a.after).id : null;
        const created = await board.createMilestone(db, a.workspace_id, {
          name: a.name,
          ...(a.due ? { dueOn: a.due } : {}),
          after,
        });
        return milestoneNow(a.workspace_id, created.id);
      },
    ),
  );

  server.registerTool(
    'update_milestone',
    {
      description:
        'Renames, re-dates, moves, closes or reopens a milestone, named by id or by name: give only what changes, ' +
        '`due: null` to clear the date, `after: null` to move it first, `closed: true` to close it and `false` to reopen ' +
        'it. Cards keep a milestone that closes, but none can be put into it. Needs the manage_board grant.',
      inputSchema: {
        ...workspaceMilestone,
        name: milestoneName.optional(),
        due: dueInput.nullable().optional(),
        after: milestoneInput.nullable().optional(),
        closed: z.boolean().optional(),
      },
    },
    run(
      'update_milestone',
      async (a: {
        workspace_id: string;
        milestone: string;
        name?: string | undefined;
        due?: string | null | undefined;
        after?: string | null | undefined;
        closed?: boolean | undefined;
      }) => {
        const all = await board.listMilestones(db, a.workspace_id);
        const target = findMilestone(all, a.milestone);
        const change = {
          ...(a.name !== undefined ? { name: a.name } : {}),
          ...(a.due !== undefined ? { dueOn: a.due } : {}),
          ...(a.closed !== undefined ? { closed: a.closed } : {}),
        };
        if (a.after === undefined && Object.keys(change).length === 0)
          throw new board.BoardError('update milestone: nothing to change');
        // Every name is resolved before any write, and the field change, which the database may
        // refuse (a duplicate name), goes first: a refusal leaves the milestone as it was.
        let slot: { above: string | null; below: string | null } | null = null;
        if (a.after !== undefined) {
          const above = a.after === null ? null : findMilestone(all, a.after);
          if (above?.id === target.id)
            throw new board.BoardError("update milestone: a milestone can't go after itself");
          // By position, closed ones included, as the database orders them.
          const order = all
            .filter((m) => m.id !== target.id)
            .toSorted((x, y) => x.position - y.position || (x.id < y.id ? -1 : 1));
          const below = above === null ? order[0] : order[order.findIndex((m) => m.id === above.id) + 1];
          slot = { above: above?.id ?? null, below: below?.id ?? null };
        }
        if (Object.keys(change).length > 0) await board.updateMilestone(db, target.id, change);
        if (slot) await board.moveMilestoneBetween(db, target.id, slot);
        return milestoneNow(a.workspace_id, target.id);
      },
    ),
  );

  /**
   * An item of the card's checklist or criteria, by id, with the list it is on; another card's item
   * is refused.
   */
  const itemOf = async (card: string, item: string) => {
    const c = await board.readCard(db, cardRef(card));
    const found = [...c.checklist, ...c.criteria].find((i) => i.id === item);
    if (!found) throw new board.BoardError(`no checklist item ${quote(item)} on this card`);
    return { card: c, item: found, list: found.kind === 'criterion' ? c.criteria : c.checklist };
  };
  /** The list of `kind` on the card, as it is now. */
  const listNow = async (cardId: string, kind: board.ChecklistKind) => {
    const c = await board.readCard(db, cardId);
    return listOut(kind === 'criterion' ? c.criteria : c.checklist, kind);
  };

  server.registerTool(
    'add_checklist_item',
    {
      description:
        "Adds an item to a card's checklist, or with `criterion: true` an acceptance criterion, last or just after " +
        '`after` (an item of the same list). A card holds at most 100 checklist items and ' +
        `${board.CRITERIA_MAX} criteria. Needs the manage_cards grant. Returns the list the item joined.`,
      inputSchema: {
        card: cardInput,
        text: itemText,
        after: z.string().uuid().optional(),
        criterion: z.boolean().optional().describe('Add an acceptance criterion rather than a checklist item'),
      },
    },
    run(
      'add_checklist_item',
      async (a: { card: string; text: string; after?: string | undefined; criterion?: boolean | undefined }) => {
        const id = cardRef(a.card);
        const kind = a.criterion ? 'criterion' : 'task';
        await board.addChecklistItem(db, id, a.text, a.after, kind);
        return listNow(id, kind);
      },
    ),
  );

  server.registerTool(
    'update_checklist_item',
    {
      description:
        'Changes a checklist item or an acceptance criterion: its `text`, `done` (ticks or unticks it), its place ' +
        '(`after` an item of the same list, or null for first), or on a criterion its `evidence`. Tick a met ' +
        'criterion with `done: true` and `evidence` in one call; unticking clears the evidence. Needs the manage_cards ' +
        'grant. Returns the list the item is on.',
      inputSchema: {
        card: cardInput,
        item: z.string().uuid(),
        text: itemText.optional(),
        done: z.boolean().optional(),
        after: z.string().uuid().nullable().optional(),
        evidence: evidenceInput.nullable().optional(),
      },
    },
    run(
      'update_checklist_item',
      async (a: {
        card: string;
        item: string;
        text?: string | undefined;
        done?: boolean | undefined;
        after?: string | null | undefined;
        evidence?: { note?: string | undefined; url?: string | undefined } | null | undefined;
      }) => {
        if (a.text === undefined && a.done === undefined && a.after === undefined && a.evidence === undefined)
          throw new board.BoardError('update checklist item: nothing to change');
        if (a.done === false && a.evidence)
          throw new board.BoardError('update checklist item: tick the criterion to give its evidence');
        const { card, item, list } = await itemOf(a.card, a.item);
        if (a.after !== undefined) {
          const others = list.filter((i) => i.id !== item.id);
          const at = a.after === null ? 0 : others.findIndex((i) => i.id === a.after) + 1;
          if (at === 0 && a.after !== null) {
            const elsewhere = [...card.checklist, ...card.criteria].some((i) => i.id === a.after);
            throw new board.BoardError(
              elsewhere
                ? `update checklist item: ${quote(a.after)} is not in this list`
                : `no checklist item ${quote(a.after)} on this card`,
            );
          }
          // Two writes, the place first: a refused move (a stale neighbour) changes nothing. The
          // change after it can still fail on its own (the item removed meanwhile), leaving the
          // move done; the error says so, and the checklist a retry reads shows the new place.
          await board.moveChecklistItemBetween(db, item.id, {
            above: others[at - 1]?.id ?? null,
            below: others[at]?.id ?? null,
          });
        }
        if (a.text !== undefined || a.done !== undefined || a.evidence !== undefined) {
          try {
            await board.updateChecklistItem(db, item.id, {
              ...(a.text !== undefined ? { body: a.text } : {}),
              ...(a.done !== undefined ? { done: a.done } : {}),
              ...(a.evidence !== undefined
                ? { evidence: a.evidence && { note: a.evidence.note ?? null, url: a.evidence.url ?? null } }
                : {}),
            });
          } catch (e) {
            if (a.after === undefined) throw e;
            throw new board.BoardError(
              `the item moved, but its text, tick or evidence did not change: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }
        return listNow(card.id, item.kind);
      },
    ),
  );

  server.registerTool(
    'remove_checklist_item',
    {
      description:
        "Removes an item from a card's checklist, or an acceptance criterion. Needs the manage_cards grant. Returns " +
        'the list it was on.',
      inputSchema: { card: cardInput, item: z.string().uuid() },
      annotations: { destructiveHint: true },
    },
    run('remove_checklist_item', async (a: { card: string; item: string }) => {
      const { card, item } = await itemOf(a.card, a.item);
      await board.removeChecklistItem(db, item.id);
      return listNow(card.id, item.kind);
    }),
  );

  /** A card's id and title with the cards it waits on, after an add or a remove. */
  const blockedByOut = async (cardId: string) => {
    const c = await board.readCard(db, cardId);
    return { card: { id: c.id, title: c.title }, blocked_by: c.blocked_by.map(dependencyFull(c.workspace_id)) };
  };

  server.registerTool(
    'add_dependency',
    {
      description:
        '`card` waits on `blocked_by` (each an id or a board link): both in the same workspace, and no loop (a card ' +
        'that already waits on `card`, directly or through others, cannot become its blocker). The link stays open ' +
        'while the blocker is outside the done column and not archived, and next_card skips `card` while any link is ' +
        'open. At most 20 blockers per card. Needs the read and manage_cards grants.',
      inputSchema: { card: cardInput, blocked_by: cardInput },
    },
    run('add_dependency', async (a: { card: string; blocked_by: string }) => {
      const card = await board.readCard(db, cardRef(a.card));
      await board.addDependency(db, card.workspace_id, card.id, cardRef(a.blocked_by));
      return blockedByOut(card.id);
    }),
  );

  server.registerTool(
    'remove_dependency',
    {
      description:
        '`card` no longer waits on `blocked_by` (each an id or a board link). Removing its last open blocker makes ' +
        'the card ready. Needs the read and manage_cards grants.',
      inputSchema: { card: cardInput, blocked_by: cardInput },
      annotations: { destructiveHint: true },
    },
    run('remove_dependency', async (a: { card: string; blocked_by: string }) => {
      const cardId = cardRef(a.card);
      await board.removeDependency(db, cardId, cardRef(a.blocked_by));
      return blockedByOut(cardId);
    }),
  );

  server.registerTool(
    'archive_card',
    {
      description:
        'Archives a card: it leaves the board and search, keeps its comments and links, and a person can restore ' +
        'it from the web app. Archiving releases your claim on it (`claim_released`). Needs the manage_cards grant. ' +
        'There is no tool to delete a card.',
      inputSchema: { card: cardInput },
    },
    run('archive_card', async ({ card }: { card: string }) => {
      const { id, claim } = await board.readCard(db, cardRef(card));
      return { ...summary(await board.archiveCard(db, id)), ...releasedClaim(claim) };
    }),
  );
}

// The header carries a fixed description: Supabase's error text could hold a quote or a line
// break, which would break the header (or make Response throw) and lose the discovery URL.
function unauthorized(origin: string): Response {
  return new Response(JSON.stringify({ error: 'invalid_token', error_description: 'authorization required' }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': `Bearer error="invalid_token", error_description="authorization required", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    },
  });
}

/**
 * The well-known metadata is public, so any origin may read it. The endpoint itself answers
 * native clients only: a request carrying a foreign Origin is a browser page, refused as the
 * MCP spec asks (DNS rebinding), and no CORS header lets a page read a response.
 */
const PUBLIC_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'mcp-protocol-version',
};

/** How often a client's last-used stamp is written; the database applies the same bound. */
const TOUCH_EVERY_MS = 5 * 60 * 1000;
/** The warm instance's memory of recent stamps is dropped past this many clients. */
const TOUCH_MEMORY = 1000;

export function createMcpHandler(config: McpConfig): (req: Request) => Promise<Response> {
  // When this instance last stamped each person and client: a busy agent costs one database call
  // per five minutes per instance, not one per request. The database throttles across instances.
  // A client revoked and reconnected within five minutes may wait that long for its first stamp.
  const touched = new Map<string, number>();

  /** Stamps the caller's last use, at most once per five minutes; a failure only logs. */
  async function touch(caller: Caller): Promise<void> {
    const key = `${caller.userId}:${caller.clientId}`;
    const now = Date.now();
    const last = touched.get(key);
    if (last !== undefined && now - last < TOUCH_EVERY_MS) return;
    if (touched.size >= TOUCH_MEMORY) touched.clear();
    touched.set(key, now);
    try {
      await board.touchClient(caller.db);
    } catch (error) {
      touched.delete(key);
      config.log?.(`touch failed ${quote(String(error))}`);
    }
  }

  const authServer = `${config.supabaseUrl.replace(/\/+$/, '')}/auth/v1`;

  const metadata = (origin: string) =>
    Response.json(
      {
        resource: `${origin}/mcp`,
        authorization_servers: [authServer],
        bearer_methods_supported: ['header'],
        scopes_supported: ['openid', 'email', 'profile'],
        resource_name: 'Punaise',
      },
      { headers: PUBLIC_CORS },
    );

  async function authenticate(req: Request): Promise<Caller | string> {
    const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!token) return 'no bearer token';
    const db = createClient<Database>(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    // getUser asks Supabase Auth, so an expired token or a revoked session fails here.
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return `token refused by Supabase Auth: ${error?.message ?? 'no user'}`;
    const claims = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as {
      client_id?: string;
    };
    // A web-session token has no client: refusing it keeps every MCP change attributable.
    if (!claims.client_id) return 'not an OAuth client token: authorize this client through the app';
    return { userId: data.user.id, clientId: claims.client_id, db, token };
  }

  return async (req: Request) => {
    const url = new URL(req.url);
    // Vercel may hand the function its own path (/api/mcp) after the rewrite from /mcp.
    if (url.pathname === '/api/mcp') url.pathname = '/mcp';
    const origin = url.origin;
    const started = performance.now();
    const done = (res: Response, note = '') => {
      config.log?.(
        `${req.method} ${quote(url.pathname)} ${res.status} ${Math.round(performance.now() - started)}ms ${note}`.trim(),
      );
      return res;
    };

    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      if (req.method === 'OPTIONS') return done(new Response(null, { status: 204, headers: PUBLIC_CORS }));
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return done(new Response(null, { status: 405, headers: { allow: 'GET, HEAD, OPTIONS' } }));
      return done(metadata(origin));
    }
    if (url.pathname !== '/mcp') return done(new Response('not found', { status: 404 }));
    if (req.method !== 'POST') return done(new Response(null, { status: 405, headers: { allow: 'POST' } }));
    const from = req.headers.get('origin');
    if (from && from !== origin)
      return done(new Response('forbidden origin', { status: 403 }), `origin=${quote(from)}`);

    try {
      const caller = await authenticate(req);
      if (typeof caller === 'string') return done(unauthorized(origin), caller);
      // Alongside the request, and awaited before the response: a serverless instance may be
      // frozen once it has answered.
      const touching = touch(caller);

      // Stateless (no session id generator): a server and a transport per request, nothing kept.
      const server = new McpServer({ name: 'punaise', version: app.version });
      tools(server, caller, config);
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
        maxRequestBodySize: MAX_BODY_BYTES,
      });
      await server.connect(transport);
      const res = await transport.handleRequest(req);
      await touching;
      return done(res, `user=${caller.userId} client=${caller.clientId}`);
    } catch (error) {
      // The detail goes to the log only; the caller gets no stack or internal message.
      return done(Response.json({ error: 'server_error' }, { status: 500 }), quote(String(error)));
    }
  };
}

export function configFromEnv(env: Record<string, string | undefined>, log?: (line: string) => void): McpConfig {
  const need = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`${key} is not set (see .env.example)`);
    return value;
  };
  return {
    supabaseUrl: need('SUPABASE_URL'),
    supabaseKey: need('SUPABASE_PUBLISHABLE_KEY'),
    appUrl: need('APP_URL'),
    ...(log ? { log } : {}),
  };
}
