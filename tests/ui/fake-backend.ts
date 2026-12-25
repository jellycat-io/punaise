// An in-memory stand-in for the query layer (src/db/board.ts), for
// component tests: the board's loaders read `backend`, its writes change it, and a test makes
// the next write fail to see the board roll back. Everything else in board.ts stays real.
import { mock } from 'bun:test';
import { ME_ID } from './fake-supabase.ts';
import * as real from '@/db/board.ts';
import * as realNotifications from '@/db/notifications.ts';
import type { Notification } from '@/db/notifications.ts';
import type { BoardCard, Card, CardDetail, Column, Profile, Workspace } from '@/db/board.ts';

const actual = { ...real };
const notificationsActual = { ...realNotifications };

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
  /** The workspace's archived cards. */
  archived: [] as Card[],
  /** The cards a sheet can read, by id; any other is not found. */
  details: new Map<string, CardDetail>(),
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
  backend.workspaces = [{ id: WORKSPACE_ID, name: 'Marrow', created_by: ME.id, created_at: iso, repository: null }];
  backend.columns = columns;
  backend.cards = boardCards;
  backend.refuseNext = null;
  backend.holdWrites = false;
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
  const land = () => (refusal ? Promise.reject(refusal) : Promise.resolve(apply()));
  if (!backend.holdWrites) return land();
  return new Promise<void>((resolve) => held.push(resolve)).then(land);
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
  myRole: async () => 'owner',
  listColumns: async () => structuredClone(backend.columns).toSorted((a, b) => a.position - b.position),
  listCards: async () => {
    backend.loads += 1;
    if (backend.holdReads) await new Promise<void>((resolve) => heldReads.push(resolve));
    const onLoad = backend.onLoad;
    backend.onLoad = null;
    onLoad?.();
    return structuredClone(sorted(backend.cards));
  },
  listMembers: async () => [ME],
  listLabels: async () => [],
  listMilestones: async () => [],
  listClaims: async () => [],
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

mock.module('@/db/profile.ts', () => ({ myProfile: async () => ME }));
