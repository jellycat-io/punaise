// An in-memory stand-in for the grants' query layer (src/db/grants.ts): what each client holds, and
// each write as the consent page or Connections asked for it.
import { mock } from 'bun:test';
import type { AccountGrant, ClientUse, Grant, GrantAction } from '@/db/grants.ts';
import { WORKSPACE_ID } from './fake-backend.ts';

export const CLIENT_ID = '00000000-0000-4000-8000-0000000000c1';
const iso = '2026-12-24T10:00:00.000Z';

export const held = {
  grants: [] as Grant[],
  account: [] as AccountGrant[],
  writes: [] as { fn: string; args: unknown[] }[],
};

export const grantOf = (actions: GrantAction[], workspaceId = WORKSPACE_ID, name = 'Marrow'): Grant => ({
  client_id: CLIENT_ID,
  client_name: 'Claude Code',
  workspace_id: workspaceId,
  actions,
  created_at: iso,
  workspace: { name },
});
export const mayCreate: AccountGrant = {
  client_id: CLIENT_ID,
  client_name: 'Claude Code',
  action: 'create_workspaces',
};

const write =
  (fn: string) =>
  async (_db: unknown, ...args: unknown[]) => {
    held.writes.push({ fn, args });
  };

mock.module('@/db/grants.ts', () => ({
  listGrants: async () => structuredClone(held.grants),
  listAccountGrants: async () => structuredClone(held.account),
  listClientUse: async (): Promise<ClientUse[]> => [],
  setClientGrants: write('setClientGrants'),
  editClientGrants: write('editClientGrants'),
  revokeClient: write('revokeClient'),
}));
