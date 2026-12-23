# Card dependencies

The owner's brief of 2026-12-23, turned into a build plan. A card can wait on other cards of its
workspace: it is "blocked by" them, and each of them "blocks" it. `next_card` skips a card that
still waits on an open blocker. Four slices, built and committed apart, shipped together (below).
Committed migrations are never edited; the migration copies the latest body of every function it
replaces.

## What the batch does

1. **Links.** A member or an MCP client adds and removes "blocked by" links between two cards of
   the same workspace. A card never waits on itself, and no link may close a loop.
2. **Open and closed.** A link is open while its blocker is live and outside the done column. A
   blocker in the done column, or archived from any column, closes it (below).
3. **The board.** The tile says "Waiting on 2". The card sheet lists Blocked by and Blocks, each
   card linked, with add (a card picker) and remove. The Filter menu gains "Waiting on others".
4. **`next_card`** skips a card with an open blocker, through `private.card_ready`, and counts it
   under `skipped.waiting` when nothing is left.
5. **MCP.** `add_dependency` and `remove_dependency`; `read_card`, `list_cards` and `search_cards`
   return `blocked_by` and `blocks`.
6. **Activity.** Adding and removing a link leaves a row on both cards. When a card's last open
   blocker closes, the card gets "Ready: nothing blocks it anymore", which notifies its assignee
   and creator.
7. **The plugin.** `pickup` names the open blockers of the card it reads.

The blocked flag (`blocked_at`, with a reason) stays what it is: a manual mark, apart from links.

## Open and closed

A link's state is read from its blocker as it is now, with one definition, the `open` column of
`public.card_dependency_state` (below), which every reader uses: `card_ready`, the ready trigger,
the board and the tools.

- **Closed:** the blocker is archived (from any column), or its `column_id` is the workspace's
  done column. An archived card is off the board, so nothing waits on it: the person who archived
  it decided it no longer stands in the way. The sheet and the tools say "archived" beside it, so a
  waiter's history stays readable.
- **Open:** a live blocker outside the done column.
- **The done column as it is now:** marking another column done, or clearing the mark, changes
  every live blocker's state at once, as it changes milestone progress. Archived blockers stay
  closed whatever happens to their column, so deleting the done column reopens nothing.
- **Moving a blocker out of Done, or restoring it from the archive** into any column but Done,
  reopens its links, and the card waits again, with no activity row on it.

## Grants

| Action | Covers, new in this batch |
| --- | --- |
| `read` | links and their state, on the board and through `read_card`, `list_cards`, `search_cards` |
| `manage_cards` | adding and removing a link (`add_dependency`, `remove_dependency`); removing also needs `read`, since the delete finds its row through the read policy, and both tools read the card back |

- **`manage_cards`, as editing a card.** A link changes what `next_card` hands out, as the blocked
  flag does, and the blocked flag is `update_card`'s, under `manage_cards`. `comment` would let a
  client that may only talk hold back every card of a board; `create` covers new cards only.
- **A client removes any link**, not only its own: `manage_cards` already lets it archive any card,
  which ends more than a link. (A GitHub link is removed only by the client that added it because
  it lives under `comment`, the lighter grant.)
- On the web every member adds and removes links, as every member edits cards.

## Schema

### `card_dependencies`

| Column | Type | Rules |
| --- | --- | --- |
| `card_id` | `uuid` not null | the card that waits |
| `blocker_id` | `uuid` not null | the card it waits on |
| `workspace_id` | `uuid` not null | stamped from `card_id`'s card, never from the body |
| `created_by` | `uuid` null, `references profiles on delete set null` | stamped `auth.uid()` |
| `client_id`, `client_name` | null on the web | stamped from the token |
| `created_at` | `timestamptz` not null | the clock |

- `primary key (card_id, blocker_id)`: one link per pair.
- `foreign key (workspace_id, card_id) references cards (workspace_id, id) on delete cascade`, and
  the same for `blocker_id`. `cards` gains `unique (workspace_id, id)`, as `milestones` did. The
  composite keys keep both cards in one workspace with no trigger, and the guard's own check
  (below) gives the words.
- `check (card_id <> blocker_id)` (`card_dependencies_not_self`).
- Index `card_dependencies (blocker_id)` for "blocks" and the ready trigger; the primary key serves
  "blocked by" and `card_ready`.
- **No update.** A link is added or removed, never changed: no update policy and no update guard.
  The `created_by` set-null on an account's deletion is a foreign-key action, which RLS does not
  stop.
- **At most 20 blockers per card**, counted under the workspace's dependency lock (below). It
  bounds the tile, the sheet and the loop check, and no real card waits on more.

### `public.card_dependency_state`

A view (`security_invoker`), one row per link: `workspace_id`, `card_id`, `blocker_id`,
`created_at`, `created_by`, `client_name`, both cards' `title` and `archived_at`, and `open`:

```sql
b.archived_at is null
and not coalesce((select col.done from public.columns col where col.id = b.column_id), false)
```

with `b` the blocker. Under the caller's RLS, as every board read is.

### Policies

- Select: `private.can(workspace_id, 'read')`.
- Insert: `private.can(workspace_id, 'manage_cards')`.
- Delete: `private.can(workspace_id, 'manage_cards')`.

### The guard, and how a loop is refused

`private.guard_dependency()`, `before insert`, security definer, in this order:

1. **Stamp and grant.** `workspace_id` from `card_id`'s card; `created_by`, `client_id`,
   `client_name`, `created_at` from the token and the clock. A card that does not exist and one in
   a workspace the caller may not manage read the same: "you may not manage cards in this
   workspace".
2. **Same workspace, live.** The blocker must be a card of that workspace ("both cards must be in
   the same workspace"; the words are the same whether the card is elsewhere or does not exist, so
   nothing leaks). Neither card may be archived ("an archived card can't take a dependency"). A
   blocker already in Done is accepted: the link is born closed. The archive test runs before the
   lock and locks no card, so a card archived at that very moment can still take a link; such a
   link is closed from the start, which harms nothing.
3. **Read committed only.** Outside it the guard refuses ("dependencies are added in read
   committed"). The loop check below needs each statement's own snapshot; under repeatable read the
   transaction's first snapshot would hide a link committed while it waited. PostgREST and every
   RPC run in read committed.
4. **The workspace's dependency lock.** `pg_advisory_xact_lock(hashtextextended('punaise.dependency:'
   || workspace_id, 0))`. Every link added in a workspace takes it, so two adds run one after the
   other. A hash collision only makes two workspaces wait on each other.
5. **The cap.** At most 20 links with this `card_id`.
6. **The loop check**, a statement after the lock, so in read committed it reads a fresh snapshot
   that holds every link committed before the lock was granted:

   ```sql
   with recursive upstream(id) as (
     select d.blocker_id from public.card_dependencies d where d.card_id = new.blocker_id
     union
     select d.blocker_id from public.card_dependencies d join upstream u on d.card_id = u.id
   )
   select exists (select 1 from upstream where id = new.card_id);
   ```

   It walks what the new blocker already waits on, directly or through others; reaching the card
   that is to wait means the link would close a loop: "<blocker> already waits on <card>, directly
   or through other cards", with the titles only for a caller who may read the cards; for one that
   may not, "that would close a loop". `union` (not `union all`) ends the walk on any graph.

**Two adds that would form a loop together** (A waits on B in one transaction, B waits on A in
another): the second blocks on the lock until the first commits, then its loop check, a new
statement with a new snapshot, sees the first link and refuses. Neither can pass the check before
the other's row is visible, because the check only runs once the lock is held and the lock is held
until commit. Without the lock both checks would read a graph with neither link and both would
pass.

**Lock order.** The add takes the advisory lock, then the foreign keys take `key share` on both
cards. No other path takes this advisory lock, so it cannot deadlock with the card locks below.
A card being deleted holds its row `for update`; the add's key check waits for that delete, then
fails on the missing card.

### Ready: the last open blocker closes

A card is ready again when its last open blocker closes. Four things close a link:

| Cause | Where it is caught | `reason` |
| --- | --- | --- |
| the blocker moves into the done column | `private.dependents_ready()`, `after update of column_id, archived_at on cards`, only when the blocker was open before the update and is closed after it | `done` |
| the blocker is archived, from any column but Done | the same trigger | `archived` |
| an open link is removed | `private.log_dependency_removed()`, `after delete on card_dependencies` | `removed` |
| an open blocker is deleted | the same trigger, with the reason set by the card's delete (below) | `deleted` |

For each card that waited on the closed link, the trigger:

1. skips it when it is archived or itself in the done column: a ready row there means nothing;
2. takes the waiter's ready lock, `pg_advisory_xact_lock(hashtextextended('punaise.ready:' ||
   waiter, 0))`, the waiters taken in id order, so two blockers closing at once are checked one
   after the other;
3. checks, in a new statement, that the waiter is still live and outside the done column and that
   no open link is left (`card_dependency_state`); the archived and done tests sit in this
   statement, after the lock, not before it;
4. writes `card.ready` on it.

**Why an advisory lock, not the waiter's row.** `move_card_between` locks the moved card and every
live card of its target column `for no key update`, in id order. A row lock on a waiter outside that set
would cycle with a move that holds the waiter's column: T1 moves blocker B into Done, holding the
Done cards, and wants waiter W; T2 moves a card from Done into W's column, holding W, and waits on
the Done card T1 holds. The ready lock touches no row, and only this check takes it, so it cannot
join a cycle with the card locks. The checklist's `punaise.checklist:` locks follow the same
pattern.

**Two blockers of one card closing at once** (B and C, in two transactions): each trigger takes the
waiting card's ready lock before counting. The second waits for the first to commit, then counts in a
fresh snapshot, sees the first blocker closed, and writes the one ready row. The first, counting
while the second was uncommitted, saw an open blocker and wrote none. So exactly one row, never
none and never two.

**Lock order.** Card row locks first (the move's own), then ready locks in waiter id order, never a
card row lock after a ready lock is held, apart from the foreign key's `key share` when the ready
row is inserted. That `key share` is why `move_card_between` and `private.renumber_column` lock
their cards `for no key update` instead of `for update`: a move changes no key, and the stronger
lock blocked the ready row's `key share` on a waiter in the column another move held, a deadlock
the parallel test found. They lock in id order the moved card and the target column's live cards.

**A waiter deleted while its blocker closes.** The ready check takes `key share` on the waiter in
its own test statement, the lock the ready row's foreign key takes anyway, so it adds no lock-order
edge. A delete of the waiter that commits first leaves the check finding no row: no ready row, no
error. One that is still running makes the check wait for it, then skip the vanished row.

**A race accepted.** A link added while the waiter's last open blocker is closing can leave one
ready row on a card that waits again a moment later. Closing it would mean the add takes the ready
lock, which cycles with `move_card_between`. The card's state is always read live, so only the
trace is off.

**What writes no ready row:** a change of the done column (a board setting, not one card's
progress: it can ready or re-block many cards at once, and the trace of each would read as if
something happened to that card); a link added already closed; a card that waits again because a
blocker left Done.

### Deleting a card

`private.unlink_deleted_card()`, `before delete on cards`: unless the workspace is going (its row
is gone), it takes the ready lock of every card that waits on the doomed one, in id order, then
deletes the card's links itself, under the transaction-local `punaise.deleting_card = old.id` (reset
afterwards, as `punaise.deleting_column` is), while the card row is still there, so the rows on the
surviving cards can name it. The link triggers read that setting: they write nothing on the doomed
card's side (no removed row, no ready row, no claim renewal) and take `reason: deleted` from it.
The foreign keys' cascade then finds nothing. Nothing in this chain may update the doomed card:
Postgres would refuse the delete ("tuple to be deleted was already modified"), and the function's
comment says so. A workspace's deletion
cascades with no activity: the link triggers return early when the workspace or either card is
gone, as `log_card_label` does.

## `private.card_ready` and its cost

```sql
create or replace function private.card_ready(card uuid) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from public.card_dependency_state s where s.card_id = card and s.open)
$$;
```

- **`next_card` is unchanged.** It already calls `card_ready` in its candidate query and again in
  the claim's `insert … select`, so a blocker that leaves Done between the two is respected, and a
  card readied between them is simply found by the next call.
- **Security invoker, as today.** `next_card` requires `read`, and both cards of a link share a
  workspace, so the caller always sees every link and blocker of a candidate.
- **Not inlined.** Postgres inlines no function with a `set` clause, and `set search_path = ''`
  stays (the project's rule, and Supabase's linter). So it runs as its own call, twice per
  candidate, with RLS on `card_dependencies`, `cards` and `columns` for each link row.
- **Cost:** per candidate, one primary-key range scan of `card_dependencies` by `card_id` (at most
  20 rows), one `cards` and one `columns` lookup by primary key each, plus those rows' RLS checks.
  Candidates are one column's cards. Measured with `explain analyze` on a seeded board (220 cards,
  200 of them waiting on 1 to 5 of 20 blockers, as the web user): about 160 ms for all 220, so
  about 0.7 ms a card, most of it the RLS checks (`private.can`) on each row read; the body's plan
  run inline (Postgres hides a called function's plan) uses `card_dependencies_pkey` per card (`tests/integration/dependencies.test.ts`).

## Activity kinds

| Kind | On | Data |
| --- | --- | --- |
| `card.dependency_added` | both cards | `role` (`blocked_by` on the card that waits, `blocks` on the blocker), `other_id`, `other_title` |
| `card.dependency_removed` | both surviving cards | `role`, `other_id`, `other_title`, `reason` (`removed` or `deleted`) |
| `card.ready` | the card that waited | `blocker_id`, `blocker_title` (the blocker that closed last), `reason` (`done`, `archived`, `removed`, `deleted`) |

No key is `title`: in `card.deleted` it is the card's own title, and `list_notifications` falls back
to `data->>'title'` for a card's name.

- All through `private.log`, so the actor and the client are stamped from the token and the
  implicit claim renewal applies as for every write. The ready row's actor is whoever closed the
  link: the person or client that moved the blocker, removed the link or deleted the card.
- Words in the trace: "made the card wait on Fix login", "stopped the card waiting on Fix login",
  "deleted Fix login, which the card waited on"; on the blocker "made Ship it wait on this card",
  "stopped Ship it waiting on this card", "deleted Ship it, which waited on this card"; "made the
  card ready: nothing blocks it anymore, Fix login is done" (or "is archived", "no longer blocks
  it", "was deleted").
- **Notifications:** `card.ready` joins both lists in `private.notifications`, for the assignee and
  the creator, with the existing rules (the predicates copied from their latest body,
`20261223060000_checklist_done_by_removal.sql`, which added `checklist.item_removed`): never for the person's own web action, their own MCP client
  counting as someone else. For the owner alone, a blocker they move on the web pings no one; one
  their agent finishes pings them, which is the moment the waiting card can start. Both partial
  indexes, `activity_for_assignee` and `activity_for_creator`, are dropped and created again with
  the kind added, since the function's predicates must match them word for word.
  `card.dependency_added` and `_removed` notify no one: they are planning, not news.
- `list_notifications` and `notification-words.ts` learn `card.ready`.

## `src/db/board.ts`

One function per read and write, for the web and the MCP server alike:

- `listDependencies(db, ws)`: the workspace's rows of `card_dependency_state`.
- `addDependency(db, cardId, blockerId)`: an insert into `card_dependencies`; the guard stamps the
  rest.
- `removeDependency(db, cardId, blockerId)`: a delete by both ids, `NotFoundError` when no row.
- `listCards` loads `listDependencies` once and gives each `BoardCard` `blocked_by` and `blocks`
  (`{ id, title, open, archived }`); `readCard` gives its card the same, from one query on
  `card_id.eq.X,blocker_id.eq.X`. `searchCards` gets them through `listCards`.
- `REFUSED` gains `card_dependencies_not_self` ("a card can't wait on itself"),
  `card_dependencies_pkey` ("it already waits on that card"), and the two foreign keys ("both cards
  must be in the same workspace").
- **Filter:** `CardView` gains `waiting` (`?waiting=1`, "Waiting on others"), true for a card with an
  open `blocked_by`, in `filterCards`, `parseView` and `viewSearch`; MCP's filter input gains
  `waiting: true` through the same view.
- **Pure code:** `src/domain/dependencies.ts`: `openBlockers(card)`, `wouldLoop(links, card,
  blocker)` (the picker's check, the same walk as the guard's), `waitingWords(n)` ("Waiting on 2",
  "Waiting on 2 cards"). Tested in `tests/dependencies.test.ts`.

## MCP tools

| Tool | Grant | Input | Returns |
| --- | --- | --- | --- |
| `add_dependency` | read + manage_cards | `card`, `blocked_by` (each an id or a board link) | `{card: {id, title}, blocked_by: [...]}` |
| `remove_dependency` | read + manage_cards | `card`, `blocked_by` | `{card: {id, title}, blocked_by: [...]}` |
| `read_card` | read | | adds `blocked_by` and `blocks`, each `[{id, link, title, open, archived}]` |
| `list_cards`, `search_cards` | read | add `waiting: true` | each card adds `blocked_by` and `blocks`, each `[{id, title, open}]` |
| `next_card` | read + claim | | `skipped.waiting` counts the cards passed over for an open blocker |

- `add_dependency`'s description says the direction in words ("`card` waits on `blocked_by`"), that
  both cards share a workspace, that a loop is refused, and that `next_card` skips a card while any
  blocker is outside the done column.
- `next_card`'s skip counts are exclusive, each card in the first that applies: `blocked`,
  `claimed`, `waiting`, then `assigned_to_others` (or `unassigned`). `waiting` comes before the
  assignment counts, so `assigned_to_others` now leaves out cards that wait.
- `claim_card` claims a waiting card when asked, as it claims a blocked one: a claim is advisory and
  the caller chose that card. `next_card` is the one that respects readiness.
- Tool count: 30 after this batch (28 today).

## UI

Every control is a `src/components/ui/` part; nothing new is pulled from the registry.

### The tile

"Waiting on 2" with a small hourglass glyph after the claim mark, only while a link is open, and in
the tile's description ("Waiting on 2 cards"). `showsDetails` counts it. A tile with no open link
shows nothing, even when it has closed ones.

### The card sheet

A **Dependencies** section after Claim, with two lists under `h3` headings, "Blocked by" and
"Blocks", each followed by its count in brackets when not empty:

- each row: the other card's title as a link that opens it in the panel (its board link, a history
  entry), then its state in text ("Open", "Done" or "Archived" under Blocked by; "Waiting",
  "Archived" or nothing under Blocks), then a
  **Remove** button named "Remove Fix login from Blocked by";
- under each list, **Add blocker** (or **Add a card it blocks**), which opens the picker;
- a card with neither list shows only the two add buttons under the heading.

### The picker

A `Popover` anchored on the add button holding a `Command`: an input named by the picker's title,
with "Find a card" as its placeholder, then the workspace's live cards (the board's own data,
every column, filtered as the person types on title),
each option the title then its column. Left out: the card itself and cards already in that list.
Cards that would close a loop (`wouldLoop`) stay in the list, disabled, with "would loop" in their
text, so the person sees why they cannot pick them; the arrow keys skip them, so the input's
description counts them ("2 cards would close a loop, so they can't be picked"). The loop check
here sees only the board's live cards, so the server's guard has the last word. Choosing one adds
the link, and the picker closes once it is made; Escape closes it. A refusal from the server (a
loop through an archived card's link or one formed meanwhile, the cap) shows in the assertive live
region with its words, and the picker stays open with the search as typed.

### The filter

"Waiting on others" joins the Filter menu as a checkbox beside "Blocked", with a chip of the same
words; it round-trips in the URL as `?waiting=1`.

## Accessibility

- **Keyboard:** the add buttons, the picker (arrow keys, Enter, Escape, with `aria-activedescendant`
  kept by `command.tsx`'s existing fix), the links and the remove buttons; no drag.
- **Focus:** the popover's `initialFocus` is the input and its `finalFocus` the button that opened
  it. After a remove, focus goes to the next row's Remove, or the previous one, or the list's add
  button, or, on an archived card, which has none, the list's heading.
- **Announcements**, through the panel's polite live region, no toast: "Now blocked by Fix login.",
  "Fix login removed from Blocked by."; refusals through the assertive one.
- **Words, not colour:** the state is the word, the tile's marker is text with a glyph, the disabled
  options say "would loop".
- **Lists** are `ul` under their headings; each link and button names its card.
- **Target size:** Remove and the add buttons are at least 24 px (2.5.8).
- **375 px:** each row wraps, the state and Remove under the title; the picker is the popover's
  full-width form, as the label picker.
- **Contrast:** no new colour; the state words use the existing muted foreground, already measured.

## Export and deletion

- `export_my_data` adds `dependencies`, the links the person added. The activity rows they wrote
  are already exported; the dependency kinds name cards, not people, so none joins the "rows that
  name the person" set.
- Deleting an account: `created_by` goes null through its foreign key; the links stay, as a label
  the person made stays. `delete_my_account` is unchanged.
- Deleting a card removes its links, with a `card.dependency_removed` row (`reason: deleted`) on
  each surviving card and, where it was the last open blocker, `card.ready`.
- `docs/privacy.md` and the privacy notice list links (who linked which cards, through which tool,
  when) as workspace data, read by every member and granted client.

## Slices

Migration: `20261223140000_card_dependencies.sql`, run locally, then in production on the
dispatch's go, from a clean clone, before the deploy. Each slice: its tests, the README's tool list
where tools change, `docs/auth.md` for the grant line, `docs/privacy.md`, the decisions entry.

1. **The rules.** The migration: `cards`' unique key, `card_dependencies`, its policies, the guard,
   `card_dependency_state`, the log and ready triggers, `unlink_deleted_card`, `card_ready`'s body,
   `private.notifications` and its two indexes, `export_my_data`. `bun run db:types`, `board.ts`,
   `dependencies.ts`, the filter. Tests: `tests/integration/dependencies.test.ts`: grants (read
   only, `comment` refused, `manage_cards` allowed, web member allowed); self refused; another
   workspace refused with the same words as a missing card; archived refused; the cap; a loop of
   two and of three refused; **two concurrent adds forming a loop, in two connections, exactly one
   commits** (run 50 times); `next_card` skipping a waiting card, taking it once the blocker is
   done or archived, waiting again once the blocker is restored (the claim's own re-check of
   `card_ready`, in `next_card`'s `insert … select`, is not verified by a test of its own: no test
   can land a blocker's move between the two statements); the ready row for each reason, none for a closed link removed, none when another
   blocker is still open, none on a restore, **exactly one when two blockers close at once** (run 50
   times), none on an archived or done waiter, none when the done column changes; **no deadlock** when a blocker moves
   into Done while `move_card_between` moves a card out of Done into a waiter's column, nor in a
   fan-out (two blockers, two waiters, closing at once), each run 50 times; deleting a blocker (rows
   on the survivor, ready, nothing logged on the doomed card); an `explain analyze` of `next_card`
   on a seeded board;
   a workspace delete and an account delete logging nothing. `tests/integration/notifications.test.ts`:
   `card.ready` notifies assignee and creator, not the actor's own web move; the added and removed
   kinds notify no one. `tests/dependencies.test.ts`, `tests/card-filter.test.ts`.
2. **MCP.** The two tools, the fields on `read_card`, `list_cards`, `search_cards`, `waiting` in the
   filter input, `next_card`'s skip count and description. Tests: an MCP case in `mcp.test.ts`
   (add, read back both sides, remove, a loop refused in words, `comment`-only refused).
3. **The web.** The tile marker, the sheet's section and picker, the filter, `activity-words.ts`,
   `notification-words.ts`. Checked in the browser pane on `web` (5199) on a throwaway workspace
   removed afterwards: by keyboard only, light and dark, at 375 px.
4. **The plugin.** `pickup`: after reading a card, when `blocked_by` holds open links, say so first
   ("Waits on 2 open cards: Fix login, Write the docs") and ask
   before starting; when picking the next card, `next_card` already skips them. Version 0.2.0 to
   0.2.1. Checked with `claude plugin validate plugins/punaise --strict`.

**Built in order, shipped as one.** Slice 1 alone would make `next_card` skip cards for a reason no
surface shows, and the plugin's text needs slice 2's fields. So the migration runs in production
just before one deploy that carries slices 1 to 3, and the plugin's commit goes out in the same
push.

## Still open

Nothing.
