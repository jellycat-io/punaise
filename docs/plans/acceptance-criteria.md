# Acceptance criteria

The owner's brief of 2026-12-23, turned into a build plan; the rulings are in `docs/decisions.md`. A card can carry acceptance criteria:
the brief's "done means" list. The session that picks the card up works against it, and a handoff
ticks each criterion it meets with evidence, so a fresh session knows exactly when the card is
done. Four slices, built and committed apart, shipped together (below). Committed migrations are
never edited; the migration copies the latest body of every function it replaces.

## What the batch does

1. **Criteria are checklist items of their own kind.** `checklist_items` gains `kind` (`task` or
   `criterion`). A card's criteria are its items of kind `criterion`, so a card has at most one
   list of them by construction. They reuse the table, its guard, its order, its log, its
   completion notice and the sheet's checklist part.
2. **Evidence on the item.** Ticking a criterion can carry a short note, a link, or both, stored on
   the item and cleared when it is unticked.
3. **The done column.** Moving a card into the done column while a criterion is unmet warns on the
   web, and over MCP is refused unless the call says `force: true`. Either way, the card's
   `card.moved` row records how many criteria were unmet.
4. **The board.** The sheet shows Acceptance criteria first, after the description. The tile shows
   "2/5" with its own glyph beside the checklist count.
5. **MCP.** `read_card` returns `criteria` with their state and evidence; `create_card` and
   `update_card` take `criteria`; the existing checklist tools tick, edit, move and remove a
   criterion by its id, with `evidence` on `update_checklist_item`; `move_card` gains `force`.
6. **The plugin.** `pickup` leads with the criteria as the definition of done; `handoff` ticks the
   met ones with evidence and names the unmet ones as the next step. Version 0.2.1 to 0.2.2.

## The shape, compared

| | (a) a checklist kind | (b) its own table | (c) a section of the description |
| --- | --- | --- | --- |
| State per criterion | yes | yes | none: Markdown checkboxes, parsed |
| Evidence | two columns on the item | two columns | free text, unparsed |
| Order, drag, menu, Alt+arrows | reused | a second copy | none |
| Guard, log, completion notice | reused, with `kind` | a second copy | none |
| Tile count, done check | from the progress view | a second view | parsing the description in SQL |
| MCP | the checklist tools, by id | new tools | `update_card`'s description |

(a) is the one part per job; (b) copies the checklist's guard, slot, log and UI for no gain; (c)
has no state the database can count, so neither the tile nor the done check could trust it.
**The plan builds (a).**

What (a) changes inside the checklist: every rule that reads "the card's items" reads "the card's
items of this kind": the order, the cap, the completion count, the progress view.

## Grants

The checklist rules in force, unchanged:

| Action | Covers, new in this batch |
| --- | --- |
| `read` | criteria, their state and evidence, on the board and through `read_card`, `list_cards`, `search_cards` |
| `create` | the criteria `create_card` writes on the card it pins (`private.created_here`), as its checklist |
| `manage_cards` | adding, editing, ticking with evidence, moving and removing a criterion; `update_card`'s `criteria`; `move_card`'s `force` |

- **`force` needs nothing more than `move_card` does.** Moving a card is `manage_cards`'s; the
  refusal is a guard against an agent finishing early, not an access rule, and the override is on
  the record.
- On the web every member does all of it, as every member edits a checklist.

## Schema

Migration `20261223150000_acceptance_criteria.sql`.

### `checklist_items`, new columns

| Column | Type | Rules |
| --- | --- | --- |
| `kind` | `public.checklist_kind` not null default `'task'` | enum `('task', 'criterion')`; set at insert, never changed |
| `evidence_note` | `text` null | 1 to 500 characters, not blank (`checklist_items_evidence_note_length`, `_not_blank`) |
| `evidence_url` | `text` null | `^https://\S+$`, at most 2,048 characters (`checklist_items_evidence_url`) |

- `check (kind = 'criterion' or (evidence_note is null and evidence_url is null))`
  (`checklist_items_evidence_on_criteria`): a task item holds no evidence.
- `check (done_at is not null or (evidence_note is null and evidence_url is null))`
  (`checklist_items_evidence_when_met`): evidence belongs to a met criterion.
- The index `checklist_items_card (card_id, position)` becomes `(card_id, kind, position)`.
- Existing rows take `task`: every checklist in production stays what it is.

### The insert guard

`private.guard_checklist_insert`, from its latest body (`20261223040000_checklists.sql`), with:

- **The cap per kind:** at most 100 tasks and 20 criteria per card, counted under the card's row
  lock as today: "a card holds at most 20 acceptance criteria". Twenty bounds the tile, the sheet
  and the done check; a brief with more is a card to split.
- **Evidence at insert** only on an item born ticked (`create_card` never does so; a direct insert
  could). The checks above hold it.
- A new item with no position goes last among its kind.

### The update guard

`private.guard_checklist_update`, with:

- `kind` joins the columns that never change ("a checklist item changes its text, done mark,
  evidence and place only"). Turning a task into a criterion is removing one and adding the other.
- **Unticking clears the evidence**, on the transition only (`old.done_at is not null and
  new.done_at is null`): both evidence columns go null. Evidence of a met criterion no longer holds
  once it is unmet; the trace keeps what it said. The guard runs before the checks, so the clear
  lands first.
- **Evidence on an unmet criterion is refused** by `checklist_items_evidence_when_met`, with the
  words "tick the criterion to give its evidence": the guard clears nothing on an item that was
  already unmet, so the check sees the evidence and fires.
- An evidence change alone is not quiet: it moves `updated_at`, as a text edit does. The evidence
  columns join the guard's comparison for the quiet null an account deletion writes.

### Order per kind

`private.checklist_slot(target, moving, above, below)` and `private.renumber_checklist(target)` take
a `kind` and read only that kind's items: the neighbour lookups, the "next to each other" test and
the renumber. A neighbour of the other kind reads as "that checklist item is not in this list".
Both are dropped and created again with the new signature (private, called only by the functions
below), and their grants issued again (revoked from `public, anon`, granted to `authenticated`:
`checklist_slot` runs as the caller, and calls `renumber_checklist`).
`add_checklist_item(card, body, after, kind default 'task')` is dropped and created again too, since
a second signature beside the old one makes PostgREST's call ambiguous (PGRST203).
`move_checklist_item_between` reads the moved item's kind, and its own "move first" lookup (the
first item, read under the card's lock) reads only that kind, or a move to first would be refused
on any card that also has tasks. The card's row lock and the per-card item
locks stay as they are: one lock covers both kinds.

### `checklist_progress`

The view stays one row per card, restated `with (security_invoker = true)`: `create or replace
view` replaces the view's options wholesale, so leaving the clause out would run it as its owner and
show every workspace's counts to any caller. It counts tasks only in `done` and `total`, so every reader of it
keeps its meaning; it gains, at the end, `criteria_met` and `criteria_total`. A card with criteria
and no task has a row with `total = 0`, which the tile and `list_cards` already read as "no
checklist".

### `update_card` and `create_card`

- `public.create_card` gains `criteria text[] default '{}'`, written after the checklist as items of
  kind `criterion`, under the same `create` policy. The old signature is dropped, as each batch that
  added a parameter did.
- `public.update_card` gains `criteria text[] default null`, dropped and created again (the old
  four-argument signature would stay beside it otherwise), its grants issued again. Null leaves the
  criteria alone; a list makes them that list, in that order, in the update's transaction:
  - when `criteria` is given, `private.can(ws, 'manage_cards')` is checked first and refused in
    words: under RLS a refused delete removes nothing silently while an insert raises, so without
    the check a lesser grant could half-apply the list;
  - the card's row is locked `for no key update` before any item write, the order every checklist
    insert and the done check take (card row, then `punaise.checklist:`); deleting first and then
    inserting would otherwise take the checklist lock before the card row;
  - an existing criterion whose text matches one in the list (trimmed, exact) keeps its id, tick
    and evidence; of existing duplicates (possible through `add_checklist_item`) the first by
    position is kept;
  - existing criteria not in the list are removed, before any insert, so replacing 20 with 20 never
    meets the cap;
  - texts not yet there are added, trimmed;
  - positions are written last, quietly (`punaise.renumbering`), and only when the order changes;
    `item_moved` is logged once for each kept criterion whose order relative to the other kept
    ones changed;
  - a list with the same text twice is refused ("each acceptance criterion appears once").
  This makes the call idempotent: an agent restating the list changes nothing and logs nothing.
  Rewording one criterion while keeping its tick is `update_checklist_item`'s.

### The done check

In `private.guard_card_update` (latest body, `20261225000000_unmet_criterion_singular.sql`), when `column_id`
changes into the workspace's current done column:

1. take the card's checklist lock, `pg_advisory_xact_lock(hashtextextended('punaise.checklist:' ||
   card, 0))`, so the count sees every committed tick and none is half-done;
2. count the card's unmet criteria;
3. if any is unmet, the caller is an MCP client (`private.request_client()` is not null), and the
   transaction's `punaise.force_done` is not this card's id, refuse: "2 of 5 acceptance criteria
   are unmet; tick them with evidence, or move the card with force to override", or with one
   unmet, "1 of 5 acceptance criteria is unmet; tick it with evidence, …". The tool adds the
   unmet texts.
4. otherwise let it through. `private.log_card` adds `criteria_unmet` and `criteria_total` to that
   `card.moved` row whenever any criterion was unmet, from the web or a forced MCP move: that is
   the record of the override, stamped with the actor and the client as every row is.

`punaise.force_done` is set only by `public.move_card_between(moved, target, above, below, force
boolean default false)`, transaction-local and reset after the update, as `punaise.deleting_column`
is. PostgREST lets a client set only `request.*` settings, and `set_config` is in no exposed
schema, so nothing else sets it. The function is dropped and created again from its latest body
(`20261223140000_card_dependencies.sql`) with the new parameter, and its grants issued again.

- **The boundary is the database, not the MCP server.** An MCP token can call PostgREST directly; a
  refusal only in the server would let a direct update skip it. Refusing on
  `private.request_client() is not null` catches both.
- **MCP's `move_card` goes through `move_card_between`** with no neighbours and its `force`, which
  puts the card last as the direct update did. It therefore locks the target column's live cards,
  as every web drag does.

- **The web is never refused** by the database: its warning is in the UI (below). A direct
  PostgREST call from the web session behaves like the web.
- **Lock order.** The rule, written in the guard's comment: code holding `punaise.checklist:<card>`
  takes nothing stronger than `key share` on that card. `move_card_between` and a direct update
  hold the card row before the guard takes the checklist lock. A checklist insert takes the card
  row (`for no key update`) in its guard, then the lock in its log trigger; an update or a delete
  takes the lock, then only `key share` on the card for its activity row, which `for no key update`
  does not block; `update_card`'s reconciliation takes the card row first (above). None of
  `renumber_column`, `dependents_ready`, `check_ready`, `release_finished_claim` or
  `unlink_deleted_card` takes the checklist lock, and a cascade from a card's deletion returns
  before it. So no cycle.
- **Why the lock, when a race would be allowed anyway.** A tick racing a move ends as an untick
  after the move would, which is allowed. The lock keeps the trace in an honest order: no
  "unmet Tests pass" row committed ahead of a "moved to Done, all met" row.
- **Not a move, not checked:** a card created in the done column, restored into it on the web, or
  a column newly marked done. A criterion unticked while the card is in Done is allowed; the tile
  shows it.

## Activity and notifications

No new kind for a criterion's life: the `checklist.*` rows gain `kind` in their `data`, from
`private.log_checklist_item` (latest body, `20261223060000_checklist_done_by_removal.sql`):

| Kind | Data, new |
| --- | --- |
| `checklist.item_added`, `_removed`, `_edited`, `_moved`, `_unchecked` | `kind` |
| `checklist.item_checked` | `kind`, and on a criterion `evidence_note`, `evidence_url` when given in the same write |
| `checklist.evidence_changed` (new) | `item_id`, `body`, `from` and `to`, each `{note, url}`; a met criterion's evidence changed without a tick change |
| `card.moved` | `criteria_unmet`, `criteria_total` when it entered the done column with any unmet |

- **The completion count is per kind.** `completes`, `done` and `total` count the item's own kind,
  so meeting the last criterion and finishing the checklist are two separate events.
- **Notifications: no change to `private.notifications` or its indexes.** The kinds and the
  `completes` test are already there, so "met every criterion on Fix login (5/5)" notifies the
  assignee and the creator under the existing rule (never the person's own web action, their own
  MCP client counting as someone else). That is the moment the card is done by its own definition.
  `checklist.evidence_changed` notifies no one. A forced move into Done notifies as every
  `card.moved` does, and its words say how many criteria were unmet.
- Words in the trace: "added the criterion Tests pass", "met the criterion Tests pass: CI run 42
  (link)", "unmet the criterion Tests pass", "changed the evidence for Tests pass", "met every
  criterion (5/5)", "moved the card to Done with 2 of 5 criteria unmet".
- `activity-words.ts`, `notification-words.ts` and `list_notifications`' words read `kind`; a row
  with no `kind` (every row written before this batch) is a task.

## `src/db/board.ts`

- `ChecklistItem` carries `kind` and the evidence columns from the regenerated types.
- `readCard` splits the items it already reads: `checklist` (tasks) and `criteria`, each in order.
- `BoardCard`'s embedded `checklist_progress` row carries `criteria_met` and `criteria_total`.
- `addChecklistItem(db, cardId, body, { after, kind })`; `updateChecklistItem(db, itemId, { body,
  done, evidence })` with `evidence: { note, url } | null`; `moveChecklistItemBetween` and
  `removeChecklistItem` unchanged.
- `createCard` takes `criteria`; `updateCard` takes `criteria` (passed to the RPC).
- `moveCardBetween(db, cardId, columnId, slot, { force })`; `moveCard` keeps its direct update for
  the web's end-of-column moves.
- `CRITERIA_MAX = 20`, `EVIDENCE_NOTE_MAX = 500`, `EVIDENCE_URL_MAX = 2048`.
- `REFUSED` gains the new constraints' words.
- **Pure code:** `src/domain/criteria.ts`: `unmetCriteria(items)`, `criteriaWords(met, total)`
  ("2 of 5 met"), `evidenceLabel(url)` (a GitHub pull request or commit URL as `owner/repo#12` or
  `owner/repo@abc1234` through `github-link.ts`, any other as its host and path, shortened), and
  `isEvidenceUrl(text)`, the database's link rule for the web's field. Tested in
  `tests/criteria.test.ts`.

## MCP tools

| Tool | Grant | Change |
| --- | --- | --- |
| `read_card` | read | adds `criteria: [{id, text, met, met_at, evidence: {note, url} \| null}]`; `checklist` holds tasks only |
| `list_cards`, `search_cards` | read | each card adds `criteria: {met, total}` when it has any |
| `create_card` | create | adds `criteria: string[]` (at most 20) |
| `update_card` | manage_cards | adds `criteria: string[]`: the list as it should be, matched by text (above) |
| `add_checklist_item` | manage_cards | adds `criterion: true` |
| `update_checklist_item` | manage_cards | works on a criterion by id; adds `evidence: {note?, url?} \| null` |
| `remove_checklist_item` | manage_cards | works on a criterion by id |
| `move_card` | manage_cards | adds `force: boolean`; into Done with unmet criteria, refused without it |

- **Ticking through the existing tool, not a new one.** A criterion is a checklist item with an id,
  so `update_checklist_item` with `done: true` and `evidence` ticks it with evidence in one write,
  which leaves one `item_checked` row carrying the evidence. A new tool would repeat its lookup,
  move and errors. The checklist tools return the list the item is on: the checklist or the
  criteria.
- **`evidence` given on a task item, or on a criterion left unmet,** is refused with the
  database's words; `done: false` sent with `evidence` is refused by the tool before any write.
- **`evidence` replaces both fields:** `{note}` alone clears the link, `null` clears both.
- **Lookups by kind:** the tool's item lookup finds the item in either list, and `after` must name
  an item of the same list.
- **`move_card`'s refusal** lists the unmet criteria by text and says `force: true` overrides it
  and is recorded. Its description says so, and that ticking each criterion with evidence first is
  the expected path.
- `pickup`'s and `handoff`'s permissions are unchanged: every write still goes through Claude
  Code's prompt.
- Tool count: 30, unchanged.

## UI

Every control is a `src/components/ui/` part; nothing new is pulled from the registry.

### The card sheet

**Acceptance criteria** comes right after the description, before Details: it is what the card
means by done. It is `CardChecklist` with `kind="criterion"`, the same part as the Checklist, which
stays where it is:

- heading "Acceptance criteria" with "2 of 5 met" after it; the empty state "No criteria yet. Say
  what done means."; the add field named "Add a criterion";
- each row as a checklist row (checkbox named by its text, edit in place, grip, Alt+Up and
  Alt+Down, the "Item actions" menu), and on a met criterion its evidence under the text: the note,
  then the link as `evidenceLabel` gives it (`rel="noopener noreferrer"`, opening in a new tab,
  which its accessible name says);
- the menu gains **Evidence…** on a met criterion (disabled with "Tick it first" on an unmet one):
  a `Popover` on the menu's button with a note `Textarea` and a link `Input` (`type="url"`), Save
  and Cancel. Ticking stays one click; evidence is added after, so the checkbox keeps its behaviour.

### The done warning

`board.tsx`'s `move()` is the one path every web move takes (drag, keys, the sheet's Column field,
the palette). Before a move into the done column of a card whose progress row has unmet criteria,
it opens an `AlertDialog`: "Move Fix login to Done with 2 of 5 criteria unmet?", Cancel and "Move
anyway". Nothing moves until the answer: Cancel leaves the card where it was, with no optimistic
redraw to undo. The move then goes through with no force needed (the web is not refused) and the
trace records the unmet count.

`move()` resolves to `moved` or `cancelled`, and its callers announce and move focus only on
`moved`: the keyboard's `shift()` today announces "moved to Done" and refocuses right after a
fire-and-forget call, which a Cancel would turn into a false announcement.

### The tile

"2/5" with a `ListChecks` glyph, before the checklist's `SquareCheck` count, only when the card has
criteria; the screen-reader text "2 of 5 criteria met,". `showsDetails` counts it. The checklist
count stays: they say different things (the work's steps, the brief's definition of done).

## Accessibility

- **Keyboard:** everything the checklist does, plus Evidence… from the menu and the dialog; no drag
  needed.
- **Focus:** the evidence popover's `initialFocus` is the note, its `finalFocus` the item's menu
  button. The done dialog's initial focus is Cancel, the safe choice; on either answer, focus goes
  back to where the move started (the tile, the Column field or the palette's opener).
- **Announcements,** through the sheet's polite live region: "Tests pass met, 3 of 5 met.",
  "Evidence saved for Tests pass."; refusals through the assertive one.
- **The checkbox is described by its evidence** (`aria-describedby`), so a screen reader hears what
  backs the tick.
- **Words, not colour:** the counts are text; the link's label names its target.
- **Target size:** the menu, the popover's buttons and the dialog's at least 24 px (2.5.8).
- **375 px:** the evidence wraps under the text; the popover is the full-width form the label
  picker uses; the dialog is the existing `AlertDialog` layout.
- **Contrast:** no new colour; the evidence uses the existing muted foreground, already measured.

## Export and deletion

- `export_my_data` already exports `checklist_items` as whole rows (`to_jsonb`), so criteria and
  their evidence come with no change. The activity rows the person wrote are exported already.
- Deleting an account: `created_by` goes null, as for any item. Evidence text stays: it is
  workspace content, as a comment's body is.
- Deleting a card or a workspace removes its criteria with no activity, as for checklist items.
- `docs/privacy.md` and the privacy notice add evidence notes and links to the checklist line, as
  workspace data read by every member and granted client.

## Slices

Migration: `20261223150000_acceptance_criteria.sql`, run locally, then in production on the
dispatch's go, from a clean clone, before the deploy. Each slice: its tests, the README's tool list
where tools change, `docs/privacy.md`, the decisions entry.

1. **The rules.** The migration: the enum, the columns and checks, the index, both guards, the slot
   and renumber per kind, `add_checklist_item`, `move_checklist_item_between`, the progress view,
   `create_card`, `update_card` with the reconciliation, the done check in `guard_card_update`,
   `move_card_between` with `force`, `log_checklist_item` and `log_card`. `bun run db:types`,
   `board.ts`, `criteria.ts`. Tests: `tests/integration/criteria.test.ts`: grants (read only;
   `create` through `create_card` only; `manage_cards` for the rest; a web member); the cap of 20
   apart from the 100; order per kind (a neighbour of the other kind refused; a renumber of one
   kind leaves the other alone); evidence refused on a task and on an unmet criterion; unticking
   clears it; `kind` never changes; the reconciliation (keep, add, remove, reorder, duplicate
   refused, idempotent with no activity row, existing duplicates collapsed, a caller with `create`
   only refused with nothing applied); evidence on an unmet criterion refused, not dropped; the
   done check (MCP refused through the tool **and through a direct PostgREST update with the MCP
   token**, forced passes with the unmet count, web passes with it, no criteria or all met passes
   with no count); **no deadlock between a move into Done and a criterion's add, tick and removal,
   nor between `update_card`'s reconciliation and `add_checklist_item`**, each run 50 times;
   `checklist_progress` under RLS (a non-member reads no row); `update_card` and
   `add_checklist_item` called by name through PostgREST with no ambiguity (PGRST203); existing
   items read as tasks; the last criterion and the last task complete apart.
   `tests/integration/checklists.test.ts` follows the guard's new words and the progress row's two
   new counts.
   `tests/integration/notifications.test.ts`: meeting every criterion notifies, evidence changes
   do not. `tests/criteria.test.ts`.
2. **MCP.** The tool changes above. Tests: `mcp.test.ts` (create with criteria, read back, tick
   with evidence, `update_card` restating the list changes nothing, a move into Done refused then
   forced, evidence on a task refused, `done: false` with evidence refused, moving a criterion
   first on a card that also has tasks).
3. **The web.** The sheet's section, the evidence popover, the done dialog, the tile marker,
   `activity-words.ts`, `notification-words.ts`. Checked in the browser pane on `web` (5199) on a
   throwaway workspace removed afterwards: by keyboard only, light and dark, at 375 px.
4. **The plugin.** `pickup`: after reading a card with criteria, lead the summary with them as the
   definition of done ("Done means: 3 of 5 met; open: Tests pass, Docs updated"), before the
   handoff's next step. `handoff`: before drafting, check each unmet criterion against the
   session's work; tick the met ones with `update_checklist_item` and evidence (a commit, a pull
   request URL, a test name or command and its result), never without evidence; list the unmet
   ones in the Next step; propose moving to the done column only when every criterion is met, and
   never pass `force` without the person's explicit yes in the chat. Version 0.2.1 to 0.2.2.
   Checked with `claude plugin validate plugins/punaise --strict`.

**Built in order, shipped as one.** Slice 1 alone would refuse MCP moves for criteria no surface
shows, and the plugin's text needs slice 2's fields. So the migration runs in production just
before one deploy that carries slices 1 to 3, and the plugin's commit goes out in the same push.

## Still open

Nothing.
