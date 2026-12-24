// The card sheet's Dependencies: the card's own block first (passed in), the cards this one waits on (Blocked by) and the cards waiting on
// it (Blocks), each a link that opens that card, with its state in words and a Remove button, and
// under each list an add button that opens a card picker over the board's live cards. A card that
// would close a loop stays in the picker, disabled, saying so, and the input's description counts
// them, since the list's arrow keys skip disabled options. Changes are said through the polite live
// region; a refusal through the sheet's alert, with the picker left open.
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import {
  addDependency,
  removeDependency,
  type BoardCard,
  type CardDetail,
  type Column,
  type DependencyRef,
} from '@/db/board.ts';
import { wouldLoop, type Link } from '@/domain/dependencies.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { sentence } from '@/lib/utils.ts';

type Side = 'blocked_by' | 'blocks';

const WORDS: Record<Side, { heading: string; add: string; title: string; empty: string }> = {
  blocked_by: {
    heading: 'Blocked by',
    add: 'Add blocker',
    title: 'Add a card this one waits on',
    empty: 'Waits on no card.',
  },
  blocks: {
    heading: 'Blocks',
    add: 'Add a card it blocks',
    title: 'Add a card that waits on this one',
    empty: 'No card waits on it.',
  },
};

/** The other card's state, in words. */
function stateOf(side: Side, d: DependencyRef): string | null {
  if (d.archived) return 'Archived';
  if (side === 'blocked_by') return d.open ? 'Open' : 'Done';
  return d.open ? 'Waiting' : null;
}

/** The picker filters on the title only: the option's value is the card's id. */
const byTitle = (_value: string, search: string, keywords?: string[]) =>
  (keywords ?? []).join(' ').toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

export function CardDependencies(props: {
  card: CardDetail;
  /** The board's live cards, for the picker and the loop check. */
  cards: BoardCard[];
  columns: Column[];
  /** The board link of a card, kept in the board's view. */
  cardHref: (cardId: string) => string;
  onOpen: (cardId: string) => void;
  onChanged: () => Promise<void>;
  /** A refusal, said in the sheet's alert. */
  onError: (message: string | null) => void;
  /** What comes first under the heading: the card's own block. */
  children?: ReactNode;
}) {
  const { children, ...lists } = props;
  const heading = useId();
  const links: Link[] = props.cards.flatMap((c) => c.blocked_by.map((b) => ({ card_id: c.id, blocker_id: b.id })));
  return (
    <section className="space-y-3" aria-labelledby={heading}>
      <h3 id={heading} className="text-xs font-semibold text-muted-foreground uppercase">
        Dependencies
      </h3>
      {children}
      {(['blocked_by', 'blocks'] as const).map((side) => (
        <DependencyList key={side} side={side} links={links} {...lists} />
      ))}
    </section>
  );
}

function DependencyList(props: Parameters<typeof CardDependencies>[0] & { side: Side; links: Link[] }) {
  const { card, side } = props;
  const words = WORDS[side];
  const items = card[side];
  const ids = { heading: useId(), note: useId() };
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const archived = card.archived_at !== null;

  const taken = new Set([card.id, ...items.map((d) => d.id)]);
  const options = props.cards
    .filter((c) => !taken.has(c.id))
    .map((c) => ({
      card: c,
      column: props.columns.find((col) => col.id === c.column_id)?.name ?? '',
      loops: side === 'blocked_by' ? wouldLoop(props.links, card.id, c.id) : wouldLoop(props.links, c.id, card.id),
    }));
  const loops = options.filter((o) => o.loops).length;

  /**
   * Runs one change at a time, `done` as soon as it went through, and stays busy until the board
   * is refetched, so no pick or remove works on rows older than the change. True when it went
   * through. The board's reload reports its own failures and never rejects.
   */
  async function change(run: () => Promise<void>, said: string, done?: () => void): Promise<boolean> {
    if (busy) {
      announceSuccess('Still saving the last change.');
      return false;
    }
    setBusy(true);
    let made = false;
    try {
      await run();
      made = true;
      props.onError(null);
      announceSuccess(said);
      done?.();
    } catch (e) {
      props.onError(sentence((e as Error).message.replace(/^[a-z ]+: /, '')));
    }
    await props.onChanged();
    setBusy(false);
    return made;
  }

  // The picker closes as soon as the link is made, so its final focus finds the add button, never
  // disabled; a refusal (such as a loop through an archived card's link, which the board does not
  // show) leaves it open with the search as typed.
  function add(other: BoardCard) {
    void change(
      () =>
        side === 'blocked_by'
          ? addDependency(supabase, card.workspace_id, card.id, other.id)
          : addDependency(supabase, card.workspace_id, other.id, card.id),
      side === 'blocked_by' ? `Now blocked by ${other.title}.` : `${other.title} now waits on this card.`,
      () => setPicking(false),
    );
  }

  function remove(d: DependencyRef, index: number) {
    // Once the list is redrawn: the next row's Remove, else the previous one's, else the add button
    // (none on an archived card), else the list's heading; after a refusal, the same row's Remove.
    const next = items[index + 1] ?? items[index - 1];
    void change(
      () =>
        side === 'blocked_by' ? removeDependency(supabase, card.id, d.id) : removeDependency(supabase, d.id, card.id),
      `${d.title} removed from ${words.heading}.`,
    ).then((made) =>
      requestAnimationFrame(() => {
        const row = made ? next : d;
        const target = row ? list.current?.querySelector<HTMLButtonElement>(`[data-remove="${row.id}"]`) : null;
        (target ?? addButton.current ?? title.current)?.focus();
      }),
    );
  }

  return (
    <div ref={list} className="space-y-2">
      <h4 ref={title} id={ids.heading} tabIndex={-1} className="text-sm font-medium outline-none">
        {words.heading}
        {items.length > 0 && <span className="text-muted-foreground"> ({items.length})</span>}
      </h4>
      {items.length > 0 ? (
        <ul aria-labelledby={ids.heading} className="space-y-1.5">
          {items.map((d, index) => {
            const state = stateOf(side, d);
            return (
              <li
                key={d.id}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border py-1 pr-1 pl-3 text-sm"
              >
                <a
                  href={props.cardHref(d.id)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    props.onOpen(d.id);
                  }}
                  className="min-w-0 flex-1 rounded-sm py-1 font-medium wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {d.title}
                </a>
                {state && <span className="text-xs text-muted-foreground">{state}</span>}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-remove={d.id}
                  disabled={busy}
                  aria-label={`Remove ${d.title} from ${words.heading}`}
                  onClick={() => remove(d, index)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{words.empty}</p>
      )}
      {!archived && (
        <>
          <Button ref={addButton} variant="outline" size="sm" onClick={() => setPicking(true)}>
            <Plus aria-hidden="true" /> {words.add}
          </Button>
          <Popover open={picking} onOpenChange={setPicking}>
            <PopoverContent
              anchor={addButton}
              align="start"
              initialFocus={search}
              finalFocus={addButton}
              className="w-80 max-w-[calc(100vw-2rem)] gap-2 p-2"
            >
              <PopoverHeader className="px-1 pt-1">
                <PopoverTitle>{words.title}</PopoverTitle>
              </PopoverHeader>
              <Command filter={byTitle} label={words.title}>
                <CommandInput
                  ref={search}
                  placeholder="Find a card"
                  aria-describedby={loops > 0 ? ids.note : undefined}
                />
                <CommandList>
                  <CommandEmpty>No card matches.</CommandEmpty>
                  {options.map((o) => (
                    <CommandItem
                      key={o.card.id}
                      value={o.card.id}
                      keywords={[o.card.title]}
                      disabled={o.loops}
                      onSelect={() => add(o.card)}
                    >
                      <span className="min-w-0 flex-1 truncate">{o.card.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {o.loops ? 'would loop' : o.column}
                      </span>
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
              {loops > 0 && (
                <p id={ids.note} className="px-1 text-xs text-muted-foreground">
                  {loops === 1 ? '1 card would close a loop, so it' : `${loops} cards would close a loop, so they`}{' '}
                  can't be picked.
                </p>
              )}
            </PopoverContent>
          </Popover>
        </>
      )}
    </div>
  );
}
