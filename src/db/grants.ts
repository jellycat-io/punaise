// What each MCP client may do, per workspace: read and changed on the web session only (the
// grant policies refuse a client token), so a client can never widen its own access.
import type { Db } from './board.ts';
import { BoardError } from './board.ts';
import type { Database } from './database.types.ts';

export type GrantAction = Database['public']['Enums']['grant_action'];
export type Grant = Pick<
  Database['public']['Tables']['mcp_grants']['Row'],
  'client_id' | 'client_name' | 'workspace_id' | 'actions' | 'created_at'
> & { workspace: { name: string } | null };

export async function listGrants(db: Db): Promise<Grant[]> {
  const { data, error } = await db
    .from('mcp_grants')
    .select('client_id, client_name, workspace_id, actions, created_at, workspace:workspaces(name)')
    .order('created_at');
  if (error) throw new BoardError(`list connections: ${error.message}`);
  return data;
}

/** One of the person's clients as Connections dates it; times are ISO strings, null when unknown. */
export type ClientUse = {
  client_id: string;
  /** Its registered redirect URIs, comma-separated as Supabase stores them. */
  redirect_uris: string | null;
  connected_at: string | null;
  last_used_at: string | null;
};

/** When each client holding a grant of the person's was connected and last used; web only. */
export async function listClientUse(db: Db): Promise<ClientUse[]> {
  const { data, error } = await db.rpc('connected_clients');
  if (error) throw new BoardError(`list connections: ${error.message}`);
  return data as ClientUse[];
}

/** The consent page's write: exactly these workspaces and actions, any earlier grant replaced. */
export async function setClientGrants(
  db: Db,
  grant: { clientId: string; clientName: string; workspaceIds: string[]; actions: GrantAction[] },
): Promise<void> {
  const { error } = await db.rpc('set_client_grants', {
    client: grant.clientId,
    client_name: grant.clientName,
    workspaces: grant.workspaceIds,
    actions: grant.actions,
  });
  if (error) throw new BoardError(`authorize: ${error.message}`);
}

/**
 * Cuts a client off. The grant rows go first: RLS refuses the client at its next query,
 * whatever tokens it holds. Then Supabase's own consent, which ends its refresh tokens.
 */
export async function revokeClient(db: Db, clientId: string): Promise<void> {
  const { error } = await db.from('mcp_grants').delete().eq('client_id', clientId);
  if (error) throw new BoardError(`revoke: ${error.message}`);
  const revoked = await db.auth.oauth.revokeGrant({ clientId });
  if (revoked.error) throw new BoardError(`revoke: ${revoked.error.message}`);
}

/**
 * Connections' edit: the client keeps exactly these workspaces, each with its own actions, and
 * loses the rest. A removed action stops working at the client's next query, as revoking does.
 */
export async function editClientGrants(
  db: Db,
  clientId: string,
  grants: { workspaceId: string; actions: GrantAction[] }[],
): Promise<void> {
  const { error } = await db.rpc('edit_client_grants', {
    client: clientId,
    grants: grants.map((g) => ({ workspace: g.workspaceId, actions: g.actions })),
  });
  if (error) throw new BoardError(`change grants: ${error.message}`);
}
