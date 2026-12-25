// The command palette (Cmd+K, Ctrl+K elsewhere): jump to a workspace or a card, pin a card, act on
// the open card, filter and sort the board, switch the theme. Commands come from
// `src/domain/commands.ts`; each runs through the board's own handlers or `src/db/board.ts`.
import { FileText } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Bone, Loading } from '@/components/loading';
import { navigate, openCard } from '@/app/navigation.ts';
import { boardPath, cardPath } from '@/app/routes.ts';
import { closeOverlay, openOverlay, overlay, overlayReturn } from '@/app/shortcuts.ts';
import { useWorkspaces } from '@/app/workspaces.ts';
import { claimCardOnWeb, releaseClaim, searchCards, updateCard, type BoardCard, type CardFields } from '@/db/board.ts';
import {
  buildCommands,
  createCardCommand,
  matchCommands,
  resultCount,
  type Command as PaletteCommand,
  type CommandAction,
  type CommandContext,
  type CommandGroup as Group,
} from '@/domain/commands.ts';
import { viewSearch } from '@/domain/card-filter.ts';
import { ownWebClaim } from '@/domain/claim-words.ts';
import { priorityLabel } from '@/domain/card-words.ts';
import { copyForAgent } from '@/features/board/agent-copy.ts';
import { boardBridge, claimAsk } from '@/features/board/board-bridge.ts';
import { useCardWrite } from '@/query/card.ts';
import { useToday } from '@/features/board/use-today.ts';
import { setTheme, useTheme } from '@/features/theme-store.ts';
import { announceSuccess, notifyError } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { keys } from '@/query/keys.ts';

/** How long typing pauses before cards are searched, and before the count is said. */
const SEARCH_DELAY = 250;
const ANNOUNCE_DELAY = 500;

/** Each group's heading, as its catalogue key. */
const GROUP_HEADINGS = {
  Card: 'palette.groups.card',
  Board: 'palette.groups.board',
  Filter: 'palette.groups.filter',
  Cards: 'palette.groups.cards',
  'Go to': 'palette.groups.workspaces',
  App: 'palette.groups.app',
  Create: 'palette.groups.create',
} as const satisfies Record<Group, string>;

/** Commands that hand focus to what they open, rather than back to where the palette opened. */
const MOVES_FOCUS = new Set<CommandAction['type']>([
  'open-workspace',
  'open-card',
  'create-card',
  'archive-card',
  'confirm-claim',
  'open-settings',
  'show-shortcuts',
  'open-notifications',
]);

type Found = (BoardCard & { workspace: string })[];

export function CommandPalette({ userId }: { userId: string }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('settings');
  const { t: tw } = useTranslation('words');
  const open = overlay.use() === 'palette';
  const bridge = boardBridge.use();
  const { write: writeCard } = useCardWrite(bridge?.workspaceId ?? '', bridge?.card?.id ?? '');
  const { write: writeField } = useCardWrite(bridge?.workspaceId ?? '', bridge?.card?.id ?? '', { from: 'palette' });
  const theme = useTheme();
  const { workspaces } = useWorkspaces();
  const today = useToday();
  const [query, setQuery] = useState('');
  // The term typing last paused on: the search waits for it.
  const [settledTerm, setSettledTerm] = useState('');
  // A closed palette starts empty next time.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setQuery('');
      setSettledTerm('');
    }
  }
  // Whether closing gives focus back to where the palette opened; a command that opens something
  // else lets that take focus.
  const returnFocus = useRef(true);
  /**
   * A pin not known to be made, with its board and the opening that chose it. The command chosen
   * at the next opening is its retry if it pins the same title on the same board, whether the
   * first is still out or failed; any other command, or an opening closed with none, ends it, so a
   * later pin of that title is a card of its own.
   */
  const lastPin = useRef<{ title: string; workspaceId: string; opening: number } | null>(null);
  const openings = useRef(0);
  useEffect(() => {
    if (!open) return;
    openings.current += 1;
    // Whatever opened it, and wherever the last command left the focus.
    returnFocus.current = true;
  }, [open]);
  // A move waits for the palette to close, then gives focus back itself before it runs: a move into
  // Done may ask first, and its question then opens from, and returns focus to, where the person was.
  const afterClose = useRef<(() => void) | null>(null);

  const context: CommandContext = {
    workspaces: (workspaces ?? []).map((w) => ({ id: w.id, name: w.name })),
    theme,
    board: bridge && {
      workspaceId: bridge.workspaceId,
      owner: bridge.owner,
      columns: bridge.columns,
      members: bridge.members.map((m) => ({ id: m.id, name: m.display_name, me: m.id === bridge.me })),
      labels: bridge.labels,
      milestones: bridge.milestones,
      view: bridge.view,
      card: bridge.card && {
        title: bridge.card.title,
        columnId: bridge.card.column_id,
        assigneeId: bridge.card.assignee_id,
        priority: bridge.card.priority,
        blocked: bridge.card.blocked_at !== null,
        archived: bridge.card.archived_at !== null,
        claim: !bridge.card.claim ? 'none' : ownWebClaim(bridge.card.claim, bridge.me) ? 'mine' : 'other',
      },
    },
  };

  // Cards are searched across every workspace once typing pauses; an answer for an older term is
  // another key's, so it never shows for this one.
  const term = query.trim();
  useEffect(() => {
    const timer = setTimeout(() => setSettledTerm(term), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [term]);
  const searched = useQuery({
    queryKey: keys.search(userId, term, today),
    queryFn: () => searchCards(supabase, term, { me: userId, today }),
    enabled: open && term.length >= 2 && settledTerm === term,
    retry: false,
    staleTime: 0,
  });
  // A failed search ends like an empty one, so the list stops waiting for it, and says so once:
  // when it fails, not again when its term comes back from the cache.
  const told = useRef(0);
  const { error: failed, errorUpdatedAt } = searched;
  useEffect(() => {
    // A cached failure is older than the last one said, so it is never said twice.
    if (!failed || errorUpdatedAt <= told.current) return;
    told.current = errorUpdatedAt;
    notifyError(sayError(failed));
  }, [failed, errorUpdatedAt, sayError]);
  const cards: Found =
    open && term.length >= 2 && searched.data
      ? searched.data.map((c) => ({ ...c, workspace: workspaces?.find((w) => w.id === c.workspace_id)?.name ?? '' }))
      : [];
  const searching =
    open && term.length >= 2 && (settledTerm !== term || searched.isFetching || (!searched.data && !searched.error));
  const create = createCardCommand(context, query, t);
  // Best match first; the groups follow, each where its best command ranks, and Create comes last
  // so Enter never pins a card when a command matches.
  const commands: PaletteCommand[] = [
    ...matchCommands(buildCommands(context, t, tw), query),
    ...cards.map((c): PaletteCommand => ({
      id: `card:${c.id}`,
      group: 'Cards',
      label: c.title,
      keywords: [c.workspace],
      action: { type: 'open-card', workspaceId: c.workspace_id, cardId: c.id },
    })),
    ...(create ? [create] : []),
  ];
  const groups = [...new Set(commands.map((c) => c.group))];
  // Whenever the list changes (a key typed, cards found, the palette opened), the best match is
  // highlighted again, so Enter never runs a command that was first only because the rest had not
  // arrived. A closed palette has no list.
  const list = open ? commands.map((c) => c.id).join('\n') : '';
  const [shownList, setShownList] = useState(list);
  const [selected, setSelected] = useState(commands[0]?.id ?? '');
  if (list !== shownList) {
    setShownList(list);
    setSelected(commands[0]?.id ?? '');
  }
  const workspaceOf = new Map(cards.map((c) => [`card:${c.id}`, c.workspace]));

  // The count is said once typing pauses, so a screen reader hears how many commands match.
  const count = commands.length;
  const said = useRef('');
  useEffect(() => {
    if (!open) {
      said.current = '';
      return;
    }
    if (!query) return;
    const timer = setTimeout(() => {
      const results = resultCount(count, t);
      if (said.current === `${query}\n${results}`) return;
      said.current = `${query}\n${results}`;
      announceSuccess(`${results}.`);
    }, ANNOUNCE_DELAY);
    return () => clearTimeout(timer);
  }, [open, query, count, t]);

  function setOpen(next: boolean, event?: Event) {
    if (next) {
      returnFocus.current = true;
      // Opened again before its close completed: the move waiting for that close is dropped.
      afterClose.current = null;
      openOverlay('palette');
    } else closeOverlay('palette', event);
  }

  async function run(action: CommandAction) {
    returnFocus.current = !MOVES_FOCUS.has(action.type);
    if (action.type === 'show-shortcuts') return openOverlay('shortcuts');
    if (action.type === 'open-notifications') return openOverlay('notifications');
    const go = async () => {
      try {
        await perform(action);
      } catch (e) {
        notifyError(sayError(e));
      }
    };
    if (action.type === 'move-card') {
      returnFocus.current = false;
      afterClose.current = () => {
        const back = overlayReturn();
        if (back) back.focus({ preventScroll: true });
        void go();
      };
      return setOpen(false);
    }
    setOpen(false);
    await go();
  }

  async function perform(action: CommandAction) {
    const card = bridge?.card;
    const opening = openings.current;
    /**
     * A field of the open card, saved and said as the card sheet's own field says it: in the card's
     * one order, after a field the palette's opening blurred (the reason before the unblock).
     */
    const save = async (fields: CardFields, words: string) => {
      if (!bridge || !card) return;
      // The open sheet shows a refusal in its own alert.
      await writeField(async () => {
        await updateCard(supabase, card.id, fields);
        announceSuccess(words);
      }).catch(() => undefined);
    };
    switch (action.type) {
      case 'open-workspace':
        return navigate(boardPath(action.workspaceId));
      case 'open-card': {
        // On the board on screen, the card opens over it with the board's filter kept.
        const search = bridge?.workspaceId === action.workspaceId ? viewSearch(bridge.view) : '';
        return openCard(boardPath(action.workspaceId, search), cardPath(action.workspaceId, action.cardId, search));
      }
      case 'open-settings':
        return navigate(`/w/${action.workspaceId}/settings`);
      case 'create-card': {
        if (!bridge) return;
        const last = lastPin.current;
        const retry =
          last?.title === action.title && last.workspaceId === bridge.workspaceId && last.opening === opening - 1;
        const pin = { title: action.title, workspaceId: bridge.workspaceId, opening };
        lastPin.current = pin;
        await bridge.createCard(action.title, retry);
        if (lastPin.current === pin) lastPin.current = null;
        return;
      }
      case 'move-card':
        return bridge?.moveCard(action.columnId);
      case 'archive-card':
        return bridge?.archiveCard();
      case 'copy-for-agent':
        if (
          card &&
          !(await copyForAgent(
            action.agent,
            card,
            t(action.agent === 'claude' ? 'palette.commandCopied' : 'palette.promptCopied'),
          ))
        )
          // The sheet's dialog has the text and the focus: a palette still closing must not take it back.
          returnFocus.current = false;
        return;
      case 'claim-card': {
        if (!bridge || !card) return;
        return writeCard(async () => {
          await (action.claim ? claimCardOnWeb(supabase, card.id, bridge.me) : releaseClaim(supabase, card.id));
          announceSuccess(action.claim ? t('palette.claimed') : t('palette.released'));
        });
      }
      case 'confirm-claim':
        if (card) claimAsk.set({ cardId: card.id, ask: action.ask });
        return;
      case 'set-view':
        return bridge?.changeView(action.view);
      case 'assign-card': {
        const member = bridge?.members.find((m) => m.id === action.memberId);
        return save(
          { assigneeId: action.memberId },
          member ? t('palette.assigned', { name: member.display_name }) : t('palette.unassigned'),
        );
      }
      case 'set-priority':
        return save(
          { priority: action.priority },
          t('palette.prioritySet', { priority: priorityLabel(tw, action.priority) }),
        );
      case 'set-blocked':
        return save({ blocked: action.blocked }, action.blocked ? t('palette.blocked') : t('palette.unblocked'));
      case 'set-theme':
        setTheme(action.theme);
        return announceSuccess(t(`palette.themeSet.${action.theme}`));
      case 'show-shortcuts':
      case 'open-notifications':
        return;
    }
  }

  const description = bridge?.card
    ? t('palette.descriptionCard', { title: bridge.card.title })
    : bridge
      ? t('palette.descriptionBoard')
      : t('palette.description');
  const renderGroup = (group: Group) => {
    const items = commands.filter((c) => c.group === group);
    if (!items.length) return null;
    return (
      <CommandGroup key={group} heading={t(GROUP_HEADINGS[group])}>
        {items.map((command) => (
          <CommandItem key={command.id} value={command.id} onSelect={() => void run(command.action)}>
            {command.group === 'Cards' ? <FileText aria-hidden="true" /> : null}
            <span className="min-w-0 flex-1 wrap-anywhere">{command.label}</span>
            {workspaceOf.has(command.id) && (
              <span className="shrink-0 text-xs text-muted-foreground">{workspaceOf.get(command.id)}</span>
            )}
          </CommandItem>
        ))}
      </CommandGroup>
    );
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next, details) => setOpen(next, details.event)}
      onOpenChangeComplete={(next) => {
        if (next) return;
        const then = afterClose.current;
        afterClose.current = null;
        then?.();
      }}
      title={t('palette.title')}
      description={description}
      finalFocus={() => (returnFocus.current ? overlayReturn() : false)}
      className="sm:max-w-lg"
    >
      <Command
        shouldFilter={false}
        loop
        vimBindings={false}
        label={t('palette.commands')}
        value={selected}
        onValueChange={setSelected}
      >
        <CommandInput
          // Focused as it mounts, so keys typed straight after Cmd+K land in it.
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder={t('palette.placeholder')}
        />
        <CommandList>
          {!searching && <CommandEmpty>{t('palette.empty')}</CommandEmpty>}
          {/* Where the cards will show: after the matching commands, before Create. */}
          {groups.filter((g) => g !== 'Create').map((group) => renderGroup(group))}
          {searching && (
            // Silent: the palette's result count, said again when the cards arrive, is the announcement.
            <Loading className="p-1">
              {[0, 1].map((i) => (
                <div key={i} aria-hidden="true" className="flex items-center gap-2 px-3 py-2">
                  <Bone className="size-4" />
                  <Bone className="h-4 w-48" />
                </div>
              ))}
            </Loading>
          )}
          {groups.includes('Create') && renderGroup('Create')}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
