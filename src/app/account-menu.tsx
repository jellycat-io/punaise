// The account menu at the sidebar's foot: the person's avatar, name and email open Account,
// Connections, the language and Sign out. The theme control stays in the header (docs/decisions.md,
// "The account menu").
import type { Session } from '@supabase/supabase-js';
import { ChevronsUpDown, Keyboard, LogOut, Plug, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MemberAvatar } from '@/components/member-avatar.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Profile } from '@/db/board.ts';
import { notifyError } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { LOCALES, type Locale } from '@/i18n/locale.ts';
import { LANGUAGE_NAMES, switchLocale } from './language.ts';
import { AppLink } from './link.tsx';
import { useLocale } from './navigation.ts';
import { openOverlay } from './shortcuts.ts';

export function AccountMenu({ session, profile }: { session: Session; profile: Profile | null }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { isMobile, state, setOpenMobile } = useSidebar();
  // Controlled so a link item closes the menu in its own click, before the new page takes focus.
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    setOpenMobile(false);
  };

  const email = session.user.email ?? '';
  const name = profile?.display_name || email || t('account.yourAccount');

  // The button's name is its visible text, the name and email; collapsed to the rail, the
  // tooltip shows the name, so what is seen stays part of what is read.
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <Tooltip disabled={state !== 'collapsed' || isMobile}>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  render={<SidebarMenuButton ref={trigger} size="lg" className="data-popup-open:bg-sidebar-accent" />}
                />
              }
            >
              <MemberAvatar name={name} avatarUrl={profile?.avatar_url} />
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate font-medium">{name}</span>
                {email && email !== name && <span className="truncate text-xs text-muted-foreground">{email}</span>}
              </span>
              <ChevronsUpDown aria-hidden="true" className="ml-auto" />
            </TooltipTrigger>
            <TooltipContent side="right" hidden={state !== 'collapsed' || isMobile}>
              {name}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent side={isMobile ? 'top' : 'right'} align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-sm font-normal text-foreground">
                <span className="block truncate font-medium">{name}</span>
                {email && email !== name && <span className="block truncate text-muted-foreground">{email}</span>}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLinkItem render={<AppLink to="/account" onClick={close} />}>
                <UserRound aria-hidden="true" /> {t('account.account')}
              </DropdownMenuLinkItem>
              <DropdownMenuLinkItem render={<AppLink to="/connections" onClick={close} />}>
                <Plug aria-hidden="true" /> {t('account.connections')}
              </DropdownMenuLinkItem>
              <DropdownMenuItem
                onClick={() => {
                  close();
                  // The item goes with the menu: the sheet gives focus back to the menu's button.
                  openOverlay('shortcuts', trigger.current);
                }}
              >
                <Keyboard aria-hidden="true" /> {t('account.shortcuts')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('language.label')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={locale}
                onValueChange={(value: Locale) => {
                  close();
                  void switchLocale(value);
                }}
              >
                {LOCALES.map((l) => (
                  <DropdownMenuRadioItem key={l} value={l} lang={l}>
                    {LANGUAGE_NAMES[l]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() =>
                void supabase.auth.signOut().then(({ error }) => {
                  if (error) notifyError(t('account.signOutFailed'));
                })
              }
            >
              <LogOut aria-hidden="true" /> {t('account.signOut')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
