// The icon button that copies a text shown beside it: a check once it has. The caller
// says how it went, in a status of its own.
import { Check, Copy } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import type { CopyState } from './use-copy.ts';

export function CopyButton({ state, ...props }: { state: CopyState } & ComponentProps<typeof Button>) {
  return (
    <Button variant="ghost" size="icon-sm" {...props}>
      {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );
}
