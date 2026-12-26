/**
 * The dot beside a working agent's name. With `pulse`, its ring pulses three times as it appears,
 * then rests, since movement past five seconds needs a way to stop it (WCAG 2.2.2); none under
 * reduced motion. A tile's dot rests, since the tile's own tint is what moves there.
 */
export const WorkingDot = ({ pulse = false }: { pulse?: boolean }) => (
  <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
    {pulse && (
      <span className="absolute inset-0 rounded-full bg-agent opacity-60 motion-safe:animate-ping motion-safe:[animation-iteration-count:3]" />
    )}
    <span className="relative size-2 rounded-full bg-agent" />
  </span>
);
