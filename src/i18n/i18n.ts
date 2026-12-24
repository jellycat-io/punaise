// i18next for the web app: one language at a time, each namespace a chunk per language, loaded
// when a page first needs it. The page's language is src/app/navigation.ts's `currentLocale`.
import i18next, { changeLanguage, loadLanguages, use as withPlugin } from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';
import { currentLocale, onLocationOrLocale } from '@/app/navigation.ts';
import { LOCALES, type Locale } from './locale.ts';
import type { Namespace } from './namespaces.ts';

const catalogues = import.meta.glob<{ default: object }>('./{en,fr}/*.ts');

/** Starts i18next in `locale` with `namespaces` loaded, then keeps it on the page's language. */
export async function startI18n(locale: Locale, namespaces: readonly Namespace[]): Promise<void> {
  await withPlugin(initReactI18next)
    .use(
      resourcesToBackend((language: string, namespace: string) => {
        const load = catalogues[`./${language}/${namespace}.ts`];
        if (!load) return Promise.reject(new Error(`no catalogue ${language}/${namespace}`));
        return load().then((m) => m.default);
      }),
    )
    .init({
      lng: locale,
      supportedLngs: [...LOCALES],
      // Both catalogues are complete (tests/i18n.test.ts), so a French page never downloads English.
      fallbackLng: false,
      load: 'currentOnly',
      ns: [...namespaces],
      defaultNS: 'common',
      // React escapes what it renders.
      interpolation: { escapeValue: false },
      react: { useSuspense: true },
    });
  applyLang(locale);
  onLocationOrLocale(followPage);
}

function applyLang(locale: Locale) {
  document.documentElement.lang = locale;
}

/** A navigation across languages, or the switcher on an app page, switches. */
function followPage() {
  const locale = currentLocale();
  applyLang(locale);
  if (i18next.language !== locale) void changeLanguage(locale);
}

/** Loads `locale`'s catalogues for every namespace loaded so far, so a switch never suspends. */
export const preload = (locale: Locale): Promise<void> => loadLanguages(locale);
