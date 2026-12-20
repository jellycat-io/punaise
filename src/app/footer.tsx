import { useEffect, useRef, type ReactNode } from 'react';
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
 * The site footer, one slim row on every page, signed in or not: the legal notices, the source,
 * the publisher and the version; navigation lives in the sidebar. Its height is published as
 * `--footer-height`, so a toast at the bottom of the window sits above it.
 */
export function Footer({ route }: { route: Route }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const footer = ref.current;
    if (!footer) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty('--footer-height', `${footer.getBoundingClientRect().height}px`),
    );
    observer.observe(footer);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--footer-height');
    };
  }, []);

  return (
    <footer ref={ref} className="flex flex-wrap items-center gap-x-4 border-t px-6 py-1 text-xs text-muted-foreground">
      <nav aria-label="Legal and source">
        <ul className="flex flex-wrap gap-x-4">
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
          <li>
            <a href={REPOSITORY} className={linkClass}>
              Source on GitHub
            </a>
          </li>
        </ul>
      </nav>
      <p className="ml-auto flex min-h-6 flex-wrap items-center gap-x-4">
        <span>
          © {YEAR} <Fact value={PUBLISHER.name} missing="legal name" />
        </span>
        <Version />
      </p>
    </footer>
  );
}
