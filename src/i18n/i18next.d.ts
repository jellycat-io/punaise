// Types `t()` against the English catalogue: an unknown key or a missing interpolation value fails tsc.
import 'i18next';
import type board from './en/board.ts';
import type card from './en/card.ts';
import type common from './en/common.ts';
import type landing from './en/landing.ts';
import type refusals from './en/refusals.ts';
import type settings from './en/settings.ts';
import type words from './en/words.ts';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: {
      common: typeof common;
      landing: typeof landing;
      board: typeof board;
      card: typeof card;
      settings: typeof settings;
      words: typeof words;
      refusals: typeof refusals;
    };
  }
}
