import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Ellipsis, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Bone, BoneLines, Loading } from '@/components/loading';
import { Tip } from '@/components/tip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { onToast } from '@/components/ui/sonner';
import { closeOverlay, overlay, overlayOwns } from '@/app/shortcuts.ts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  addComment,
  archiveCard,
  restoreCard,
  COMMENT_MAX,
  DESCRIPTION_MAX,
  updateCard,
  type BoardCard,
  type CardDetail,
  type Column,
  type Comment,
  type Label,
  type Milestone,
  type Profile,
} from '@/db/board.ts';
import { handoffSummary, isHandoff } from '@/domain/handoff.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { when } from './activity-words.ts';
import { CardActivity, Who } from './card-activity.tsx';
import { CardChecklist } from './card-checklist.tsx';
import { CardClaim, type AgentWork } from './card-claim.tsx';
import { CardCost } from './card-cost.tsx';
import { CardDependencies } from './card-dependencies.tsx';
import { CardBlock, CardDetails, PropertyRow } from './card-details.tsx';
import { useCardSaver } from './card-saver.ts';
import { cardWriteKey, useCardWrite, type CardWriteMeta } from '@/query/card.ts';
import type { CostsRead } from '@/query/usage.ts';
import { useMutationState } from '@tanstack/react-query';
import { CardLinks } from './card-links.tsx';
import { CostsUnread } from './costs-unread.tsx';
import { DeleteCardDialog } from './delete-card.tsx';
import { HandToAgent } from './hand-to-agent.tsx';
import { SheetSection } from './sheet-section.tsx';
import { useErrorMessage } from '@/lib/errors.ts';
import { attempts, madeBefore } from '@/lib/attempt.ts';

/**
 * Unsent comments, per card, for this tab: closing the card keeps its draft, and the box shows it
 * again when the card reopens.
 */
const drafts = new Map<string, string>();
/** Each card's comment attempt, kept with its draft, by card id. */
const commentAttempts = attempts<string>();
// The next person on this tab never sees the last one's words.
supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  drafts.clear();
  commentAttempts.clear();
});

/** Blurring first runs the description's save-on-blur before the panel goes. */
function blurActive() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * The open card: a modal sheet at every width (shadcn's Sheet, Base UI's Dialog). It takes focus
 * when it opens; Escape, a click outside it or its close button closes it, and the board puts
 * focus back on the card's tile. A click on a toast is not a click outside. It slides in and out:
 * the board keeps it mounted while `open` is false, until `onClosed` says the exit has played.
 */
export function CardPanel(props: {
  workspaceId: string;
  cardId: string;
  open: boolean;
  card: CardDetail | null;
  columns: Column[];
  /** The workspace's members, for the assignee field. */
  members: Profile[];
  labels: Label[];
  milestones: Milestone[];
  /** Who is looking: a claim of their own reads "you". */
  me: string;
  /** The state of whoever holds the card, as its tile shows it. */
  work: AgentWork | null;
  /** The workspace's GitHub repository, `owner/name`, if its owner named one. */
  repository: string | null;
  /** The workspace's token counts, or that they could not be read. */
  costsRead: CostsRead;
  /** The board's live cards, for the dependency picker. */
  cards: BoardCard[];
  /** A card's board link, in the board's view; and opening it in this sheet. */
  cardHref: (cardId: string) => string;
  onOpenCard: (cardId: string) => void;
  /** The viewer's local date, `YYYY-MM-DD`. */
  today: string;
  /** Whether this person may delete the card: its author or a workspace owner (the database decides). */
  canDelete: (card: CardDetail) => boolean;
  /** The board's move failure, repeated in the sheet, which hides the board. */
  failure: string | null;
  /** The board's question before a move into Done, rendered in the sheet so it stacks above it. */
  doneCheck: ReactNode;
  onMove: (columnId: string) => void;
  /** The card's place in its column, counted from 0, while the board shows it. */
  place: { index: number; count: number } | null;
  /** Moves the card one place up or down its column. */
  onShift: (by: 'up' | 'down') => void;
  onClose: () => void;
  /** The exit animation is over: the board may unmount the panel. */
  onClosed: () => void;
  onArchived: (card: CardDetail) => void;
  onDeleted: (card: CardDetail) => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { t: tc } = useTranslation('common');
  // The board stops passing the card when its URL closes; the sheet still shows it as it leaves.
  const [kept, setKept] = useState(props.card);
  if (props.card && props.card !== kept) setKept(props.card);
  const card = props.card ?? kept;
  const [keptWork, setKeptWork] = useState(props.work);
  if (props.card && props.work !== keptWork) setKeptWork(props.work);
  const work = props.card ? props.work : keptWork;
  const { costs, unread } = props.costsRead;
  // Asked of the kept card, so the Delete button stays while the sheet slides out.
  const mayDelete = card ? props.canDelete(card) : false;

  // Base UI plays the enter transition only for a sheet that opens after it mounts, so this one
  // opens a frame later.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const { write } = useCardWrite(props.workspaceId, props.cardId);
  // A field the palette changes is the sheet's as much as its own rows': its refusal shows in the
  // sheet's alert, and its success clears one. The last one settled counts, so a later one still
  // pending never hides a refusal.
  const fromPalette = useMutationState({
    filters: {
      mutationKey: cardWriteKey(props.workspaceId, props.cardId),
      predicate: (m) =>
        (m.meta as CardWriteMeta | undefined)?.from === 'palette' &&
        (m.state.status === 'success' || m.state.status === 'error'),
    },
    select: (m) => ({ id: m.mutationId, error: m.state.status === 'error' ? m.state.error : null }),
  }).at(-1);
  const [paletteSeen, setPaletteSeen] = useState(fromPalette?.id);
  if (fromPalette && fromPalette.id !== paletteSeen) {
    setPaletteSeen(fromPalette.id);
    setError(fromPalette.error ? sayError(fromPalette.error) : null);
  }
  const [comment, setCommentState] = useState(() => drafts.get(props.cardId) ?? '');
  const [description, setDescription] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // An archived card whose column was deleted: the column the Column field picks for its restore.
  const [restoreTo, setRestoreTo] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const ids = { title: useId(), column: useId(), description: useId(), error: useId() };

  function setComment(value: string) {
    setCommentState(value);
    if (value.trim()) return void drafts.set(props.cardId, value);
    drafts.delete(props.cardId);
    // Emptied, the box drops its attempt: what is typed next is a new comment.
    commentAttempts.settle(props.cardId);
  }

  // Focus goes to the title once the card has loaded, so a screen reader reads the card's name;
  // again when the card reopens while still sliding out, which Base UI does not refocus.
  const loaded = card !== null;
  useEffect(() => {
    if (loaded && props.open) heading.current?.focus();
  }, [loaded, props.open]);

  async function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!card || !comment.trim()) return;
    const body = comment.trim();
    const attempt = commentAttempts.take(body, card.id);
    await write(async () => {
      const posted = await addComment(supabase, card.id, body, attempt.id);
      commentAttempts.settle(card.id);
      setError(null);
      // A retry found the first try posted before its text was edited: that comment stays as it
      // is, and the edited text stays in the box, to post as a comment of its own or not.
      if (madeBefore({ body }, { body: attempt.sent }, { body: posted.body })) {
        notifySuccess(tc('earlierAdded'));
        return commentBox.current?.focus();
      }
      setComment('');
      notifySuccess(t('comments.posted'));
      // The emptied box disables the button that had focus: focus stays in the form instead.
      commentBox.current?.focus();
    }).catch((e: unknown) => setError(sayError(e)));
  }

  async function saveDescription() {
    if (description === null || !card || description === card.description) return setDescription(null);
    await write(async () => {
      await updateCard(supabase, card.id, { description });
      setDescription(null);
      setError(null);
      notifySuccess(t('sheet.descriptionSaved'));
    }).catch((e: unknown) => setError(sayError(e)));
  }

  // One request at a time: a double click would archive twice and offer two Undos. The button
  // stays enabled, so focus never drops to the page while it waits.
  const [busy, setBusy] = useState(false);

  async function archive() {
    if (!card || busy) return;
    setBusy(true);
    try {
      await write(async () => {
        await archiveCard(supabase, card.id);
        props.onArchived(card);
      });
    } catch (e) {
      setError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  /** An archived card opened by its link or Back: it can come back from here too. */
  async function restore() {
    if (!card || busy) return;
    setBusy(true);
    try {
      if (!card.column_id && !restoreTo) {
        setError(t('sheet.chooseRestore'));
        return;
      }
      await write(async () => {
        await restoreCard(supabase, card.id, card.column_id ? undefined : (restoreTo ?? undefined));
        setError(null);
        const column = card.column ?? props.columns.find((c) => c.id === restoreTo);
        notifySuccess(
          column
            ? t('sheet.restoredTo', { title: card.title, column: column.name })
            : t('sheet.restored', { title: card.title }),
        );
      });
    } catch (e) {
      setError(sayError(e));
    } finally {
      setBusy(false);
    }
  }

  const title = (
    <h2
      id={ids.title}
      aria-busy={!loaded}
      ref={heading}
      tabIndex={-1}
      className="min-w-0 rounded-sm text-base font-semibold break-words outline-none"
    >
      {card ? card.title : <span className="sr-only">{t('sheet.loading')}</span>}
    </h2>
  );

  const frame = (children: ReactNode) => (
    <Sheet
      open={props.open && mounted}
      onOpenChangeComplete={(open) => !open && props.onClosed()}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === 'escape-key' && (details.event as KeyboardEvent).isComposing) return details.cancel();
        if (details.reason === 'outside-press' && onToast(details.event)) return details.cancel();
        // The palette, the shortcuts sheet or the notifications panel, open above the card, owns its
        // own clicks and Escape. Base UI gives the modal sheet an Escape meant for the panel, a
        // popover, so the sheet closes the panel itself.
        if (overlayOwns(details.event)) {
          if (details.reason === 'escape-key' && overlay.get() === 'notifications')
            closeOverlay('notifications', details.event);
          return details.cancel();
        }
        blurActive();
        props.onClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        aria-labelledby={ids.title}
        className="gap-0 bg-card text-base text-card-foreground data-[side=right]:w-full data-[side=right]:sm:max-w-xl data-[side=right]:lg:max-w-4xl"
        initialFocus={heading}
        // The board returns focus to the card's tile itself, after the route changes.
        finalFocus={false}
      >
        {children}
        {props.doneCheck}
      </SheetContent>
    </Sheet>
  );

  const saver = useCardSaver(props.workspaceId, props.cardId, setError);
  const rowsId = useId();

  return frame(
    <>
      <div className="flex items-start gap-2 border-b py-3 pr-3 pl-5">
        <div className="min-w-0 flex-1 py-1">
          {title}
          {!card && (
            <Loading>
              <Bone className="h-6 w-48" />
            </Loading>
          )}
        </div>
        {card && (
          <>
            {/* An archived card can't be claimed, so it is handed to no one. */}
            {!card.archived_at && <HandToAgent card={card} repository={props.repository} me={props.me} />}
            {/* From sm the actions are buttons: one for Archive and Restore, so focus stays on it
                when a restore turns it back into Archive. Below sm they go in a menu, so the
                title keeps the width and wraps. */}
            <Button
              variant="outline"
              className="max-sm:hidden"
              onClick={() => void (card.archived_at ? restore() : archive())}
            >
              {card.archived_at ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
              <Trans
                t={t}
                i18nKey={card.archived_at ? 'sheet.restore' : 'sheet.archive'}
                components={{ sr: <span className="sr-only" /> }}
              />
            </Button>
            {mayDelete && (
              <Button variant="destructive" className="max-sm:hidden" onClick={() => setConfirming(true)}>
                <Trash2 aria-hidden="true" />
                <Trans t={t} i18nKey="sheet.delete" components={{ sr: <span className="sr-only" /> }} />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon" className="sm:hidden" aria-label={t('sheet.actions')} />}
              >
                <Ellipsis aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => void (card.archived_at ? restore() : archive())}>
                  {card.archived_at ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
                  {card.archived_at ? t('sheet.restoreCard') : t('sheet.archiveCard')}
                </DropdownMenuItem>
                {mayDelete && (
                  <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
                    <Trash2 aria-hidden="true" />
                    {t('sheet.deleteCard')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <span aria-hidden="true" className="mx-1 mt-1 h-6 w-px shrink-0 bg-border" />
          </>
        )}
        <Tip
          label={t('sheet.close')}
          render={<Button variant="ghost" size="icon" aria-label={t('sheet.close')} onClick={props.onClose} />}
        >
          <X aria-hidden="true" />
        </Tip>
      </div>
      {card?.archived_at && (
        <p className="border-b bg-muted px-5 py-2 text-sm text-muted-foreground">
          {t('sheet.archived', { when: when(tw, card.archived_at) })}
        </p>
      )}
      {props.failure && (
        <p role="alert" className="px-5 pt-3 text-sm text-destructive">
          {props.failure}
        </p>
      )}
      {error && (
        <p id={ids.error} role="alert" className="px-5 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!card && (
        <Loading className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_20rem]">
          {/* The loaded sheet's shape: the rail first below lg, on the right from lg. */}
          <div className="space-y-2.5 border-b bg-muted/40 px-5 py-4 lg:col-start-2 lg:row-start-1 lg:border-b-0 lg:border-l">
            {[1, 2, 3, 4, 5].map((i) => (
              <Bone key={i} className="h-7 w-full" />
            ))}
          </div>
          <div className="space-y-6 px-5 pt-4 lg:col-start-1 lg:row-start-1">
            {[1, 3, 2].map((lines, i) => (
              <div key={i} className="space-y-2">
                <Bone className="h-3 w-20" />
                {lines === 1 ? <Bone className="h-9 w-full" /> : <BoneLines count={lines} />}
              </div>
            ))}
          </div>
        </Loading>
      )}
      {card && (
        <div className="flex-1 overflow-y-auto pb-[calc(1rem+var(--toast-reach,0px))]">
          {/* One column below lg, in DOM order: the properties, the content, the feed. From lg the
              properties move to a rail on the right, beside both. */}
          <div className="grid grid-cols-1 lg:min-h-full lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
            <div className="space-y-6 border-b bg-muted/40 px-5 py-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-b-0 lg:border-l">
              <section aria-labelledby={rowsId} className="space-y-2.5">
                <h3 id={rowsId} className="sr-only">
                  {t('sheet.properties')}
                </h3>
                <PropertyRow label={t('sheet.column')} htmlFor={ids.column}>
                  <div className="flex items-center gap-1">
                    <Select
                      value={card.column_id ?? restoreTo}
                      items={props.columns.map((c) => ({ value: c.id, label: c.name }))}
                      onValueChange={(columnId) => {
                        if (!columnId) return;
                        // A card with no column only remembers where its restore will put it.
                        if (card.column_id) props.onMove(columnId);
                        else setRestoreTo(columnId);
                      }}
                    >
                      <SelectTrigger id={ids.column} size="sm" className="min-w-0 flex-1">
                        <SelectValue placeholder={t('sheet.columnDeleted')} />
                      </SelectTrigger>
                      <SelectContent>
                        {props.columns.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {props.place && (
                      // Disabled at an end but still focusable, so pressing the last step keeps focus here.
                      <>
                        <Tip
                          label={t('move.up')}
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('move.up')}
                              focusableWhenDisabled
                              disabled={props.place.index === 0}
                              onClick={() => props.onShift('up')}
                            />
                          }
                        >
                          <ArrowUp aria-hidden="true" />
                        </Tip>
                        <Tip
                          label={t('move.down')}
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t('move.down')}
                              focusableWhenDisabled
                              disabled={props.place.index === props.place.count - 1}
                              onClick={() => props.onShift('down')}
                            />
                          }
                        >
                          <ArrowDown aria-hidden="true" />
                        </Tip>
                      </>
                    )}
                  </div>
                </PropertyRow>
                <PropertyRow label={t('sheet.claim')} top>
                  <CardClaim card={card} work={work} me={props.me} onError={setError} />
                </PropertyRow>
                <CardDetails
                  card={card}
                  members={props.members}
                  labels={props.labels}
                  milestones={props.milestones}
                  today={props.today}
                  saver={saver}
                  onError={setError}
                />
              </section>
              <CardDependencies
                card={card}
                cards={props.cards}
                columns={props.columns}
                cardHref={props.cardHref}
                onOpen={props.onOpenCard}
                onError={setError}
              >
                <CardBlock card={card} saver={saver} />
              </CardDependencies>
              {costs && <CardCost card={card} costs={costs} />}
              {unread && (
                <SheetSection heading={t('cost.heading')}>
                  <CostsUnread onRetry={props.costsRead.retry} focusAfter={() => heading.current} />
                </SheetSection>
              )}
            </div>

            <div className="space-y-6 px-5 pt-4 lg:col-start-1 lg:row-start-1">
              <SheetSection heading={t('sheet.description')} htmlFor={ids.description}>
                <Textarea
                  id={ids.description}
                  value={description ?? card.description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => void saveDescription()}
                  placeholder={t('sheet.descriptionPlaceholder')}
                  maxLength={DESCRIPTION_MAX}
                  rows={4}
                />
              </SheetSection>
              <CardChecklist
                workspaceId={props.workspaceId}
                cardId={card.id}
                kind="criterion"
                items={card.criteria}
                onError={setError}
              />
              <CardChecklist
                workspaceId={props.workspaceId}
                cardId={card.id}
                items={card.checklist}
                onError={setError}
              />
              <CardLinks workspaceId={props.workspaceId} cardId={card.id} links={card.links} />
            </div>

            <Tabs defaultValue="comments" className="gap-3 px-5 pt-6 lg:col-start-1 lg:row-start-2">
              <TabsList variant="line" className="w-full justify-start border-b">
                <TabsTrigger value="comments" className="flex-none px-2">
                  {t('comments.tab')} <span className="text-muted-foreground">{card.comments.length}</span>
                </TabsTrigger>
                <TabsTrigger value="activity" className="flex-none px-2">
                  {t('comments.activity')} <span className="text-muted-foreground">{card.activity.length}</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="comments" className="space-y-3">
                {card.comments.length === 0 && <p className="text-sm text-muted-foreground">{t('comments.none')}</p>}
                <ul className="space-y-3">
                  {card.comments.map((c) => (
                    <CommentItem key={c.id} comment={c} />
                  ))}
                </ul>
                <form className="space-y-2" onSubmit={(e) => void submitComment(e)}>
                  <Textarea
                    ref={commentBox}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    aria-label={t('comments.label')}
                    aria-describedby={error ? ids.error : undefined}
                    placeholder={t('comments.placeholder')}
                    maxLength={COMMENT_MAX}
                    rows={3}
                  />
                  <Button type="submit" size="sm" disabled={!comment.trim()}>
                    {t('comments.submit')}
                  </Button>
                </form>
              </TabsContent>
              <TabsContent value="activity">
                <CardActivity
                  activity={card.activity}
                  columns={props.columns}
                  members={props.members}
                  today={props.today}
                />
              </TabsContent>
            </Tabs>
          </div>
          {mayDelete && (
            <DeleteCardDialog
              card={card}
              open={confirming}
              onOpenChange={setConfirming}
              onDeleted={() => props.onDeleted(card)}
            />
          )}
        </div>
      )}
    </>,
  );
}

function CommentItem({ comment }: { comment: Comment }) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const handoff = comment.kind === 'handoff' && isHandoff(comment.data) ? comment.data : null;
  const summary = handoff ? handoffSummary(comment.body, handoff) : '';
  return (
    <li className="space-y-1.5 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Who name={comment.author?.display_name} client={comment.client_name} />
        <time dateTime={comment.created_at} className="text-xs text-muted-foreground">
          {when(tw, comment.created_at)}
        </time>
      </div>
      {handoff ? (
        <div className="space-y-2">
          <Badge>{t('comments.handoff')}</Badge>
          {summary && <p className="break-words whitespace-pre-wrap">{summary}</p>}
          {(
            [
              [t('comments.changed'), handoff.changed],
              [t('comments.decided'), handoff.decided],
              [t('comments.links'), handoff.links],
            ] as const
          ).map(([title, items]) =>
            items.length ? (
              <div key={title}>
                <p className="text-xs font-semibold text-muted-foreground">{title}</p>
                <ul className="list-disc pl-5">
                  {items.map((item, i) => (
                    <li key={i} className="break-words">
                      {/^https?:\/\//.test(item) ? (
                        <a className="underline" href={item} target="_blank" rel="noreferrer">
                          {item}
                          <span className="sr-only">{t('comments.newTab')}</span>
                        </a>
                      ) : (
                        item
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
          <div>
            <p className="text-xs font-semibold text-muted-foreground">{t('comments.next')}</p>
            <p className="break-words whitespace-pre-wrap">{handoff.next}</p>
          </div>
        </div>
      ) : (
        <p className="break-words whitespace-pre-wrap">{comment.body}</p>
      )}
    </li>
  );
}
