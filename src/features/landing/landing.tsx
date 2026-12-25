// The public page at `/` for a visitor: what Punaise is, the Stargate card's story in a demo, the
// real app and its MCP calls, and how to connect an agent. Its own chunk: nothing here reaches
// supabase-js or the board (docs/plans/landing.md).
import { ArrowDown, ArrowRight, Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { Footer, REPOSITORY } from '@/app/footer.tsx';
import { LanguageControl } from '@/app/language-control.tsx';
import { AppLink } from '@/app/link.tsx';
import { hasNavigated, openFrom } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { signUpsClosed } from '@/features/auth/sign-ups.ts';
import { ThemeControl } from '@/features/theme.tsx';
import { AgentBadge } from './agent-badge.tsx';
import { AppShots } from './app-shots.tsx';
import { DemoBoard } from './demo-board.tsx';
import { PinField } from './pin-field.tsx';
import { Code } from './code.tsx';
import { SessionTranscript } from './session-transcript.tsx';
import { cn } from '@/lib/utils.ts';

/** Warms the app's chunk, so the sign-in page opens without a wait. */
const preloadApp = () => void import('@/app/app.tsx');

/**
 * "Sign in", leading to `/sign-in` and remembering `/`, so a sign-in that finishes in this tab
 * goes back to this entry instead of stacking a second `/`.
 */
function SignInLink({ className, children }: { className: string; children: ReactNode }) {
  return (
    <AppLink
      to="/sign-in"
      className={className}
      onPointerEnter={preloadApp}
      onFocus={preloadApp}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openFrom('/', '/sign-in');
      }}
    >
      {children}
    </AppLink>
  );
}

/** The hero's and the closing's actions: a step larger than the header's, each with an arrow that moves on hover and focus. */
const HERO_ACTION = 'group h-11 gap-2 px-5 text-base';

/** The primary button's faint violet glow, a little brighter on hover and focus. */
const GLOW =
  'shadow-[0_0_14px_-6px_var(--color-primary)] transition-[background-color,box-shadow] hover:shadow-[0_0_18px_-5px_var(--color-primary)] focus-visible:shadow-[0_0_18px_-5px_var(--color-primary)]';

const ARROW_RIGHT =
  'transition-transform motion-safe:group-hover:translate-x-0.75 motion-safe:group-focus-visible:translate-x-0.75';
const ARROW_DOWN =
  'transition-transform motion-safe:group-hover:translate-y-0.5 motion-safe:group-focus-visible:translate-y-0.5';

/**
 * What the page leads with. While sign-ups are closed it is the demo, and Sign in waits in the
 * header and the closing; once they open, `'start'` puts Get started first in both places.
 */
const LEAD = 'watch' as 'watch' | 'start';

/** Whether sign-ups are closed, read from Supabase Auth's public settings, as the sign-in page does. */
function useSignUpsClosed(): boolean {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
    if (url && key) void signUpsClosed(url, key).then((value) => live && setClosed(value === true));
    return () => {
      live = false;
    };
  }, []);
  return closed;
}

/**
 * A block of lines to paste, with a button that copies them and says how that went, once. The
 * block takes focus, so it scrolls by keyboard where its lines are wider than the screen.
 */
function CopyBlock({ label, text }: { label: string; text: string }) {
  const { t } = useTranslation('landing');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const statusId = useId();
  useEffect(() => {
    if (state !== 'copied') return;
    const id = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(id);
  }, [state]);
  return (
    <div className="mt-3">
      {/* The button sits beside the scrolling lines, not over them, so no line runs under it. */}
      <div className="flex items-start rounded-lg border bg-card">
        <pre
          tabIndex={0}
          role="region"
          aria-label={label}
          className="min-w-0 flex-1 overflow-x-auto rounded-lg py-4 pl-4 font-mono text-sm leading-relaxed"
        >
          <code>{text}</code>
        </pre>
        <Button
          variant="ghost"
          size="icon-sm"
          className="m-2 shrink-0"
          aria-label={t('copy.button', { label })}
          aria-describedby={statusId}
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setState('copied'),
              () => setState('failed'),
            )
          }
        >
          {state === 'copied' ? <Check /> : <Copy />}
        </Button>
      </div>
      <p id={statusId} role="status" className={state === 'failed' ? 'mt-2 text-sm text-destructive' : 'sr-only'}>
        {state === 'copied' ? t('copy.copied') : state === 'failed' ? t('copy.failed') : ''}
      </p>
    </div>
  );
}

const DOC_LINK =
  'inline-flex items-center gap-1 rounded-sm font-medium underline underline-offset-4 hover:text-foreground';

const PLUGIN = '/plugin marketplace add jellycat-io/punaise\n/plugin install punaise@punaise';
/** The detailed setup and the permissions, on GitHub, in English. */
const SETUP = `${REPOSITORY}#connect-your-agent`;
const PERMISSIONS = `${REPOSITORY}/blob/main/docs/auth.md`;
const CODEX = '[mcp_servers.punaise]\nurl = "https://punaise.jellycat.fr/mcp"';

export function Landing() {
  const { t } = useTranslation(['landing', 'common']);
  const heading = t('heading');
  useTitle(heading.replace(/\.$/, ''));
  const closed = useSignUpsClosed();
  const main = useRef<HTMLElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  // Reached from another page, the content takes focus, as a page load would put a screen reader there.
  useEffect(() => {
    if (hasNavigated()) main.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only rounded-md border bg-background text-sm focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
      >
        {t('common:shell.skip')}
      </a>
      <header className="relative z-10 flex items-center gap-3 border-b bg-background px-4 py-2.5 sm:gap-4 sm:px-6">
        <AppLink to="/" className="wordmark block h-7 w-[6.125rem] shrink-0 rounded-sm font-semibold">
          <span className="sr-only forced-colors:not-sr-only">Punaise</span>
        </AppLink>
        {/* Where they do not fit beside Sign in, the language and theme controls wrap together below it. */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
          <SignInLink className={buttonVariants({ size: 'sm', variant: 'ghost' })}>{t('header.signIn')}</SignInLink>
          <div className="flex items-center gap-2 sm:gap-3">
            <LanguageControl />
            <ThemeControl />
          </div>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="flex-1 outline-none">
        <section aria-labelledby="landing-heading" className="relative isolate overflow-hidden border-b">
          <PinField copy={copy} />
          <div className="relative mx-auto max-w-3xl px-6 pt-14 pb-8 text-center sm:pt-20">
            {/* The box the pin field keeps clear: the copy itself, without the padding. */}
            <div ref={copy} className="flex flex-col items-center">
              <h1 id="landing-heading" className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
                {heading}
              </h1>
              <p className="mt-5 max-w-2xl text-lg text-pretty text-muted-foreground">{t('hero.subline')}</p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                {LEAD === 'start' ? (
                  <SignInLink className={cn(buttonVariants({ size: 'lg' }), HERO_ACTION, GLOW)}>
                    {t('hero.start')}
                    <ArrowRight className={ARROW_RIGHT} />
                  </SignInLink>
                ) : null}
                <a
                  href="#demo"
                  className={cn(
                    buttonVariants({ size: 'lg', variant: LEAD === 'watch' ? 'default' : 'outline' }),
                    HERO_ACTION,
                    LEAD === 'watch' && GLOW,
                  )}
                >
                  {t('hero.watch')}
                  <ArrowDown className={ARROW_DOWN} />
                </a>
                {LEAD === 'watch' ? (
                  <a href="#connect" className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), HERO_ACTION)}>
                    {t('hero.connect')}
                    <ArrowDown className={ARROW_DOWN} />
                  </a>
                ) : null}
              </div>
              <p className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm text-muted-foreground">
                {t('hero.clients')}
                <AgentBadge agent="claude" size="md" />
                {/* Read aloud too, so the two names are never one run. */}
                <span>·</span>
                <AgentBadge agent="codex" size="md" />
              </p>
            </div>
          </div>
          <div id="demo" className="relative mx-auto max-w-4xl scroll-mt-6 px-6 pb-16">
            <DemoBoard />
          </div>
        </section>

        <section aria-labelledby="shots-heading" className="mx-auto max-w-5xl px-6 pt-16">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <h2 id="shots-heading" className="text-2xl font-semibold tracking-tight">
              {t('shots.heading')}
            </h2>
            {/* The board's data is made up: a short tag says so, the rows don't. */}
            <span className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              {t('shots.scenario')}
            </span>
          </div>
          <AppShots />
        </section>

        <section id="how" aria-labelledby="how-heading" className="mx-auto max-w-5xl px-6 py-16">
          <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
            <Trans t={t} i18nKey="transcript.heading" components={{ en: <span lang="en" /> }} />
          </h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            <Trans t={t} i18nKey="transcript.intro" components={{ code: <Code />, en: <span lang="en" /> }} />
          </p>
          <SessionTranscript />
        </section>

        <section id="connect" aria-labelledby="connect-heading" className="mx-auto max-w-5xl scroll-mt-6 px-6 pb-20">
          <h2 id="connect-heading" className="text-2xl font-semibold tracking-tight">
            {t('connect.heading')}
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-3">
            {(['board', 'connect', 'card'] as const).map((key, i) => (
              <li key={key} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular-nums"
                >
                  {i + 1}
                </span>
                <span className="text-pretty">{t(`connect.steps.${key}`)}</span>
              </li>
            ))}
          </ol>
          {/* min-w-0 on each item, so a long line scrolls inside its block instead of widening the page. */}
          <div className="mt-10 grid gap-8 md:grid-cols-2">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                <Trans t={t} i18nKey="connect.claude" components={{ code: <Code /> }} />
              </p>
              <CopyBlock label={t('connect.claudeLabel')} text={PLUGIN} />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                <Trans t={t} i18nKey="connect.codex" components={{ code: <Code /> }} />
              </p>
              <CopyBlock label={t('connect.codexLabel')} text={CODEX} />
            </div>
          </div>
          <p className="mt-8 max-w-2xl text-sm text-pretty text-muted-foreground">{t('connect.clients')}</p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {(
              [
                [SETUP, 'connect.setup'],
                [PERMISSIONS, 'connect.permissions'],
              ] as const
            ).map(([href, key]) => (
              <li key={key}>
                <a href={href} hrefLang="en" className={DOC_LINK}>
                  {t(key)}
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="closing-heading" className="border-t">
          <div className="mx-auto flex max-w-5xl flex-col items-center px-6 py-16 text-center">
            <h2 id="closing-heading" className="text-2xl font-semibold tracking-tight text-balance">
              {t('closing.heading')}
            </h2>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <SignInLink className={cn(buttonVariants({ size: 'lg' }), HERO_ACTION, GLOW)}>
                {LEAD === 'start' ? t('hero.start') : t('closing.signIn')}
                <ArrowRight className={ARROW_RIGHT} />
              </SignInLink>
              <a href={REPOSITORY} className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), HERO_ACTION)}>
                {t('closing.source')}
                <ExternalLink aria-hidden="true" />
              </a>
            </div>
            {/* Two lines reserved, so the notice arriving never moves the page. */}
            <p className="mt-3 min-h-10 max-w-sm text-sm text-muted-foreground">
              {closed ? t('common:signIn.closed') : ''}
            </p>
            <p className="mt-4 text-sm text-muted-foreground">
              <Trans
                t={t}
                i18nKey="closing.credit"
                components={{ a: <a href="https://jellycat.fr" className={DOC_LINK} /> }}
              />
            </p>
          </div>
        </section>
      </main>
      <Footer route={{ name: 'home' }} />
    </div>
  );
}
