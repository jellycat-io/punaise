// The signed-in person's profile, loaded once for the shell rather than by the account menu,
// which remounts each time the sidebar's sheet opens.
import { useEffect, useState } from 'react';
import type { Profile } from '@/db/board.ts';
import { myProfile } from '@/db/profile.ts';
import { supabase } from '@/lib/supabase.ts';

export function useMyProfile(userId: string | null): Profile | null {
  // Kept with the id it belongs to, so another account's profile never shows while one loads.
  const [loaded, setLoaded] = useState<{ id: string; profile: Profile | null } | null>(null);
  useEffect(() => {
    if (!userId) return;
    // Without the profile the menu still works: the email names the person and initials stand in.
    let current = true;
    myProfile(supabase, userId).then(
      (p) => current && setLoaded({ id: userId, profile: p }),
      () => current && setLoaded({ id: userId, profile: null }),
    );
    return () => {
      current = false;
    };
  }, [userId]);
  return userId && loaded?.id === userId ? loaded.profile : null;
}
