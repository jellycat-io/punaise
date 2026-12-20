import type { ReactNode } from 'react';
import { Fact } from '@/features/legal/legal-page.tsx';
import { PUBLISHER } from '@/features/legal/publisher.ts';
import { AppLink } from './link.tsx';
import type { Route } from './routes.ts';

const REPOSITORY = 'https://github.com/jellycat-io/punaise';
const YEAR = 2026;

const linkClass =
  'inline-flex min-h-6 items-center rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline aria-[current=page]:text-foreground';

function FooterLink({ to, current, children }: { to: string; current: boolean; children: ReactNode }) {
  return (
    <AppLink to={to} aria-current={current ? 'page' : undefined} className={linkClass}>
      {children}
    </AppLink>
  );
}

/** A link to GitHub, in the same tab; its text says where it goes. */
function GitHubLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={linkClass}>
      {children}
    </a>
  );
}

/** A labelled group of links: the heading is visible, and names the nav landmark too. */
function LinkGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <nav aria-labelledby={id}>
      <h2 id={id} className="text-xs font-semibold text-foreground">
        {title}
      </h2>
      <ul className="mt-2 space-y-0.5">{children}</ul>
    </nav>
  );
}

function LegalLinks({ route }: { route: Route }) {
  return (
    <>
      <li>
        <FooterLink to="/privacy" current={route.name === 'privacy'}>
          Privacy notice
        </FooterLink>
      </li>
      <li>
        <FooterLink to="/legal" current={route.name === 'legal'}>
          Legal notice
        </FooterLink>
      </li>
    </>
  );
}

/** `v0.1.0 · abc1234`, read aloud as "Version 0.1.0, build abc1234". */
const Version = () => (
  <span>
    <span aria-hidden="true">v</span>
    <span className="sr-only">Version </span>
    {import.meta.env.APP_VERSION}
    {import.meta.env.APP_REVISION && (
      <>
        <span aria-hidden="true"> · </span>
        <span className="sr-only">, build </span>
        {import.meta.env.APP_REVISION}
      </>
    )}
  </span>
);

/**
 * The site footer. Board pages get one slim row (legal links and version), so the board keeps
 * its height; every other page scrolls, and gets the full footer after its content.
 */
export function Footer({ route, signedIn, slim }: { route: Route; signedIn: boolean; slim: boolean }) {
  if (slim)
    return (
      <footer className="flex flex-wrap items-center gap-x-4 border-t px-6 py-1 text-xs text-muted-foreground">
        <nav aria-label="Legal">
          <ul className="flex gap-4">
            <LegalLinks route={route} />
          </ul>
        </nav>
        <span className="ml-auto">
          <Version />
        </span>
      </footer>
    );

  return (
    <footer className="border-t px-6 pt-8 pb-6 text-sm">
      <div className="mx-auto grid max-w-5xl gap-8 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="max-w-xs">
          <p className="flex items-center gap-2 font-semibold">
            <span aria-hidden="true" className="punaise-mark size-5 bg-primary" />
            Punaise
          </p>
          <p className="mt-2 text-muted-foreground">
            A corkboard for software built with AI: each card is a task a fresh Claude Code or Codex session picks up
            through MCP.
          </p>
        </div>
        {signedIn && (
          <LinkGroup id="footer-product" title="Product">
            <li>
              <FooterLink to="/" current={route.name === 'home'}>
                Workspaces
              </FooterLink>
            </li>
            <li>
              <FooterLink to="/connections" current={route.name === 'connections'}>
                Connections
              </FooterLink>
            </li>
            <li>
              <FooterLink to="/account" current={route.name === 'account'}>
                Account
              </FooterLink>
            </li>
          </LinkGroup>
        )}
        <LinkGroup id="footer-legal" title="Legal">
          <LegalLinks route={route} />
        </LinkGroup>
        <LinkGroup id="footer-project" title="Project">
          <li>
            <GitHubLink href={REPOSITORY}>Source on GitHub</GitHubLink>
          </li>
          <li>
            <GitHubLink href={`${REPOSITORY}/blob/main/SECURITY.md`}>Security policy on GitHub</GitHubLink>
          </li>
          <li>
            <GitHubLink href={`${REPOSITORY}#connect-a-client`}>MCP setup on GitHub</GitHubLink>
          </li>
        </LinkGroup>
      </div>
      <div className="mx-auto mt-8 flex max-w-5xl flex-wrap justify-between gap-x-4 gap-y-1 border-t pt-4 text-xs text-muted-foreground">
        <p>
          © {YEAR} <Fact value={PUBLISHER.name} missing="legal name" />
        </p>
        <p>
          <Version />
        </p>
      </div>
    </footer>
  );
}
