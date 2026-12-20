// The header's account menu: the person's avatar opens their name and email, Account,
// Connections and Sign out. The theme control stays in the header (docs/decisions.md,
// "The account menu").
import type { Session } from '@supabase/supabase-js';
import { LogOut, Plug, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Profile } from '@/db/board.ts';
import { myProfile } from '@/db/profile.ts';
import { githubAvatar, initials } from '@/domain/avatar.ts';
import { supabase } from '@/lib/supabase.ts';
import { AppLink } from './link.tsx';

export function AccountMenu({ session }: { session: Session }) {
  // Kept with the id it belongs to, so another account's profile never shows while one loads.
  const [loaded, setLoaded] = useState<{ id: string; profile: Profile | null } | null>(null);
  const profile = loaded?.id === session.user.id ? loaded.profile : null;
  // Controlled so a link item closes the menu in its own click, before the new page takes focus.
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEffect(() => {
    // The menu still works without the profile: the email names the person and initials stand in.
    const id = session.user.id;
    let current = true;
    myProfile(supabase, id).then(
      (p) => current && setLoaded({ id, profile: p }),
      () => current && setLoaded({ id, profile: null }),
    );
    return () => {
      current = false;
    };
  }, [session.user.id]);

  const email = session.user.email ?? '';
  const name = profile?.display_name || email || 'Your account';
  const avatar = githubAvatar(profile?.avatar_url);
  const letters = initials(name);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" className="rounded-full" aria-label={`Account menu, ${name}`} />}
      >
        <Avatar>
          {avatar && <AvatarImage src={avatar} alt="" referrerPolicy="no-referrer" />}
          <AvatarFallback>{letters ?? <UserRound className="size-4" aria-hidden="true" />}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-sm font-normal text-foreground">
            <span className="block truncate font-medium">{name}</span>
            {email && email !== name && <span className="block truncate text-muted-foreground">{email}</span>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLinkItem render={<AppLink to="/account" onClick={close} />}>
            <UserRound aria-hidden="true" /> Account
          </DropdownMenuLinkItem>
          <DropdownMenuLinkItem render={<AppLink to="/connections" onClick={close} />}>
            <Plug aria-hidden="true" /> Connections
          </DropdownMenuLinkItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void supabase.auth.signOut()}>
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
