import type { GrantAction } from '@/db/grants.ts';

/** The actions the consent page offers, in the order it shows them. */
export const ACTIONS: { value: GrantAction; label: string; hint: string }[] = [
  { value: 'read', label: 'Read', hint: 'list, search and read cards' },
  { value: 'comment', label: 'Comment', hint: 'add comments, handoffs and GitHub links' },
  { value: 'move', label: 'Move', hint: 'move cards between columns' },
  { value: 'create', label: 'Create', hint: 'pin new cards' },
];
