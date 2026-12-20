import type { Database } from '@/db/database.types.ts';

export type GrantAction = Database['public']['Enums']['grant_action'];

export const ACTIONS: { value: GrantAction; label: string; hint: string }[] = [
  { value: 'read', label: 'Read', hint: 'list, search and read cards' },
  { value: 'comment', label: 'Comment', hint: 'add comments and handoffs' },
  { value: 'move', label: 'Move', hint: 'move cards between columns' },
  { value: 'create', label: 'Create', hint: 'pin new cards' },
];
