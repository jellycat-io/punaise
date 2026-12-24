// The landing screenshots as the page uses them: each one's captured size, from shots.json, which
// `bun run landing:shots` writes with the images, and its srcset under /landing/.
import type { Locale } from '@/i18n/locale.ts';
import { shotFile, shotName, shotWidths, type Shot, type ShotSize } from './shot-files.ts';
import sizes from './shots.json';

export const shotSize = (shot: Omit<Shot, 'theme'>): ShotSize =>
  (sizes as Record<Locale, Record<string, ShotSize>>)[shot.locale][shotName(shot)]!;

/** The `srcset` of one shot, every width, served from /landing/. */
export const shotSrcSet = (shot: Shot): string =>
  shotWidths(shot.kind, shotSize(shot))
    .map((width) => `/landing/${shotFile(shot, width)} ${width}w`)
    .join(', ');

/** The smallest file, for `src`. */
export const shotSrc = (shot: Shot): string => `/landing/${shotFile(shot, shotWidths(shot.kind, shotSize(shot))[0]!)}`;
