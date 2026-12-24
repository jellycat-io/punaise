// Removes what an end-to-end run left in the local database: every account under @e2e.test, the
// workspaces they belong to, Auth's audit rows naming them, and the OAuth clients they registered.
import { SQL } from 'bun';
import { DB_URL } from '../integration/oauth-fixture.ts';

const db = new SQL(DB_URL);
try {
  await db.begin(async (tx) => {
    const users = (await tx`select id from auth.users where email like '%@e2e.test'`).map((u: { id: string }) => u.id);
    await tx`delete from public.workspaces w where exists (
      select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = any(${users}::uuid[]))`;
    await tx`delete from auth.audit_log_entries a where a.payload ->> 'actor_id' = any(${users}::text[])
      or a.payload -> 'traits' ->> 'user_id' = any(${users}::text[])`;
    await tx`delete from auth.oauth_clients where client_name like 'E2E %'`;
    await tx`delete from auth.users where id = any(${users}::uuid[])`;
  });
} finally {
  await db.close();
}
