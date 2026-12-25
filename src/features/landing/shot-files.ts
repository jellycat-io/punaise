// The landing screenshots' names and widths, without their sizes, so the capture (on node) and the
// page share them: the whole board, the card's sheet, crops of the sheet and the Connections page's
// clients taken at 2×, each crop once in a desktop window and once in a phone's.
import type { Locale } from '@/i18n/locale.ts';

/** The crops beside the rows' text, in their order on the page. */
export const DETAIL_KINDS = ['claim', 'activity', 'pr', 'handoff', 'grants'] as const;
export const SHOT_KINDS = ['board', 'sheet', ...DETAIL_KINDS] as const;
export type ShotKind = (typeof SHOT_KINDS)[number];
export type DetailKind = (typeof DETAIL_KINDS)[number];
/** `narrow` is a crop taken in a 375 px window, where the sheet's text wraps to a phone's width. */
export type Shot = { kind: ShotKind; locale: Locale; theme: 'light' | 'dark'; narrow?: boolean };

/** A shot's size in CSS px, as captured. */
export type ShotSize = { width: number; height: number };

/** The window a narrow crop is taken in, in CSS px. */
export const NARROW_VIEWPORT = { width: 375, height: 2400 };

/** A shot's key in shots.json and the start of its file names. */
export const shotName = ({ kind, narrow }: Pick<Shot, 'kind' | 'narrow'>): string => (narrow ? `${kind}-narrow` : kind);

/** The widths a shot is encoded at: the board for a phone, a laptop and 2×; a crop at 1× and 2×. */
export const shotWidths = (kind: ShotKind, size: ShotSize): number[] =>
  kind === 'board' ? [720, 1280, 2048] : [size.width, size.width * 2];

export const shotFile = (shot: Shot, width: number): string =>
  `${shotName(shot)}-${shot.locale}-${shot.theme}-${width}.webp`;
