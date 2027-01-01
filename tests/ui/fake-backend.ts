// An in-memory stand-in for the query layer (src/db/board.ts), for
// component tests: the board's loaders read `backend`, its writes change it, and a test makes
// the next write fail to see the board roll back. Everything else in board.ts stays real.
import { mock } from 'bun:test';
import { ME_ID } from './fake-supabase.ts';
import * as real from '@/db/board.ts';
import * as realNotifications from '@/db/notifications.ts';
import * as realUsage from '@/db/usage.ts';
import type { CardUsage } from '@/db/usage.ts';
import { refused } from '@/db/refusal.ts';
import type { Notification } from '@/db/notifications.ts';
import type {
  Activity,
  BoardCard,
  Card,
  CardDetail,
  ChecklistItem,
  Claim,
  Column,
  Label,
  LabelColor,
  MilestoneWithProgress,
  Profile,
  Workspace,
} from '@/db/board.ts';

const actual = { ...real };
const notificationsActual = { ...realNotifications };
const usageActual = { ...realUsage };

export const ME: Profile = { id: ME_ID, display_name: 'Max', avatar_url: null };
export const WORKSPACE_ID = '00000000-0000-4000-8000-0000000000a1';

const iso = '2026-12-24T10:00:00.000Z';

export function column(name: string, position: number, extra: Partial<Column> = {}): Column {
  return {
    id: `00000000-0000-4000-8000-${String(100 + position).padStart(12, '0')}`,
    workspace_id: WORKSPACE_ID,
    name,
    position,
    created_by: ME_ID,
    done: false,
    ready: false,
    ...extra,
  };
}

let cards = 0;
export function card(title: string, columnId: string, position: number): BoardCard {
  cards += 1;
  return {
    id: `00000000-0000-4000-8000-${String(900 + cards).padStart(12, '0')}`,
    workspace_id: WORKSPACE_ID,
    column_id: columnId,
    title,
    description: '',
    position,
    created_by: ME.id,
    created_at: iso,
    updated_at: iso,
    archived_at: null,
    blocked_at: null,
    blocked_reason: null,
    priority: 'none',
    due_on: null,
    assignee_id: null,
    milestone_id: null,
    blocked_by: [],
    blocks: [],
    links: [],
    labels: [],
    checklist: [],
  };
}

export const backend = {
  workspaces: [] as Workspace[],
  columns: [] as Column[],
  cards: [] as BoardCard[],
  /** The next write is refused with this error, once. */
  refuseNext: null as Error | null,
  labels: [] as Label[],
  milestones: [] as MilestoneWithProgress[],
  /** The workspace's live claims. */
  claims: [] as Claim[],
  /** The workspace's token counts, and on how many cards the person has some. */
  usage: [] as CardUsage[],
  measuredCards: 0,
  /** While true, reading the workspace's token counts fails. */
  failUsage: false,
  /** While true, counting those cards fails. */
  failMeasured: false,
  /** The person's unread notifications, and how often the count was loaded. */
  unread: 0,
  notificationLoads: 0,
  /** The person's notifications, newest first, and the pages of them read. */
  notifications: [] as Notification[],
  notificationPages: [] as (number | undefined)[],
  /** The next mark-read write is refused with this error, once. */
  refuseRead: null as Error | null,
  /** While true, reading the workspaces fails. */
  failWorkspaces: false,
  /** While set, a mark-read write waits for it. */
  readGate: null as Promise<void> | null,
  /** While set, a page of notifications waits for it before answering. */
  pageGate: null as Promise<void> | null,
  /** While true, writes wait until `release()`; each lands in the order it was asked for. */
  holdWrites: false,
  /** While true, the next write lands and its answer is lost on the way: the request fails. */
  loseNextAnswer: false,
  /** The workspace's archived cards. */
  archived: [] as Card[],
  /** The cards a sheet can read, by id; any other is not found. */
  details: new Map<string, CardDetail>(),
  /** The person's role in every workspace. */
  role: 'owner' as 'owner' | 'member',
  /** The workspace's history, newest first. */
  history: [] as Activity[],
  failHistory: false,
  /** How often a card was read. */
  cardLoads: 0,
  /** While true, a card's read and the board's cards wait until `releaseReads()`. */
  holdReads: false,
  /** While true, the workspaces read (the board's own) waits until `releaseReads()`. */
  holdWorkspaces: false,
  /** How often the board's cards were loaded. */
  loads: 0,
  /** Called once, then cleared, at the next load of the board's cards. */
  onLoad: null as (() => void) | null,
  /** Each write, as the board asked for it. */
  writes: [] as { fn: string; args: unknown[] }[],
};

/** A board with `columns` and their cards, as the database would hold it. */
export function seed(columns: Column[], boardCards: BoardCard[]): void {
  backend.workspaces = [
    {
      id: WORKSPACE_ID,
      name: 'Marrow',
      created_by: ME.id,
      created_at: iso,
      repository: null,
      client_id: null,
      client_name: null,
    },
  ];
  backend.columns = columns;
  backend.role = 'owner';
  backend.history = [];
  backend.failHistory = false;
  backend.cards = boardCards;
  backend.refuseNext = null;
  backend.labels = [];
  backend.milestones = [];
  backend.claims = [];
  backend.usage = [];
  backend.measuredCards = 0;
  backend.failUsage = false;
  backend.failMeasured = false;
  backend.holdWrites = false;
  backend.loseNextAnswer = false;
  backend.unread = 0;
  backend.notificationLoads = 0;
  backend.notifications = [];
  backend.notificationPages = [];
  backend.refuseRead = null;
  backend.readGate = null;
  backend.failWorkspaces = false;
  backend.pageGate = null;
  held.length = 0;
  backend.onLoad = null;
  backend.loads = 0;
  backend.details.clear();
  backend.archived = [];
  backend.cardLoads = 0;
  backend.holdReads = false;
  backend.holdWorkspaces = false;
  heldReads.length = 0;
  backend.writes = [];
}

/** The card as its sheet reads it, with nothing on it yet. */
export const detailOf = (boardCard: BoardCard): CardDetail => ({
  ...boardCard,
  column: (({ id, name }) => ({ id, name }))(
    backend.columns.find((c) => c.id === boardCard.column_id) ?? { id: boardCard.column_id ?? '', name: '' },
  ),
  claim: null,
  labels: [],
  checklist: [],
  criteria: [],
  comments: [],
  links: [],
  activity: [],
});

/** A checklist item as the database returns it. */
export function checklistItem(cardId: string, body: string, position: number, id?: string): ChecklistItem {
  return {
    id: id ?? crypto.randomUUID(),
    card_id: cardId,
    workspace_id: WORKSPACE_ID,
    body,
    kind: 'task',
    position,
    done_at: null,
    evidence_note: null,
    evidence_url: null,
    client_id: null,
    client_name: null,
    created_by: ME.id,
    created_at: iso,
    updated_at: iso,
  };
}

const sorted = (list: BoardCard[]) => list.toSorted((a, b) => a.position - b.position);

const held: (() => void)[] = [];

/** Lets every held write land, one after the other, in the order they were asked for. */
export async function release(): Promise<void> {
  backend.holdWrites = false;
  for (let next = held.shift(); next; next = held.shift()) next();
  await Promise.resolve();
}

const heldReads: (() => void)[] = [];

/** Lets every held read answer. */
export function releaseReads(): void {
  backend.holdReads = false;
  backend.holdWorkspaces = false;
  for (let next = heldReads.shift(); next; next = heldReads.shift()) next();
}

/** Lets the oldest held write land; the writes after it stay held. */
export async function releaseNext(): Promise<void> {
  held.shift()?.();
  await Promise.resolve();
}

function write<T>(fn: string, args: unknown[], apply: () => T): Promise<T> {
  backend.writes.push({ fn, args });
  const refusal = backend.refuseNext;
  backend.refuseNext = null;
  const lost = backend.loseNextAnswer;
  backend.loseNextAnswer = false;
  const land = () => {
    if (refusal) return Promise.reject(refusal);
    const answer = apply();
    return lost ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(answer);
  };
  if (!backend.holdWrites) return land();
  return new Promise<void>((resolve) => held.push(resolve)).then(land);
}

/**
 * The row of `id` the caller made in `workspaceId`, as a retry finds it; an id taken by a row
 * elsewhere is refused, as the database refuses it.
 */
function mine<T extends { id: string; workspace_id: string }>(
  rows: T[],
  id: string | undefined,
  workspaceId: string,
  what: string,
): T | undefined {
  const found = rows.find((r) => r.id === id);
  if (found && found.workspace_id !== workspaceId) throw refused(what, 'idTaken');
  return found;
}

const positionOf = (id: string | null) => backend.cards.find((c) => c.id === id)?.position;

function moveTo(cardId: string, columnId: string, position: number): Card {
  const found = backend.cards.find((c) => c.id === cardId);
  if (!found) throw new real.NotFoundError('move card');
  Object.assign(found, { column_id: columnId, position });
  return found;
}

mock.module('@/db/board.ts', () => ({
  ...actual,
  listWorkspaces: async () => {
    if (backend.holdWorkspaces) await new Promise<void>((resolve) => heldReads.push(resolve));
    if (backend.failWorkspaces) throw new Error('network');
    return structuredClone(backend.workspaces);
  },
  myRole: async () => backend.role,
  listWorkspaceHistory: async () => {
    if (backend.failHistory) throw new Error('network');
    return structuredClone(backend.history);
  },
  listColumns: async (_db: unknown, workspaceId: string) =>
    structuredClone(backend.columns.filter((c) => c.workspace_id === workspaceId)).toSorted(
      (a, b) => a.position - b.position,
    ),
  listCards: async (_db: unknown, workspaceId: string) => {
    backend.loads += 1;
    if (backend.holdReads) await new Promise<void>((resolve) => heldReads.push(resolve));
    const onLoad = backend.onLoad;
    backend.onLoad = null;
    onLoad?.();
    return structuredClone(sorted(backend.cards.filter((c) => c.workspace_id === workspaceId)));
  },
  listMembers: async () => [ME],
  listLabels: async (_db: unknown, workspaceId: string) =>
    structuredClone(backend.labels.filter((l) => l.workspace_id === workspaceId)),
  listMilestones: async (_db: unknown, workspaceId: string) =>
    structuredClone(backend.milestones.filter((m) => m.workspace_id === workspaceId)),
  createLabel: (_db: unknown, workspaceId: string, made: { name: string; color: LabelColor; id?: string }) =>
    write('createLabel', [workspaceId, made], () => {
      const found = mine(backend.labels, made.id, workspaceId, 'create label');
      if (found) return structuredClone(found);
      const added: Label = {
        id: made.id ?? crypto.randomUUID(),
        workspace_id: workspaceId,
        name: made.name,
        color: made.color,
        created_by: ME_ID,
        client_id: null,
        client_name: null,
        created_at: iso,
      };
      backend.labels.push(added);
      return structuredClone(added);
    }),
  updateLabel: (_db: unknown, labelId: string, change: { name?: string; color?: LabelColor }) =>
    write('updateLabel', [labelId, change], () => {
      const found = backend.labels.find((l) => l.id === labelId);
      if (!found) throw new real.NotFoundError('update label');
      Object.assign(found, change);
      return structuredClone(found);
    }),
  createMilestone: (_db: unknown, workspaceId: string, made: { name: string; dueOn?: string | null; id?: string }) =>
    write('createMilestone', [workspaceId, made], () => {
      const found = mine(backend.milestones, made.id, workspaceId, 'create milestone');
      if (found) return structuredClone(found);
      const added: MilestoneWithProgress = {
        id: made.id ?? crypto.randomUUID(),
        workspace_id: workspaceId,
        name: made.name,
        due_on: made.dueOn ?? null,
        position: backend.milestones.length + 1,
        closed_at: null,
        created_by: ME_ID,
        client_id: null,
        client_name: null,
        created_at: iso,
        updated_at: iso,
        done: 0,
        total: 0,
      };
      backend.milestones.push(added);
      return structuredClone(added);
    }),
  updateMilestone: (_db: unknown, milestoneId: string, change: { name?: string; dueOn?: string | null }) =>
    write('updateMilestone', [milestoneId, change], () => {
      const found = backend.milestones.find((m) => m.id === milestoneId);
      if (!found) throw new real.NotFoundError('update milestone');
      if (change.name !== undefined) found.name = change.name;
      if (change.dueOn !== undefined) found.due_on = change.dueOn;
      return structuredClone(found);
    }),
  createWorkspace: (_db: unknown, name: string, repository?: string | null, _language?: string, id?: string) =>
    write('createWorkspace', [name, repository, id], () => {
      const found = backend.workspaces.find((w) => w.id === id);
      if (found) return structuredClone(found);
      const added: Workspace = {
        id: id ?? crypto.randomUUID(),
        name,
        created_by: ME_ID,
        created_at: iso,
        repository: repository ?? null,
        client_id: null,
        client_name: null,
      };
      backend.workspaces.push(added);
      return structuredClone(added);
    }),
  renameWorkspace: (_db: unknown, workspaceId: string, name: string) =>
    write('renameWorkspace', [workspaceId, name], () => {
      const found = backend.workspaces.find((w) => w.id === workspaceId);
      if (!found) throw new real.NotFoundError('rename workspace');
      found.name = name;
      return structuredClone(found);
    }),
  setWorkspaceRepository: (_db: unknown, workspaceId: string, repository: string | null) =>
    write('setWorkspaceRepository', [workspaceId, repository], () => {
      const found = backend.workspaces.find((w) => w.id === workspaceId);
      if (!found) throw new real.NotFoundError('set the repository');
      found.repository = repository;
      return structuredClone(found);
    }),
  countCards: async () => backend.cards.length + backend.archived.length,
  countMilestoneUses: async (_db: unknown, milestoneId: string) =>
    [...backend.cards, ...backend.archived].filter((c) => c.milestone_id === milestoneId).length,
  listClaims: async () => structuredClone(backend.claims),
  listArchivedCards: async () => structuredClone(backend.archived),
  restoreCard: (_db: unknown, cardId: string, columnId?: string) =>
    write('restoreCard', [cardId, columnId], () => {
      const found = backend.archived.find((c) => c.id === cardId);
      if (!found) throw new real.NotFoundError('restore card');
      backend.archived = backend.archived.filter((c) => c.id !== cardId);
      backend.cards.push({ ...found, column_id: columnId ?? found.column_id, archived_at: null } as BoardCard);
    }),
  deleteCard: (_db: unknown, cardId: string) =>
    write('deleteCard', [cardId], () => {
      backend.archived = backend.archived.filter((c) => c.id !== cardId);
      backend.cards = backend.cards.filter((c) => c.id !== cardId);
    }),
  createCard: (_db: unknown, made: { workspaceId: string; title: string; columnId?: string; id?: string }) =>
    write('createCard', [made], () => {
      const found = mine(backend.cards, made.id, made.workspaceId, 'create card');
      if (found) return structuredClone(found);
      const columnId = made.columnId ?? backend.columns.find((c) => c.workspace_id === made.workspaceId)?.id ?? '';
      const added = {
        ...card(made.title, columnId, Date.now() / 1000),
        workspace_id: made.workspaceId,
        ...(made.id ? { id: made.id } : {}),
      };
      backend.cards.push(added);
      backend.details.set(added.id, detailOf(added));
      return structuredClone(added);
    }),
  updateCard: (_db: unknown, cardId: string, patch: { title?: string }) =>
    write('updateCard', [cardId, patch], () => {
      const found = backend.cards.find((c) => c.id === cardId);
      if (!found) throw new real.NotFoundError('update card');
      Object.assign(found, patch);
      const detail = backend.details.get(cardId);
      if (detail) Object.assign(detail, patch);
      return { ...structuredClone(found), labels: [] };
    }),
  addChecklistItem: (_db: unknown, cardId: string, body: string, _after: unknown, kind = 'task', id?: string) =>
    write('addChecklistItem', [cardId, body, kind, id], () => {
      const detail = backend.details.get(cardId);
      if (!detail) throw new real.NotFoundError('add checklist item');
      const list = kind === 'criterion' ? detail.criteria : detail.checklist;
      const found = list.find((i) => i.id === id);
      if (found) return structuredClone(found);
      const item = checklistItem(cardId, body, list.length + 1, id);
      list.push(item);
      return structuredClone(item);
    }),
  updateChecklistItem: (_db: unknown, itemId: string, change: { body?: string }) =>
    write('updateChecklistItem', [itemId, change], () => {
      for (const detail of backend.details.values()) {
        const found = [...detail.checklist, ...detail.criteria].find((i) => i.id === itemId);
        if (found) return Object.assign(found, change);
      }
      throw new real.NotFoundError('update checklist item');
    }),
  addComment: (_db: unknown, cardId: string, body: string, id?: string) =>
    write('addComment', [cardId, body, id], () => {
      const detail = backend.details.get(cardId);
      if (!detail) throw new real.NotFoundError('comment');
      const found = detail.comments.find((c) => c.id === id);
      if (found) return structuredClone(found);
      const comment = {
        id: id ?? crypto.randomUUID(),
        card_id: cardId,
        workspace_id: WORKSPACE_ID,
        author_id: ME.id,
        author: ME,
        body,
        kind: 'note',
        data: {},
        client_id: null,
        client_name: null,
        created_at: iso,
      };
      detail.comments.push(comment);
      return structuredClone(comment);
    }),
  createColumn: (_db: unknown, workspaceId: string, name: string, _after: unknown, id?: string) =>
    write('createColumn', [name, id], () => {
      const found = mine(backend.columns, id, workspaceId, 'create column');
      if (found) return structuredClone(found);
      const added = {
        ...column(name, backend.columns.length + 1, { workspace_id: workspaceId }),
        ...(id ? { id } : {}),
      };
      backend.columns.push(added);
      return structuredClone(added);
    }),
  renameColumn: (_db: unknown, columnId: string, name: string) =>
    write('renameColumn', [columnId, name], () => {
      const found = backend.columns.find((c) => c.id === columnId);
      if (!found) throw new real.NotFoundError('rename column');
      found.name = name;
      return structuredClone(found);
    }),
  readCard: async (_db: unknown, cardId: string) => {
    backend.cardLoads += 1;
    if (backend.holdReads) await new Promise<void>((resolve) => heldReads.push(resolve));
    const found = backend.details.get(cardId);
    return found ? structuredClone(found) : Promise.reject(new real.NotFoundError('read card'));
  },
  moveCard: (_db: unknown, cardId: string, columnId: string) =>
    write('moveCard', [cardId, columnId], () => moveTo(cardId, columnId, Date.now() / 1000)),
  moveCardBetween: (
    _db: unknown,
    cardId: string,
    columnId: string,
    slot: { above: string | null; below: string | null },
  ) =>
    write('moveCardBetween', [cardId, columnId, slot], () =>
      moveTo(
        cardId,
        columnId,
        actual.positionBetween(positionOf(slot.above), positionOf(slot.below), Date.now() / 1000),
      ),
    ),
}));

export { auth } from './fake-supabase.ts';

async function takeRefusedRead(): Promise<void> {
  if (backend.readGate) await backend.readGate;
  const refusal = backend.refuseRead;
  backend.refuseRead = null;
  if (refusal) throw refusal;
}

/** A notification about a card, unread unless said. */
export function notification(id: number, extra: Partial<Notification> = {}): Notification {
  return {
    id,
    workspace_id: WORKSPACE_ID,
    workspace_name: 'Marrow',
    card_id: `card-${id}`,
    card_title: `Card ${id}`,
    actor_id: null,
    actor_name: 'Ada',
    actor_avatar: null,
    client_id: null,
    client_name: null,
    kind: 'card.updated',
    data: {},
    column_name: null,
    created_at: iso,
    unread: true,
    ...extra,
  };
}

mock.module('@/db/notifications.ts', () => ({
  ...notificationsActual,
  listNotifications: async (_db: unknown, before?: number) => {
    backend.notificationPages.push(before);
    if (backend.pageGate) await backend.pageGate;
    return structuredClone(
      backend.notifications
        .filter((n) => before === undefined || n.id < before)
        .slice(0, notificationsActual.NOTIFICATIONS_PAGE),
    );
  },
  unreadNotificationCount: async () => {
    backend.notificationLoads += 1;
    return backend.unread;
  },
  readCardNotifications: async () => takeRefusedRead(),
  readNotifications: async () => takeRefusedRead(),
  readAllNotifications: async () => takeRefusedRead(),
}));

/** One card's tokens on one model, a million of input unless said. */
export function usageOf(cardId: string, model: string, extra: Partial<CardUsage> = {}): CardUsage {
  return {
    card_id: cardId,
    milestone_id: backend.cards.find((c) => c.id === cardId)?.milestone_id ?? null,
    model,
    input: 1_000_000,
    output: 0,
    cache_write_5m: 0,
    cache_write_1h: 0,
    cache_read: 0,
    first_day: '2026-12-26',
    last_day: '2026-12-26',
    last_reported_at: iso,
    ...extra,
  };
}

mock.module('@/db/usage.ts', () => ({
  ...usageActual,
  listUsage: async () => {
    if (backend.failUsage) throw new Error('network');
    return structuredClone(backend.usage);
  },
  countMyMeasuredCards: async () => {
    if (backend.failMeasured) throw new Error('network');
    return backend.measuredCards;
  },
  deleteMyUsage: () =>
    write('deleteMyUsage', [], () => {
      backend.usage = [];
      backend.measuredCards = 0;
    }),
}));

mock.module('@/db/profile.ts', () => ({ myProfile: async () => ME }));
