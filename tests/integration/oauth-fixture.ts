// Drives Supabase's OAuth 2.1 server headlessly, as an MCP client would with a browser:
// register (DCR), authorize, approve as the signed-in user, exchange the code (PKCE).
import { SQL } from 'bun';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { setClientGrants, type AccountAction, type GrantAction } from '../../src/db/grants.ts';

export const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
export const DB_URL = process.env.SUPABASE_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
export const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const REDIRECT = 'http://127.0.0.1:9/callback';

const b64url = (bytes: ArrayBuffer | Uint8Array): string =>
  Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64url');

export function userClient(accessToken?: string): SupabaseClient {
  return createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}),
  });
}

let cachedStatus: Record<string, string | undefined> | undefined;

/**
 * One key of the local stack's `supabase status`, read once rather than kept in the
 * repository: the command takes about a second.
 */
function localStatus(key: 'SECRET_KEY' | 'JWT_SECRET'): string {
  cachedStatus ??= JSON.parse(
    Bun.spawnSync(['supabase', 'status', '-o', 'json'], { stderr: 'ignore' }).stdout.toString() || '{}',
  ) as Record<string, string | undefined>;
  const value = cachedStatus[key];
  if (!value) throw new Error(`\`supabase status\` gave no ${key}: is local Supabase running?`);
  return value;
}

const secretKey = (): string => process.env.SUPABASE_SECRET_KEY ?? localStatus('SECRET_KEY');

/** The local stack's legacy HS256 signing secret, which its Auth still accepts beside its ES256 key. */
export const jwtSecret = (): string => process.env.SUPABASE_JWT_SECRET ?? localStatus('JWT_SECRET');

/** One base64url JSON part of a JWT. */
export const jwtPart = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A JWT over `payload`, signed HS256 with `key`. */
export async function signHs256(payload: Record<string, unknown>, key: string): Promise<string> {
  const signed = `${jwtPart({ alg: 'HS256', typ: 'JWT' })}.${jwtPart(payload)}`;
  const hmac = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return `${signed}.${b64url(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(signed)))}`;
}

export const adminClient = (): SupabaseClient =>
  createClient(SUPABASE_URL, secretKey(), { auth: { persistSession: false } });

/**
 * What the tests created in the shared local database, removed by `cleanUp` after each test.
 * Shared by every file in the run: create users and clients inside a test, never in `beforeAll`
 * or a concurrent test, or another test's cleanup deletes them.
 */
const createdIds = { users: new Set<string>(), clients: new Set<string>(), installations: new Set<number>() };

/**
 * Removes every user and OAuth client created since the last cleanup, with the workspaces those
 * users belong to and Auth's audit rows naming them, in one transaction. The local database is
 * also the developer's, so a test leaves nothing behind. SQL rather than the admin API: the API
 * only soft-deletes an OAuth client, and workspaces do not cascade from their members.
 */
export async function cleanUp(): Promise<void> {
  const users = [...createdIds.users];
  const clients = [...createdIds.clients];
  const installations = [...createdIds.installations];
  if (users.length === 0 && clients.length === 0 && installations.length === 0) return;
  const db = new SQL(DB_URL);
  try {
    await db.begin(async (tx) => {
      await tx`delete from public.workspaces w where exists (
        select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = any(${users}::uuid[]))`;
      await tx`delete from auth.audit_log_entries a where a.payload ->> 'actor_id' = any(${users}::text[])
        or a.payload -> 'traits' ->> 'user_id' = any(${users}::text[])`;
      await tx`delete from auth.users u where u.id = any(${users}::uuid[])`;
      await tx`delete from auth.oauth_clients c where c.id = any(${clients}::uuid[])`;
      await tx`delete from public.github_installations i where i.id = any(${installations}::bigint[])`;
    });
  } finally {
    await db.close();
  }
  // Only once committed: after a failed cleanup the next test's cleanup tries these ids again.
  for (const id of users) createdIds.users.delete(id);
  for (const id of clients) createdIds.clients.delete(id);
  for (const id of installations) createdIds.installations.delete(id);
}

/**
 * The ingest secret the local stack uses, for the tests and for local development alike: the
 * GitHub App's functions take it in place of a token. Production's lives in Vercel only.
 */
export const GITHUB_INGEST_SECRET = process.env.GITHUB_INGEST_SECRET ?? 'local-github-ingest-secret-not-for-production';

/** Stores the local ingest secret's hash, as the owner does once in production's SQL editor. */
export async function useIngestSecret(): Promise<void> {
  const db = new SQL(DB_URL);
  try {
    await db`select private.set_github_ingest_secret(${GITHUB_INGEST_SECRET})`;
  } finally {
    await db.close();
  }
}

/** A GitHub id no real installation or repository in the local database uses. */
export const githubId = (): number => 9_000_000_000 + Math.floor(Math.random() * 900_000_000);

export type GithubRepo = { id: number; owner: string; name: string };

/** An installation as its `installation.created` delivery reports it, removed by `cleanUp`. */
export async function githubInstallation(repos: GithubRepo[], account = 'salty-max'): Promise<number> {
  const id = githubId();
  createdIds.installations.add(id);
  const { error } = await userClient().rpc('github_installation', {
    secret: GITHUB_INGEST_SECRET,
    installation: id,
    action: 'created',
    account,
    account_type: 'User',
    repos,
  });
  if (error) throw error;
  return id;
}

/**
 * A workspace covering some of an installation's repositories, as a verified link by `linkedBy`
 * leaves it: written straight to the tables, for tests of what coverage allows.
 */
export async function coverRepos(workspaceId: string, installationId: number, linkedBy: string, repoIds: number[]) {
  const db = new SQL(DB_URL);
  try {
    await db.begin(async (tx) => {
      await tx`insert into public.workspace_github_installations (workspace_id, installation_id, linked_by)
        values (${workspaceId}, ${installationId}, ${linkedBy}) on conflict do nothing`;
      await tx`insert into public.workspace_github_repos (workspace_id, installation_id, repo_id)
        select ${workspaceId}, ${installationId}, unnest(${repoIds}::bigint[])`;
    });
  } finally {
    await db.close();
  }
}

/**
 * A fresh confirmed user and its web session's client, signed in by magic link (the app's
 * password sign-in is refused by the auth hook). `metadata` is the sign-in metadata the user is
 * created with: a provider's name by default, `{}` for someone who only ever used the magic link.
 */
export async function testUser(
  name: string,
  metadata: Record<string, unknown> = { user_name: name },
): Promise<{ id: string; email: string; token: string; db: SupabaseClient }> {
  const admin = adminClient();
  const email = `${name}-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const created = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: metadata });
  if (created.error) throw created.error;
  createdIds.users.add(created.data.user.id);
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const db = userClient();
  const signed = await db.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
  if (signed.error || !signed.data.session) throw signed.error ?? new Error('no session from the magic link');
  return { id: created.data.user.id, email, token: signed.data.session.access_token, db };
}

/** Registers an OAuth client the way Claude Code or Codex does on first connect. */
export async function registerClient(name: string): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/oauth/clients/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  });
  if (!res.ok) throw new Error(`register ${res.status}: ${await res.text()}`);
  const clientId = ((await res.json()) as { client_id: string }).client_id;
  createdIds.clients.add(clientId);
  return clientId;
}

/**
 * The authorization-code flow up to the consent page: returns the authorization id the
 * consent page receives, and finishes the flow once `approve` has run.
 */
export async function authorize(
  clientId: string,
  userDb: SupabaseClient,
  beforeApprove?: (authorizationId: string) => Promise<void>,
): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const url = new URL(`${SUPABASE_URL}/auth/v1/oauth/authorize`);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'test',
    scope: 'openid email profile',
  }).toString();
  const res = await fetch(url, { redirect: 'manual' });
  const consent = res.headers.get('location');
  if (!consent) throw new Error(`authorize ${res.status}: ${await res.text()}`);
  const authorizationId = new URL(consent).searchParams.get('authorization_id');
  if (!authorizationId) throw new Error(`no authorization_id in ${consent}`);
  // Reading the details binds the authorization to the signed-in user: Supabase answers
  // "authorization not found" to an approve that skips it, so the consent page always reads first.
  const details = await userDb.auth.oauth.getAuthorizationDetails(authorizationId);
  if (details.error) throw details.error;
  await beforeApprove?.(authorizationId);
  const approved = await userDb.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true });
  if (approved.error) throw approved.error;
  const code = new URL(approved.data.redirect_url).searchParams.get('code');
  if (!code) throw new Error(`no code in ${approved.data.redirect_url}`);
  const token = await fetch(`${SUPABASE_URL}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  if (!token.ok) throw new Error(`token ${token.status}: ${await token.text()}`);
  return ((await token.json()) as { access_token: string }).access_token;
}

/** Makes a user a plain member of a workspace: there is no invitation flow yet, so the admin key does it. */
export async function join(workspaceId: string, userId: string): Promise<void> {
  const { error } = await adminClient().from('memberships').insert({ workspace_id: workspaceId, user_id: userId });
  if (error) throw error;
}

/**
 * A client registered as `name` and authorized by the user through the consent page's own write
 * (`setClientGrants`), granted `actions` on `workspaces` and `account` on the person's account: its
 * id and access token.
 */
export async function consentedClient(
  user: { db: SupabaseClient },
  name: string,
  workspaces: string | string[],
  actions: GrantAction[],
  account: AccountAction[] = [],
): Promise<{ clientId: string; token: string }> {
  const clientId = await registerClient(name);
  const workspaceIds = Array.isArray(workspaces) ? workspaces : [workspaces];
  const token = await authorize(clientId, user.db, () =>
    setClientGrants(user.db, { clientId, clientName: name, workspaceIds, actions, account }),
  );
  return { clientId, token };
}

/**
 * An MCP client of the user's, named Claude Code, granted `actions` on one workspace: by default
 * every action the consent page ticked before board management existed.
 */
export async function grantedClient(
  user: { db: SupabaseClient },
  workspaceId: string,
  actions: GrantAction[] = ['read', 'comment', 'manage_cards', 'create'],
): Promise<SupabaseClient> {
  return userClient((await consentedClient(user, 'Claude Code', workspaceId, actions)).token);
}

export function claims(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString()) as Record<string, unknown>;
}

/**
 * Two raw connections acting as `user`, on the web or through `clientId` (RLS, triggers and
 * `auth.uid()` as PostgREST sets them), so a test decides how two transactions interleave. `open`
 * takes another client, or null for the web, when the two differ.
 */
export async function twoSessions(user: { id: string }, clientId?: string) {
  const sql = new SQL(DB_URL, { max: 2 });
  const open = async (through: string | null = clientId ?? null) => {
    const token = JSON.stringify({ sub: user.id, role: 'authenticated', ...(through ? { client_id: through } : {}) });
    const tx = await sql.reserve();
    await tx`begin`;
    await tx`select set_config('request.jwt.claims', ${token}, true)`;
    await tx`set local role authenticated`;
    return tx;
  };
  return { sql, open };
}

/** Whether a promise is still pending after `ms`: it waits on a lock. */
export const stillWaiting = (p: Promise<unknown>, ms = 300) =>
  Promise.race([
    p.then(
      () => false,
      () => false,
    ),
    new Promise<boolean>((r) => setTimeout(() => r(true), ms)),
  ]);
