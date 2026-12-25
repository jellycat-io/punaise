import { forgetWorkspace } from '@/app/last-workspace.ts';
import type { Session } from '@supabase/supabase-js';
import { Download } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { navigate } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { deleteMyAccount, exportMyData } from '@/db/account.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { TokenCounts } from './token-counts.tsx';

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
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const email = session.user.email ?? '';
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const ids = { confirm: useId(), hint: useId(), error: useId() };
  const confirmed = email !== '' && confirmation.trim().toLowerCase() === email.toLowerCase();
  useTitle(t('account.title'));

  async function exportData() {
    try {
      download(await exportMyData(supabase), `punaise-data-${new Date().toISOString().slice(0, 10)}.json`);
      setError(null);
      notifySuccess(t('account.exported'));
    } catch (e) {
      setError(sayError(e));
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
      notifySuccess(t('account.deleted'));
    } catch (e) {
      setBusy(false);
      setError(sayError(e));
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-8 px-4 py-10">
      <div>
        <h1 ref={title} tabIndex={-1} className="text-lg font-semibold outline-none">
          {t('account.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('account.signedInAs', { email })}</p>
      </div>
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <section className="space-y-3">
        <h2 className="font-medium">{t('account.dataHeading')}</h2>
        <p className="text-sm text-muted-foreground">{t('account.dataText')}</p>
        <Button variant="outline" onClick={() => void exportData()}>
          <Download /> {t('account.export')}
        </Button>
      </section>

      <TokenCounts userId={session.user.id} onGone={() => title.current?.focus()} />

      <section className="space-y-3 rounded-xl border border-destructive/40 p-4">
        <h2 className="font-medium">{t('account.delete')}</h2>
        <ul id={ids.hint} className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t('account.deleteSolo')}</li>
          <li>{t('account.deleteShared')}</li>
          <li>{t('account.deleteAssigned')}</li>
          <li>{t('account.deleteClients')}</li>
          <li>{t('account.deleteFinal')}</li>
        </ul>
        <form className="space-y-2" onSubmit={(e) => void deleteAccount(e)}>
          <Label htmlFor={ids.confirm}>{t('account.confirm')}</Label>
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
            {t('account.delete')}
          </Button>
        </form>
      </section>
    </div>
  );
}
