import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { docPath } from '@/features/docs/slugs.ts';
import { Fact } from '@/features/legal/legal-page.tsx';
import { PUBLISHER } from '@/features/legal/publisher.ts';
import { isPublic, withLocale, type Locale } from '@/i18n/locale.ts';
import { LANGUAGE_NAMES, switchLocale, useAlternates } from './language.ts';
import { AppLink } from './link.tsx';
import { currentPath, useLocale } from './navigation.ts';
import type { Route } from './routes.ts';

/** The public repository, linked from the footer and the landing page. */
export const REPOSITORY = 'https://github.com/jellycat-io/punaise';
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
function Version() {
  const { t } = useTranslation();
  return (
    <span>
      <span aria-hidden="true">v</span>
      <span className="sr-only">{t('footer.version')} </span>
      {import.meta.env.APP_VERSION}
      {import.meta.env.APP_REVISION && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">{t('footer.build')} </span>
          {import.meta.env.APP_REVISION}
        </>
      )}
    </span>
  );
}

/**
 * The page in the other language, named in that language. A public page's twin is a real link; an
 * app page has one address, so it switches in place from a button.
 */
function LanguageLink({ locale }: { locale: Locale }) {
  const other: Locale = locale === 'fr' ? 'en' : 'fr';
  if (!isPublic(currentPath())) {
    return (
      <button type="button" lang={other} className={linkClass} onClick={() => void switchLocale(other)}>
        {LANGUAGE_NAMES[other]}
      </button>
    );
  }
  return (
    <a
      href={withLocale(currentPath(), other) + location.search}
      hrefLang={other}
      lang={other}
      className={linkClass}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void switchLocale(other);
      }}
    >
      {LANGUAGE_NAMES[other]}
    </a>
  );
}

/**
 * The site footer, one quiet line on every page, signed in or not: the docs, the legal notices, the source
 * and the other language first, then the publisher, which truncates on a narrow screen, and the
 * version, shown from `sm` up. Where the links don't fit on one line (French at 320 px), it
 * wraps instead of cutting a link off. Navigation lives in the sidebar. Its height is published as
 * `--footer-height`, so a toast at the bottom of the window sits above it.
 */
export function Footer({ route }: { route: Route }) {
  const { t } = useTranslation();
  const locale = useLocale();
  useAlternates(route);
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
    <footer
      ref={ref}
      className="flex flex-wrap items-center gap-x-4 border-t px-4 py-1 text-xs whitespace-nowrap text-muted-foreground sm:px-6"
    >
      <nav aria-label={t('footer.nav')} className="min-w-0">
        <ul className="flex flex-wrap gap-x-3">
          <li>
            <FooterLink to={docPath('setup')} current={route.name === 'doc' && route.slug === 'setup'}>
              {t('footer.docs')}
            </FooterLink>
          </li>
          <li>
            <FooterLink to="/privacy" current={route.name === 'privacy'}>
              {t('footer.privacy')}
            </FooterLink>
          </li>
          <li>
            <FooterLink to="/legal" current={route.name === 'legal'}>
              {t('footer.legal')}
            </FooterLink>
          </li>
          <li>
            <a href={REPOSITORY} className={linkClass}>
              {t('footer.source')}
              <span className="sr-only"> {t('footer.sourceWhere')}</span>
            </a>
          </li>
          <li>
            <LanguageLink locale={locale} />
          </li>
        </ul>
      </nav>
      <p className="ml-auto min-w-0 truncate">
        © {YEAR} <Fact value={PUBLISHER.name} missing="name" />
        <span className="hidden sm:inline">
          <span aria-hidden="true"> · </span>
          <Version />
        </span>
      </p>
    </footer>
  );
}
