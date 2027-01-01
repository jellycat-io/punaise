import { Archive, FolderGit2, Milestone as MilestoneIcon, Plus, Settings } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Bone, Loading } from '@/components/loading';
import { Tip } from '@/components/tip';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  archiveCard,
  createCard,
  createColumn,
  deleteColumn,
  dropSlot,
  renameColumn,
  setDoneColumn,
  positionBetween,
  restoreCard,
  setReadyColumn,
  type BoardCard,
  type Slot,
  type Card,
  type Column,
  type Claim,
  type Label,
  type Milestone,
  type Profile,
} from '@/db/board.ts';
import { AppLink } from '@/app/link.tsx';
import { useQueryClient } from '@tanstack/react-query';
import type { Board as BoardSnapshot } from '@/query/board.ts';
import { useWorkspaceWrite } from '@/query/board.ts';
import { useCardWrite } from '@/query/card.ts';
import { useCosts } from '@/query/usage.ts';
import { drawCard, drawColumn, useMoveCard, useMoveColumn } from '@/query/moves.ts';
import { rememberWorkspace } from '@/app/last-workspace.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { leaveCard, navigate, openCard, useSearch } from '@/app/navigation.ts';
import { boardPath, cardPath } from '@/app/routes.ts';
import { filterCards, filtering, parseView, sortCards, viewSearch, type CardView } from '@/domain/card-filter.ts';
import { useTitle } from '@/app/title.ts';
import { repositoryUrl } from '@/domain/github-link.ts';
import { useLeaveGoneWorkspace } from '@/features/workspaces/gone.ts';
import { PageFailed, PageNotFound } from '@/components/page-state.tsx';
import { announceSuccess, notifyError, notifySuccess } from '@/lib/notify.ts';
import { madeBefore } from '@/lib/attempt.ts';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { supabase } from '@/lib/supabase.ts';
import { ArchivedCards } from './archived-cards.tsx';
import { MilestonesSheet } from './milestones-sheet.tsx';
import { BoardFilter } from './board-filter.tsx';
import { sortLabel } from '@/domain/card-words.ts';
import { AddColumn } from './add-column.tsx';
import { ColumnHeader } from './column-header.tsx';
import { AgentTint } from './agent-tint.tsx';
import { TileDetails } from './tile-details.tsx';
import { showsDetails } from './tile.ts';
import { BlankDragImage, DragOverlay } from './drag-overlay.tsx';
import { boardBridge, type BoardBridge } from './board-bridge.ts';
import { CardPanel } from './card-panel.tsx';
import { useDoneCheck } from './done-check.tsx';
import { useBoard } from './use-board.ts';
import { lastActive } from '@/domain/agent-work.ts';
import { useToday } from './use-today.ts';
import { useWorkingClaims } from './use-working-claims.ts';
import {
  cardTargetAt,
  columnTargetAt,
  DROP_SLOT,
  useDrag,
  withSlot,
  type ColumnTarget,
  type DropTarget,
} from './use-drag.ts';
import { ShownError, useErrorMessage } from '@/lib/errors.ts';

/** Alt with these keys moves a focused tile a step. */
const SHIFT_KEYS: Partial<Record<string, 'up' | 'down' | 'left' | 'right'>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** A card tile's face, shared by the tile and the card being dragged. */
const TILE = 'w-full rounded-lg border bg-card px-3 py-2.5 text-left text-sm break-words';

/**
 * The edge of a tile whose agent is at work: a shadow, so it takes no room and leaves the border to
 * hover, focus and the open card. Forced colours drop shadows, so there it is the border itself,
 * its extra width taken from the padding.
 */
const WORKING_EDGE = 'inset-shadow-[5px_0_0_0_var(--agent)] forced-colors:border-l-[5px] forced-colors:pl-2';

/** Puts focus on a card's tile once the board has drawn it, or on `fallback` when it is not drawn. */
const focusCard = (cardId: string, fallback: string) =>
  requestAnimationFrame(() =>
    (document.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`) ?? document.getElementById(fallback))?.focus(),
  );

export function Board({ workspaceId, cardId }: { workspaceId: string; cardId: string | null }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  const { t: tc } = useTranslation('common');
  const { data, failure: loadFailure, notFound, gone, settling, tinted, read, retry } = useBoard(workspaceId, cardId);
  const { write } = useWorkspaceWrite(workspaceId);
  const { write: writeOpen } = useCardWrite(workspaceId, cardId ?? '');
  const client = useQueryClient();
  const moveCards = useMoveCard(workspaceId);
  const moveColumns = useMoveColumn(workspaceId);
  const today = useToday();
  // What the sidebar's list already knows, so the loading toolbar matches the one coming.
  const known = useWorkspaces().workspaces?.find((w) => w.id === workspaceId);
  // A board that loaded is the person's: it is the one a signed-in `/` opens next time.
  // Read from the data, which still holds the last board while the next one loads.
  const me = data?.me.id;
  const loaded = data?.workspace.id;
  useEffect(() => {
    if (me && loaded) rememberWorkspace(me, loaded);
  }, [me, loaded]);
  // The filter and sort live in the query string, kept as cards open and close; read back through
  // parseView, so a link with unknown values loses them on the first change.
  const view = parseView(useSearch());
  const query = viewSearch(view);
  const board = boardPath(workspaceId, query);
  const searchField = useRef<HTMLInputElement>(null);
  /** A menu or select change pushes a history entry, so Back undoes it. */
  function changeView(next: CardView, { replace = false } = {}) {
    const search = viewSearch(next);
    navigate(cardId ? cardPath(workspaceId, cardId, search) : boardPath(workspaceId, search), { replace });
    if (next.sort !== view.sort) announceSuccess(t('board.sorted', { sort: sortLabel(tw, next.sort).toLowerCase() }));
  }
  /** A column's cards as the board shows them, or as `from` holds them: filtered, then sorted. */
  const shownIn = (columnId: string, from: BoardSnapshot | null = data) =>
    sortCards(
      filterCards(from?.cards.filter((c) => c.column_id === columnId) ?? [], view, {
        me: from?.me.id ?? '',
        today,
        doneColumn: from?.columns.find((c) => c.done)?.id ?? null,
      }),
      view.sort,
    );
  // The filter's result is said once typing pauses, and on any other change of filter.
  const filters = viewSearch({ ...view, sort: 'manual' });
  const said = useRef(filters);
  const showing = data?.columns.reduce((n, column) => n + shownIn(column.id).length, 0) ?? 0;
  const onBoard = data?.cards.length ?? 0;
  useEffect(() => {
    if (said.current === filters) return;
    const timer = setTimeout(() => {
      said.current = filters;
      announceSuccess(
        filters ? t('board.showing', { shown: showing, count: onBoard }) : t('board.showingAll', { count: onBoard }),
      );
    }, 500);
    return () => clearTimeout(timer);
  }, [said, filters, showing, onBoard, t]);
  useLeaveGoneWorkspace(gone);
  // A failed move, with the card it was for: the card's sheet shows only its own.
  const [failure, setFailure] = useState<{ cardId: string; message: string } | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [milestonesOpen, setMilestonesOpen] = useState(false);
  const costsRead = useCosts(workspaceId, cardId !== null || milestonesOpen);
  const archivedButtonId = useId();
  const headingId = useId();
  const addColumnId = useId();
  // Until the open card's own data arrives, `data.open` may still be the card shown before.
  const open = cardId && data?.open?.id === cardId ? data.open : null;
  useTitle(...(notFound || loadFailure ? [false as const] : [open?.title, data?.workspace.name]));

  // The card whose sheet is mounted: it outlives the card's URL until the sheet has slid out.
  const [shown, setShown] = useState(cardId);
  if (cardId && cardId !== shown) setShown(cardId);
  const opened = shown && data?.open?.id === shown ? data.open : null;
  // The sheet shows the board's row of its claim, as the tile does: a renewal sends no event, so the
  // two may have been read at different times, and useBoard gives the board the later read.
  const claims = data?.claims ?? [];
  const heldBy = opened?.claim ? (claims.find((k) => k.id === opened.claim?.id) ?? opened.claim) : null;
  const shownCard = opened && opened.claim !== heldBy ? { ...opened, claim: heldBy } : opened;
  const working = useWorkingClaims(heldBy && !claims.includes(heldBy) ? [...claims, heldBy] : claims);
  const work = heldBy ? { working: working.has(heldBy.id), lastActive: lastActive(heldBy) } : null;

  // Closing a card puts focus on its tile a frame later; a card opened before then keeps it.
  const tileFocus = useRef(0);
  useEffect(() => {
    if (cardId) cancelAnimationFrame(tileFocus.current);
  }, [cardId]);

  // The open card is gone: its URL leaves the history at once, and the person hears why the card
  // closed once the board's own read has answered, unless that read finds the workspace gone, which
  // is then what they hear (useLeaveGoneWorkspace).
  const missing = cardId && data?.missing === cardId;
  // The workspace the owed message is about: a board switched to another workspace says nothing of it.
  const owedCardGone = useRef<string | null>(null);
  useEffect(() => {
    if (!missing) return;
    // Not when the card is already leaving: the person deleted it here and was told so.
    if (!leaveCard(board, () => requestAnimationFrame(() => document.getElementById(headingId)?.focus()))) return;
    if (settling) owedCardGone.current = workspaceId;
    else notifyError(t('board.cardGone'), { id: 'card-gone' });
  }, [missing, board, headingId, settling, workspaceId, owedCardGone, t]);
  useEffect(() => {
    if (owedCardGone.current === null || settling) return;
    const owedFor = owedCardGone.current;
    owedCardGone.current = null;
    if (owedFor === workspaceId && !gone && !notFound) notifyError(t('board.cardGone'), { id: 'card-gone' });
  }, [settling, gone, notFound, workspaceId, owedCardGone, t]);

  const doneCheck = useDoneCheck();
  // The open card's sheet holds the question, so Escape closes it and not the card beneath it.
  const sheetOpen = cardId !== null && cardId === shown;

  /**
   * Moves a card into `slot` between two cards, or else to the end of the column, and only within
   * its own column with a slot. A move across columns says so in a toast, unless `quiet`: a move by
   * key or by the sheet's buttons is said aloud by its caller, with no toast. A move into the done
   * column with unmet criteria asks first. Resolves once the board shows the move, before the write
   * lands, and false when nothing moved, so a caller says or focuses nothing then.
   */
  async function move(card: BoardCard, column: Column, slot?: Slot<BoardCard>, quiet = false): Promise<boolean> {
    const across = card.column_id !== column.id;
    if (!data || (!across && !slot)) return false;
    if (!(await doneCheck.confirm(card, column))) return false;
    setFailure(null);
    // From the cache as it stands: a move or a refetch may have landed while the done check asked.
    const now = read()?.cards.find((c) => c.id === card.id);
    if (!now?.column_id) return false;
    const at = Date.now() / 1000;
    const to = {
      column_id: column.id,
      position: slot ? positionBetween(slot.above?.position, slot.below?.position, at) : at,
    };
    // Optimistic: the card moves now; the moves reach the database one at a time, in the order
    // they were made, so a quick run of Alt+Arrow presses lands as it was announced.
    drawCard(client, workspaceId, card.id, to);
    moveCards
      .mutateAsync({
        cardId: card.id,
        columnId: column.id,
        slot: slot ? { above: slot.above?.id ?? null, below: slot.below?.id ?? null } : null,
        from: { column_id: now.column_id, position: now.position },
        to,
      })
      .then(
        () => {
          if (across && !quiet) notifySuccess(t('board.moved', { title: card.title, column: column.name }));
        },
        (e: unknown) => setFailure({ cardId: card.id, message: sayError(e) }),
      );
    return true;
  }

  /** A dropped card takes the position between its new neighbours; dropped where it was, it stays. */
  function drop(droppedId: string, { columnId, index }: DropTarget) {
    const card = data?.cards.find((c) => c.id === droppedId);
    const column = data?.columns.find((c) => c.id === columnId);
    if (!data || !card || !column) return;
    // Between the cards shown: hidden ones keep their places around it.
    const slot = dropSlot(shownIn(columnId), droppedId, index);
    if (slot) void move(card, column, slot);
  }

  /**
   * Moves a card one step by key or by the sheet's buttons: up or down its column, or to the end
   * of the column beside it. Said aloud with its new place, and focus stays on the card's tile when
   * it was there.
   */
  function shift(shiftedId: string, by: 'up' | 'down' | 'left' | 'right') {
    const latest = read();
    const card = latest?.cards.find((c) => c.id === shiftedId);
    if (!latest || !card) return;
    const columnAt = latest.columns.findIndex((c) => c.id === card.column_id);
    const column = latest.columns[columnAt];
    if (!column) return;
    const inColumn = shownIn(column.id, latest);
    const at = inColumn.indexOf(card);
    const title = card.title;
    const onTile = document.activeElement?.closest('[data-card-id]')?.getAttribute('data-card-id') === card.id;
    if ((by === 'up' || by === 'down') && view.sort !== 'manual') return announceSuccess(t('board.needsManual'));
    if (by === 'up' || by === 'down') {
      const to = by === 'up' ? at - 1 : at + 1;
      if (to < 0 || to >= inColumn.length)
        return announceSuccess(
          t(by === 'up' ? 'board.alreadyFirst' : 'board.alreadyLast', { title, column: column.name }),
        );
      void move(card, column, dropSlot(inColumn, card.id, to) ?? undefined, true);
      announceSuccess(t('board.movedTo', { title, place: to + 1, count: inColumn.length, column: column.name }));
    } else {
      const next = latest.columns[by === 'left' ? columnAt - 1 : columnAt + 1];
      if (!next)
        return announceSuccess(t(by === 'left' ? 'board.alreadyFirstColumn' : 'board.alreadyLastColumn', { title }));
      const count = shownIn(next.id, latest).length + 1;
      // In the done column a card stops being overdue, so the filter may hide it there.
      const stillShown =
        filterCards([{ ...card, column_id: next.id }], view, {
          me: latest.me.id,
          today,
          doneColumn: latest.columns.find((c) => c.done)?.id ?? null,
        }).length > 0;
      // Said once it moved: a move into Done may be cancelled. Either way the tile keeps the focus.
      void move(card, next, undefined, true).then((moved) => {
        if (onTile) tileFocus.current = focusCard(card.id, headingId);
        if (!moved) return;
        // Last in manual order; in another sort its place depends on the sort.
        announceSuccess(
          !stillShown
            ? t('board.movedHidden', { title, column: next.name })
            : view.sort === 'manual'
              ? t('board.movedLast', { title, column: next.name, count })
              : t('board.movedSorted', { title, column: next.name }),
        );
      });
      return;
    }
    if (onTile) tileFocus.current = focusCard(card.id, headingId);
  }
  const cardDrag = useDrag('card', cardTargetAt, drop);
  const dragged = cardDrag.drag && data?.cards.find((c) => c.id === cardDrag.drag?.id);
  const draggedClaim = dragged ? claims.find((k) => k.card_id === dragged.id) : undefined;

  /**
   * Moves a column to `index` among the others, at once on screen; the database takes the midpoint
   * of its new neighbours. Said aloud when `say`, as a move by key or menu is.
   */
  function placeColumn(columnId: string, index: number, say: boolean) {
    const latest = read();
    if (!latest) return;
    const column = latest.columns.find((c) => c.id === columnId);
    const others = latest.columns.filter((c) => c.id !== columnId);
    if (!column || latest.columns.indexOf(column) === index) return;
    const above = others[index - 1];
    const below = others[index];
    const position = positionBetween(above?.position, below?.position, (above?.position ?? 0) + 1);
    drawColumn(client, workspaceId, columnId, position);
    if (say)
      announceSuccess(t('board.columnMoved', { column: column.name, place: index + 1, count: latest.columns.length }));
    moveColumns
      .mutateAsync({
        columnId,
        slot: { above: above?.id ?? null, below: below?.id ?? null },
        from: column.position,
        to: position,
      })
      .catch((e: unknown) => notifyError(sayError(e)));
  }

  /** Alt+Left or Alt+Right on a column's menu button, or its Move items: a step aside. */
  function shiftColumn(columnId: string, by: 'left' | 'right') {
    const latest = read();
    if (!latest) return;
    const at = latest.columns.findIndex((c) => c.id === columnId);
    const column = latest.columns[at];
    if (!column) return;
    const to = by === 'left' ? at - 1 : at + 1;
    if (to < 0 || to >= latest.columns.length)
      return announceSuccess(t(by === 'left' ? 'board.columnFirst' : 'board.columnLast', { column: column.name }));
    placeColumn(columnId, to, true);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-column-menu="${columnId}"]`)?.focus());
  }

  const columnDrag = useDrag('column', columnTargetAt, (id: string, { index }: ColumnTarget) =>
    placeColumn(id, index, false),
  );
  const draggedColumn = columnDrag.drag && data?.columns.find((c) => c.id === columnDrag.drag?.id);

  const cardAttempts = useAttempt<{ title: string }>();
  /** The ids of the pins that landed, so that two answers for one attempt are said once. */
  const landed = useRef(new Set<string>());
  const columnAttempts = useAttempt<{ name: string }>();

  /**
   * Pins a card in `column` and opens it. `draft` names the form it came from: its attempt is kept
   * until the card is made, so a retry after a lost answer opens the card the first try made.
   */
  async function pin(column: Column, title: string, draft = column.id): Promise<boolean> {
    const attempt = cardAttempts.take({ title }, draft);
    const card = await write(() => createCard(supabase, { workspaceId, title, columnId: column.id, id: attempt.id }));
    cardAttempts.settle(draft, attempt);
    // A retry sent while its first try was out lands as that try did: the card is said and opened once.
    if (landed.current.has(attempt.id)) return true;
    landed.current.add(attempt.id);
    // A retry that found the first try's card leaves it as it is: the title typed since stays in
    // the field, to pin as a card of its own.
    if (madeBefore({ title }, attempt.sent, { title: card.title })) {
      notifySuccess(tc('earlierAdded'));
      return false;
    }
    notifySuccess(t('board.pinned', { title: card.title, column: column.name }));
    openCard(board, cardPath(workspaceId, card.id, query));
    return true;
  }

  // The command palette acts on this board through the same handlers as its controls; none while
  // the data on screen still belongs to the workspace left behind.
  const bridge: BoardBridge | null =
    data && data.workspace.id === workspaceId
      ? {
          workspaceId,
          me: data.me.id,
          owner: data.me.owner,
          columns: data.columns,
          members: data.members,
          labels: data.labels,
          milestones: data.milestones.filter((m) => m.closed_at === null),
          view,
          card: open,
          moveCard: (columnId) => {
            const card = open && data.cards.find((c) => c.id === open.id);
            const column = data.columns.find((c) => c.id === columnId);
            if (card && column) void move(card, column);
          },
          archiveCard: async () => {
            if (!open) return;
            // In the card's own order, as the sheet's Archive: after a field save still queued.
            await writeOpen(async () => {
              await archiveCard(supabase, open.id);
              archived(open);
            });
          },
          createCard: async (title, again) => {
            const column = data.columns[0];
            if (!column) throw new ShownError(t('board.noColumn'));
            // The palette's pins share one attempt per board: any pin but a retry starts a new one.
            const draft = `palette:${workspaceId}`;
            if (!again) cardAttempts.settle(draft);
            await pin(column, title, draft);
          },
          changeView,
        }
      : null;
  useEffect(() => boardBridge.set(bridge));
  useEffect(() => () => boardBridge.set(null), []);

  if (notFound) return <PageNotFound signedIn />;
  if (loadFailure) return <PageFailed error={loadFailure} onRetry={retry} />;
  if (!data)
    return (
      <Loading label={t('board.loading')} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* The icons sit at the right, as in the real row: the repository's when the workspace has
            one, then milestones, archived and settings (an owner's; most boards are their owner's). */}
        <div className="flex items-center gap-1 px-6 pt-5 pb-3">
          {known ? (
            <p aria-hidden="true" className="mr-auto line-clamp-2 min-w-0 text-lg font-semibold break-words">
              {known.name}
            </p>
          ) : (
            <Bone className="mr-auto h-7 w-40" />
          )}
          {known?.repository && <Bone className="size-7" />}
          <Bone className="size-7" />
          <Bone className="size-7" />
          <Bone className="size-7" />
        </div>
        <div className="flex gap-2 px-6 pb-3">
          <Bone className="h-8 min-w-0 flex-1 sm:max-w-64" />
          <Bone className="size-8" />
          <Bone className="h-8 w-14" />
        </div>
        <div className="flex min-h-0 flex-1 gap-4 overflow-hidden px-6 pb-6">
          {[3, 2, 1].map((tiles, i) => (
            <div key={i} aria-hidden="true" className="flex w-70 shrink-0 flex-col gap-2 rounded-xl bg-column p-2">
              <Bone className="m-1 h-5 w-24" />
              {Array.from({ length: tiles }, (_, n) => (
                <div key={n} className="space-y-2 rounded-lg border bg-card px-3 py-2.5">
                  <Bone className="h-4 w-full" />
                  <Bone className="h-4 w-1/2" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </Loading>
    );

  const columnById = (id: string) => data.columns.find((c) => c.id === id);
  const cardById = (id: string) => data.cards.find((c) => c.id === id);
  const canDelete = (card: Pick<Card, 'created_by'>) => data.me.owner || card.created_by === data.me.id;

  /** Gone from the board: focus moves to the Archived button, where it can be found again. */
  function archived(card: Card) {
    navigate(board);
    // Not focusCard: the tile may still be drawn until the refresh lands, and focus would drop with it.
    requestAnimationFrame(() => document.getElementById(archivedButtonId)?.focus());
    notifySuccess(t('board.cardArchived'), {
      action: {
        label: t('board.undo'),
        onClick: () =>
          void write(async () => {
            await restoreCard(supabase, card.id);
            notifySuccess(t('board.restored', { title: card.title }));
          }, card.workspace_id).catch((e: unknown) => notifyError(sayError(e))),
      },
    });
  }

  return (
    <div className="flex min-h-0 flex-1">
      {!sheetOpen && doneCheck.dialog}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* One row that never wraps: a long name takes two lines at most, the actions are icons. */}
        <div className="flex items-center gap-1 px-6 pt-5 pb-3">
          <h1
            id={headingId}
            tabIndex={-1}
            className="mr-auto line-clamp-2 min-w-0 text-lg font-semibold break-words outline-none"
          >
            {data.workspace.name}
          </h1>
          {data.workspace.repository && <RepositoryLink repository={data.workspace.repository} />}
          <Tip
            label={t('board.milestones')}
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('board.milestones')}
                className="text-muted-foreground"
                onClick={() => setMilestonesOpen(true)}
              />
            }
          >
            <MilestoneIcon aria-hidden="true" />
          </Tip>
          <Tip
            label={t('board.archived')}
            render={
              <Button
                id={archivedButtonId}
                variant="ghost"
                size="icon-sm"
                aria-label={t('board.archived')}
                className="text-muted-foreground"
                onClick={() => setArchivedOpen(true)}
              />
            }
          >
            <Archive aria-hidden="true" />
          </Tip>
          {data.me.owner && (
            <Tip
              label={t('board.settings')}
              render={
                <AppLink
                  to={`/w/${workspaceId}/settings`}
                  aria-label={t('board.settings')}
                  className={buttonVariants({ variant: 'ghost', size: 'icon-sm', className: 'text-muted-foreground' })}
                />
              }
            >
              <Settings aria-hidden="true" />
            </Tip>
          )}
        </div>
        {failure && (
          <p role="alert" className="px-6 pb-3 text-sm text-destructive">
            {failure.message}
          </p>
        )}
        <BoardFilter
          view={view}
          labels={data.labels}
          milestones={data.milestones}
          members={data.members}
          me={data.me.id}
          today={today}
          hasDone={data.columns.some((c) => c.done)}
          onChange={changeView}
          searchField={searchField}
        />
        <MilestonesSheet
          workspaceId={workspaceId}
          milestones={data.milestones}
          costsRead={costsRead}
          labels={data.labels}
          hasDone={data.columns.some((c) => c.done)}
          today={today}
          open={milestonesOpen}
          onOpenChange={setMilestonesOpen}
          onShow={(milestoneId) => {
            setMilestonesOpen(false);
            changeView({ ...view, milestones: [milestoneId] });
          }}
        />
        <ArchivedCards
          workspaceId={workspaceId}
          columns={data.columns}
          open={archivedOpen}
          onOpenChange={setArchivedOpen}
          canDelete={canDelete}
        />
        {/* Relative, so the columns' sr-only text is clipped here instead of widening the page. */}
        <div
          data-board-lane
          className="relative flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pb-[calc(1.5rem+var(--toast-clearance,0px))]"
        >
          {withSlot(data.columns, columnDrag.drag?.id ?? null, columnDrag.target?.index ?? null).map((column) =>
            column === null ? (
              <div key="column-drop" aria-hidden="true" className={`w-70 shrink-0 rounded-xl ${DROP_SLOT}`} />
            ) : (
              <BoardColumn
                key={column.id}
                members={data.members}
                labels={data.labels}
                milestones={data.milestones}
                claims={claims}
                working={working}
                tinted={tinted}
                me={data.me.id}
                today={today}
                hidden={columnDrag.drag?.id === column.id}
                first={column.id === data.columns[0]?.id}
                last={column.id === data.columns.at(-1)?.id}
                onColumnDragStart={(event) => columnDrag.start(event, column.id)}
                onRename={async (name) => {
                  await write(async () => {
                    await renameColumn(supabase, column.id, name);
                    announceSuccess(t('board.renamed', { from: column.name, to: name }));
                  });
                }}
                onToggleDone={() =>
                  void write(async () => {
                    await setDoneColumn(supabase, workspaceId, column.done ? null : column.id);
                    announceSuccess(t(column.done ? 'board.doneOff' : 'board.doneOn', { column: column.name }));
                  }).catch((e: unknown) => notifyError(sayError(e)))
                }
                onToggleReady={() =>
                  void write(async () => {
                    await setReadyColumn(supabase, workspaceId, column.ready ? null : column.id);
                    announceSuccess(t(column.ready ? 'board.readyOff' : 'board.readyOn', { column: column.name }));
                  }).catch((e: unknown) => notifyError(sayError(e)))
                }
                onShiftColumn={(by) => shiftColumn(column.id, by)}
                onDeleteColumn={async () => {
                  const index = data.columns.indexOf(column);
                  await write(async () => {
                    await deleteColumn(supabase, column.id);
                    notifySuccess(t('board.columnDeleted', { column: column.name }));
                  });
                  const next = data.columns[index + 1] ?? data.columns[index - 1];
                  requestAnimationFrame(() =>
                    (
                      document.querySelector<HTMLElement>(`[data-column-menu="${next?.id ?? ''}"]`) ??
                      document.getElementById(addColumnId)
                    )?.focus(),
                  );
                }}
                column={column}
                cards={shownIn(column.id)}
                total={filtering(view) ? data.cards.filter((c) => c.column_id === column.id).length : undefined}
                reorderable={view.sort === 'manual'}
                openCardId={cardId}
                onOpen={(card) => openCard(board, cardPath(workspaceId, card.id, query))}
                draggedId={cardDrag.drag?.id ?? null}
                dropIndex={cardDrag.target?.columnId === column.id ? cardDrag.target.index : null}
                dropHeight={cardDrag.drag?.height ?? 0}
                onDragStart={cardDrag.start}
                onShift={shift}
                onCreate={(title) => pin(column, title)}
                onEmptied={() => cardAttempts.settle(column.id)}
              />
            ),
          )}
          <AddColumn
            id={addColumnId}
            onEmptied={() => columnAttempts.settle(workspaceId)}
            onCreate={async (name) => {
              const attempt = columnAttempts.take({ name }, workspaceId);
              const column = await write(() => createColumn(supabase, workspaceId, name, null, attempt.id));
              columnAttempts.settle(workspaceId);
              // A retry that found the first try's column leaves it as it is: the name typed since
              // stays in the field, to add as a column of its own.
              if (madeBefore({ name }, attempt.sent, { name: column.name })) {
                notifySuccess(tc('earlierAdded'));
                return false;
              }
              notifySuccess(t('board.columnAdded', { column: column.name }));
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>(`[data-column-menu="${column.id}"]`)?.focus(),
              );
            }}
          />
        </div>
        <BlankDragImage ref={cardDrag.blank} />
        <BlankDragImage ref={columnDrag.blank} />
        {columnDrag.drag && draggedColumn && (
          <DragOverlay drag={columnDrag.drag}>
            <div className="h-24 rotate-1 rounded-xl border border-primary bg-column p-3 text-sm font-semibold shadow-lg">
              {draggedColumn.name}
            </div>
          </DragOverlay>
        )}
        {cardDrag.drag && dragged && (
          <DragOverlay drag={cardDrag.drag}>
            {/* Lifted: a shadow and a slight tilt, which reduced motion keeps since nothing animates. */}
            <div
              className={`${TILE} ${draggedClaim && working.has(draggedClaim.id) ? WORKING_EDGE : ''} rotate-1 border-primary shadow-lg`}
            >
              {dragged.title}
              <TileDetails
                card={dragged}
                members={data.members}
                labels={data.labels}
                milestones={data.milestones}
                today={today}
                inDoneColumn={data.columns.some((c) => c.done && c.id === dragged.column_id)}
                claim={draggedClaim}
                working={working}
                me={data.me.id}
              />
            </div>
          </DragOverlay>
        )}
      </div>
      {shown && (
        <CardPanel
          key={shown}
          workspaceId={workspaceId}
          cardId={shown}
          open={cardId === shown}
          onClosed={() => setShown(null)}
          card={shownCard}
          columns={data.columns}
          members={data.members}
          labels={data.labels}
          milestones={data.milestones}
          me={data.me.id}
          work={work}
          repository={data.workspace.repository}
          costsRead={costsRead}
          cards={data.cards}
          cardHref={(id) => cardPath(workspaceId, id, query)}
          onOpenCard={(id) => openCard(board, cardPath(workspaceId, id, query))}
          today={today}
          canDelete={canDelete}
          failure={failure?.cardId === shown ? failure.message : null}
          // No Move up or down outside Manual sort, where a reorder has no place to show.
          place={(() => {
            if (view.sort !== 'manual') return null;
            const inColumn = shownCard?.column_id ? shownIn(shownCard.column_id) : [];
            const index = inColumn.findIndex((c) => c.id === shown);
            return index < 0 ? null : { index, count: inColumn.length };
          })()}
          onShift={(by) => shift(shown, by)}
          doneCheck={sheetOpen ? doneCheck.dialog : null}
          onMove={(columnId) => {
            const card = cardById(shown);
            const column = columnById(columnId);
            if (card && column) void move(card, column);
          }}
          onClose={() => {
            navigate(board);
            tileFocus.current = focusCard(shown, headingId);
          }}
          onArchived={archived}
          // The deleted card's entry leaves the history, so Back does not land on a copy of the board.
          onDeleted={() => {
            leaveCard(board, () => requestAnimationFrame(() => document.getElementById(headingId)?.focus()));
          }}
        />
      )}
    </div>
  );
}

/** The columns in order, with null where the dragged column would land (the dragged one stays, hidden). */
function BoardColumn(props: {
  column: Column;
  members: Profile[];
  labels: Label[];
  milestones: Milestone[];
  claims: Claim[];
  /** The ids of the claims whose agent is at work. */
  working: ReadonlySet<string>;
  /** The cards tinted now, their agent having just written, with when each tint began. */
  tinted: ReadonlyMap<string, number>;
  me: string;
  /** The viewer's local date, `YYYY-MM-DD`, for overdue. */
  today: string;
  hidden: boolean;
  first: boolean;
  last: boolean;
  onColumnDragStart: (event: DragEvent<HTMLElement>) => void;
  onRename: (name: string) => Promise<void>;
  onToggleDone: () => void;
  onToggleReady: () => void;
  onShiftColumn: (by: 'left' | 'right') => void;
  onDeleteColumn: () => Promise<void>;
  /** The cards shown, filtered and sorted. */
  cards: BoardCard[];
  /** All the column's cards, when a filter is on. */
  total: number | undefined;
  /** Only in Manual sort may a tile be dragged to a new place. */
  reorderable: boolean;
  openCardId: string | null;
  onOpen: (card: BoardCard) => void;
  /** The card being dragged, anywhere on the board. */
  draggedId: string | null;
  /** Where the dragged card would land in this column, when this column is the drop target. */
  dropIndex: number | null;
  dropHeight: number;
  onDragStart: (event: DragEvent<HTMLElement>, cardId: string) => void;
  /** Alt with an arrow key on a tile: a step up, down, or to the column beside. */
  onShift: (cardId: string, by: 'up' | 'down' | 'left' | 'right') => void;
  /** Resolves false when the title stays in the field, the card it names having been made before. */
  onCreate: (title: string) => Promise<boolean>;
  /** The new card's field was emptied: what is typed next is a new card. */
  onEmptied: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const headingId = useId();
  const errorId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // Cancelling gives focus back to the button that opened the form.
  function cancel() {
    setAdding(false);
    setError(null);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    try {
      const done = await props.onCreate(title.trim());
      setError(null);
      // Kept, the title is what the message points to: focus goes back to it, from Add as well.
      if (!done) return field.current?.focus();
      setTitle('');
      setAdding(false);
    } catch (e) {
      setError(sayError(e));
    }
  }

  const slots = withSlot(props.cards, props.draggedId, props.dropIndex);
  const claimOf = (card: BoardCard) => props.claims.find((k) => k.card_id === card.id);
  const atWork = (card: BoardCard) => {
    const claim = claimOf(card);
    return !!claim && props.working.has(claim.id);
  };

  return (
    <section
      aria-labelledby={headingId}
      hidden={props.hidden}
      data-column-id={props.column.id}
      // Any other drag, a file say, is refused here instead of opening in place of the board. On
      // entering too: WebKit sends no dragover for that move.
      onDragEnter={(event) => event.preventDefault()}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
      // The drop target is tinted: --primary at 5% mixed into the column's own colour.
      className={`flex w-70 shrink-0 flex-col rounded-xl p-2 transition-colors ${props.dropIndex === null ? 'bg-column' : 'bg-[color-mix(in_srgb,var(--primary)_5%,var(--column))]'}`}
    >
      <ColumnHeader
        column={props.column}
        headingId={headingId}
        count={props.total ?? props.cards.length}
        shown={props.total === undefined ? undefined : props.cards.length}
        first={props.first}
        last={props.last}
        onDragStart={props.onColumnDragStart}
        onRename={props.onRename}
        onToggleDone={props.onToggleDone}
        onToggleReady={props.onToggleReady}
        onShift={props.onShiftColumn}
        onDelete={props.onDeleteColumn}
      />
      <ul className="flex flex-col gap-2 overflow-y-auto p-0.5">
        {slots.map((card) =>
          card ? (
            // The button is the title alone, so its name is what it shows, and covers the tile by its
            // ::after. The tile takes the drag and the press, for the claim that sits above it. The
            // dragged tile stays in the page, hidden, so its drag goes on.
            <li
              key={card.id}
              hidden={props.draggedId === card.id}
              draggable={props.reorderable}
              onDragStart={(event) => props.onDragStart(event, card.id)}
              onClick={() => props.onOpen(card)}
              className={`${TILE} ${props.reorderable ? 'cursor-grab' : 'cursor-pointer'} ${props.draggedId ? '' : 'hover:border-primary'} relative shadow-xs select-none has-focus-visible:ring-2 has-focus-visible:ring-ring has-aria-[current=true]:border-primary ${atWork(card) ? `isolate ${WORKING_EDGE}` : ''}`}
            >
              {atWork(card) && props.tinted.has(card.id) && <AgentTint since={props.tinted.get(card.id)!} />}
              <button
                type="button"
                data-card-id={card.id}
                aria-current={props.openCardId === card.id ? 'true' : undefined}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
                onKeyDown={(event) => {
                  const by = SHIFT_KEYS[event.key];
                  if (!by || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  // Also keeps Alt+Left and Alt+Right from going Back and Forward in the browser.
                  event.preventDefault();
                  props.onShift(card.id, by);
                }}
                aria-describedby={showsDetails(card, claimOf(card) !== undefined) ? `${card.id}-details` : undefined}
                className="block w-full cursor-[inherit] text-left wrap-break-word outline-none after:absolute after:inset-0 after:rounded-lg"
              >
                {card.title}
              </button>
              <TileDetails
                id={`${card.id}-details`}
                card={card}
                members={props.members}
                labels={props.labels}
                milestones={props.milestones}
                today={props.today}
                inDoneColumn={props.column.done}
                claim={claimOf(card)}
                working={props.working}
                me={props.me}
              />
            </li>
          ) : (
            <li
              key="drop"
              aria-hidden="true"
              className={`rounded-lg ${DROP_SLOT}`}
              style={{ height: props.dropHeight }}
            />
          ),
        )}
      </ul>
      {adding ? (
        <form className="mt-2 space-y-2" onSubmit={(e) => void submit(e)}>
          <Input
            ref={field}
            autoFocus
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!e.target.value.trim()) props.onEmptied();
            }}
            aria-label={t('column.newCard', { column: props.column.name })}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder={t('column.cardTitle')}
            maxLength={200}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              cancel();
            }}
          />
          {error && (
            <p id={errorId} role="alert" className="rounded-md bg-card px-2 py-1 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              {t('column.pin')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          ref={addButton}
          variant="ghost"
          size="sm"
          className="mt-1 justify-start text-muted-foreground"
          onClick={() => setAdding(true)}
        >
          <Plus />{' '}
          <Trans
            t={t}
            i18nKey="column.addCard"
            values={{ column: props.column.name }}
            components={{ sr: <span className="sr-only" /> }}
          />
        </Button>
      )}
    </section>
  );
}

/**
 * The workspace's repository on GitHub, opened in a new tab: a plain link, with no GitHub API call
 * or permission behind it, and lucide's generic glyph rather than GitHub's mark.
 */
function RepositoryLink({ repository }: { repository: string }) {
  const { t } = useTranslation('board');
  return (
    <Tip
      label={t('board.repositoryTip', { repository })}
      render={
        <a
          href={repositoryUrl(repository)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('board.repositoryOpen', { repository })}
          className={buttonVariants({ variant: 'ghost', size: 'icon-sm', className: 'text-muted-foreground' })}
        />
      }
    >
      <FolderGit2 aria-hidden="true" />
    </Tip>
  );
}
