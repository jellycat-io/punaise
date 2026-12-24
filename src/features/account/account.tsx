import { forgetWorkspace } from '@/app/last-workspace.ts';
import type { Session } from '@supabase/supabase-js';
import { Download } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { navigate } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { deleteMyAccount, exportMyData } from '@/db/account.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';

/** Saves `data` as a JSON file through the browser's own download. */
function download(data: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked once the click has handed the file over: some browsers cancel a download whose URL
  // is revoked in the same task.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Your own data: export all of it, or delete the account. */
export function Account({ session }: { session: Session }) {
  const email = session.user.email ?? '';
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = { confirm: useId(), hint: useId(), error: useId() };
  const confirmed = email !== '' && confirmation.trim().toLowerCase() === email.toLowerCase();
  useTitle('Account');

  async function exportData() {
    try {
      download(await exportMyData(supabase), `punaise-data-${new Date().toISOString().slice(0, 10)}.json`);
      setError(null);
      notifySuccess('Your data is downloaded.');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteMyAccount(supabase);
      forgetWorkspace(session.user.id);
      // The server-side session went with the user, so Auth answers this 403; supabase-js clears
      // the browser's copy of the session all the same.
      await supabase.auth.signOut({ scope: 'local' });
      navigate('/');
      notifySuccess('Your account is deleted.');
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-8 px-4 py-10">
      <div>
        <h1 className="text-lg font-semibold">Account</h1>
        <p className="text-sm text-muted-foreground">Signed in as {email}.</p>
      </div>
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">Your data</h2>
        <p className="text-sm text-muted-foreground">
          One JSON file with your account, its sign-in identities and sessions, your memberships, and every card,
          comment, activity entry and client authorization you are the author of.
        </p>
        <Button variant="outline" onClick={() => void exportData()}>
          <Download /> Export my data
        </Button>
      </section>

      <section className="space-y-3 rounded-xl border border-destructive/40 p-4">
        <h2 className="font-medium">Delete my account</h2>
        <ul id={ids.hint} className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Workspaces only you belong to are deleted, with all their cards and comments.</li>
          <li>
            In workspaces shared with others, your cards and comments stay, shown as written by a deleted user, and the
            longest-standing member becomes the owner.
          </li>
          <li>Cards assigned to you are left with no one assigned.</li>
          <li>
            Every MCP client you authorized loses its access, and the sign-in service&apos;s log of your account goes.
          </li>
          <li>This cannot be undone.</li>
        </ul>
        <form className="space-y-2" onSubmit={(e) => void deleteAccount(e)}>
          <Label htmlFor={ids.confirm}>Type your email address to confirm</Label>
          <Input
            id={ids.confirm}
            type="email"
            autoComplete="off"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            aria-describedby={error ? `${ids.hint} ${ids.error}` : ids.hint}
            placeholder={email}
          />
          <Button type="submit" variant="destructive" disabled={busy || !confirmed}>
            Delete my account
          </Button>
        </form>
      </section>
    </div>
  );
}
