// The signed-in person's own profile row, for the header's account menu.
import type { Db, Profile } from './board.ts';
import { BoardError } from './board.ts';

export async function myProfile(db: Db, userId: string): Promise<Profile | null> {
  const { data, error } = await db
    .from('profiles')
    .select('id, display_name, avatar_url')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new BoardError(`profile: ${error.message}`);
  return data;
}
