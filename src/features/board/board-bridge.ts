// What the board on screen lends the command palette: its data, its view and its own handlers, so
// a command moves, archives or filters exactly as the board's controls do.
import type { CardDetail, Column, Label, Milestone, Profile } from '@/db/board.ts';
import type { CardView } from '@/domain/card-filter.ts';
import { store } from '@/lib/store.ts';

export type BoardBridge = {
  workspaceId: string;
  /** The signed-in person's id. */
  me: string;
  owner: boolean;
  columns: Column[];
  members: Profile[];
  labels: Label[];
  /** The open milestones, in order. */
  milestones: Milestone[];
  view: CardView;
  /** The card open on the board, once loaded. */
  card: CardDetail | null;
  /** The board's move to the end of a column, with its toast. */
  moveCard: (columnId: string) => void;
  /** Archives the open card, with the board's Undo toast and focus. */
  archiveCard: () => Promise<void>;
  /**
   * Pins a card in the first column and opens it, with the board's toast. With `again`, it sends
   * the id of the palette's last pin on this board, so a retry makes one card.
   */
  createCard: (title: string, again: boolean) => Promise<unknown>;
  changeView: (view: CardView) => void;
};

/**
 * A palette command's ask to release or take over someone else's claim on the open card: its
 * sheet opens the same confirmation as its own buttons.
 */
export const claimAsk = store<{ cardId: string; ask: 'release' | 'take-over' } | null>(null);

/** Null while no board is on screen. */
export const boardBridge = store<BoardBridge | null>(null);
