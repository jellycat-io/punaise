import type { GrantAction } from '@/db/grants.ts';

/**
 * The actions the consent page offers, in the order it shows them; each one's name and hint are
 * `grant.actions.<action>` in the settings catalogue, on the consent page and in Connections.
 */
export const ACTIONS: GrantAction[] = [
  'read',
  'comment',
  'claim',
  'manage_cards',
  'create',
  'manage_board',
  'manage_workspace',
  'report_usage',
];

/** What the consent page ticks before the person changes anything; a claim changes nothing on a card. */
export const DEFAULT_ACTIONS: GrantAction[] = ['read', 'comment', 'claim', 'manage_cards'];
