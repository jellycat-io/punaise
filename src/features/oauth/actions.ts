import type { GrantAction } from '@/db/grants.ts';

/** Each action's name as people read it, on the consent page and in Connections. */
export const ACTION_LABELS: Record<GrantAction, string> = {
  read: 'Read',
  comment: 'Comment',
  claim: 'Claim cards',
  manage_cards: 'Manage cards',
  manage_board: 'Manage the board',
  create: 'Create',
};

/** The actions the consent page offers, in the order it shows them. */
export const ACTIONS: { value: GrantAction; label: string; hint: string }[] = [
  { value: 'read', label: ACTION_LABELS.read, hint: 'list, search and read cards' },
  { value: 'comment', label: ACTION_LABELS.comment, hint: 'add comments, handoffs and GitHub links' },
  {
    value: 'claim',
    label: ACTION_LABELS.claim,
    hint: 'say which card it is working on, so two sessions never take the same one',
  },
  {
    value: 'manage_cards',
    label: ACTION_LABELS.manage_cards,
    hint: 'move and archive cards, edit their title and description, and link the cards they wait on',
  },
  { value: 'create', label: ACTION_LABELS.create, hint: 'pin new cards' },
  {
    value: 'manage_board',
    label: ACTION_LABELS.manage_board,
    hint: 'add, rename, reorder and delete empty columns, mark the done and ready columns, and edit labels and milestones',
  },
];

/** What the consent page ticks before the person changes anything; a claim changes nothing on a card. */
export const DEFAULT_ACTIONS: GrantAction[] = ['read', 'comment', 'claim', 'manage_cards'];
