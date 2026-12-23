// A person's notifications, read from the activity log by Postgres functions that refuse an MCP
// client's token: the list, the unread count and the read marks (docs/decisions.md, "Notifications").
import type { Db } from './board.ts';
import { BoardError } from './board.ts';
import type { Json } from './database.types.ts';

/** One notification as the panel shows it. A deleted card's row keeps its title and has no card id. */
export type Notification = {
  id: number;
  workspace_id: string;
  workspace_name: string;
  card_id: string | null;
  card_title: string | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_avatar: string | null;
  client_id: string | null;
  client_name: string | null;
  kind: string;
  data: Json;
  /** The column a move went to, when it still exists. */
  column_name: string | null;
  created_at: string;
  unread: boolean;
};

/** How many the panel loads at a time. */
export const NOTIFICATIONS_PAGE = 30;

/** The count the bell stops at: past it, it reads "99+". */
export const UNREAD_CAP = 100;

/** A page of notifications, newest first, older than the id `before` when given. */
export async function listNotifications(db: Db, before?: number): Promise<Notification[]> {
  const { data, error } = await db.rpc('list_notifications', {
    lim: NOTIFICATIONS_PAGE,
    ...(before === undefined ? {} : { before }),
  });
  if (error) throw new BoardError(`notifications: ${error.message}`);
  return data as Notification[];
}

/** How many notifications are unread, up to `UNREAD_CAP`. */
export async function unreadNotificationCount(db: Db): Promise<number> {
  const { data, error } = await db.rpc('unread_notification_count');
  if (error) throw new BoardError(`notifications: ${error.message}`);
  return data;
}

/** Marks every notification about one card read, those the panel has not loaded too. */
export async function readCardNotifications(db: Db, cardId: string): Promise<void> {
  const { error } = await db.rpc('read_card_notifications', { card: cardId });
  if (error) throw new BoardError(`mark read: ${error.message}`);
}

/** Marks these notifications read one by one: a deleted card's, which no card can open. */
export async function readNotifications(db: Db, ids: number[]): Promise<void> {
  const { error } = await db.rpc('read_notifications', { items: ids });
  if (error) throw new BoardError(`mark read: ${error.message}`);
}

/** Marks everything up to `upTo`, the newest id the panel listed, read. */
export async function readAllNotifications(db: Db, upTo: number): Promise<void> {
  const { error } = await db.rpc('read_all_notifications', { up_to: upTo });
  if (error) throw new BoardError(`mark all read: ${error.message}`);
}
