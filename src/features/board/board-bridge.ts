// What the board on screen lends the command palette: its data, its view and its own handlers, so
// a command moves, archives or filters exactly as the board's controls do.
import type { CardDetail, CardFields, Column, Label, Milestone, Profile } from '@/db/board.ts';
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
  /** Pins a card in the first column and opens it, with the board's toast. */
  createCard: (title: string) => Promise<void>;
  changeView: (view: CardView) => void;
  reload: () => Promise<void>;
};

/**
 * A palette command's ask to release or take over someone else's claim on the open card: its
 * sheet opens the same confirmation as its own buttons.
 */
export const claimAsk = store<{ cardId: string; ask: 'release' | 'take-over' } | null>(null);

/** Null while no board is on screen. */
export const boardBridge = store<BoardBridge | null>(null);

/**
 * The open card's field save, lent by its sheet: a palette change joins the sheet's queue, so it
 * lands after a field the palette's opening blurred (the reason before the unblock).
 */
export const cardFieldSave = store<{
  cardId: string;
  save: (fields: CardFields, said: string) => Promise<void>;
} | null>(null);
