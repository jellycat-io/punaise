// What a link shows before any script runs. The landing page gets its title, description and social
// preview (Open Graph and Twitter's card) from the landing catalogues: index.html in English, and
// fr.html, which vercel.json serves at /fr. A docs page gets its own title and description. Every
// other path gets a plain page, the name as its title and no preview, so a shared /privacy never
// shows the landing's card: app.html, and app-fr.html for the paths under /fr.
import { DOC_SLUGS, type DocSlug } from '../src/features/docs/slugs.ts';
import en from '../src/i18n/en/landing.ts';
import fr from '../src/i18n/fr/landing.ts';
import { docSource, renderDoc } from './docs.ts';

export const SITE = 'https://punaise.jellycat.fr';

/** The preview image's size, as `bun run landing:shots` renders it. */
export const OG_IMAGE = { width: 1200, height: 630 };

const WORDS = { en, fr } as const;
const OG_LOCALE = { en: 'en_US', fr: 'fr_FR' } as const;

export type SocialLocale = keyof typeof WORDS;

export const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The page title as `useTitle` builds it: the heading without its full stop, then the name. */
export const socialTitle = (locale: SocialLocale) => `${WORDS[locale].heading.replace(/\.$/, '')} · Punaise`;

/** What a built page is: the landing page with its preview, a docs page, or any other page, plain. */
export type SocialPage = 'landing' | 'plain' | DocSlug;

/**
 * The head's title, in `locale`: for the landing page with its description and preview tags, for a
 * docs page with its description.
 */
export function socialTags(locale: SocialLocale, page: SocialPage = 'landing'): string {
  if (page === 'plain') return '<title>Punaise</title>';
  if (page !== 'landing') {
    const doc = renderDoc(docSource(page, locale));
    return [
      `<title>${escape(doc.title)} · Punaise</title>`,
      `<meta name="description" content="${escape(doc.description)}" />`,
    ].join('\n    ');
  }
  const words = WORDS[locale];
  const other: SocialLocale = locale === 'en' ? 'fr' : 'en';
  const title = escape(socialTitle(locale));
  const description = escape(words.hero.subline);
  const image = `${SITE}/social/og-${locale}.png`;
  const alt = escape(words.social.alt);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Punaise" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${alt}" />`,
    `<meta property="og:locale" content="${OG_LOCALE[locale]}" />`,
    `<meta property="og:locale:alternate" content="${OG_LOCALE[other]}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<meta name="twitter:image:alt" content="${alt}" />`,
  ].join('\n    ');
}

const MARK = '<!-- social -->';
const END = '<!-- /social -->';

/**
 * The page with its tags for `locale`, and its `lang`: in place of index.html's `<!-- social -->`
 * mark, or of the block an earlier call wrote, so the built English landing page becomes the others.
 */
export function withSocialTags(html: string, locale: SocialLocale, page: SocialPage = 'landing'): string {
  const start = html.indexOf(MARK);
  if (start < 0) throw new Error('index.html has no <!-- social --> mark for the title and preview tags');
  const end = html.indexOf(END, start);
  const block = `${MARK}\n    ${socialTags(locale, page)}\n    ${END}`;
  return (html.slice(0, start) + block + html.slice(end < 0 ? start + MARK.length : end + END.length)).replace(
    /<html lang="[^"]*"/,
    `<html lang="${locale}"`,
  );
}

type BuiltPage = { file: string; locale: SocialLocale; page: SocialPage };

/**
 * The pages the build writes besides index.html, the English landing page: file, language and kind.
 * A docs page is `docs-<slug>.html`, and `docs-<slug>-fr.html` in French.
 */
export const BUILT_PAGES: readonly BuiltPage[] = [
  { file: 'fr.html', locale: 'fr', page: 'landing' },
  { file: 'app.html', locale: 'en', page: 'plain' },
  { file: 'app-fr.html', locale: 'fr', page: 'plain' },
  ...DOC_SLUGS.flatMap((slug): BuiltPage[] => [
    { file: `docs-${slug}.html`, locale: 'en', page: slug },
    { file: `docs-${slug}-fr.html`, locale: 'fr', page: slug },
  ]),
];
