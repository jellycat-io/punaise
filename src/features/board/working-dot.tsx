/**
 * The sign beside a working agent's name: a dot whose ring pulses three times as it appears, then
 * rests, since movement past five seconds needs a way to stop it (WCAG 2.2.2). None under reduced
 * motion.
 */
export const WorkingDot = () => (
  <span aria-hidden="true" className="relative inline-flex size-2 shrink-0">
    <span className="absolute inset-0 rounded-full bg-agent opacity-60 motion-safe:animate-ping motion-safe:[animation-iteration-count:3]" />
    <span className="relative size-2 rounded-full bg-agent" />
  </span>
);
