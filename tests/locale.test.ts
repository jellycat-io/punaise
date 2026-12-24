import { expect, test } from 'bun:test';
import { firstVisitMove, localeOf, preferred, stripLocale, withLocale } from '@/i18n/locale.ts';

test('the path decides the language: /fr and below are French, the rest English', () => {
  for (const path of ['/fr', '/fr/', '/fr/legal', '/fr/w/abc/c/def', '/fr?x=1']) expect(localeOf(path)).toBe('fr');
  for (const path of ['/', '/legal', '/france', '/frx', '/w/fr']) expect(localeOf(path)).toBe('en');
});

test('a path loses and gains its prefix', () => {
  expect(stripLocale('/fr')).toBe('/');
  expect(stripLocale('/fr/legal')).toBe('/legal');
  expect(stripLocale('/france')).toBe('/france');
  expect(withLocale('/', 'fr')).toBe('/fr');
  expect(withLocale('/legal', 'fr')).toBe('/fr/legal');
  expect(withLocale('/w/a?q=x', 'fr')).toBe('/fr/w/a?q=x');
  expect(withLocale('/?code=1', 'fr')).toBe('/fr?code=1');
  expect(withLocale('/fr/legal', 'en')).toBe('/legal');
  expect(withLocale('/fr', 'en')).toBe('/');
  expect(withLocale('/fr/legal', 'fr')).toBe('/fr/legal');
});

test('the first browser language Punaise speaks wins', () => {
  expect(preferred(['fr-CA', 'en'])).toBe('fr');
  expect(preferred(['de', 'fr', 'en'])).toBe('fr');
  expect(preferred(['en-GB', 'fr'])).toBe('en');
  expect(preferred(['de', 'es'])).toBeNull();
  expect(preferred([])).toBeNull();
});

test('a load moves to French for a French choice or a French browser with no choice', () => {
  expect(firstVisitMove('/', null, ['fr-FR'])).toBe('/fr');
  expect(firstVisitMove('/oauth/consent', null, ['fr'])).toBe('/fr/oauth/consent');
  expect(firstVisitMove('/legal', 'fr', ['en-US'])).toBe('/fr/legal');
  // Whoever chose English stays, whatever the browser says.
  expect(firstVisitMove('/', 'en', ['fr-FR'])).toBeNull();
  // A crawler: no stored choice, no French.
  expect(firstVisitMove('/', null, [])).toBeNull();
  expect(firstVisitMove('/', null, ['en-US'])).toBeNull();
  // A French address is never moved, even for someone who chose English.
  expect(firstVisitMove('/fr/legal', 'en', ['en'])).toBeNull();
  // A stored value that is not a language counts as no choice.
  expect(firstVisitMove('/', 'xx', ['fr'])).toBe('/fr');
});
