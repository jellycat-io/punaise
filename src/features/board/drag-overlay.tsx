// The dragged element's overlay (a card, a column or a checklist item) and the blank image that
// stands in for the browser's own drag image.
import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Drag } from './use-drag.ts';

/** The dragged card, column or checklist item, drawn above everything and following the pointer. */
export function DragOverlay({ drag, children }: { drag: Drag; children: ReactNode }) {
  const [at, setAt] = useState({ x: drag.x, y: drag.y });
  useEffect(() => {
    const move = (event: globalThis.DragEvent) => setAt({ x: event.clientX, y: event.clientY });
    document.addEventListener('dragover', move);
    return () => document.removeEventListener('dragover', move);
  }, []);
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-50"
      style={{ width: drag.width, transform: `translate(${at.x - drag.dx}px, ${at.y - drag.dy}px)` }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** The blank drag image: one transparent pixel in the page, since the browser draws only a rendered element. */
export function BlankDragImage({ ref }: { ref: RefObject<HTMLDivElement | null> }) {
  return <div ref={ref} aria-hidden="true" className="pointer-events-none fixed top-0 left-0 size-px" />;
}
