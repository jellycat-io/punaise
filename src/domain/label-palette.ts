// The label colours, in the database's order (`label_color`), with their names and the classes
// that paint a chip: the colour's strong shade on its tint (src/styles.css, measured in
// tests/contrast.test.ts). No teal, the MCP agent's colour, and no clay, Claude's.
import type { TFunction } from 'i18next';

export const LABEL_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** A colour's name, as the label form and its announcements say it. */
export const labelColorName = (t: TFunction<'words'>, color: LabelColor): string => t(`labelColor.${color}`);

/** The chip's text and tint, and its dot, as whole class names so Tailwind finds them. */
export const LABEL_CLASSES: Record<LabelColor, { chip: string; dot: string }> = {
  gray: { chip: 'bg-label-gray-tint text-label-gray', dot: 'bg-label-gray' },
  red: { chip: 'bg-label-red-tint text-label-red', dot: 'bg-label-red' },
  orange: { chip: 'bg-label-orange-tint text-label-orange', dot: 'bg-label-orange' },
  yellow: { chip: 'bg-label-yellow-tint text-label-yellow', dot: 'bg-label-yellow' },
  green: { chip: 'bg-label-green-tint text-label-green', dot: 'bg-label-green' },
  blue: { chip: 'bg-label-blue-tint text-label-blue', dot: 'bg-label-blue' },
  purple: { chip: 'bg-label-purple-tint text-label-purple', dot: 'bg-label-purple' },
  pink: { chip: 'bg-label-pink-tint text-label-pink', dot: 'bg-label-pink' },
};
