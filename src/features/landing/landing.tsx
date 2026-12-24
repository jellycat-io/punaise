// The public page at `/` for a visitor: what Punaise is, what a card holds, and how to connect an
// agent. Its own chunk: nothing here reaches supabase-js or the board (docs/plans/landing.md).
import { Check, Copy } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Footer } from '@/app/footer.tsx';
import { AppLink } from '@/app/link.tsx';
import { hasNavigated, openFrom } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { SIGN_UPS_CLOSED, signUpsClosed } from '@/features/auth/sign-ups.ts';
import { ThemeControl } from '@/features/theme.tsx';
import { DemoBoard } from './demo-board.tsx';
import { PinField } from './pin-field.tsx';

const HEADING = 'A kanban board your coding agent can read.';

/** Warms the app's chunk, so the sign-in page opens without a wait. */
const preloadApp = () => void import('@/app/app.tsx');

/**
 * "Sign in", leading to `/sign-in` and remembering `/`, so a sign-in that finishes in this tab
 * goes back to this entry instead of stacking a second `/`.
 */
function SignInLink({ size, variant }: { size: 'sm' | 'lg'; variant: 'ghost' | 'default' }) {
  return (
    <AppLink
      to="/sign-in"
      className={buttonVariants({ size, variant })}
      onPointerEnter={preloadApp}
      onFocus={preloadApp}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openFrom('/', '/sign-in');
      }}
    >
      Sign in
    </AppLink>
  );
}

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

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>
);

/**
 * A block of lines to paste, with a button that copies them and says how that went, once. The
 * block takes focus, so it scrolls by keyboard where its lines are wider than the screen.
 */
function CopyBlock({ label, text }: { label: string; text: string }) {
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
          aria-label={`Copy ${label}`}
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
        {state === 'copied'
          ? 'Copied'
          : state === 'failed'
            ? 'Copying failed. Select the lines and copy them instead.'
            : ''}
      </p>
    </div>
  );
}

const PARTS: { term: string; detail: ReactNode }[] = [
  {
    term: 'A claim',
    detail: (
      <>
        One session works a card at a time. A claim lasts 4 hours unless the session asks for anything from 15 minutes
        to 12, and every write the holder makes renews it. <Code>next_card</Code> skips cards someone else holds.
      </>
    ),
  },
  {
    term: 'Acceptance criteria',
    detail: (
      <>
        The card’s definition of done. Ticking one takes evidence: a note, a link, or both. Over MCP,{' '}
        <Code>move_card</Code> into Done is refused while one is unmet, unless the call passes <Code>force: true</Code>,
        and the card keeps a record of that.
      </>
    ),
  },
  {
    term: 'Dependencies',
    detail: (
      <>
        A card can wait on up to 20 others in its workspace, never in a loop. <Code>next_card</Code> leaves it alone
        until every blocker is done or archived.
      </>
    ),
  },
  {
    term: 'A pull request badge',
    detail: (
      <>
        Paste a PR’s URL on the card. Once the workspace owner links the Punaise GitHub App to the repository, the badge
        shows whether the PR is open, draft, merged or closed, and how its checks are doing.
      </>
    ),
  },
  {
    term: 'Who did it',
    detail: (
      <>
        Every change carries the person and the MCP client behind it, so the activity shows a “via Claude Code” or “via
        Codex” badge. A client reaches only the workspaces and actions ticked for it on the consent page.
      </>
    ),
  },
];

const PLUGIN = '/plugin marketplace add jellycat-io/punaise\n/plugin install punaise@punaise';
const CODEX = '[mcp_servers.punaise]\nurl = "https://punaise.jellycat.fr/mcp"';

export function Landing() {
  useTitle(HEADING.replace(/\.$/, ''));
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
        Skip to content
      </a>
      <header className="relative z-10 flex items-center gap-3 border-b bg-background px-4 py-2.5 sm:gap-4 sm:px-6">
        <AppLink to="/" className="wordmark block h-7 w-[6.125rem] shrink-0 rounded-sm font-semibold">
          <span className="sr-only forced-colors:not-sr-only">Punaise</span>
        </AppLink>
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          <SignInLink size="sm" variant="ghost" />
          <ThemeControl />
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="flex-1 outline-none">
        <section aria-labelledby="landing-heading" className="relative isolate overflow-hidden border-b">
          <PinField copy={copy} />
          <div className="relative mx-auto max-w-3xl px-6 pt-20 pb-6 text-center sm:pt-28">
            {/* The box the pin field keeps clear: the copy itself, without the padding. */}
            <div ref={copy} className="flex flex-col items-center">
              <h1 id="landing-heading" className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
                {HEADING}
              </h1>
              <p className="mt-6 max-w-xl text-lg text-pretty text-muted-foreground">
                Punaise is a small board with an MCP server. A Claude Code or Codex session calls <Code>next_card</Code>
                , gets the top card in Ready, and holds a claim on it for 4 hours while it works.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <SignInLink size="lg" variant="default" />
                <a href="#how" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
                  How it works
                </a>
              </div>
              {/* Two lines reserved, so the notice arriving never moves the page. */}
              <p className="mt-3 min-h-10 max-w-sm text-sm text-muted-foreground">{closed ? SIGN_UPS_CLOSED : ''}</p>
            </div>
          </div>
          <div className="relative mx-auto max-w-3xl px-6 pb-16">
            <DemoBoard />
          </div>
        </section>

        <section id="how" aria-labelledby="how-heading" className="mx-auto max-w-5xl scroll-mt-4 px-6 py-16">
          <h2 id="how-heading" className="text-2xl font-semibold tracking-tight">
            What a card holds
          </h2>
          <dl className="mt-8 grid gap-4 md:grid-cols-2">
            {PARTS.map(({ term, detail }) => (
              <div key={term} className="rounded-xl border bg-card p-5">
                <dt className="font-semibold">{term}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="connect-heading" className="mx-auto max-w-5xl px-6 pb-20">
          <h2 id="connect-heading" className="text-2xl font-semibold tracking-tight">
            Connect your agent
          </h2>
          {/* min-w-0 on each item, so a long line scrolls inside its block instead of widening the page. */}
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                Claude Code: install the plugin. It adds <Code>/punaise:pickup</Code> and <Code>/punaise:handoff</Code>.
              </p>
              <CopyBlock label="the plugin commands" text={PLUGIN} />
            </div>
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                Codex: add the server to <Code>~/.codex/config.toml</Code>, then run{' '}
                <Code>codex mcp login punaise</Code>.
              </p>
              <CopyBlock label="the Codex configuration" text={CODEX} />
            </div>
          </div>
        </section>
      </main>
      <Footer route={{ name: 'home' }} />
    </div>
  );
}
