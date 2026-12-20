import * as React from 'react';
import { cn } from '@/lib/utils';

/** A native checkbox in the theme's colour; it keeps the browser's own keyboard and focus. */
function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn('size-4 shrink-0 accent-primary disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    />
  );
}

export { Checkbox };
