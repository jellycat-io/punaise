import { expect, test } from 'bun:test';
import { entryLocale, isPublic, localeOf, preferred, stripLocale, wanted, withLocale } from '@/i18n/locale.ts';

test('a /fr prefix names French: /fr and below are French, the rest English', () => {
  for (const path of ['/fr', '/fr/', '/fr/legal', '/fr/w/abc/c/def', '/fr?x=1']) expect(localeOf(path)).toBe('fr');
  for (const path of ['/', '/legal', '/france', '/frx', '/w/fr']) expect(localeOf(path)).toBe('en');
});

test('only the home, sign-in, legal, privacy and docs pages are public', () => {
  for (const path of [
    '/',
    '/sign-in',
    '/legal',
    '/privacy',
    '/docs/setup',
    '/docs/permissions',
    '/?code=1',
    '/sign-in/',
    '/legal#editor',
  ]) {
    expect(isPublic(path)).toBe(true);
  }
  for (const path of ['/w/a', '/oauth/consent', '/account', '/connections', '/legalese', '/docs', '/docs/x'])
    expect(isPublic(path)).toBe(false);
});

test('a public page gains and loses its prefix; an app page never carries one', () => {
  expect(stripLocale('/fr')).toBe('/');
  expect(stripLocale('/fr/legal')).toBe('/legal');
  expect(stripLocale('/france')).toBe('/france');
  expect(withLocale('/', 'fr')).toBe('/fr');
  expect(withLocale('/legal', 'fr')).toBe('/fr/legal');
  expect(withLocale('/?code=1', 'fr')).toBe('/fr?code=1');
  expect(withLocale('/fr/legal', 'en')).toBe('/legal');
  expect(withLocale('/fr', 'en')).toBe('/');
  expect(withLocale('/fr/legal', 'fr')).toBe('/fr/legal');
  expect(withLocale('/w/a?q=x', 'fr')).toBe('/w/a?q=x');
  expect(withLocale('/fr/w/a', 'fr')).toBe('/w/a');
  expect(withLocale('/oauth/consent?authorization_id=1', 'fr')).toBe('/oauth/consent?authorization_id=1');
});

test('the first browser language Punaise speaks wins', () => {
  expect(preferred(['fr-CA', 'en'])).toBe('fr');
  expect(preferred(['de', 'fr', 'en'])).toBe('fr');
  expect(preferred(['en-GB', 'fr'])).toBe('en');
  expect(preferred(['de', 'es'])).toBeNull();
  expect(preferred([])).toBeNull();
});

test('the stored choice beats the browser, and English is the last resort', () => {
  expect(wanted('en', ['fr'])).toBe('en');
  expect(wanted('fr', ['en'])).toBe('fr');
  expect(wanted(null, ['fr-FR'])).toBe('fr');
  expect(wanted('xx', ['de'])).toBe('en');
});

test('a public page load moves to French for a French choice or a French browser with no choice', () => {
  expect(entryLocale('/', null, ['fr-FR'])).toEqual({ path: '/fr', locale: 'fr', forced: false });
  expect(entryLocale('/legal', 'fr', ['en-US'])).toEqual({ path: '/fr/legal', locale: 'fr', forced: false });
  // Whoever chose English stays, whatever the browser says.
  expect(entryLocale('/', 'en', ['fr-FR'])).toEqual({ path: null, locale: 'en', forced: false });
  // A crawler: no stored choice, no French.
  expect(entryLocale('/', null, [])).toEqual({ path: null, locale: 'en', forced: false });
  // A French address is never moved, even for someone who chose English.
  expect(entryLocale('/fr/legal', 'en', ['en'])).toEqual({ path: null, locale: 'fr', forced: false });
  // A stored value that is not a language counts as no choice.
  expect(entryLocale('/', 'xx', ['fr'])).toEqual({ path: '/fr', locale: 'fr', forced: false });
});

test('an app page stays unprefixed in the language the reader wants', () => {
  expect(entryLocale('/oauth/consent', null, ['fr'])).toEqual({ path: null, locale: 'fr', forced: false });
  expect(entryLocale('/w/a', 'en', ['fr'])).toEqual({ path: null, locale: 'en', forced: false });
  expect(entryLocale('/account', null, [])).toEqual({ path: null, locale: 'en', forced: false });
});

test('an old /fr app link moves to its unprefixed path, French for the visit', () => {
  expect(entryLocale('/fr/w/a/c/b', 'en', ['en'])).toEqual({ path: '/w/a/c/b', locale: 'fr', forced: true });
  expect(entryLocale('/fr/oauth/consent', null, [])).toEqual({ path: '/oauth/consent', locale: 'fr', forced: true });
});
