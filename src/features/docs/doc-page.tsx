// A docs page: the switch between the pages, then its markdown, rendered at build time
// (build/docs.ts), in shadcn's Typeset styles.
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/app/link.tsx';
import { navigate, useLocale } from '@/app/navigation.ts';
import { useTitle } from '@/app/title.ts';
import { stripLocale } from '@/i18n/locale.ts';
import permissionsEn from './permissions.en.md';
import permissionsFr from './permissions.fr.md';
import setupEn from './setup.en.md';
import setupFr from './setup.fr.md';
import { DOC_SLUGS, docPath, type DocSlug } from './slugs.ts';
import { cn } from '@/lib/utils.ts';
import './typeset.css';

const DOCS = {
  setup: { en: setupEn, fr: setupFr },
  permissions: { en: permissionsEn, fr: permissionsFr },
} as const;

/** Follows a plain left click on a link to another page of the site without a reload. */
function routeLink(event: MouseEvent<HTMLElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element).closest('a');
  if (!link || link.origin !== location.origin || link.hash) return;
  event.preventDefault();
  navigate(stripLocale(link.pathname));
}

/** The switch between the docs pages, the current one marked. */
function DocsNav({ current }: { current: DocSlug }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('docs.nav')} className="mx-auto w-full max-w-2xl px-4 pt-8 sm:px-6">
      <ul className="inline-flex flex-wrap rounded-lg border p-0.5 text-sm">
        {DOC_SLUGS.map((slug) => (
          <li key={slug}>
            <AppLink
              to={docPath(slug)}
              aria-current={slug === current ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-8 items-center rounded-md px-3 font-medium text-muted-foreground outline-none',
                'hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                'aria-[current=page]:bg-accent aria-[current=page]:text-foreground',
              )}
            >
              {t(`docs.${slug}`)}
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function DocPage({ slug }: { slug: DocSlug }) {
  const doc = DOCS[slug][useLocale()];
  useTitle(doc.title);
  return (
    <>
      <DocsNav current={slug} />
      {/* One handler for the page's own links, which are HTML, not components. Enter on a link
          fires a click too, so the keyboard takes the same path. */}
      <article
        className="typeset mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 [&_pre]:outline-none [&_pre:focus-visible]:ring-2 [&_pre:focus-visible]:ring-ring"
        onClick={routeLink}
        dangerouslySetInnerHTML={{ __html: doc.html }}
      />
    </>
  );
}
