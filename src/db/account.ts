// A person's own data: the export and the account deletion. Both are Postgres functions that
// refuse an MCP client's token, so only the web session reaches them.
import type { Db } from './board.ts';
import { BoardError } from './board.ts';
import type { Json } from './database.types.ts';

/** Everything Punaise holds about the signed-in user, as one JSON document. */
export async function exportMyData(db: Db): Promise<Json> {
  const { data, error } = await db.rpc('export_my_data');
  if (error) throw new BoardError(`export: ${error.message}`);
  return data;
}

/**
 * Deletes the signed-in user's account: workspaces they alone belong to go entirely; in shared
 * ones their cards and comments stay, attributed to no one. The session ends with it.
 */
export async function deleteMyAccount(db: Db): Promise<void> {
  const { error } = await db.rpc('delete_my_account');
  if (error) throw new BoardError(`delete account: ${error.message}`);
}
