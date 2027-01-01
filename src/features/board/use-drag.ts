// Card tiles, columns and checklist items dragged with native HTML5 drag events. The browser's
// own drag image is translucent and cannot be styled, so it is replaced by a blank one and the
// dragged element is drawn in a portal above the page.
import { useEffect, useRef, useState, type DragEvent, type RefObject } from 'react';

export type Drag = {
  /** The dragged card's or column's id. */
  id: string;
  width: number;
  height: number;
  /** The pointer's offset in the element, so the overlay stays where it was picked up. */
  dx: number;
  dy: number;
  x: number;
  y: number;
};

/** Where a card lands: a column and its index among that column's other cards. */
export type DropTarget = { columnId: string; index: number };

/** Where a column lands: its index among the other columns. */
export type ColumnTarget = { index: number };

/** Where a checklist item lands: its index among the card's other items. */
export type ItemTarget = { index: number };

/** The column under the pointer, and how many of its other tiles sit above the pointer. */
export function cardTargetAt(event: globalThis.DragEvent, cardId: string): DropTarget | null {
  const column = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-column-id]') : null;
  const columnId = column?.dataset.columnId;
  if (!column || !columnId) return null;
  const index = [...column.querySelectorAll<HTMLElement>('[data-card-id]')].filter((tile) => {
    if (tile.dataset.cardId === cardId) return false;
    // The attribute is on the tile's button, whose own box is the title's line: the item is the tile.
    const box = (tile.closest('li') ?? tile).getBoundingClientRect();
    return box.top + box.height / 2 < event.clientY;
  }).length;
  return { columnId, index };
}

/** Over the board, how many of the other columns sit left of the pointer. */
export function columnTargetAt(event: globalThis.DragEvent, columnId: string): ColumnTarget | null {
  const lane = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-board-lane]') : null;
  if (!lane) return null;
  const index = [...lane.querySelectorAll<HTMLElement>('[data-column-id]')].filter((column) => {
    if (column.dataset.columnId === columnId) return false;
    const box = column.getBoundingClientRect();
    return box.left + box.width / 2 < event.clientX;
  }).length;
  return { index };
}

/** Over a checklist, how many of its other items sit above the pointer. */
export function itemTargetAt(event: globalThis.DragEvent, itemId: string): ItemTarget | null {
  const list = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-checklist]') : null;
  // Only the list the item is on: a criterion never lands among the checklist's items, nor the reverse.
  if (!list?.querySelector(`[data-item-id="${CSS.escape(itemId)}"]`)) return null;
  const index = [...list.querySelectorAll<HTMLElement>('[data-item-id]')].filter((row) => {
    if (row.dataset.itemId === itemId) return false;
    const box = row.getBoundingClientRect();
    return box.top + box.height / 2 < event.clientY;
  }).length;
  return { index };
}

/** How a slot where a dragged element would land looks, at any size and radius. */
export const DROP_SLOT = 'border-2 border-dashed border-primary bg-primary/10';

/**
 * The items with null where the dragged one would land. The drop index counts the other items
 * only; the dragged one keeps its place, hidden, since taking it out of the page would end its drag.
 */
export function withSlot<T extends { id: string }>(items: T[], draggedId: string | null, index: number | null) {
  const slots: (T | null)[] = [...items];
  if (index === null) return slots;
  const next = items.filter((i) => i.id !== draggedId)[index];
  slots.splice(next ? slots.indexOf(next) : slots.length, 0, null);
  return slots;
}

const same = <T extends object>(a: T | null, b: T | null) =>
  a === b || (a !== null && b !== null && Object.keys(a).every((k) => a[k as keyof T] === b[k as keyof T]));

/**
 * One kind of drag (`kind` names its data type): `locate` says where the pointer would drop the
 * dragged element, or null where it cannot land, and `onDrop` lands it there.
 */
export function useDrag<T extends object>(
  kind: 'card' | 'column' | 'checklist-item',
  locate: (event: globalThis.DragEvent, id: string) => T | null,
  onDrop: (id: string, target: T) => void,
): {
  drag: Drag | null;
  target: T | null;
  blank: RefObject<HTMLDivElement | null>;
  start: (event: DragEvent<HTMLElement>, id: string, shown?: HTMLElement | null) => void;
} {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<T | null>(null);
  const blank = useRef<HTMLDivElement>(null);
  const dropRef = useRef(onDrop);
  const locateRef = useRef(locate);
  useEffect(() => {
    dropRef.current = onDrop;
    locateRef.current = locate;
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

  /** `shown` is the element the overlay stands for, when the drag starts on a handle inside it. */
  function start(event: DragEvent<HTMLElement>, id: string, shown?: HTMLElement | null) {
    // A card dragged inside a column must not also start the column's drag.
    event.stopPropagation();
    const box = (shown ?? event.currentTarget).getBoundingClientRect();
    event.dataTransfer.setData(`text/${kind}-id`, id);
    event.dataTransfer.effectAllowed = 'move';
    if (blank.current) event.dataTransfer.setDragImage(blank.current, 0, 0);
    const next = {
      id,
      width: box.width,
      height: box.height,
      dx: event.clientX - box.left,
      dy: event.clientY - box.top,
      x: event.clientX,
      y: event.clientY,
    };
    // A frame later: changing the dragged element during dragstart cancels the drag in Chromium.
    pending.current = requestAnimationFrame(() => setDrag(next));
  }

  useEffect(() => {
    if (!drag) return;
    let current: T | null = null;
    const over = (event: globalThis.DragEvent) => {
      const next = locateRef.current(event, drag.id);
      if (next) {
        // Only a drop target accepts the drop; anywhere else the drag ends as a cancel.
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      }
      if (same(next, current)) return;
      current = next;
      setTarget(next);
    };
    // A drop moves the element, which may unmount it before its dragend: the drop ends the drag then.
    const drop = (event: globalThis.DragEvent) => {
      event.preventDefault();
      const landed = current;
      setDrag(null);
      setTarget(null);
      if (landed) dropRef.current(drag.id, landed);
    };
    // No mouse event fires during a native drag, so one means the drag is over: it catches a drag
    // whose element a reload unmounted, since that element's dragend never reaches the document.
    const gone = () => {
      setDrag(null);
      setTarget(null);
    };
    // WebKit sends no dragover for the move that enters an element: a release right then counts only
    // if its dragenter was accepted too.
    document.addEventListener('dragenter', over);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    document.addEventListener('mousemove', gone);
    return () => {
      document.removeEventListener('dragenter', over);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
      document.removeEventListener('mousemove', gone);
    };
  }, [drag]);

  return { drag, target, blank, start };
}
