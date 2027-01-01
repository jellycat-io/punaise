// Switching language: on an app page in place, the address and history untouched; on a public
// page to its twin under `/fr`, in place of the current entry. Either way the choice is stored.
import { describe, expect, test } from 'bun:test';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auth, ME } from './fake-backend.ts';
import type { Session } from '@supabase/supabase-js';

const { AccountMenu } = await import('@/app/account-menu.tsx');
const { LanguageControl } = await import('@/app/language-control.tsx');
const { SidebarProvider } = await import('@/components/ui/sidebar');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { go, setAppLocale } = await import('@/app/navigation.ts');
const { LOCALE_KEY } = await import('@/i18n/locale.ts');

describe('language switch', () => {
  test('on an app page, the account menu switches the language in place', async () => {
    const user = userEvent.setup();
    setAppLocale('en');
    go('/connections');
    const entries = history.length;
    render(
      <TooltipProvider>
        <SidebarProvider>
          <AccountMenu session={auth.session as unknown as Session} profile={ME} />
        </SidebarProvider>
      </TooltipProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Max/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Français' }));
    await waitFor(() => expect(document.documentElement.lang).toBe('fr'));
    expect(location.pathname).toBe('/connections');
    expect(history.length).toBe(entries);
    expect(localStorage.getItem(LOCALE_KEY)).toBe('fr');
    await user.click(screen.getByRole('button', { name: /Max/ }));
    expect(await screen.findByRole('menuitem', { name: 'Connexions' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Français' })).toHaveAttribute('aria-checked', 'true');
  });

  test('on a public page, the header control moves `/` to `/fr`, replacing the entry', async () => {
    const user = userEvent.setup();
    go('/?from=test');
    const entries = history.length;
    render(<LanguageControl />);
    const english = screen.getByRole('link', { name: 'EN English' });
    expect(english).toHaveAttribute('aria-current', 'true');
    const french = screen.getByRole('link', { name: 'FR Français' });
    expect(french).toHaveAttribute('href', '/fr?from=test');
    await user.click(french);
    await waitFor(() => expect(location.pathname).toBe('/fr'));
    expect(location.search).toBe('?from=test');
    expect(history.length).toBe(entries);
    expect(localStorage.getItem(LOCALE_KEY)).toBe('fr');
    expect(screen.getByRole('link', { name: 'FR Français' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: 'EN English' })).toHaveAttribute('href', '/?from=test');
  });

  test('on an app page with no account menu, the header control is two buttons that switch in place', async () => {
    const user = userEvent.setup();
    setAppLocale('en');
    go('/oauth/consent?authorization_id=1');
    const entries = history.length;
    render(<LanguageControl />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByRole('button', { name: 'EN English' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'FR Français' }));
    await waitFor(() => expect(document.documentElement.lang).toBe('fr'));
    expect(location.pathname + location.search).toBe('/oauth/consent?authorization_id=1');
    expect(history.length).toBe(entries);
    expect(localStorage.getItem(LOCALE_KEY)).toBe('fr');
    expect(screen.getByRole('button', { name: 'FR Français' })).toHaveAttribute('aria-pressed', 'true');
  });
});
