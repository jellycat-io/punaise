// The signed-in person's profile, loaded once for the shell rather than by the account menu,
// which remounts each time the sidebar's sheet opens.
import { useQuery } from '@tanstack/react-query';
import type { Profile } from '@/db/board.ts';
import { myProfile } from '@/db/profile.ts';
import { supabase } from '@/lib/supabase.ts';
import { keys } from '@/query/keys.ts';

export function useMyProfile(userId: string | null): Profile | null {
  // Under the person's own key, so another account's profile never shows while one loads.
  const query = useQuery({
    queryKey: keys.profile(userId ?? ''),
    // Without the profile the menu still works: the email names the person and initials stand in.
    queryFn: () => myProfile(supabase, userId ?? '').catch(() => null),
    enabled: !!userId,
  });
  return userId ? (query.data ?? null) : null;
}
