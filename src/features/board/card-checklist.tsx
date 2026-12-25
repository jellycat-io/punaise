// The card sheet's Checklist, and its Acceptance criteria with the same part: items in order, each
// ticked, edited in place, dragged by its grip or moved with Alt+Up and Alt+Down, moved or removed
// from its menu, and a field to add one; a met criterion also shows and takes its evidence. Saves
// run one at a time and say what changed through the polite live region, as the Details do.
import { ArrowDown, ArrowUp, Ellipsis, FileCheck, GripVertical, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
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
import { Popover, PopoverContent, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { madeBefore } from '@/lib/attempt.ts';
import {
  addChecklistItem,
  CHECKLIST_ITEM_MAX,
  CHECKLIST_MAX,
  CRITERIA_MAX,
  EVIDENCE_NOTE_MAX,
  EVIDENCE_URL_MAX,
  moveChecklistItemBetween,
  removeChecklistItem,
  updateChecklistItem,
  type CardDetail,
  type ChecklistItem,
  type ChecklistKind,
  type Evidence,
} from '@/db/board.ts';
import { evidenceLabel, isEvidenceUrl } from '@/domain/criteria.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useCardWrite } from '@/query/card.ts';
import { keys } from '@/query/keys.ts';
import { BlankDragImage, DragOverlay } from './drag-overlay.tsx';
import { DROP_SLOT, itemTargetAt, useDrag, withSlot } from './use-drag.ts';
import { SheetSection } from './sheet-section.tsx';
import { useErrorMessage } from '@/lib/errors.ts';

/** How many items each list holds: the checklist's tasks, or the card's acceptance criteria. */
const MAX = { task: CHECKLIST_MAX, criterion: CRITERIA_MAX } as const;

export function CardChecklist(props: {
  workspaceId: string;
  cardId: string;
  /** The checklist's tasks by default; `criterion` makes this the Acceptance criteria. */
  kind?: ChecklistKind;
  items: ChecklistItem[];
  /** The database's refusal, shown by the sheet; null clears it. */
  onError: (message: string | null) => void;
}) {
  const sayError = useErrorMessage();
  const { items } = props;
  const { t } = useTranslation('card');
  const { t: tc } = useTranslation('common');
  const kind = props.kind ?? 'task';
  // The list's words, under `checklist.task` or `checklist.criterion` in the catalogue.
  const words = {
    heading: t(`checklist.${kind}.heading`),
    progress: (count: number, total: number) => t(`checklist.${kind}.progress`, { count, total }),
    add: t(`checklist.${kind}.add`),
    placeholder: t(`checklist.${kind}.placeholder`),
    empty: kind === 'criterion' ? t('checklist.criterion.empty') : null,
    max: MAX[kind],
    full: t(`checklist.${kind}.full`, { max: MAX[kind] }),
    blank: t(`checklist.${kind}.blank`),
  };
  const ids = { heading: useId(), add: useId() };
  const [draft, setDraft] = useState('');
  const attempts = useAttempt<string>();
  const addField = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const done = items.filter((i) => i.done_at !== null).length;
  const client = useQueryClient();
  const { write } = useCardWrite(props.workspaceId, props.cardId);
  const listOf = (card: CardDetail | null | undefined) =>
    card ? (kind === 'criterion' ? card.criteria : card.checklist) : null;
  // The items as the card's last refresh left them: a queued save reads them when it runs, not
  // when it was asked for, so a quick run of ticks or moves works from the result of the one before.
  const latest = () =>
    listOf(client.getQueryData<CardDetail | null>(keys.card(props.workspaceId, props.cardId))) ?? items;
  const progress = () => {
    const now = latest();
    return words.progress(now.filter((i) => i.done_at !== null).length, now.length);
  };

  /**
   * Runs one save after the other, in the card's one order. `plan` sees the latest items and
   * returns the write, or null when there is nothing left to do (the item is gone, already at an
   * end). Once the sheet has redrawn, `said` is announced with the new items and `after` runs;
   * neither after a failure. Focus held by an element the redraw moved is put back.
   */
  function enqueue(
    plan: (now: ChecklistItem[]) => (() => Promise<unknown>) | null,
    said: () => string,
    after?: () => void,
    // False when the caller shows the refusal itself (the evidence form), so it is said once.
    showRefusal = true,
  ): Promise<string | null> {
    let focused: HTMLElement | null = null;
    let wrote = false;
    // Resolves to the refusal's words, or null once written (or when there is nothing to write).
    return write(async (card) => {
      const change = plan(listOf(card) ?? []);
      if (!change) return false;
      focused = document.activeElement as HTMLElement | null;
      await change();
      wrote = true;
    }).then(
      async () => {
        if (!wrote) return null;
        props.onError(null);
        await new Promise(requestAnimationFrame);
        announceSuccess(said());
        // Only when the redraw dropped focus to the page, never away from where the person went.
        const dropped = document.activeElement === null || document.activeElement === document.body;
        if (dropped && focused && focused !== document.body && focused.isConnected) focused.focus();
        after?.();
        return null;
      },
      (e: unknown) => {
        if (showRefusal) props.onError(sayError(e));
        return sayError(e);
      },
    );
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return props.onError(words.blank);
    // The field clears at once, for the next item; a failed add puts its text back, with its id.
    const attempt = attempts.take(text);
    attempts.settle();
    setDraft('');
    let earlier = false;
    const refusal = await enqueue(
      () => async () => {
        const stored = await addChecklistItem(supabase, props.cardId, text, null, kind, attempt.id);
        earlier = madeBefore({ body: text }, { body: attempt.sent }, { body: stored.body });
      },
      // The text goes back only into an empty field: with something typed since, the first try's
      // item is said as added, and the edit is not claimed kept.
      () =>
        earlier && addField.current?.value === ''
          ? tc('earlierAdded')
          : t('checklist.added', { body: earlier ? attempt.sent : text, progress: progress() }),
    );
    if (refusal === null && !earlier) return;
    // Not over what the person has typed since: that is another item, which this one's id is not.
    if (addField.current && addField.current.value !== '') return;
    setDraft(text);
    if (refusal !== null) return attempts.hold(attempt);
    // A retry that found the first try's item leaves it as it is: this text is a new item, in
    // the field the message points to.
    addField.current?.focus();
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
        said = t('checklist.moved', { body: item.body, position: index + 1, total: now.length });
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
    const drawn = latest().filter((i) => i.id !== id);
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
      () => t('checklist.removed', { body, progress: progress() }),
      () => {
        const target = next && list.current?.querySelector<HTMLElement>(`[data-item-toggle="${next}"]`);
        (target || addField.current)?.focus();
      },
    );
  }

  return (
    <SheetSection
      headingId={ids.heading}
      heading={
        <>
          {words.heading}
          {items.length > 0 && (
            <span className="font-normal normal-case">
              <span aria-hidden="true"> · </span>
              <span className="sr-only">, </span>
              {words.progress(done, items.length)}
            </span>
          )}
        </>
      }
    >
      {items.length === 0 && words.empty && <p className="text-sm text-muted-foreground">{words.empty}</p>}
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
                    () => t(`checklist.${kind}.${on ? 'on' : 'off'}`, { body: item.body, progress: progress() }),
                  );
                }}
                onEdit={(body) =>
                  enqueue(
                    () => () => updateChecklistItem(supabase, item.id, { body }),
                    () => t(`checklist.${kind}.edited`, { body }),
                  )
                }
                onEvidence={
                  kind === 'criterion'
                    ? (evidence) =>
                        enqueue(
                          () => () => updateChecklistItem(supabase, item.id, { evidence }),
                          () =>
                            t(evidence ? 'checklist.evidenceSaved' : 'checklist.evidenceCleared', { body: item.body }),
                          undefined,
                          false,
                        )
                    : undefined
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
      {items.length < words.max ? (
        <form className="flex gap-2" onSubmit={(e) => void add(e)}>
          <label htmlFor={ids.add} className="sr-only">
            {words.add}
          </label>
          <Input
            id={ids.add}
            ref={addField}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              // Emptied, the field drops the attempt a failed add put back: what comes next is new.
              if (!e.target.value.trim()) attempts.settle();
            }}
            placeholder={words.placeholder}
            maxLength={CHECKLIST_ITEM_MAX}
            autoComplete="off"
          />
          {/* Kept enabled while saving, so focus never drops to the page. */}
          <Button type="submit" variant="outline">
            {t('checklist.add')}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{words.full}</p>
      )}
    </SheetSection>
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
  onEdit: (body: string) => Promise<unknown>;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  /** A criterion's evidence save, null clearing it; absent on a checklist item. */
  onEvidence?: ((evidence: Evidence | null) => Promise<string | null>) | undefined;
}) {
  const { t } = useTranslation('card');
  const { item } = props;
  const [editing, setEditing] = useState<string | null>(null);
  const [proving, setProving] = useState(false);
  const textButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLLIElement>(null);
  const ids = { field: useId(), evidence: useId() };
  const met = item.done_at !== null;
  const proven = met && (item.evidence_note !== null || item.evidence_url !== null);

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
      className="group flex flex-wrap items-center gap-x-2 rounded-md py-0.5 pr-0.5 hover:bg-muted/60"
      onKeyDown={shortcut}
    >
      {/* The pointer's way to reorder; the keyboard's is Alt+Up and Alt+Down, or the menu. */}
      <span
        draggable
        onDragStart={(event) => props.onDragStart(event, row.current)}
        aria-hidden="true"
        title={t('checklist.drag')}
        className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center text-muted-foreground"
      >
        <GripVertical className="size-4" />
      </span>
      <Checkbox
        data-item-toggle={item.id}
        // Named by its text directly: the text button that also shows it is gone while editing.
        aria-label={item.body}
        aria-describedby={proven ? ids.evidence : undefined}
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
          <span className="sr-only">{t('checklist.edit')}</span>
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
            {t('checklist.editLabel', { body: item.body })}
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
              ref={menuButton}
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted-foreground"
              aria-label={t('checklist.actions', { body: item.body })}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem disabled={props.first} onClick={() => props.onMove(-1)}>
            <ArrowUp aria-hidden="true" /> {t('move.up')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={props.last} onClick={() => props.onMove(1)}>
            <ArrowDown aria-hidden="true" /> {t('move.down')}
          </DropdownMenuItem>
          {props.onEvidence && (
            <DropdownMenuItem
              disabled={!met}
              // Once the menu has closed and given focus back, so the popover's own focus holds.
              onClick={() => requestAnimationFrame(() => setProving(true))}
            >
              <FileCheck aria-hidden="true" /> {met ? t('checklist.evidence') : t('checklist.evidenceFirst')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={props.onRemove}>
            <Trash2 aria-hidden="true" /> {t('checklist.remove')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {proven && (
        <p id={ids.evidence} className="basis-full pr-8 pb-1 pl-[3.25rem] text-xs break-words text-muted-foreground">
          <span className="sr-only">{t('checklist.evidenceSr')}</span>
          {item.evidence_note}
          {item.evidence_note && item.evidence_url && ' · '}
          {item.evidence_url && (
            <a
              href={item.evidence_url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              {evidenceLabel(item.evidence_url)}
              <span className="sr-only">{t('checklist.newTab')}</span>
            </a>
          )}
        </p>
      )}
      {props.onEvidence && proving && (
        <EvidenceForm anchor={menuButton} item={item} onClose={() => setProving(false)} onSave={props.onEvidence} />
      )}
    </li>
  );
}

/**
 * A met criterion's evidence, a note and an https link, in a popover on its menu button. Mounted
 * while open, so its fields start from the saved evidence each time.
 */
function EvidenceForm(props: {
  anchor: RefObject<HTMLButtonElement | null>;
  item: ChecklistItem;
  onClose: () => void;
  /** Resolves to the refusal's words, or null once saved. */
  onSave: (evidence: Evidence | null) => Promise<string | null>;
}) {
  const { t } = useTranslation('card');
  const { item } = props;
  const [note, setNote] = useState(item.evidence_note ?? '');
  const [url, setUrl] = useState(item.evidence_url ?? '');
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const ids = { note: useId(), url: useId(), error: useId(), refused: useId() };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const link = url.trim();
    if (link && !isEvidenceUrl(link)) return setError(t('checklist.notHttps'));
    const given = note.trim() || link ? { note: note.trim() || null, url: link || null } : null;
    // Open until saved: a refusal keeps what was typed, with its reason in the form.
    setSaving(true);
    setRefused(null);
    const refusal = await props.onSave(given);
    setSaving(false);
    if (refusal) setRefused(refusal);
    else props.onClose();
  }

  return (
    <Popover open onOpenChange={(open) => !open && props.onClose()}>
      <PopoverContent
        anchor={props.anchor}
        align="end"
        initialFocus={noteField}
        finalFocus={props.anchor}
        className="w-80 max-w-[calc(100vw-2rem)] gap-3"
      >
        <PopoverHeader>
          <PopoverTitle className="break-words">{t('checklist.evidenceTitle', { body: item.body })}</PopoverTitle>
        </PopoverHeader>
        <form className="space-y-3" onSubmit={(e) => void save(e)} noValidate>
          <div className="space-y-1">
            <label htmlFor={ids.note} className="text-xs font-medium">
              {t('checklist.note')}
            </label>
            <Textarea
              id={ids.note}
              ref={noteField}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={EVIDENCE_NOTE_MAX}
              rows={2}
              placeholder={t('checklist.notePlaceholder')}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={ids.url} className="text-xs font-medium">
              {t('checklist.link')}
            </label>
            <Input
              id={ids.url}
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              maxLength={EVIDENCE_URL_MAX}
              placeholder="https://"
              autoComplete="off"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? ids.error : undefined}
            />
            {error && (
              <p id={ids.error} role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
          {refused && (
            <p id={ids.refused} role="alert" className="text-xs text-destructive">
              {refused}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={props.onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" aria-disabled={saving || undefined}>
              {t('checklist.save')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
