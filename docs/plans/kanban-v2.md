# Kanban v2: columns, card fields, labels, checklists, filters

The owner's rulings of 2026-12-23, turned into a build plan. Each slice below ships on its own:
one migration (or none), its domain code, its MCP tools, its UI, its tests, and its line in
`docs/decisions.md`. Committed migrations are never edited; every change is a new file.

## The rulings this plan carries out

1. Columns per workspace: create, rename, reorder (drag and keyboard) and delete. A column is
   deleted only when it is empty, for every caller. A workspace may mark one column as its done
   column; cards in it never show overdue.
2. Two management grants. `move` becomes `manage_cards` (cards: moving, archiving, title,
   description, fields, labels on a card, checklist items); `manage_board` is new (columns, the
   label palette, the done column). Grants already given keep working as card management and do
   not gain board management.
3. Card fields: blocked (with an optional reason), priority, labels, due date, assignee,
   checklist. The column is the status; there is no status field.
4. Filter and sort per board, in the URL. MCP `list_cards` and `search_cards` take the same
   filters.
5. Everything is reachable over MCP, under the right grant, stamped, with an activity row.

## Grants

| Action | Consent label | Covers |
| --- | --- | --- |
| `read` | Read | list, search and read cards, columns, labels, checklists, members |
| `create` | Create | pin a new card, with any of its fields set at creation (priority, due date, assignee, blocked, labels, checklist items) |
| `comment` | Comment | comments, handoffs, GitHub links (unchanged) |
| `manage_cards` | Manage cards | move, reorder and archive cards; edit a card's title, description and fields (blocked, priority, due, assignee); set a card's labels; add, edit, tick, reorder and remove checklist items |
| `manage_board` | Manage the board | create, rename, reorder and delete empty columns; mark the done column; create, rename, recolour and delete labels |

- **Fields at creation follow `create`, changes after creation follow `manage_cards`.** A client
  that may pin a card may pin it complete, the way the web's form would; changing anything on a
  card that exists is card management, title and description included. Every change is stamped
  and logged, so an agent's edit to the title reads as the agent's.
- **Board management is apart** because it changes what every card sits in: a client trusted to
  work cards is not thereby trusted to reshape the board. The consent page shows it unticked by
  default.
- **Restoring and deleting a card stay the web's own**, as today. A client archives under
  `manage_cards`.
- **The web session** stays limited only by membership: any member manages cards, columns,
  labels and the done column.

### The grants' data migration

`20261223005000_management_grants.sql`:

- `alter type public.grant_action rename value 'move' to 'manage_cards'`. An enum value is stored
  by its OID, so every `mcp_grants.actions` array reads `manage_cards` at once with no row
  rewritten, and access tokens carry no actions (grants are looked up per query), so tokens
  already issued keep working with no reissue. Policies hold the value as a parsed constant and
  follow the rename. Function bodies are text and do not: `private.renumber_column`, the only one
  that names `'move'`, is replaced in the same migration. `RENAME VALUE` runs inside the
  migration's transaction. No column default names the enum.
- `alter type public.grant_action add value 'manage_board'`. A value added in a transaction cannot
  be used in it, so nothing names `manage_board` until slice 2's migration. No existing grant gets
  it: a client asks for it at its next consent.
- The code names `move` in `consent.tsx` (the default set), `actions.ts`, `server/mcp.ts`
  (`archive_card`'s description), a `board.ts` comment and the tests (`mcp.test.ts`,
  `archive.test.ts`, `account.test.ts`, `oauth-fixture.ts`); all change.

The suite cannot hold a test of the rename itself, since `move` no longer exists when it runs.
`tests/integration/mcp.test.ts` asserts `enum_range(null::grant_action)` is `{read, create,
comment, manage_cards, manage_board}` and pins a `manage_cards` client's behaviour. The rename of
a live row is a one-off local probe, recorded in the decisions entry: a grant row inserted with
`move` before `supabase migration up` reads `manage_cards` after it.

Deploy order: the migration, then the deploy, back to back. In between, a consent page still
open on the old bundle sends `move` and is refused with an error; nothing else breaks (the old MCP
server never names the action).

## Schema

All in new migrations, one per slice (names below). Every new table has RLS on, `workspace_id`
stamped from its parent by trigger, `created_by` and `client_id`/`client_name` stamped from the
token, never from the body, and a log trigger.

Rules every new trigger follows:

- **A cascade logs nothing.** Deleting a workspace or an account cascades through columns,
  labels, card labels and checklist items. Each new log trigger returns early when its workspace
  is gone, as `log_card_deleted` does, and the column-delete guard lets a workspace's own cascade
  through. Otherwise `private.log` would insert a row naming a deleted workspace, and the foreign
  key would fail the whole delete.
- **Update guards pin identity.** `columns` and `labels` keep their `workspace_id`;
  `checklist_items` keep `card_id`, `workspace_id`, `created_by` (save the null an account
  deletion writes) and `created_at`; `card_labels` rows are never updated (no update policy).
- **Caps and the last column are counted under a lock.** The triggers that count (columns per
  workspace, the last column, labels per workspace) first lock the workspace row
  `for no key update`, so two concurrent writes cannot both pass the count; that lock does not
  conflict with the foreign keys' `key share`. Labels per card and items per card lock the card
  row the same way.

### Columns (`20261223010000_columns.sql`)

- `columns.position` becomes `double precision`, as cards are; `unique (workspace_id, position)`
  goes, `columns_position_bounded` keeps it finite. Existing 0 to 3 stay as they are.
- A guard trigger: a column keeps its workspace. Columns carry no author: the activity rows say
  who created, renamed, moved or deleted each one.
- Insert, update and delete policies: `private.can(workspace_id, 'manage_board')`.
- **The done column:** `columns.done boolean not null default false`, at most one per workspace
  (`columns_one_done`, a partial unique index on `workspace_id where done`).
  `public.set_done_column(ws, column)` clears the old one and marks the new one (or none, for
  null) in one statement order that never trips the index, under `manage_board`, and logs
  `column.done_set` or `column.done_cleared`. Deleting the done column leaves the workspace with
  none.
- `public.move_column_between(moved, left, right)`: the midpoint of the neighbours' positions, as
  `move_card_between`, with the same quiet renumber when no room is left
  (`private.renumber_columns`, security definer, refused to anyone without `manage_board`, locking the columns `for no key update`, writing no activity).
- `listColumns` orders by position, then id, now that ties are possible.
- A workspace holds at most 20 columns (a trigger counts).

### Deleting a column, and the archived cards in it

**The design: "empty" counts live cards only; archived cards lose their column and are restored
to one the person picks.**

- `cards.column_id` becomes nullable, with
  `cards_column_or_archived check (column_id is not null or archived_at is not null)`: only an
  archived card can be without a column.
- The foreign key stays `no action`. A `before delete` trigger on `columns` does the work, unless
  the workspace itself is being deleted (then it returns at once and the cascade runs as today):
  1. locks the workspace row `for no key update`;
  2. refuses when a live card is in the column ("a column with cards on it can't be deleted:
     move, archive or delete them first") and when it is the workspace's last column (open
     the owner's ruling);
  3. sets the transaction-local flag `punaise.deleting_column` to the column's id, nulls the
     column of its archived cards, writes `column.deleted` with their count, and clears the flag.
- **Only the delete can write the null.** The card guard allows `column_id` to become null only
  while `punaise.deleting_column` names `old.column_id`, the pattern `punaise.renumbering` already
  uses; no API caller can set it (PostgREST runs no `SET`). Without the flag, a `manage_cards` client
  could PATCH `column_id = null` on any archived card and the check would let it. The guard
  compares with `is distinct from` instead of `<>`, and the log trigger writes no `card.moved` for
  the flagged null (the column's own row says it). The null still bumps the card's `updated_at`.
- **Races are closed by construction:** the delete's row lock waits for a move in flight (which
  holds `key share` on the column), and a move or restore that commits first leaves a live card
  that the trigger's count then sees. A move that starts after the delete waits on the lock and
  then fails on the foreign key, said in words (`REFUSED` gains `cards_column_id_fkey`: "that
  column no longer exists"). The trigger only counts cards and never locks them, so it cannot
  reverse `move_card_between`'s lock order (cards, then column) into a deadlock.
- **Restoring** a card with no column needs a column: `restore_card(card, column)` (web only, as
  restoring is today) sets both in one update; the guard refuses a restore that would leave a live
  card without a column ("choose a column to restore this card to"). A card that still has its
  column restores to it as before.
- **Why this one:** MCP clients may archive but never delete or restore, so if archived cards
  blocked a delete, a client could empty a column of live cards and still never delete it, and
  nor could a person without first restoring cards they meant to keep archived. With this design
  the rule "only an empty column can be deleted" holds for everyone, nothing is lost, and the only
  new step is picking a column at restore time, which the Archived sheet already shows.
- Rejected: archived cards keep their column and block (a client can never finish the job);
  archived cards move to a "holding" column (a column nobody asked for, which the board would
  have to hide).

### Card fields (`20261223020000_card_fields.sql`)

| Column | Type | Rules |
| --- | --- | --- |
| `blocked_at` | `timestamptz` null | set from the clock when blocked, kept while blocked, null when not; the flag is `blocked_at is not null` |
| `blocked_reason` | `text` null | at most 500 characters, not blank; the guard clears it when the card is unblocked; a reason on a card that stays unblocked is refused |
| `priority` | `card_priority` not null default `'none'` | enum `none, low, medium, high, urgent`, in that order so `order by priority desc` sorts urgent first |
| `due_on` | `date` null | a calendar date, no time; a card in the done column is never overdue |
| `assignee_id` | `uuid` null, `references profiles on delete set null` | the guards require a member of the card's workspace |

- The update guard stops refusing a client's title and description edit: the update policy's
  `manage_cards` covers the whole card. It still pins workspace, author and creation time, and
  restoring stays the web's own. An insert with them set is under `create` (the
  insert policy), and the insert guard holds the same rules: the assignee is a member,
  `blocked_at` comes from the clock whatever the body says, `archived_at` stays null, and a
  `blocked_reason` without a block is refused.
- No path removes a membership except the workspace's and the account's cascades, so no trigger
  watches `memberships`. A deleted account's assignments go through the foreign key's null, which
  the guard treats as it treats a deleted author: no activity row and `updated_at` unchanged.
- `cards (workspace_id, assignee_id)` and `cards (workspace_id, due_on)` indexes.

### Labels (`20261223030000_labels.sql`)

- `label_color` enum: `gray, red, orange, yellow, green, blue, purple, pink`. No teal (the
  `--agent` colour) and no clay (Claude's).
- `labels (id, workspace_id, name, color, created_by, client_id, client_name, created_at)`:
  name 1 to 30 characters, not blank, unique per workspace case ignored
  (`labels_name_unique` on `(workspace_id, lower(name))`); at most 50 per workspace.
- `card_labels (card_id, label_id, workspace_id, created_by, client_id, client_name, created_at)`,
  primary key `(card_id, label_id)`, both foreign keys cascade; a trigger requires the label and
  the card to share a workspace; at most 10 labels per card.
- Policies: `labels` read under `read`, insert, update and delete under `manage_board`. `card_labels`
  read under `read`, delete under `manage_cards`, insert under `manage_cards` or under `create` for a card
  created in the same transaction (`private.created_here(card)`, security definer: the card's
  stamped `created_at` equals `now()`, the transaction's start, and its author is the caller.
  Neither can be forged, since the insert trigger stamps both and the update guard pins
  `created_at`, and PostgREST runs each request in its own transaction. The one collision, two
  transactions by the same user starting in the same microsecond, gains that user nothing.)
- Index `card_labels (label_id)`, for the label filter and the delete's count.
- `created_here` is born in this migration (slice 3's `create_card` RPC gains its labels here) and
  slice 5 reuses it.

### Checklists (`20261223040000_checklists.sql`)

- `checklist_items (id, card_id, workspace_id, body, done_at, position, created_by, client_id,
  client_name, created_at, updated_at)`: body 1 to 500 characters, not blank; `done_at` stamped
  from the clock when ticked, null when not (the "done" flag); `position` fractional as cards'; at
  most 100 per card.
- Policies as `card_labels`: read under `read`, update and delete under `manage_cards`, insert under
  `manage_cards` or `create` with `private.created_here(card)`.
- `public.move_checklist_item_between(item, above, below)`, the same midpoint rule, renumbered
  quietly within the card.
- Index `checklist_items (card_id, position)`.
- `public.checklist_progress`, a view (`security_invoker`, so RLS applies) giving `done` and
  `total` per card: the board reads one row per card instead of embedding every item on each
  reload.

### Account data

- `export_my_data` adds the labels and checklist items the person created and the cards assigned
  to them (id, title, workspace). `docs/privacy.md` and the privacy notice list them. Slices 3, 4
  and 5 each replace it, each copying the latest body.
- Deleting an account: `assignee_id` and every new `created_by` are set null by their foreign keys,
  as cards' authors are. `card.assigned` rows hold user ids in `from` and `to`, so
  `delete_my_account` (replaced in slice 3) nulls the person's id there too; activity's `actor_id`
  already goes null.

## Activity kinds

Every write leaves one row per change; an update that changes several fields writes one row each,
as archiving already does. Rows about a column or a label have `card_id` null; the board reloads on
any activity row of its workspace, so those reach every open board too.

| Kind | Data |
| --- | --- |
| `column.created` | `column_id`, `name` |
| `column.renamed` | `column_id`, `from`, `to` |
| `column.moved` | `column_id` (not the quiet renumber) |
| `column.done_set`, `column.done_cleared` | `column_id`, `name` |
| `column.deleted` | `column_id`, `name`, `archived_cards` (how many lost their column) |
| `card.restored` | gains `column_id` when restored to a chosen column |
| `card.blocked` | `reason` |
| `card.unblocked` | |
| `card.block_reason_changed` | `reason` |
| `card.priority_changed` | `from`, `to` |
| `card.due_changed` | `from`, `to` |
| `card.assigned` | `from`, `to` (user ids, null for nobody) |
| `card.label_added`, `card.label_removed` | `label_id`, `name` (not logged when the label or card is deleted with it) |
| `label.created` | `label_id`, `name`, `color` |
| `label.changed` | `label_id`, `from`, `to` (name and colour) |
| `label.deleted` | `label_id`, `name`, `cards` (how many carried it) |
| `checklist.item_added` | `item_id`, `body` |
| `checklist.item_checked`, `checklist.item_unchecked` | `item_id`, `body` |
| `checklist.item_edited` | `item_id`, `from`, `to` |
| `checklist.item_moved` | `item_id` (not the quiet renumber) |
| `checklist.item_removed` | `item_id`, `body` (not logged when the card goes) |

A card's sheet shows every `card.*` and `checklist.*` row in its Activity list, in words, with
the "via" client badge as now. Column and label rows have no screen yet; they are in the log,
read by `read_card` callers only through cards, and exported.

**Reloads stay calm.** One `create_card` with 10 labels and 100 checklist items writes about 111
rows, and today each row starts a full board fetch (`use-board.ts`). The board's Realtime handler
keeps at most one fetch in flight and one queued, so a burst costs two fetches, and a response
that arrives after a newer one is dropped.

## Domain code (`src/db/board.ts`)

One function per write and one per read, used by the web and the MCP server alike; no query lives
anywhere else. New and changed:

- Columns: `createColumn(db, ws, name, after?)`, `renameColumn(db, columnId, name)`,
  `moveColumnBetween(db, columnId, slot)`, `deleteColumn(db, columnId)`; `listColumns` unchanged.
- Cards: `listCards(db, ws)` and `readCard` select the new fields, labels and checklist progress
  (from `checklist_progress`); `createCard` takes the fields, labels and
  checklist items and writes them through one RPC, `public.create_card`, so a card is pinned with
  its fields in one transaction (and `private.created_here` holds); `updateCard(db, cardId, patch)`
  for blocked, priority, due and assignee; `restoreCard(db, cardId, columnId?)`;
  `setCardLabels(db, cardId, { add, remove })`.
- Labels: `listLabels`, `createLabel`, `updateLabel`, `deleteLabel`.
- Checklist: `addChecklistItem(db, cardId, body, after?)`, `updateChecklistItem(db, itemId, { body?,
  done? })`, `moveChecklistItemBetween`, `removeChecklistItem`.
- Members: `listMembers(db, ws)` (id, display name, avatar), for the assignee field and filter.
- `REFUSED` gains a sentence for every new constraint and trigger refusal.
- Pure code goes to `src/domain/`: `card-filter.ts` (the filter and sort, below), `due.ts`
  (overdue and "this week" from a given today), `label-palette.ts` (the colour names and their
  tokens). `positionBetween` and `dropSlot` serve columns and checklist items as they serve cards.

### Filter and sort, one copy

`src/domain/card-filter.ts` holds `type CardView = { q, labels, assignee, priorities, blocked,
due, sort }`, `filterCards(cards, view, { me, today })` and `sortCards(cards, sort)`, plus
`parseView(search)` and `viewSearch(view)` for the URL. `board.ts`'s `listCards(db, ws, view?)`
applies them after its one fetch. The web fetches unfiltered (it needs the totals for "5 of 12")
and applies the same two functions to what it holds, so typing filters at once with no request;
the MCP server passes the view to `listCards`. `searchCards(db, query, view, ws?)` becomes
`listCards` with `q` set, over the one workspace or each workspace the caller can read, merged,
latest change first, then cut to 50. So text matching has one copy (the JavaScript one, no more
`ilike`), and the cap comes after every filter, never before. Boards are small (hundreds of
cards), so filtering after the fetch costs nothing and keeps one implementation.

- Text: title and description contain the text, case ignored.
- Labels: carries any of the chosen labels.
- Assignee: `me`, `none` (unassigned) or a member id.
- Priority: any of the chosen priorities.
- Blocked: blocked only.
- Due: `overdue` (before today, outside the done column), `week` (today to the coming Sunday, weeks starting Monday),
  `none` (no due date).
- Sort, within each column: `manual` (position, the default), `priority` (urgent first, then
  manual), `due` (soonest first, none last, then manual), `updated` (latest first, by the card's
  `updated_at`: its own fields, column and archive state; label and checklist changes do not
  count, since they are rows of their own, and the sort's name in the UI is "Last edited").

Today is the viewer's local date on the web; an MCP call takes `today` (`YYYY-MM-DD`) and
defaults to the UTC date, said in the tool's description.

## MCP tools

Every tool resolves a column or label by id or by name (case ignored), as `create_card` resolves
columns today, and returns the object it changed. Errors stay the database's words.

| Tool | Grant | Input | Notes |
| --- | --- | --- | --- |
| `list_workspaces` | read | | adds `columns` as `{id, name, done}`, `labels` as `{id, name, color}`, `members` as `{id, name}` |
| `list_cards` | read | `workspace_id`, optional `q`, `labels[]`, `assignee` (`me`, `none`, member id), `priority[]`, `blocked`, `due` (`overdue`, `week`, `none`), `sort`, `today` | grouped by column as now; each card adds its fields, labels and checklist `done/total` |
| `search_cards` | read | `query`, optional `workspace_id` and the same filters | |
| `read_card` | read | `card` | adds the fields, labels, checklist items `{id, text, done}`, assignee `{id, name}`; `column` null when archived from a deleted column |
| `create_card` | create | adds optional `priority`, `due` (date), `assignee` (`me`, or a member by id or name), `blocked`, `blocked_reason` (blocks the card), `labels[]` (existing names or ids), `checklist[]` (texts) | a label that does not exist is refused, not created |
| `update_card` | manage_cards | `card`, any of `title`, `description`, `priority`, `due` (date or null), `assignee` (`me`, a member by id or name, or null), `blocked` (bool), `blocked_reason` (string or null; given alone, it blocks the card), `add_labels[]`, `remove_labels[]` | |
| `move_card` | manage_cards | unchanged | |
| `archive_card` | manage_cards | unchanged | |
| `create_column` | manage_board | `workspace_id`, `name`, optional `after` (a column) | last unless `after` is given |
| `update_column` | manage_board | `workspace_id`, `column`, optional `name`, `done` (true marks it the done column, false clears it) | |
| `move_column` | manage_board | `workspace_id`, `column`, `after` (a column, or null for first) | |
| `delete_column` | manage_board | `workspace_id`, `column` | `destructiveHint`; refused while live cards remain, with their count |
| `create_label` | manage_board | `workspace_id`, `name`, `color` | |
| `update_label` | manage_board | `workspace_id`, `label`, optional `name`, `color` | |
| `delete_label` | manage_board | `workspace_id`, `label` | `destructiveHint`; takes it off every card |
| `add_checklist_item` | manage_cards | `card`, `text`, optional `after` (an item id) | |
| `update_checklist_item` | manage_cards | `card`, `item`, optional `text`, `done`, `after` (an item id, or null for first) | |
| `remove_checklist_item` | manage_cards | `card`, `item` | `destructiveHint` |

Input bounds sit at or under the database's checks, as today. Seventeen tools in all (ten today).
Checklist edits are tools of their own rather than `update_card` inputs: an item has an id and its
own activity.

## UI

Every control is a `src/components/ui/` part: the menus use `DropdownMenu`'s existing checkbox
and radio items. One part is pulled from the registry, `popover` (the label picker's "Create
label" form), with the local adaptations the decisions file lists (full-colour focus ring,
Punaise's `cn`). Dates use the native date input through `Input type="date"`: keyboard and
screen-reader support come from the browser, with no calendar dependency.

### Board header

- One row under the workspace name: a search field (`Input type="search"`, label "Filter cards"),
  a **Filter** menu button (`DropdownMenu`) with checkbox groups for Labels, Priority and Blocked
  and radio groups for Assignee and Due, a **Sort** select (`Select`: Manual, Priority, Due date,
  Last updated), then Archived and Settings as now.
- Under it, when any filter is on, a row of chips naming each one ("Label: bug", "Due: overdue"),
  each a button named "Remove filter Label: bug", and **Clear filters**. Removing a chip moves
  focus to the next chip, or the search field when none is left.
- Column headings count "5 of 12" when filtered (with "cards shown" for screen readers).
- At 375 px the row wraps: search on its own line, Filter and Sort beside each other.
- **The URL:** `/w/<id>?q=…&label=<id>,<id>&assignee=me&priority=high,urgent&blocked=1&due=overdue&sort=priority`.
  Label ids, not names, so a rename keeps links working. A menu or select change pushes a history
  entry, so Back undoes it; typing in the search field pushes on the first keystroke and replaces
  after it, so Back clears the search in one step. Opening and closing a card keep the query
  string, so a card opened from a filtered board closes back to it.

### Manual sort only for reordering

In any sort but Manual, tiles are not draggable and Alt+Up and Alt+Down announce "Reordering
needs Manual sort." A line under the header says it ("Sorted by priority. Choose Manual to
reorder."). Moving a card to another column still works by Alt+Left and Alt+Right, the sheet's
Column field and MCP, landing last in manual order, since that is not a reorder. Filters do not block reordering: a card dropped between two visible cards lands between them.

### Tile badges

The tile's button holds the title alone, stretched over the tile, and is described by its badges in
words (`aria-describedby`), so a screen reader hears the title first and the details after a pause.
Below the title, in this order, each a lucide glyph and visible text, hidden from screen readers:

- **Blocked**: "Blocked", destructive text on its tint.
- **Priority**: "Urgent", "High", "Medium", "Low"; nothing for none. Text, not colour alone.
- **Due**: "Due 3 Jan", or "Overdue · 2 Jan" in destructive text, except in the done column; the word carries it, not the
  colour.
- **Checklist**: "3/5" with a check-square glyph, read as "3 of 5 checklist items done".
- **Labels**: chips, the name on its tint with a dot in the strong shade.
- **Assignee**: the avatar, read as "Assigned to <name>".
- **Links**: the pull request badge, as now.

### The card sheet

Sections, top to bottom: title, Column with Move up and Move down, and description (as now);
**Details**, a two-column grid of labelled fields: Priority (`Select`), Assignee (`Select`:
Nobody, then members), Due date (`Input type="date"` with a Clear button), Blocked (`Checkbox`, then a reason `Textarea`
shown while blocked, saved on blur as the description is), Labels (the multi-select of
`src/components/multi-select.tsx`, with "New label" beside it opening a small form in a `Popover`); **Checklist**
(heading with "3 of 5 done", a list of `Checkbox` items each with its text, an edit on click or
Enter, Move up and Move down buttons and a Remove button, then an "Add an item" field); Links,
Comments and Activity as now. Each field saves on change and says so through the polite live
region ("Priority set to High."), with no toast, as reorders do.

### Columns

- Each column heading gets a **column menu** button ("Column actions, Backlog"): Rename, Mark as done column (or Unmark), Move
  left, Move right, Delete column.
- **Rename** turns the heading into a field (Enter saves, Escape cancels, focus returns to the
  menu button).
- **Reorder:** Alt+Left and Alt+Right on the menu button, the menu's Move items, or dragging the
  heading, with the same overlay and slot the cards use (`use-card-drag.ts` grows a kind,
  card or column, rather than a second copy). Announced "Backlog moved to 2 of 4."
- **Delete column…** always opens an `AlertDialog`. With live cards it says "Backlog still holds 3
  cards. Move, archive or delete them first." with only Close; empty, it names the column, says how
  many archived cards will need a column if restored, and offers Cancel first, then Delete. Focus
  returns to the column beside, or to "Add a column".
- **Add a column** at the end of the board, a ghost button that opens an inline field like "Add a
  card"; the new column's menu button takes focus.

### Archived sheet

A card whose column is gone reads "Column deleted"; its Restore opens a `Select` of the board's
columns and restores into the one chosen.

### Workspace settings

A **Labels** section under the repository: the list (chip, Rename, Colour, Delete), and New label
(name and a colour radio group, each colour named in words with its swatch). Deleting a label asks
in an `AlertDialog` that names how many cards carry it.

## Accessibility

- **Keyboard paths:** every drag has a key path (cards as now, columns by Alt+Left and Alt+Right
  and the column menu, checklist items by Alt+Up and Alt+Down and the Move buttons). Every menu
  and select is Base UI's, already checked by keyboard in the decisions file.
- **Announcements** through the existing polite region: field changes, column moves, checklist
  ticks ("Write tests checked, 3 of 5 done."), the filter result ("Showing 5 of 23 cards.", after
  typing pauses for 500 ms), and the sort change. Failures through the assertive region, or
  inline next to the field.
- **The label palette**, light text-on-tint is the 800 shade on the 100 tint, dark is the 200
  shade on the 950 tint (Tailwind's hex values, measured with WCAG's formula):

  | Colour | Light | Dark |
  | --- | --- | --- |
  | gray | 13.88:1 | 15.72:1 |
  | red | 6.80:1 | 11.16:1 |
  | orange | 6.38:1 | 11.56:1 |
  | yellow | 6.38:1 | 12.52:1 |
  | green | 6.49:1 | 12.30:1 |
  | blue | 7.15:1 | 10.34:1 |
  | purple | 7.39:1 | 11.02:1 |
  | pink | 6.71:1 | 10.88:1 |

  The tint itself is barely apart from the card (1.07 to 1.23:1), which is fine because a label
  always shows its name; the dot in the strong shade gives each chip a 3:1 mark. Every pair goes
  into `tests/contrast.test.ts`, and the tile's priority and due text pairs too.
- **Target size:** the chip remove buttons, checklist buttons and column menu button are at least
  24 px (2.5.8).
- **375 px:** the header wraps, the sheet's Details grid becomes one column, every dialog fits.

## Slices

Each slice: a migration (run locally, then in production on the dispatch's go before its deploy),
`bun run db:types`, the domain code, tools, UI, tests, the README's tool list, `docs/auth.md` where
grants change, the decisions entry, and the CHANGELOG's Unreleased section. Checked in the browser
pane on `web` (5199), by keyboard, light and dark, at 375 px, with throwaway workspaces removed
afterwards.

1. **The management grants.** `20261223005000_management_grants.sql` (the rename to
   `manage_cards`, `manage_board` added, `private.renumber_column` replaced). The consent page
   shows "Manage cards" ("move, archive and edit cards") ticked by default; "Manage the board"
   joins it in slice 2, unticked, once it covers something. Also `ACTIONS`, the server's tool
   descriptions, README, `docs/auth.md`, and every `'move'` in `tests/`. Tests: the existing
   suite under the new name, and the enum's values (`tests/integration/mcp.test.ts`).
2. **Columns.** `20261223010000_columns.sql`. Column CRUD, reorder and delete in `board.ts`, the
   four column tools, `restore_card` with a column, the column menu, add column, column drag and
   keys, the Archived sheet's restore picker, the board's coalesced reload. The done column (flag, `set_done_column`, the column menu item, `done` in `list_workspaces`), and
   "Manage the board" on the consent page. Tests: `tests/integration/columns.test.ts` (create,
   rename, reorder, renumber, delete refused with live cards, delete with archived cards setting
   null, a client's own PATCH of `column_id = null` refused, restore needing a column, a move
   racing the delete, the last column kept under two concurrent deletes, a workspace delete and
   an account delete with live and archived cards, grants:
   the done column unique and moved in one call, read-only and `manage_cards` refused board
   writes, `manage_board` allowed, web any member), MCP flow in `mcp.test.ts`.
3. **Card fields.** `20261223020000_card_fields.sql`. Blocked, priority, due, assignee in schema,
   `create_card` RPC, `updateCard`, `listMembers`, `update_card` tool and `create_card` inputs,
   sheet Details, tile badges, `due.ts`. Tests: `tests/integration/card-fields.test.ts` (stamps,
   activity rows per field, assignee must be a member and is cleared on leaving, client update under
   `manage_cards` (title and description included), creation fields under `create`, no overdue
   in the done column), `tests/due.test.ts`.
4. **Labels.** `20261223030000_labels.sql`. Tables, policies, `created_here`, settings section,
   sheet picker, tile chips, palette tokens and contrast pins, the three label tools and
   `update_card`'s labels. Tests: `tests/integration/labels.test.ts`, `tests/contrast.test.ts`.
5. **Checklists.** `20261223040000_checklists.sql`. Table, policies, reorder, sheet section, tile
   progress, three tools. Tests: `tests/integration/checklists.test.ts`.
6. **Filter and sort.** No migration. `card-filter.ts`, the route's query string, the header row
   and chips, manual-sort gating, `list_cards` and `search_cards` filters. Tests:
   `tests/card-filter.test.ts` (each filter, each sort, URL round trip, unknown values dropped),
   `tests/routes.test.ts` (the query string kept across a card), an MCP filter case in
   `mcp.test.ts`.

**The slices ship strictly in order, 1 to 6.** They are not independent: slices 2 and 3 each
replace `guard_card_update` and `log_card`; slices 3, 4 and 5 replace `export_my_data`; slices 4
and 5 extend slice 3's `create_card` RPC (new parameters mean a drop and a create); slice 5 reuses
slice 4's `created_here`; slice 6 filters on the fields 3 to 5 add. Each migration copies the latest
body of every function it replaces. Each slice still ships alone: its migration runs in
production, on the dispatch's go, just before its own deploy, in this order. Every slice that adds
a trigger passes `tests/integration/workspaces.test.ts` and the account tests with live and
archived cards, labels, checklist items and assigned cards in the deleted workspace.

## Still open

Nothing.
