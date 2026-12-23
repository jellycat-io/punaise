// The card sheet's Checklist: its items in order, each ticked, edited in place, dragged by its grip
// or moved with Alt+Up and Alt+Down, moved or removed from its menu, and a field to add one. Saves
// run one at a time and say what changed through the polite live region, as the Details do.
import { ArrowDown, ArrowUp, Ellipsis, GripVertical, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  addChecklistItem,
  CHECKLIST_ITEM_MAX,
  CHECKLIST_MAX,
  moveChecklistItemBetween,
  removeChecklistItem,
  updateChecklistItem,
  type ChecklistItem,
} from '@/db/board.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { progressWords } from './checklist.ts';
import { BlankDragImage, DragOverlay } from './drag-overlay.tsx';
import { DROP_SLOT, itemTargetAt, useDrag, withSlot } from './use-drag.ts';

export function CardChecklist(props: {
  cardId: string;
  items: ChecklistItem[];
  onChanged: () => Promise<void>;
  /** The database's refusal, shown by the sheet; null clears it. */
  onError: (message: string | null) => void;
}) {
  const { items } = props;
  const ids = { heading: useId(), add: useId() };
  const [draft, setDraft] = useState('');
  const addField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const done = items.filter((i) => i.done_at !== null).length;
  // The items as last drawn: a queued save reads them when it runs, not when it was asked for,
  // so a quick run of ticks or moves works from the result of the one before.
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  });
  const progress = () => {
    const now = latest.current;
    return progressWords(now.filter((i) => i.done_at !== null).length, now.length);
  };

  /**
   * Runs one save after the other, as the Details' do. `plan` sees the latest items and returns the
   * write, or null when there is nothing left to do (the item is gone, already at an end). Once the
   * sheet has redrawn, `said` is announced with the new items and `after` runs; neither after a
   * failure. Focus held by an element the redraw moved is put back.
   */
  const queue = useRef(Promise.resolve());
  function enqueue(
    plan: (now: ChecklistItem[]) => (() => Promise<unknown>) | null,
    said: () => string,
    after?: () => void,
  ) {
    queue.current = queue.current.then(async () => {
      const write = plan(latest.current);
      if (!write) return;
      const focused = document.activeElement as HTMLElement | null;
      try {
        await write();
      } catch (e) {
        props.onError((e as Error).message);
        return;
      }
      props.onError(null);
      await props.onChanged();
      await new Promise(requestAnimationFrame);
      announceSuccess(said());
      // Only when the redraw dropped focus to the page, never away from where the person went.
      const dropped = document.activeElement === null || document.activeElement === document.body;
      if (dropped && focused && focused !== document.body && focused.isConnected) focused.focus();
      after?.();
    });
    return queue.current;
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return props.onError('A checklist item needs text.');
    setDraft('');
    await enqueue(
      () => () => addChecklistItem(supabase, props.cardId, text),
      () => `${text} added, ${progress()}.`,
    );
  }

  /**
   * Moves an item to the index `to` gives among the others, read from the items as the saves
   * before it left them; null leaves it where it is.
   */
  function place(id: string, to: (at: number, others: ChecklistItem[]) => number | null) {
    let said = '';
    void enqueue(
      (now) => {
        const at = now.findIndex((i) => i.id === id);
        const item = now[at];
        const others = now.filter((i) => i.id !== id);
        const index = item ? to(at, others) : null;
        if (!item || index === null || index === at || index < 0 || index >= now.length) return null;
        said = `${item.body} moved to ${index + 1} of ${now.length}.`;
        return () =>
          moveChecklistItemBetween(supabase, id, {
            above: others[index - 1]?.id ?? null,
            below: others[index]?.id ?? null,
          });
      },
      () => said,
    );
  }
  const move = (id: string, by: -1 | 1) => place(id, (at) => at + by);

  // A drop names the items it landed between, as drawn, so a save still queued ahead of it cannot
  // shift it: it lands below the same item, or above it, or not at all if both are gone.
  const itemDrag = useDrag('checklist-item', itemTargetAt, (id, target) => {
    const drawn = latest.current.filter((i) => i.id !== id);
    const above = drawn[target.index - 1]?.id;
    const below = drawn[target.index]?.id;
    place(id, (_, others) => {
      const after = others.findIndex((i) => i.id === above);
      const before = others.findIndex((i) => i.id === below);
      if (after !== -1) return after + 1;
      if (before !== -1) return before;
      if (above === undefined) return 0;
      if (below === undefined) return others.length;
      return null;
    });
  });
  const dragged = items.find((i) => i.id === itemDrag.drag?.id);

  function remove(id: string) {
    let body = '';
    let next: string | undefined;
    void enqueue(
      (now) => {
        const at = now.findIndex((i) => i.id === id);
        const item = now[at];
        if (!item) return null;
        body = item.body;
        // Focus goes to the item that takes its place, or the one before, or the add field.
        next = (now[at + 1] ?? now[at - 1])?.id;
        return () => removeChecklistItem(supabase, id);
      },
      () => `${body} removed, ${progress()}.`,
      () => {
        const target = next && list.current?.querySelector<HTMLElement>(`[data-item-toggle="${next}"]`);
        (target || addField.current)?.focus();
      },
    );
  }

  return (
    <section className="space-y-3" aria-labelledby={ids.heading}>
      <h3 id={ids.heading} className="text-xs font-semibold text-muted-foreground uppercase">
        Checklist
        {items.length > 0 && (
          <span className="font-normal normal-case">
            <span aria-hidden="true"> · </span>
            <span className="sr-only">, </span>
            {progressWords(done, items.length)}
          </span>
        )}
      </h3>
      {items.length > 0 && (
        <ul ref={list} data-checklist className="space-y-1">
          {/* The dragged row stays in the page, hidden, so its drag goes on. */}
          {withSlot(items, itemDrag.drag?.id ?? null, itemDrag.target?.index ?? null).map((item) =>
            item === null ? (
              <DropSlot key="drop" height={itemDrag.drag?.height} />
            ) : (
              <ChecklistRow
                key={item.id}
                item={item}
                first={item.id === items[0]?.id}
                last={item.id === items.at(-1)?.id}
                dragged={item.id === itemDrag.drag?.id}
                onDragStart={(event, row) => itemDrag.start(event, item.id, row)}
                onToggle={() => {
                  // From the latest items, so a quick second click puts the tick back.
                  let on = false;
                  void enqueue(
                    (now) => {
                      const current = now.find((i) => i.id === item.id);
                      if (!current) return null;
                      on = current.done_at === null;
                      return () => updateChecklistItem(supabase, item.id, { done: on });
                    },
                    () => `${item.body} ${on ? 'checked' : 'unchecked'}, ${progress()}.`,
                  );
                }}
                onEdit={(body) =>
                  enqueue(
                    () => () => updateChecklistItem(supabase, item.id, { body }),
                    () => `Checklist item changed to ${body}.`,
                  )
                }
                onMove={(by) => move(item.id, by)}
                onRemove={() => remove(item.id)}
              />
            ),
          )}
        </ul>
      )}
      <BlankDragImage ref={itemDrag.blank} />
      {itemDrag.drag && dragged && (
        <DragOverlay drag={itemDrag.drag}>
          <div className="flex rotate-1 items-center gap-2 rounded-md border border-primary bg-popover py-1.5 pr-2 pl-8 text-sm shadow-lg">
            <span className={dragged.done_at ? 'text-muted-foreground line-through' : ''}>{dragged.body}</span>
          </div>
        </DragOverlay>
      )}
      {items.length < CHECKLIST_MAX ? (
        <form className="flex gap-2" onSubmit={(e) => void add(e)}>
          <label htmlFor={ids.add} className="sr-only">
            Add a checklist item
          </label>
          <Input
            id={ids.add}
            ref={addField}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add an item"
            maxLength={CHECKLIST_ITEM_MAX}
            autoComplete="off"
          />
          {/* Kept enabled while saving, so focus never drops to the page. */}
          <Button type="submit" variant="outline">
            Add
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">A card holds at most {CHECKLIST_MAX} checklist items.</p>
      )}
    </section>
  );
}

/** Where a dragged item would land, as tall as the item. */
const DropSlot = ({ height }: { height: number | undefined }) => (
  <li aria-hidden="true" className={`rounded-md ${DROP_SLOT}`} style={{ height }} />
);

function ChecklistRow(props: {
  item: ChecklistItem;
  first: boolean;
  last: boolean;
  dragged: boolean;
  /** Starts a drag from the grip; `row` is the item the overlay stands for. */
  onDragStart: (event: DragEvent<HTMLElement>, row: HTMLElement | null) => void;
  onToggle: () => void;
  onEdit: (body: string) => Promise<void>;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { item } = props;
  const [editing, setEditing] = useState<string | null>(null);
  const textButton = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLLIElement>(null);
  const ids = { field: useId() };

  /** Back to the text button after Enter or Escape; a blur leaves focus where the person went. */
  function stopEditing(refocus: boolean) {
    setEditing(null);
    if (refocus) requestAnimationFrame(() => textButton.current?.focus());
  }

  async function save(refocus: boolean) {
    if (editing === null) return;
    const body = editing.trim();
    stopEditing(refocus);
    if (body && body !== item.body) await props.onEdit(body);
  }

  function shortcut(event: KeyboardEvent) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    props.onMove(event.key === 'ArrowUp' ? -1 : 1);
  }

  return (
    <li
      ref={row}
      data-item-id={item.id}
      hidden={props.dragged}
      className="group flex items-center gap-2 rounded-md py-0.5 pr-0.5 hover:bg-muted/60"
      onKeyDown={shortcut}
    >
      {/* The pointer's way to reorder; the keyboard's is Alt+Up and Alt+Down, or the menu. */}
      <span
        draggable
        onDragStart={(event) => props.onDragStart(event, row.current)}
        aria-hidden="true"
        title="Drag to reorder"
        className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-muted-foreground"
      >
        <GripVertical className="size-4" />
      </span>
      <Checkbox
        data-item-toggle={item.id}
        // Named by its text directly: the text button that also shows it is gone while editing.
        aria-label={item.body}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        checked={item.done_at !== null}
        onCheckedChange={() => props.onToggle()}
      />
      {editing === null ? (
        <button
          ref={textButton}
          type="button"
          className={`min-w-0 flex-1 rounded-sm px-1 py-1 text-left text-sm break-words ${
            item.done_at ? 'text-muted-foreground line-through' : ''
          }`}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          onClick={() => setEditing(item.body)}
        >
          {item.body}
          <span className="sr-only">, edit</span>
        </button>
      ) : (
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            void save(true);
          }}
        >
          <label htmlFor={ids.field} className="sr-only">
            Edit {item.body}
          </label>
          <Input
            id={ids.field}
            autoFocus
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            onBlur={() => void save(false)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              // Escape cancels the edit, not the sheet.
              e.preventDefault();
              e.stopPropagation();
              stopEditing(true);
            }}
            maxLength={CHECKLIST_ITEM_MAX}
            autoComplete="off"
          />
        </form>
      )}
      {/* The menu gives focus back to its button, Remove included: once the row is gone, the
          removal moves it to the item that took its place. */}
      <DropdownMenu>
        <DropdownMenuTrigger
          // Alt+Up and Alt+Down move the item (the row's shortcut) rather than open the menu.
          onKeyDown={(event) => {
            if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) event.preventBaseUIHandler();
          }}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted-foreground"
              aria-label={`Item actions, ${item.body}`}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem disabled={props.first} onClick={() => props.onMove(-1)}>
            <ArrowUp aria-hidden="true" /> Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={props.last} onClick={() => props.onMove(1)}>
            <ArrowDown aria-hidden="true" /> Move down
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={props.onRemove}>
            <Trash2 aria-hidden="true" /> Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
