// The card sheet's Dependencies: the card's own block first (passed in), the cards this one waits on (Blocked by) and the cards waiting on
// it (Blocks), each a link that opens that card, with its state in words and a Remove button, and
// under each list an add button that opens a card picker over the board's live cards. A card that
// would close a loop stays in the picker, disabled, saying so, and the input's description counts
// them, since the list's arrow keys skip disabled options. Changes are said through the polite live
// region; a refusal through the sheet's alert, with the picker left open.
import { Plus, X } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { SheetSection } from './sheet-section.tsx';
import { useErrorMessage } from '@/lib/errors.ts';
import { useCardWrite } from '@/query/card.ts';

type Side = 'blocked_by' | 'blocks';

/** Each list's words, under `dependencies.<key>` in the catalogue. */
const WORDS = { blocked_by: 'blockedBy', blocks: 'blocks' } as const satisfies Record<Side, string>;

/** The other card's state, in words. */
function stateOf(t: TFunction<'card'>, side: Side, d: DependencyRef): string | null {
  if (d.archived) return t('dependencies.archived');
  if (side === 'blocked_by') return d.open ? t('dependencies.open') : t('dependencies.done');
  return d.open ? t('dependencies.waiting') : null;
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
  /** A refusal, said in the sheet's alert. */
  onError: (message: string | null) => void;
  /** What comes first under the heading: the card's own block. */
  children?: ReactNode;
}) {
  const { t } = useTranslation('card');
  const { children, ...lists } = props;
  const links: Link[] = props.cards.flatMap((c) => c.blocked_by.map((b) => ({ card_id: c.id, blocker_id: b.id })));
  return (
    <SheetSection heading={t('dependencies.heading')}>
      {children}
      {(['blocked_by', 'blocks'] as const).map((side) => (
        <DependencyList key={side} side={side} links={links} {...lists} />
      ))}
    </SheetSection>
  );
}

function DependencyList(props: Parameters<typeof CardDependencies>[0] & { side: Side; links: Link[] }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('card');
  const { card, side } = props;
  const key = WORDS[side];
  const words = {
    heading: t(`dependencies.${key}.heading`),
    add: t(`dependencies.${key}.add`),
    title: t(`dependencies.${key}.title`),
    empty: t(`dependencies.${key}.empty`),
  };
  const items = card[side];
  const ids = { heading: useId(), note: useId() };
  const [picking, setPicking] = useState(false);
  const { write, pending: busy } = useCardWrite(card.workspace_id, card.id);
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
   * is refetched, so no pick or remove works on rows older than the change. A refusal changed
   * nothing: the list is free again at once, while the refetch that follows it runs. True when it
   * went through.
   */
  async function change(run: () => Promise<void>, said: string, done?: () => void): Promise<boolean> {
    if (busy) {
      announceSuccess(t('dependencies.stillSaving'));
      return false;
    }
    return write(async () => {
      await run();
      props.onError(null);
      announceSuccess(said);
      done?.();
    }).then(
      () => true,
      (e: unknown) => {
        props.onError(sayError(e));
        return false;
      },
    );
  }

  // The picker closes as soon as the link is made, so its final focus finds the add button, never
  // disabled; a refusal (such as a loop through an archived card's link, which the board does not
  // show) leaves it open with the search as typed.
  function add(other: BoardCard) {
    void change(
      () =>
        side === 'blocked_by'
          ? addDependency(supabase, card.workspace_id, card.id, other.id, { existingCounts: true })
          : addDependency(supabase, card.workspace_id, other.id, card.id, { existingCounts: true }),
      side === 'blocked_by'
        ? t('dependencies.nowBlockedBy', { title: other.title })
        : t('dependencies.nowWaits', { title: other.title }),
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
      t('dependencies.removed', { title: d.title, list: words.heading }),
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
            const state = stateOf(t, side, d);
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
                  aria-label={t('dependencies.remove', { title: d.title, list: words.heading })}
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
                  placeholder={t('dependencies.find')}
                  aria-describedby={loops > 0 ? ids.note : undefined}
                />
                <CommandList>
                  <CommandEmpty>{t('dependencies.noMatch')}</CommandEmpty>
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
                        {o.loops ? t('dependencies.wouldLoop') : o.column}
                      </span>
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
              {loops > 0 && (
                <p id={ids.note} className="px-1 text-xs text-muted-foreground">
                  {t('dependencies.loops', { count: loops })}
                </p>
              )}
            </PopoverContent>
          </Popover>
        </>
      )}
    </div>
  );
}
