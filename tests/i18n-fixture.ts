// A `t` for one language and namespace, built synchronously from the catalogues, for tests of
// code that takes `t` as an argument.
import { createInstance, type TFunction } from 'i18next';
import enBoard from '@/i18n/en/board.ts';
import enCard from '@/i18n/en/card.ts';
import enCommon from '@/i18n/en/common.ts';
import enLanding from '@/i18n/en/landing.ts';
import enRefusals from '@/i18n/en/refusals.ts';
import enSettings from '@/i18n/en/settings.ts';
import enWords from '@/i18n/en/words.ts';
import frBoard from '@/i18n/fr/board.ts';
import frCard from '@/i18n/fr/card.ts';
import frCommon from '@/i18n/fr/common.ts';
import frLanding from '@/i18n/fr/landing.ts';
import frRefusals from '@/i18n/fr/refusals.ts';
import frSettings from '@/i18n/fr/settings.ts';
import frWords from '@/i18n/fr/words.ts';
import type { Locale } from '@/i18n/locale.ts';
import type { Namespace } from '@/i18n/namespaces.ts';

export const CATALOGUES = {
  en: {
    common: enCommon,
    landing: enLanding,
    board: enBoard,
    card: enCard,
    settings: enSettings,
    words: enWords,
    refusals: enRefusals,
  },
  fr: {
    common: frCommon,
    landing: frLanding,
    board: frBoard,
    card: frCard,
    settings: frSettings,
    words: frWords,
    refusals: frRefusals,
  },
} satisfies Record<Locale, Record<Namespace, object>>;

export function tFor<const N extends Namespace | readonly Namespace[]>(lng: Locale, ns: N): TFunction<N> {
  const instance = createInstance();
  void instance.init({
    lng,
    fallbackLng: false,
    resources: CATALOGUES,
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance.getFixedT(lng, ns);
}
