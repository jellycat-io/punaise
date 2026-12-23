// A label as a chip: its name on its colour's tint, with a dot in the strong shade (the dot is the
// chip's 3:1 mark against the tile). The name is the label's whole accessible text.
import type { Label } from '@/db/board.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { cn } from '@/lib/utils.ts';

export function LabelChip(props: {
  label: Pick<Label, 'name' | 'color'>;
  className?: string;
  children?: React.ReactNode;
}) {
  const paint = LABEL_CLASSES[props.label.color];
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-sm px-1.5 py-px text-xs font-medium',
        paint.chip,
        props.className,
      )}
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', paint.dot)} />
      <span className="truncate">{props.label.name}</span>
      {props.children}
    </span>
  );
}
