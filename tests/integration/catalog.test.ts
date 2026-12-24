// Database-wide guards read from Postgres's catalogue, so a new table, view, function or
// policy that breaks a rule fails here without a test of its own. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { DB_URL, userClient } from './oauth-fixture.ts';

/**
 * What `anon` may run: the GitHub App's ingest functions, each gated by the ingest secret
 * (compared by hash inside the function) in place of a token.
 */
const ANON_EXECUTABLE = [
  'github_checks(text,bigint,bigint,text,timestamp with time zone,integer,integer,integer)',
  'github_done(text,uuid,text)',
  'github_installation(text,bigint,text,text,text,jsonb)',
  'github_name_resolved(text,uuid,text,text,bigint)',
  'github_pr_gone(text,bigint,bigint,bigint)',
  'github_pr_status(text,bigint,bigint,text,text,bigint,pr_state,text,timestamp with time zone)',
  'github_seen(text,uuid)',
  'github_verified(text,uuid,jsonb)',
  'github_wants_checks(text,bigint,bigint,text)',
];

/** Tables whose guard trigger refuses an empty row before RLS is checked. */
const GUARDED_BEFORE_RLS = [
  'card_claims',
  'card_dependencies',
  'card_labels',
  'cards',
  'checklist_items',
  'mcp_grants',
];

/** The schemas the project writes: `public` is exposed through PostgREST, `private` is not. */
const OWN_SCHEMAS = ['public', 'private'];

describe.skipIf(process.env.PUNAISE_DB !== '1')('database catalogue', () => {
  let db: SQL;
  beforeAll(() => {
    db = new SQL(DB_URL);
  });
  afterAll(() => db.close());

  // Enabled, not forced: the guard and stamp triggers and the security definer functions run as
  // the tables' owner and must see every row; clients never connect as the owner.
  test('every table in public has row level security enabled', async () => {
    const tables = await db`select c.relname as name, c.relrowsecurity as rls from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`;
    expect(tables.length).toBeGreaterThan(20);
    expect(tables.filter((t: { rls: boolean }) => !t.rls).map((t: { name: string }) => t.name)).toEqual([]);
  });

  test("every view in public runs with the caller's rights, so the tables' RLS applies through it", async () => {
    const views = await db`select c.relname as name, coalesce(c.reloptions, '{}') as options from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('v', 'm') order by 1`;
    expect(views.length).toBeGreaterThan(0);
    const unsafe = views.filter(
      (v: { options: string[] }) => !v.options.some((o) => /^security_invoker=(true|on|yes|1)$/i.test(o)),
    );
    expect(unsafe.map((v: { name: string }) => v.name)).toEqual([]);
  });

  test('every security definer function sets an empty search_path', async () => {
    const definers = await db`select p.oid::regprocedure::text as name, coalesce(p.proconfig, '{}') as config
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and n.nspname = any(${OWN_SCHEMAS}) order by 1`;
    expect(definers.length).toBeGreaterThan(50);
    const loose = definers.filter((f: { config: string[] }) => !f.config.includes('search_path=""'));
    expect(loose.map((f: { name: string }) => f.name)).toEqual([]);
  });

  // Supabase grants EXECUTE on every new public function to anon by default, so a migration
  // that forgets its revoke shows up here. A function in a schema anon cannot use is not callable.
  test('the functions anon can execute are exactly the GitHub ingest allowlist', async () => {
    const callable = await db`select p.oid::regprocedure::text as name from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = any(${OWN_SCHEMAS})
        and has_function_privilege('anon', p.oid, 'EXECUTE')
        and has_schema_privilege('anon', n.oid, 'USAGE')
      order by 1`;
    expect(callable.map((f: { name: string }) => f.name)).toEqual(ANON_EXECUTABLE);
  });

  test('no policy lets anon, or every role, write', async () => {
    const policies = await db`select tablename || '.' || policyname as name from pg_policies
      where schemaname = 'public' and ('anon' = any(roles) or 'public' = any(roles))
        and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')`;
    expect(policies.map((p: { name: string }) => p.name)).toEqual([]);
  });

  // The behaviour behind the guards above, through the API, for an empty row. Where a guard
  // trigger runs before RLS it refuses first (P0001), so those tables are pinned by name: on
  // them, the catalogue tests above are what holds RLS. Every other table, a new one included,
  // must be refused by RLS or the table grants themselves (42501).
  test("anon's insert into every public table is refused", async () => {
    const tables: { name: string }[] = await db`select c.relname as name from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`;
    const anon = userClient();
    const outcomes = Object.fromEntries(
      await Promise.all(
        tables.map(async ({ name }) => {
          const { error } = await anon.from(name as never).insert({} as never);
          return [name, error?.code ?? 'accepted'] as const;
        }),
      ),
    );
    const expected = Object.fromEntries(
      tables.map(({ name }) => [name, GUARDED_BEFORE_RLS.includes(name) ? 'P0001' : '42501']),
    );
    expect(outcomes).toEqual(expected);
  });
});
