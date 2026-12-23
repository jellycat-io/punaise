// A card's labels named from the workspace's palette, in the order they were put on.
import type { CardLabelRef, Label } from '@/db/board.ts';

export const labelsOf = (refs: CardLabelRef[], palette: Label[]): Label[] =>
  refs.flatMap((k) => palette.filter((l) => l.id === k.label_id));
