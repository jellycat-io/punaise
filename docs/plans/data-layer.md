# Data layer on TanStack Query

The web app's server state moves onto TanStack Query. `src/db/board.ts` (and its siblings
`notifications.ts`, `grants.ts`, `profile.ts`, `account.ts`) stays the one query layer, shared with
the MCP server: TanStack Query wraps its functions on the web side only, with the caller's own
Supabase client. `server/mcp.ts`, RLS, the triggers and the token model don't change. Nothing the
person sees changes except the realtime status (below), which the owner sees before it ships.

## What it replaces

Today, as mapped:

| Place | Fetch | Write / queue | Realtime |
| --- | --- | --- | --- |
| `use-board.ts` | `fetchBoard`: 9 calls in one `Promise.all`, the open card included; `latest`/`applied`/`take()` sequencing; a duplicated first load; a claim-expiry timer | `reload()` handed down as `onChanged` to ~12 components | `activity` + `github_card_signals` INSERT → `coalesce` refetch; `.subscribe()` with no status callback |
| `board.tsx` | — | card and column moves chained on `moves.current`; optimistic `setData`; rollback by `reload()`; column create/rename/delete/done/ready, pin, archive, restore then `reload()` | — |
| `card-saver.ts` + `serial-queue.ts` | — | the sheet's field queue (fields, labels, block, palette through the `cardFieldSave` bridge) | — |
| `card-checklist.tsx` | — | a second inline queue (`queue.current`), plans each write from the latest items when it runs | — |
| `card-panel`, `card-claim`, `card-dependencies`, `card-links`, `delete-card`, `milestones-sheet`, `milestone-conversion`, `label-form`, `archived-cards` | `archived-cards` and `milestones-sheet` (use counts) fetch with a live flag | write then `onChanged()`; `busy` flags in dependencies and milestones | — |
| `workspaces-provider.tsx` | `listWorkspaces` with `currentUser`/`latest`/`pending` refs and a "settles once the latest load applied" loop | create/rename/delete workspace then `reload()` | — |
| `use-notifications.ts` | first page + unread count, merged with older pages; `loadingOlder`/`shownUser` refs | read one/card/all then `reload()` | `activity` INSERT filtered client-side → `coalesce`; `visibilitychange` refetch; no status callback |
| `label-settings`, `workspace-settings`, `github-app-settings` | live-flag effects; `label-settings.reload()` has no live guard | updates then `reload()` | — |
| `connections.tsx`, `consent.tsx`, `my-profile.ts`, `command-palette.tsx` (search, field save, claim) | effects, some with a live flag | then `load()` / `bridge.reload()` | — |
| `sign-in.tsx`, `landing.tsx` | `signUpsClosed` with a live flag | — | — |

## Versions and set-up

- `@tanstack/react-query` `5.108.9` (published 2026-12-18, past bun's one-day release-age
  guard), exact; its peer range is `react ^18 || ^19`. Callbacks use the 5.89 signatures:
  `onMutate(variables, context)` with `context.client`, `onError(error, variables,
  onMutateResult, context)`. No devtools package:
  it would ship in the app chunk or need a dev-only lazy import, and the cache is inspectable from
  the tests. `@tanstack/eslint-plugin-query` doesn't apply: the project lints with oxlint.
- One `QueryClient` for the app, created in `src/query/client.ts`, provided in `app.tsx` around
  the shell. The landing entry doesn't import it, so the visitor's download at `/` doesn't grow
  (`tests/landing-bundle.test.ts` reports it); `landing.tsx` keeps its one effect.
- Defaults:
  - queries `retry: 1`, never for a refusal the database meant (`refused()`), `NotFoundError`,
    `WorkspaceGoneError` or `ShownError`: a refusal won't change on a retry, and today errors show
    at once;
  - realtime-fed queries (board, card, notifications) `staleTime: Infinity`: the socket keeps them
    fresh. Nothing is ever stale then, so `refetchOnReconnect: 'always'` on all three, and
    `refetchOnWindowFocus: 'always'` on notifications, keep the browser's own reconnect and focus
    resyncs (`'static'` would block even those). Settings pages keep a short `staleTime` (30 s)
    and refetch on focus as TanStack does by default;
  - `networkMode: 'always'` for queries and mutations: TanStack's default `'online'` would hold
    writes offline while the tile stays moved, where today a write fails at once and says so;
  - mutations `retry: 0`, as now;
  - signing out, or another person signing in on the tab, calls `queryClient.clear()`; every key
    under a person also carries their id, so one person's data never shows for the next. This
    replaces the per-user guards in the workspaces provider, the profile and notifications.
- Components read through hooks in `src/query/`, which hold the keys, the `queryOptions` and the
  mutation hooks. `src/query/` never queries Supabase itself: every call goes through `src/db/`.

## Query keys

A factory in `src/query/keys.ts`, hierarchical so one prefix invalidates everything a realtime
event can change:

| Key | Fetch | Why this shape |
| --- | --- | --- |
| `['me', userId, 'workspaces']` | `listWorkspaces` | the sidebar, `/`, settings and the palette read one list |
| `['me', userId, 'profile']` | `myProfile` | the account menu |
| `['me', userId, 'notifications']` | infinite: `listNotifications(cursor)` pages + `unreadNotificationCount` | "Show older" is a page cursor; `useInfiniteQuery` replaces the merge and the `loadingOlder` guard |
| `['me', userId, 'connections']` | `listGrants` + `listClientUse` | |
| `['me', userId, 'search', term]` | `searchCards` | the palette's debounced term; a stale answer is dropped by key, not a flag |
| `['workspace', id, 'board']` | the board snapshot: workspace, columns, cards, members, labels, milestones, claims, role | one query, as today: the board applies a consistent snapshot, never cards of a column that hasn't loaded |
| `['workspace', id, 'card', cardId]` | `readCard`; `NotFoundError` → `null` (the board's "card gone") | the sheet loads on its own: opening a card no longer refetches the whole board |
| `['workspace', id, 'archived']` | `listArchivedCards` | |
| `['workspace', id, 'labels']` | `listLabels` (label settings) | |
| `['workspace', id, 'settings']` | workspace + role (workspace settings) | |
| `['workspace', id, 'github']` | `listGithubInstallations` | |
| `['workspace', id, 'uses', kind, itemId]` | `countLabelUses` / `countMilestoneUses` | asked when a delete is confirmed |
| `['github-link', nonce]` | `githubLinkChoices` | one-shot, `gcTime: 0` |
| `['consent', authorizationId]` | authorization details + workspaces | |
| `['sign-ups-closed']` | `signUpsClosed` (sign-in page only) | |

The claim-expiry timer becomes the board query's `refetchInterval`, a function of the claims it
holds (the soonest expiry plus 1 s, at least 5 s), so it goes with the query and needs no effect.
It returns `false` while a move of the board is pending (below).

## Writes

Every write is a `useMutation` whose `mutationFn` calls the same `src/db/` function as today. The
`onChanged: () => Promise<void>` prop chain goes: each mutation invalidates what it changes, and a
caller that waits for the redraw today (pin then open, the checklist's refocus, the dependency
picker's busy state) awaits `mutateAsync`, whose `onSettled` returns the invalidation promise.

### Optimistic, with a targeted rollback

Only the writes that are optimistic today stay optimistic, so nothing looks different:

- **card move** (drag, Alt+Arrow, the sheet's buttons, the palette): patches the card's
  `column_id` and `position` in `['workspace', id, 'board']` (and the open card's column in its
  card query);
- **column move** (drag, Alt+Arrow, the menu): patches the column's `position`.

The pattern, for both:

- the handler reads the board with `getQueryData`, not from the render (TanStack tells React in
  a scheduled batch, so a fast second press would see the board before the first move), computes
  the position, patches the cache synchronously with `setQueryData`, then calls `mutate` with the
  previous `column_id`/`position` in its variables;
- `onMutate` only cancels a board refetch in flight (a manual `setData` before the cancel becomes
  the query's revert state, so the cancel keeps the patch);
- `onError`: puts back that one card's or column's previous values, only if they still hold the
  optimistic ones (a later move of the same card wins), and shows the refusal as today;
- `onSettled`: flushes the board's pending refresh (below) when it's the last move pending.

A refusal then rolls back at once, without waiting for a refetch; the refetch after it confirms.
A neighbour placed against a rolled-back card is put right by that refetch, as today.

**One gate for every board refetch.** Any refetch that lands between two queued moves makes a
tile jump back and forth: realtime echoes, a sheet save's invalidation, the claim interval, the
reconnect resync, a structure write. So every board refresh goes through one
`refreshBoard(workspaceId)` in `src/query/board.ts`: while `isMutating({ mutationKey: ['move',
workspaceId] }) > 0` it only marks a refresh as owed; the last move's `onSettled` (where
`isMutating(...) === 1`, since a settling mutation still counts as pending) pays it. The
`refetchInterval` returns `false` meanwhile.

Open for the owner: the checklist tick and reorder could be optimistic too (they redraw after a
refetch today, a few hundred ms later). Not in this plan unless asked, since it changes how the
sheet feels.

### Ordering

TanStack's mutation `scope` replaces the three hand-written queues: mutations with the same
`scope.id` run one after another, in the order they were called.

| Scope | Writes | Replaces |
| --- | --- | --- |
| `board:<workspaceId>` | card moves and column moves | `moves.current.then(write, write)` in `board.tsx` |
| `card:<cardId>` | every write of the open card: fields, labels, block, claim, dependencies, links, checklist, comment, description, and the palette's field changes | `serial-queue.ts` (the sheet), the checklist's `queue.current`, the `cardFieldSave` bridge |

Why scope rather than `serial mutations` by hand: it's the library's own mechanism, keyed by
data, so the palette joins the sheet's order just by naming the same card, without a bridge store.
Merging the sheet's two queues into one scope only adds order between them; nothing relies on
them running in parallel.

What each write needs at run time stays at run time:

- a move names its neighbours by id (`above`/`below`), which the database resolves when the write
  runs, so a queued move lands where it was announced;
- a checklist write is planned from the card query's items when the mutation runs
  (`queryClient.getQueryData` inside `mutationFn`), as `plan(latest.current)` does today. The
  next scoped `mutationFn` starts only after the previous one's `onSettled` resolves, and
  `onSettled` returns the card's invalidation, so the plan sees the refetched items. The cost,
  as today: a field save queued behind five ticks waits five writes and refetches.

Per-call work (the announcement, the focus put back, the checklist's `after`) hangs on
`mutateAsync(...).then`, never on `mutate(vars, { onSuccess })`: TanStack keeps only the latest
call's callbacks, and only while the component is mounted, so five quick ticks would announce
once. Shared work (invalidation, the refusal shown) lives in the hook's own options, which run
even after the sheet closes.

The optimistic patch happens when `mutate` is called, not when the scoped mutation starts:
TanStack runs `onMutate` at once and holds only the `mutationFn` until the scope's earlier
mutations settle (`mutation.ts` `execute()`, `mutationCache.canRun()`). So a quick run of
Alt+Arrow presses moves the tile at each press while the writes land one by one.

`busy` flags in the dependency picker and the milestones sheet become the mutation's `isPending`.

## Realtime

One helper, `src/query/realtime.ts`, owns channel set-up for the web:

- `useRealtime(name, bindings, onEvent)` subscribes with a status callback and removes the
  channel on unmount;
- the board subscribes to `activity` and `github_card_signals` INSERTs for its workspace and
  refreshes the workspace: the board through `refreshBoard`, everything else under
  `['workspace', id]` by invalidation, where only mounted queries refetch (open card, archived
  list if open) and the rest are marked stale for their next mount;
- notifications keep today's client-side filter (author or assignee, not one's own web work,
  quiet checklist kinds) and invalidate `['me', userId, 'notifications']`;
- bursts: one write can log a hundred rows, and an agent scripting writes sends a steady stream.
  `coalesce.ts` stays and now runs `invalidateQueries(key, { cancelRefetch: false })`: at most one
  refetch in flight and one owed, so a burst costs two fetches however long it lasts. TanStack
  alone doesn't give that bound: the default `cancelRefetch: true` drops the fetch in flight on
  the client while its nine requests still run in Postgres, once per event; `cancelRefetch:
  false` alone reuses the fetch in flight and loses the last event. A timed window would be an
  invented constant;
- the board's events go through `refreshBoard`, so an echo of move 1 never overwrites moves 2 and
  3 on screen.

Invalidate rather than patch the cache from the payload: the activity row doesn't carry the
board's shape (RLS-filtered joins, positions, claims), and a refetch through `src/db/` keeps one
read path. TkDodo's guidance for event streams says the same when events are notifications of
change rather than full entities.

### Failure, reconnect, resync

- The helper maps the channel status to one app-wide store: `live`, `reconnecting` (after
  `CHANNEL_ERROR` or `TIMED_OUT`), back to `live` on the next `SUBSCRIBED`.
- On `SUBSCRIBED` after an error, everything the channel feeds is invalidated: events sent while
  the channel was down are lost, so the cache resyncs by refetching.
- Supabase's client rejoins on its own after an error or a timeout, for as long as it takes
  (research below). A channel the server closes (or a binding mismatch, which unsubscribes) never
  rejoins, so the helper opens a new one after Supabase's own reconnect steps (1, 2, 5, then
  every 10 s).
- A browser going offline then online, or a tab coming back, also resyncs: TanStack's
  `onlineManager` and `focusManager` drive `refetchOnReconnect` and, for notifications,
  `refetchOnWindowFocus` (which replaces the `visibilitychange` listener).

What the person sees (approved by the owner from screenshots):

- nothing while live;
- while reconnecting, a strip under the app header, on every signed-in page, with an icon:
  "Live updates paused. Reconnecting…" (French: « Mises à jour en direct suspendues.
  Reconnexion… »), in an element with `role="status"`, so it's announced politely once. A strip
  under the header rather than the board's header row, because the notifications channel runs on
  every page, and at 320 px the header has no room while the strip lets the line wrap;
- once back, the strip goes and "Live updates are back." (« Les mises à jour en direct sont
  rétablies. ») is announced politely through the existing announcer (`announceSuccess`), with
  nothing on screen, and what the channel feeds refetches;
- muted-foreground text on the background (contrast already measured in
  `tests/contrast.test.ts`); it never takes focus; axe passes with it showing
  (`tests/e2e/realtime.e2e.ts`).

A board refetch that fails while a board is on screen keeps today's one "may be out of date" toast
(`board.refreshFailed`), driven by the query's error state instead of the coalesce callback.

## What goes

`src/lib/coalesce.ts` and its test stay (Realtime, above): a deliberate exception to "the library
replaces it", recorded in `docs/decisions.md`.

- `src/lib/serial-queue.ts`, `tests/serial-queue.test.ts`
- `src/features/board/card-saver.ts` (its save becomes a mutation hook) and the `cardFieldSave`
  store in `board-bridge.ts`
- in `use-board.ts`: `take`, `latest`, `applied`, `current`, `words`/`say` refs, the duplicated
  first load, the refresh effect, the claim timer; `useBoard` becomes a thin hook over two queries
- `moves` in `board.tsx`; the `queue` and `latest` refs in `card-checklist.tsx`
- `WorkspacesProvider`'s refs and reload loop (the provider and context go; `useWorkspaces()`
  reads the query)
- every `let live = true` / `current = true` flag in the components listed above
- the `onChanged` prop on the card sheet's parts, the milestones sheet, archived cards, column
  header handlers
- `bridge.reload` in the palette (it invalidates instead)

A grep after the last commit must find none of: `serialQueue`, `let live`, `live &&`,
`current = true`, `moves.current`, `queue.current`, `onChanged`, `cardFieldSave`, `setData(`,
`reload(` outside `src/query/`, `.subscribe()` without a callback; and `coalesce` only in
`src/query/realtime.ts`.

## Tests

- UI tests (`tests/ui/`, Testing Library) render inside a fresh `QueryClient` per test
  (`retry: false`, `gcTime: Infinity`), through a shared wrapper in `tests/ui/`.
- Fixtures: `tests/ui/fake-supabase.ts` gets a controllable channel (the test emits a status or
  an event), and `tests/ui/fake-backend.ts` a held write (the test releases it), for the ordering
  test.
- New:
  - **optimistic rollback on a refusal**: a refused move puts the tile back at once, says why,
    and leaves other moves alone (the fake backend's `refuseNext`);
  - **ordering under fast repeated moves**: five quick Alt+Arrow presses with a slow fake write
    land in order (`backend.writes`), and the tiles never jump back between them;
  - **realtime status**: the fake channel reports `CHANNEL_ERROR`, the status line appears with
    `role="status"`; it reports `SUBSCRIBED`, the line goes, the board refetches and the polite
    announcement is made.
- Kept green: `bun run check` (lint, format, types, unit, UI, build) in the default locale and in
  `TZ=UTC LANG=en_US.UTF-8`, `bun run test:db`, the e2e suite in Chromium, Firefox and WebKit.
- By hand on the local stack, two tabs on one board: move, edit, a refusal (done column with an
  unmet criterion, a loop), then realtime stopped (`supabase stop` of the realtime container, or
  blocking the socket) to watch the status and the resync.

## Commits

Each keeps the app working and the check green; each code commit goes through the reviewer.

1. `chore: tanstack query with one client for the app` — the dependency, `src/query/client.ts`,
   the provider in `app.tsx`, the cache cleared on sign-out, the UI tests' wrapper, the
   controllable channel and held write in the fakes.
2. `feat: realtime channels report their status and resync` — `src/query/realtime.ts` and the
   status store; the board's and notifications' channels move onto it (still on their old
   fetch); the status line and its UI test. Shown to the owner before this commit.
3. `refactor: the workspaces list is a query` — `useWorkspaces()` over the query; provider, refs
   and loop deleted; create, rename, delete invalidate.
4. `refactor: the board and the open card are queries` — `useBoard` over the two queries;
   realtime refreshes through `refreshBoard`; claim expiry as `refetchInterval`;
   `take`/`latest`/`applied` deleted. `reload` stays for now as `() => refreshBoard(id)`, which
   resolves after the refetch, so the ~38 `onChanged` callers and their awaits keep working.
   Moves still chained, writing through `setQueryData`.
5. `refactor: card and column moves are scoped optimistic mutations` — targeted rollback;
   `moves.current` deleted; the rollback and ordering UI tests.
6. `refactor: the card sheet's writes share one mutation scope` — fields, labels, block,
   checklist, claim, dependencies, links, comment, description, palette (`bridge.reload` in the
   palette goes here); `serial-queue.ts`, `card-saver.ts`'s queue, the checklist queue and
   `cardFieldSave` deleted; `onChanged` gone from the sheet.
7. `refactor: board structure writes are mutations` — columns, pin, archive and restore,
   archived cards, milestones, the label form; `onChanged` and the `reload` shim gone from the
   board.
8. `refactor: notifications are an infinite query` — focus refetch replaces the
   `visibilitychange` listener; the merge and `loadingOlder` deleted.
9. `refactor: settings, connections, consent, profile and search are queries` — the remaining
   live flags deleted.
10. `docs: the data layer on tanstack query` — `docs/decisions.md` (by topic) and the README's
    map.

## Research

- Versions: registry.npmjs.org, checked 2026-12-25. Install: tanstack.com/query/latest/docs/framework/react/installation ("React v18+").
- Scopes run serially, since 5.31.0; `onMutate` runs at enqueue time, only `mutationFn` waits:
  tanstack.com/query/latest/docs/framework/react/guides/mutations#mutation-scopes, and
  `packages/query-core/src/mutation.ts` / `mutationCache.ts` on GitHub.
- Optimistic updates via the cache (cancel, snapshot, set; roll back on error; invalidate on
  settled): tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates.
- Event streams: invalidate on event, high `staleTime`: tkdodo.eu/blog/using-web-sockets-with-react-query.
  Defaults, focus and network: guides/important-defaults, window-focus-refetching, network-mode.
- Suspense isn't used: `useSuspenseQuery` would need `startTransition` around every key change to
  keep the board on screen while a card opens, for no gain over today's loading states. The
  experimental `promise` for `use()` was removed in query-core 5.102.0.
- Supabase realtime (installed 2.120.1, read in `node_modules`): `subscribe((status, err))`
  reports `SUBSCRIBED`, `TIMED_OUT`, `CHANNEL_ERROR`, `CLOSED`. The phoenix channel underneath
  rejoins on its own after an error or timeout and when the socket reopens (1 s, 2 s, 5 s, then
  every 10 s), and its join hooks fire `SUBSCRIBED` again, which is the reconnect signal. A
  binding mismatch unsubscribes instead, so the helper recreates the channel then. Postgres
  Changes have no replay, hence the refetch on resubscribe; Supabase documents no resync pattern
  of its own (not verified beyond the docs searched).
- Testing: a fresh `QueryClient` per test, `retry: false`: guides/testing.
