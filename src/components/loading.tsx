// Placeholders for content on its way. Nothing shows for a moment, so a fast load never flickers;
// then the skeleton shows, hidden from assistive tech, and the label is announced once, politely.
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const DELAY = 180;

/**
 * A loading region: `aria-busy`, beside an sr-only status that gets `label` once the delay has passed, and
 * the skeleton children from then on. Without `label` it stays silent, for a place that already
 * says it is loading (a dialog's title, say). The pulse stops under `prefers-reduced-motion`, by
 * the global rule in `styles.css`.
 */
export function Loading(props: { label?: string; className?: string; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), DELAY);
    return () => clearTimeout(timer);
  }, []);
  // The status sits beside the busy region, not in it: assistive tech may hold back what changes
  // inside a busy subtree, and this one unmounts instead of ever turning idle.
  return (
    <div className="contents">
      {props.label !== undefined && (
        // Mounted empty first, so the text that follows is announced.
        <p role="status" className="sr-only">
          {shown ? props.label : ''}
        </p>
      )}
      <div aria-busy="true" className={props.className}>
        {shown && props.children}
      </div>
    </div>
  );
}

/** One placeholder shape: the ui part's skeleton, hidden from assistive tech. */
export function Bone({ className, ...props }: ComponentProps<'div'>) {
  return <Skeleton aria-hidden="true" className={className} {...props} />;
}

/** Placeholder lines of text, the last one shorter. */
export function BoneLines({ count = 2, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('space-y-2', className)}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={cn('h-4', i === count - 1 && count > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}
