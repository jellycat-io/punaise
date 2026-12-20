// Card tiles dragged with native HTML5 drag events. The browser's own drag image is translucent and
// cannot be styled, so it is replaced by a blank one and the tile is drawn in a portal above the page.
import { useEffect, useRef, useState, type DragEvent, type RefObject } from 'react';

export type CardDrag = {
  cardId: string;
  width: number;
  height: number;
  /** The pointer's offset in the tile, so the overlay stays where it was picked up. */
  dx: number;
  dy: number;
  x: number;
  y: number;
};

/** Where the card lands: a column and its index among that column's other cards. */
export type DropTarget = { columnId: string; index: number };

/** The column under the pointer, and how many of its other tiles sit above the pointer. */
function targetAt(event: globalThis.DragEvent, cardId: string): DropTarget | null {
  const column = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-column-id]') : null;
  const columnId = column?.dataset.columnId;
  if (!column || !columnId) return null;
  const index = [...column.querySelectorAll<HTMLElement>('[data-card-id]')].filter((tile) => {
    if (tile.dataset.cardId === cardId) return false;
    const box = tile.getBoundingClientRect();
    return box.top + box.height / 2 < event.clientY;
  }).length;
  return { columnId, index };
}

export function useCardDrag(onDrop: (cardId: string, target: DropTarget) => void): {
  drag: CardDrag | null;
  target: DropTarget | null;
  blank: RefObject<HTMLDivElement | null>;
  start: (event: DragEvent<HTMLElement>, cardId: string) => void;
} {
  const [drag, setDrag] = useState<CardDrag | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const blank = useRef<HTMLDivElement>(null);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  });
  const pending = useRef(0);

  // Ends any drag, even one that ends before the frame that starts it.
  useEffect(() => {
    const end = () => {
      cancelAnimationFrame(pending.current);
      setDrag(null);
      setTarget(null);
    };
    document.addEventListener('dragend', end);
    return () => document.removeEventListener('dragend', end);
  }, []);

  function start(event: DragEvent<HTMLElement>, cardId: string) {
    const box = event.currentTarget.getBoundingClientRect();
    event.dataTransfer.setData('text/card-id', cardId);
    event.dataTransfer.effectAllowed = 'move';
    if (blank.current) event.dataTransfer.setDragImage(blank.current, 0, 0);
    const next = {
      cardId,
      width: box.width,
      height: box.height,
      dx: event.clientX - box.left,
      dy: event.clientY - box.top,
      x: event.clientX,
      y: event.clientY,
    };
    // A frame later: changing the dragged tile during dragstart cancels the drag in Chromium.
    pending.current = requestAnimationFrame(() => setDrag(next));
  }

  useEffect(() => {
    if (!drag) return;
    let current: DropTarget | null = null;
    const over = (event: globalThis.DragEvent) => {
      const next = targetAt(event, drag.cardId);
      if (next) {
        // Only a column accepts the drop; anywhere else the drag ends as a cancel.
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      }
      if (next?.columnId === current?.columnId && next?.index === current?.index) return;
      current = next;
      setTarget(next);
    };
    // A drop moves the tile, which may unmount it before its dragend: the drop ends the drag then.
    const drop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      const landed = current;
      setDrag(null);
      setTarget(null);
      if (landed) dropRef.current(drag.cardId, landed);
    };
    // No mouse event fires during a native drag, so one means the drag is over: it catches a drag
    // whose tile a reload unmounted, since that tile's dragend never reaches the document.
    const gone = () => {
      setDrag(null);
      setTarget(null);
    };
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    document.addEventListener('mousemove', gone);
    return () => {
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
      document.removeEventListener('mousemove', gone);
    };
  }, [drag]);

  return { drag, target, blank, start };
}
