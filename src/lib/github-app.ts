// The web's side of the GitHub App: whether this server has one, and asking it to read a card's or
// a workspace's pull requests again. The App writes the status; the board reloads on its signal.
import { t } from 'i18next';
import { supabase } from '@/lib/supabase.ts';
import { ShownError } from './errors.ts';

/** The App's URL name, or undefined where the App is not set up. */
export const GITHUB_APP_SLUG = import.meta.env.VITE_GITHUB_APP_SLUG;

/** The signed-in person's token for the App's routes. */
export async function sessionToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ShownError(t('signIn.signedOut'));
  return token;
}

/** Asks the App to read the links again; best effort, since the status is a nicety. */
export async function askGithubRefresh(target: { card: string } | { workspace: string }): Promise<void> {
  if (!GITHUB_APP_SLUG) return;
  try {
    await fetch('/github/refresh', {
      method: 'POST',
      headers: { authorization: `Bearer ${await sessionToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify(target),
    });
  } catch {
    // Offline or signed out: the status stays as it was.
  }
}
