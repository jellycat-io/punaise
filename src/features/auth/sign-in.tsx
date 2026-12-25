import { Mail } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTitle } from '@/app/title.ts';
import { returnAddress } from '@/app/navigation.ts';
import { notifyError, notifySuccess } from '@/lib/notify.ts';
import { supabase, supabaseKey, supabaseUrl } from '@/lib/supabase.ts';
import {
  SIGN_IN_FAILED,
  SIGN_UPS_CLOSED,
  signInErrorFromUrl,
  signInErrorText,
  signUpsClosed,
  withoutSignInError,
} from './sign-ups.ts';
import { keys } from '@/query/keys.ts';

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** GitHub first, a magic link as fallback. GitHub asks for no scope: no repository access. */
export function SignIn({ reason }: { reason?: string }) {
  const { t } = useTranslation();
  // Our own refusal texts in the page's language; Supabase's own messages as they come.
  const signInText = (text: string) =>
    text === SIGN_UPS_CLOSED ? t('signIn.closed') : text === SIGN_IN_FAILED ? t('signIn.failed') : text;
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | { error: string }>('idle');
  // A refusal Supabase sent back from GitHub: its own alert, not tied to the email field.
  const [returned] = useState(() => signInErrorFromUrl(location.href));
  const returnedRef = useRef<HTMLParagraphElement>(null);
  // Supabase Auth's public settings: until they answer, sign-ups read as open.
  const closed =
    useQuery({
      queryKey: keys.signUpsClosed,
      queryFn: () => signUpsClosed(supabaseUrl, supabaseKey),
      staleTime: Infinity,
    }).data === true;
  const errorId = useId();
  const failed = typeof state === 'object';
  useTitle(t('signIn.title'));

  useEffect(() => {
    if (!returned) return;
    // Read once: the address loses the error, so a reload or a later sign-out does not show it again.
    history.replaceState(history.state, '', withoutSignInError(location.href));
    returnedRef.current?.focus();
  }, [returned]);

  async function magicLink(event: FormEvent) {
    event.preventDefault();
    setState('sending');
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: returnAddress() } });
    setState(error ? { error: signInErrorText(error.code, error.message) } : 'sent');
    // Seen in the toast, heard once through the form's own status line.
    if (!error) notifySuccess(t('signIn.sent', { email }), { silent: true });
  }

  // The closed notice shows once: not beside an error that already says it.
  const saysClosed = returned === SIGN_UPS_CLOSED || (failed && state.error === SIGN_UPS_CLOSED);

  return (
    <div className="mx-auto mt-24 w-full max-w-sm space-y-6 px-4">
      <div className="space-y-1 text-center">
        <h1 className="text-xl font-semibold">{t('signIn.heading')}</h1>
        {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
        {closed && !saysClosed && <p className="text-sm text-muted-foreground">{t('signIn.closed')}</p>}
      </div>
      {returned && (
        <p ref={returnedRef} tabIndex={-1} role="alert" className="text-sm text-destructive">
          {signInText(returned)}
        </p>
      )}
      <Button
        className="w-full"
        size="lg"
        onClick={() =>
          void supabase.auth
            .signInWithOAuth({ provider: 'github', options: { redirectTo: returnAddress() } })
            .then(({ error }) => {
              if (error) notifyError(signInText(signInErrorText(error.code, error.message)));
            })
        }
      >
        <GitHubMark /> {t('signIn.github')}
      </Button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span aria-hidden="true" className="h-px flex-1 bg-border" /> {t('signIn.or')}{' '}
        <span aria-hidden="true" className="h-px flex-1 bg-border" />
      </div>
      <form className="space-y-2" onSubmit={(e) => void magicLink(e)}>
        <Label htmlFor="email">{t('signIn.email')}</Label>
        <Input
          id="email"
          type="email"
          required
          autoComplete="email"
          aria-invalid={failed ? true : undefined}
          aria-describedby={failed ? errorId : undefined}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('signIn.emailPlaceholder')}
        />
        <Button type="submit" variant="outline" className="w-full" disabled={state === 'sending'}>
          <Mail /> {t('signIn.sendLink')}
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {state === 'sent' ? t('signIn.checkInbox') : ''}
        </p>
        {failed && (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {signInText(state.error)}
          </p>
        )}
      </form>
    </div>
  );
}
