// A control whose name only shows on hover and focus: an icon button with a tooltip that says what
// its `aria-label` says.
import type { ReactElement, ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function Tip(props: { label: ReactNode; render: ReactElement; children?: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={props.render}>{props.children}</TooltipTrigger>
      <TooltipContent side="bottom">{props.label}</TooltipContent>
    </Tooltip>
  );
}
