// The landing page's title and link preview, written into the HTML at build time.
import { expect, test } from 'bun:test';
import { BUILT_PAGES, escape, OG_IMAGE, SITE, socialTags, socialTitle, withSocialTags } from '../build/social.ts';
import en from '../src/i18n/en/landing.ts';
import fr from '../src/i18n/fr/landing.ts';

const PAGE = '<html lang="en">\n  <head>\n    <!-- social -->\n    <link rel="icon" />\n  </head>';

const content = (html: string, attribute: string, name: string) =>
  new RegExp(`<meta ${attribute}="${name}" content="([^"]*)"`).exec(html)?.[1];

test('the title is the heading without its full stop, then the name, as useTitle builds it', () => {
  expect(socialTitle('en')).toBe('A shared board for your coding agents · Punaise');
  expect(socialTitle('fr')).toBe('Un tableau partagé pour vos agents de code · Punaise');
});

test('each language gets its own description, preview image and locale', () => {
  for (const [locale, words, og] of [
    ['en', en, 'en_US'],
    ['fr', fr, 'fr_FR'],
  ] as const) {
    const tags = socialTags(locale);
    expect(content(tags, 'name', 'description')).toBe(words.hero.subline);
    expect(content(tags, 'property', 'og:image')).toBe(`${SITE}/social/og-${locale}.png`);
    expect(content(tags, 'name', 'twitter:image')).toBe(`${SITE}/social/og-${locale}.png`);
    expect(content(tags, 'property', 'og:image:width')).toBe(String(OG_IMAGE.width));
    expect(content(tags, 'property', 'og:image:height')).toBe(String(OG_IMAGE.height));
    expect(content(tags, 'property', 'og:locale')).toBe(og);
    expect(content(tags, 'name', 'twitter:card')).toBe('summary_large_image');
  }
});

test('the English page becomes the French one in place, lang included, with one set of tags', () => {
  const english = withSocialTags(PAGE, 'en');
  expect(english).toContain('<html lang="en">');
  expect(english).toContain(`<title>${socialTitle('en')}</title>`);
  const french = withSocialTags(english, 'fr');
  expect(french).toContain('<html lang="fr">');
  expect(french.match(/<title>/g)).toHaveLength(1);
  expect(french).toContain(`<title>${socialTitle('fr')}</title>`);
  expect(french).not.toContain(en.hero.subline);
  expect(french).toContain('<link rel="icon" />');
});

test('quotes and angle brackets cannot break out of an attribute', () => {
  expect(escape('a "quoted" <b> & more')).toBe('a &quot;quoted&quot; &lt;b&gt; &amp; more');
});

test('the description is plain text in both languages, with no markup to show as tags', () => {
  for (const words of [en, fr]) expect(words.hero.subline).not.toMatch(/[<>]/);
});

test('every other page is plain: the name as its title, no description and no preview', () => {
  const plain = withSocialTags(PAGE, 'fr', 'plain');
  expect(plain).toContain('<html lang="fr">');
  expect(plain).toContain('<title>Punaise</title>');
  expect(plain).not.toContain('og:');
  expect(plain).not.toContain('name="description"');
  expect(BUILT_PAGES.map((p) => p.file).toSorted()).toEqual([
    'app-fr.html',
    'app.html',
    'docs-permissions-fr.html',
    'docs-permissions.html',
    'docs-setup-fr.html',
    'docs-setup.html',
    'fr.html',
  ]);
});

test('a docs page gets its own title and description in its language, and no preview', () => {
  const page = withSocialTags(PAGE, 'fr', 'permissions');
  expect(page).toContain('<html lang="fr">');
  expect(page).toContain('<title>Autorisations · Punaise</title>');
  expect(page).toMatch(/<meta name="description" content="Les autorisations [^"]+" \/>/);
  expect(page).not.toContain('og:');
  expect(socialTags('en', 'setup')).toContain('<title>Connect your agent · Punaise</title>');
});

test('a page without the mark is refused, so the tags never go missing unnoticed', () => {
  expect(() => withSocialTags('<html lang="en"><head></head>', 'en')).toThrow();
});
