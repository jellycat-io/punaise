// A profile against local Supabase (`bun run test:db`): what linking a GitHub identity to an
// account first opened by magic link fills in, and what it leaves alone. Skipped unless PUNAISE_DB=1.
import { SQL } from 'bun';
import { afterEach, describe, expect, test } from 'bun:test';
import { myProfile } from '../../src/db/profile.ts';
import { DB_URL, cleanUp, testUser } from './oauth-fixture.ts';

const AVATAR = 'https://avatars.githubusercontent.com/u/1?v=4';
const GITHUB = { user_name: 'salty-max', full_name: 'Max', avatar_url: AVATAR, provider_id: '1', sub: '1' };

/**
 * What Supabase Auth writes when it links a GitHub identity to an existing user, in one
 * transaction (auth v2.200.0, `internal/api/external.go`, the LinkAccount case): a new
 * `auth.identities` row, then the identity's data merged into `raw_user_meta_data`.
 */
async function linkGitHub(userId: string) {
  const db = new SQL(DB_URL);
  try {
    await db.begin(async (tx) => {
      await tx`insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
        values ('1', ${userId}, ${GITHUB}, 'github', now())`;
      await tx`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || ${GITHUB}::jsonb
        where id = ${userId}`;
    });
  } finally {
    await db.close();
  }
}

describe.skipIf(process.env.PUNAISE_DB !== '1')('profile', () => {
  afterEach(cleanUp);

  test('linking GitHub fills the name and avatar of a magic-link account', async () => {
    const max = await testUser('max', {});
    expect(await myProfile(max.db, max.id)).toMatchObject({
      display_name: max.email.split('@')[0],
      avatar_url: null,
    });

    await linkGitHub(max.id);
    expect(await myProfile(max.db, max.id)).toMatchObject({ display_name: 'salty-max', avatar_url: AVATAR });
  });

  test('linking GitHub keeps a name and avatar the person set', async () => {
    const max = await testUser('max', {});
    const mine = { display_name: 'Max B', avatar_url: 'https://avatars.githubusercontent.com/u/2' };
    const { error } = await max.db.from('profiles').update(mine).eq('id', max.id);
    expect(error).toBeNull();

    await linkGitHub(max.id);
    expect(await myProfile(max.db, max.id)).toMatchObject(mine);
  });

  test('a later GitHub sign-in does not put back an avatar the person cleared', async () => {
    const max = await testUser('max', GITHUB);
    expect(await myProfile(max.db, max.id)).toMatchObject({ display_name: 'salty-max', avatar_url: AVATAR });
    const { error } = await max.db.from('profiles').update({ avatar_url: null }).eq('id', max.id);
    expect(error).toBeNull();

    // A sign-in after GitHub changed the picture: Auth merges the identity's data again.
    const db = new SQL(DB_URL);
    try {
      await db`update auth.users set raw_user_meta_data = raw_user_meta_data || ${{ avatar_url: `${AVATAR}&new` }}::jsonb
        where id = ${max.id}`;
    } finally {
      await db.close();
    }
    expect(await myProfile(max.db, max.id)).toMatchObject({ display_name: 'salty-max', avatar_url: null });
  });

  test('the backfill fills a profile whose GitHub metadata came before the fix', async () => {
    const max = await testUser('max', {});
    const db = new SQL(DB_URL);
    try {
      // The metadata as an earlier link left it, with no trigger to copy it to the profile.
      await db.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update auth.users set raw_user_meta_data = raw_user_meta_data || ${GITHUB}::jsonb where id = ${max.id}`;
      });
      expect(await myProfile(max.db, max.id)).toMatchObject({ avatar_url: null });
      // The migration's backfill statement; a second run leaves the row untouched (same xmin).
      const backfill = () => db`select private.fill_profile(u.id, u.email, u.raw_user_meta_data) from auth.users u`;
      const version = async () =>
        ((await db`select xmin::text as v from public.profiles where id = ${max.id}`)[0] as { v: string }).v;
      await backfill();
      const first = await version();
      await backfill();
      expect(await version()).toBe(first);
    } finally {
      await db.close();
    }
    expect(await myProfile(max.db, max.id)).toMatchObject({ display_name: 'salty-max', avatar_url: AVATAR });
  });
});
