# Card claims, `next_card` and milestones

The owner's brief of 2026-12-23 and rulings of the same day, turned into a build plan. Three slices, each shippable on its own
with its migration, its domain code, its MCP tools, its UI, its tests and its line in
`docs/decisions.md`, then a fourth for the plugin. Committed migrations are never edited; every
change is a new file, and each migration copies the latest body of every function it replaces.

## What the batch does

1. **Milestones.** A workspace has milestones (a name, an optional due date, an order, open or
   closed); a card belongs to at most one. Progress counts the cards in the done column. The board
   filters by milestone in the URL; MCP lists, creates, updates and closes them and sets a card's.
   A one-off offer on the web converts labels like `M1`, `M2`, `M3` into milestones.
2. **Claims.** A person or an MCP client claims a card, so two sessions never take the same one.
   A claim has a lease that expires; the tile and the sheet say who holds it, through which client,
   since when. Members release or take over a claim on the web, with confirmation. Every claim,
   release, takeover and expiry leaves an activity row.
3. **`next_card`.** One MCP call returns the top claimable card the client can work on and claims
   it atomically, plus `claim_card`, `renew_claim` and `release_card`.
4. **The plugin.** `pickup` learns "pick up the next card"; `handoff` releases the claim.

## Grants

| Action | Covers, new in this batch |
| --- | --- |
| `read` | milestones and their progress, claims (who, which client, since, until) |
| `create` | a card's milestone at creation, as every field at creation |
| `claim` | claiming a card (`claim_card`, `next_card`'s claim), renewing and releasing the caller's own claim |
| `manage_cards` | setting and clearing a card's milestone after creation |
| `manage_board` | creating, renaming, re-dating, reordering, closing and reopening milestones; marking the ready column |

- **Claiming is its own grant, `claim`.** A claim changes nothing on the card, so the consent page
  shows "Claim cards" ticked by default, and Change access on Connections lists it with the other
  actions. Grants already given do not gain it: the person adds it through Change access, as
  `manage_board`. `next_card` needs `read` and `claim`.
- **The enum value comes in a migration of its own** (`…_claim_grant.sql`, `alter type
  public.grant_action add value 'claim'`), before the claims migration that names it: a value
  added in a transaction cannot be used in it.
- **Taking over another holder's claim is the web's own**, as restoring a card is. A client only
  ever releases or renews its own claim, never another's, whoever's person it acts for.
- **Deleting a milestone is the web's own**: any member, as deleting a label is. Over MCP a
  milestone is closed, never deleted.
- **The label conversion is the web's own**: it writes milestones, card fields and possibly label
  deletions at once, so it runs only on a web session, where every member holds both managements.
- **Claims are advisory.** A claim never stops anyone editing, moving or archiving the card. It
  tells sessions which card is taken; `next_card` and `claim_card` respect it.

## Schema

### Milestones

`milestones`:

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `uuid` pk | |
| `workspace_id` | `uuid` not null, cascades | kept by the update guard |
| `name` | `text` not null | 1 to 40 characters, not blank, unique per workspace case ignored (`milestones_name_unique` on `(workspace_id, lower(name))`) |
| `due_on` | `date` null | |
| `position` | `double precision` not null | finite; the midpoint rule, as columns |
| `closed_at` | `timestamptz` null | stamped from the clock when closed, null when open, the first close's time kept while closed |
| `created_by`, `client_id`, `client_name`, `created_at`, `updated_at` | | stamped from the token, as labels |

- At most 50 per workspace, counted under a lock on the workspace row, as labels.
- Policies: read under `read`; insert and update under `manage_board`; delete under `manage_board`
  and `private.is_web()`.
- `public.create_milestone(ws, name, due_on, after)` and `public.move_milestone_between(moved,
  above, below)` share `private.milestone_slot`, the column and checklist pattern, with a quiet
  renumber (`private.renumber_milestones`, no activity, `updated_at` kept).

`cards.milestone_id uuid null`, with `foreign key (workspace_id, milestone_id) references
milestones (workspace_id, id) on delete set null (milestone_id)` (Postgres 15's column list;
`milestones` gains `unique (workspace_id, id)`):

- The composite key keeps a card's milestone in its own workspace, with no trigger check.
- The insert and update guards refuse putting a card **into a closed milestone** ("that milestone
  is closed"), checked only when `milestone_id` changes; a card already in one keeps it when the
  milestone closes.
- **Deleting a milestone** nulls its cards' milestone through the foreign key. The card guard's
  quiet branch treats that null as it treats a deleted assignee: when the old milestone no longer
  exists, `updated_at` stays and `log_card` writes no `card.milestone_set` (`quiet.milestone_id :=
  old.milestone_id` joins the whole-row comparison). A `before delete` trigger on `milestones`
  counts its cards and logs `milestone.deleted`, returning early when the workspace is gone.
- Index `cards (workspace_id, milestone_id)`.

`public.milestone_progress`, a view (`security_invoker`), one row per milestone:

- `done`: the milestone's cards in the done column, live or archived;
- `total`: its live cards, plus its archived cards in the done column.

So a finished card archived from Done still counts as done, and a card archived elsewhere (dropped
work) leaves the count. With no done column, `done` is 0 and the UI says "No done
column" instead of "0 of 12". An archived card whose column was deleted counts nowhere.
Progress follows the done column as it is now: marking another column done, or deleting the done
column, changes every milestone's count, finished work included.

### Claims

`card_claims`, one row per claimed card:

| Column | Type | Rules |
| --- | --- | --- |
| `card_id` | `uuid` pk, cascades | one claim per card: the primary key is what makes a claim exclusive |
| `id` | `uuid` not null unique | the claim's own id, new on every claim and takeover; the holder passes it to renew and release |
| `workspace_id` | `uuid` not null, cascades | stamped from the card |
| `user_id` | `uuid` not null, `references profiles on delete cascade` | stamped `auth.uid()` |
| `client_id`, `client_name` | null on the web | stamped from the token |
| `claimed_at` | `timestamptz` not null | the clock, on claim and takeover |
| `lease` | `interval` not null | 15 minutes to 12 hours; what each renewal extends by |
| `expires_at` | `timestamptz` not null | the clock plus `lease`, on claim, renewal and takeover |

- **A separate table, not columns on `cards`:** claiming and renewing change nothing about the
  card, so they bump no `updated_at` (the Last edited sort stays the cards' own edits), pass
  through none of the card guard's rules, and need their own policies.
- **The holder** is a person and a client (null for the web). The guard stamps all of it from the
  token and the clock on every path, so a body's `user_id`, `client_id`, times or `id` are
  overwritten; `card_id` and `workspace_id` never change.
- **Live** means `expires_at > now()`. `public.live_claims`, a view (`security_invoker`) on
  `card_claims` where live, is what the board and the tools read; an expired row is never shown.
- Policies. Read under `read`. Every write under `private.can(workspace_id, 'claim')`, plus:
  - insert: the card is live (not archived) and in the workspace;
  - update: the caller's own claim (`user_id = auth.uid() and client_id is not distinct from
    private.request_client()`: renewal), or the caller is on the web (a takeover). An expired claim
    is never updated: it is deleted, then a new one inserted (below). The unqualified `using`
    doubles as the check on the new row, so a renewal cannot hand the claim to someone else;
  - delete: expired (a sweep), the caller's own (a release), or the caller is on the web (a
    member's release).
- **Cascades log nothing.** A card's, a workspace's or an account's delete cascades to its claims;
  the claim delete trigger returns early when the card, the workspace or the holder's profile is
  gone, as `log_card_label` does.
- Index `card_claims (workspace_id, expires_at)` for the sweep.

### The ready column

`columns.ready boolean not null default false`, at most one per workspace
(`columns_one_ready`, a partial unique index), never the done column too
(`columns_ready_not_done check (not (done and ready))`). `public.set_ready_column(ws, column)`
mirrors `set_done_column`: under `manage_board`, takes the workspace's column locks, clears the old
mark and sets the new one (or none). The logging lives where `done`'s does, in the `log_column`
trigger (`column.ready_set`, `column.ready_cleared`), so a direct PATCH under the column update
policy logs too; `guard_column_insert` is replaced so a new column is never born ready.

### The dependency hook

`private.card_ready(card uuid) returns boolean`, `stable`, returning `true`. `next_card` calls it
for every candidate. The dependencies batch replaces its body with "no blocker outside the done
column", and nothing else in `next_card` changes.

## The atomic claim

All claim writes run as the caller (security invoker), so the policies above decide, and every
path, an RPC or a direct PostgREST write, goes through the same guard and log triggers.

**`public.claim_card(card, minutes)`**, two statements:

```sql
-- 1. An expired claim goes first; its delete trigger logs the expiry.
delete from public.card_claims k where k.card_id = card and k.expires_at <= now();
-- 2. The claim, re-checking the card under this statement's snapshot.
insert into public.card_claims (card_id, lease)
select c.id, make_interval(mins => minutes) from public.cards c
where c.id = card and c.archived_at is null          -- next_card adds its candidate predicates here
on conflict (card_id) do nothing                     -- the guard stamps holder, id and times
returning *;
```

The primary key is the arbiter. Two callers at once: the second's insert waits on the first's row
until it commits, then finds the conflict, does nothing and returns no row, and the function raises
"already claimed by Max through Claude Code since 14:02, until 18:02". No snapshot race can let
both through, because the conflict check reads the committed row, not the statement's snapshot.

**Why `do nothing`, not `do update … where expired`:** on the `do update` path Postgres locks the
existing row and checks it against the update policy before the `where`, and under RLS a failed
check there is an error, not a skipped row. A caller meeting another holder's live claim would get
a raw RLS error, `next_card`'s first raced candidate would abort the whole call, and the locked row
would open a narrow deadlock with a holder moving their own card. `do nothing` checks only the
proposed row against the insert policy and never locks the existing one. So an update only ever
means a renewal or a takeover, and the guard never decides between replacing and renewing.

The `insert … select` also re-reads the card in a fresh snapshot, so a card archived, moved or
assigned since `next_card`'s candidate query is not claimed. A live claim held by the same person
and client is refused like anyone's: two Claude Code sessions share one OAuth client, so "the same
client" does not mean "the same session" (below).

**`public.next_card(ws, col, milestone, label, mine, minutes)`:**

1. Refuse unless `private.can(ws, 'read')` and `private.can(ws, 'claim')`, in words.
2. Sweep the workspace's expired claims (`delete … where workspace_id = ws and expires_at <=
   now()`), which logs each expiry.
3. The target column: `col`; else the marked ready column; else the column named "Ready" (trimmed,
   case ignored); else refuse ("no ready column: mark one from its column menu, name a column
   Ready, or pass `column`"). The function returns which rule chose it (`named`, `marked`,
   `by_name`), and the tool returns it as `column_rule` with the column.
4. Candidates, read as the caller (RLS applies): live cards in that column, not blocked, in the
   milestone and carrying the label when given, assigned to the caller when `mine`, otherwise
   assigned to the caller or to nobody, with no live claim, and `private.card_ready`.
   Ordered by `priority desc, due_on asc nulls last, position, id`.
5. For each candidate in order, `pg_try_advisory_xact_lock(hashtextextended('punaise.claim:' ||
   card, 0))`; on a lock held by another caller, skip to the next. With the lock, the same
   `insert … select … on conflict do nothing` as `claim_card`, its `select` repeating the
   candidate predicates; a row back is the answer. No row (a claim committed after the snapshot,
   or a card that changed) skips to the next.
6. No candidate left: return nothing; the MCP tool then counts what it skipped (blocked, claimed,
   assigned to others) so the agent can say why.

**Why advisory locks, not `FOR UPDATE SKIP LOCKED` on `cards`:** under RLS a row-locking select
keeps only the rows the update policy allows, `manage_cards`, which a Comment-only client lacks; a
security definer function would have to repeat RLS by hand; and a row lock on the card would
contend with every edit of it. The advisory lock gives the same skip-locked
throughput as the caller, and the primary key upsert gives correctness on its own, so the lock is
an optimization, never the guarantee: a hash collision only makes a caller skip a card. The
`punaise.claim:` prefix keeps it apart from the checklist's `punaise.checklist:` locks.

**Renew and release:** `public.renew_claim(card, claim, minutes)` extends the caller's own live
claim named by its id; `public.release_claim(card, claim)` deletes it; on the web,
`release_claim(card)` with no id releases anyone's, and `public.take_over_claim(card, minutes)`
replaces anyone's live claim with the caller's own, in one statement. A wrong or stale id is
refused with the holder's name, so a session that lost its claim says so instead of releasing
someone else's.

### Same person, same client, two sessions

Two Claude Code sessions of one person share one OAuth client, so a claim keyed only by person and
client could not keep them apart. The claim's `id` is the session's handle:

- `next_card` and `claim_card` never hand out a card with a live claim, **the caller's own
  included**: the session that holds it already knows it.
- `renew_claim` and `release_card` need the claim's `id`, which only the call that made the claim
  returned.
- `read_card` shows the claim's `id` only when the claim is the caller's own (same person and
  client), so a session that lost it after a context reset can recover it.

The `id` is an ABA guard: a stale session cannot renew or release a newer claim on the same card.
It is coordination between sessions acting for the same person, not a security boundary: any
reader with the person's token can read the `id` through PostgREST. It stops accidents, which is
what it is for. The MCP server is stateless and has no session id, so there is nothing finer to
key on. Implicit renewal (below) is keyed on person and client, so session B's comment on a card
session A holds renews A's claim.

## Lease and expiry

- **The lease: 4 hours, 15 minutes to 12 hours** through `minutes` on MCP; the web claims for the
  default. An agent codes for an hour without touching the board, so a short lease hands
  its card to a second session mid-work; a dead session costs at most four hours, and a member
  releases it on the web sooner.
- **Renewal** is explicit (`renew_claim`, which the plugin's skills call at each handoff and
  commit) and implicit: every write the holder makes on the card (a comment, a tick, a move, a field)
  extends the claim by its own `lease` from now. `private.log_with`, which every logged write
  already passes through, does it: one update by primary key, for the caller's own live claim on
  that card, skipped when `card` is null and for the `card.claim%` kinds themselves (so the claim
  triggers never recurse), and only when the claim has less than its lease minus five minutes
  left (`expires_at < now() + lease - interval '5 minutes'`), so one `update_card` touching four
  fields rewrites the claim once at most. The lock order stays card, then claim, on every path.
  Renewals log nothing.
- **Expiry is lazy, with no cron.** A claim is live while `expires_at > now()`, which every read
  checks, so an expired claim stops showing and stops blocking at the second it expires. The
  expiry's activity row is written when something next notices it: a claim, a takeover or
  `next_card`'s sweep in that workspace. The row carries `expired_at` (the true time). The trace
  orders by `created_at`, the time it was noticed, so the line reads "the claim expired at 18:02"
  with that time in words, in the place the row was written. A card no one claims again keeps its
  expired row until the workspace's next `next_card`. Why no `pg_cron`: an extension, a job and a schedule to run in production, for
  a row whose only reader is the trace, and whose time is already exact.
- **Done and archived release**: moving a card into the done column, or archiving it,
  deletes its claim and logs `card.claim_released` with `reason: done` or `archived`. `log_card`
  does the delete under the transaction-local `punaise.release_reason`, which the claim delete
  trigger reads for its `reason` (`released` when unset); no API caller can set it. A finished
  card's claim means nothing, and a session that forgets to release cannot pin it.
- **A revoked client's claims stay** until they expire or a member releases them on the web:
  revoking cuts the client off, and the claim then lapses on its own.
- The board redraws claims on each activity row, as now. Renewals write no row, so when a shown
  claim's `expires_at` passes while the board is open, the minute tick `use-today.ts` already runs
  refetches the board (through the coalesced reload) rather than hiding it locally: it may have
  been renewed.

## Activity kinds

| Kind | Actor | Data |
| --- | --- | --- |
| `card.claimed` | the claimant | `claim_id`, `expires_at` |
| `card.claim_released` | whoever released | `claim_id`, `holder` (`user_id`, `client_name`), `reason` (`released`, `done`, `archived`) |
| `card.claim_taken_over` | the member who took it | `claim_id`, `from` (`user_id`, `client_id`, `client_name`, `claimed_at`) |
| `card.claim_expired` | the expired claim's holder, with its client | `claim_id`, `expired_at` |
| `column.ready_set`, `column.ready_cleared` | | `column_id`, `name` | |
| `milestone.created` | | `milestone_id`, `name`, `due` | |
| `milestone.changed` | | `milestone_id`, `from`, `to` (name and due) | |
| `milestone.moved` | | `milestone_id` (not the quiet renumber) | |
| `milestone.closed`, `milestone.reopened` | | `milestone_id`, `name` | |
| `milestone.deleted` | | `milestone_id`, `name`, `cards` (how many lost it) | |
| `card.milestone_set` | | `from`, `to` (ids, null for none), `name` (the new one's, or the old one's when cleared) | no one |

- **An expiry is the holder's row**, because it is about their claim, and the actor and client come
  from the stored claim row, which was stamped from a token, never from a request body:
  attribution stays trustworthy. A null actor would not do, since null means a deleted account
  here. It is written by `private.log_as(ws, card, kind, data, actor, client)`, the one logger that
  takes its actor as a parameter; `log_with` calls it with `auth.uid()` and the request's client,
  and only the claim delete trigger passes anything else. The words are "the claim expired", never
  "released".
- **Notifications** keep the existing rule, and no claim kind joins it: for one person
  working with their own agents, every pickup would ping them and the move that follows would ping
  again, and a takeover is the person taking a card back from their own client. So
  `private.notifications` and its indexes are unchanged.
- **Account deletion:** `delete_my_account` nulls the person's id in `card.claim_released`'s
  `holder` and `card.claim_taken_over`'s `from`, as it does for `card.assigned`. Their live claims
  go with their profile (cascade, no activity).

## `src/db/board.ts`

One function per write and per read, used by the web and the MCP server; nothing queries these
tables anywhere else.

- **Milestones:** `listMilestones(db, ws)` (with progress, open first by position, then closed by
  `closed_at` desc), `createMilestone(db, ws, { name, dueOn, after })`, `updateMilestone(db, id, {
  name, dueOn, closed })`, `moveMilestoneBetween(db, id, slot)`, `deleteMilestone(db, id)`,
  `convertLabelsToMilestones(db, ws, { labelIds, deleteLabels })`.
- **Cards:** `CardFields` gains `milestoneId` (null clears), so `createCard` and `updateCard` carry
  it through `create_card` and `update_card`, whose `fields` whitelist gains `milestone_id`.
  `listCards` and `readCard` embed `milestone_id` and `claim:live_claims(...)`; `readCard` adds the
  holder's profile.
- **Claims:** `claimCard(db, cardId, minutes?)`, `renewClaim(db, cardId, claimId, minutes?)`,
  `releaseClaim(db, cardId, claimId?)`, `takeOverClaim(db, cardId)`, `nextCard(db, ws, {
  columnId, milestoneId, labelId, mine, minutes })`, `claimSkips(db, ws, …)` (the counts for an
  empty answer).
- **Columns:** `setReadyColumn(db, ws, columnId | null)`.
- `REFUSED` gains a sentence for each new constraint: `milestones_name_unique`,
  `milestones_name_length`, `milestones_name_not_blank`, `columns_one_ready`,
  `card_claims_lease_bounds`, `cards_milestone_id_fkey`.
- **Filter:** `src/domain/card-filter.ts`'s `CardView` gains `milestone` (an id, `none`, or unset);
  `parseView` and `viewSearch` round-trip `?milestone=<id>`. Sort is unaffected.
- **Pure code:** `src/domain/milestone-labels.ts` (which labels look like milestones, their order,
  the conflicts), `src/domain/claim-words.ts` ("Claimed by Max via Claude Code since 14:02"),
  tested on their own.

## MCP tools

| Tool | Grant | Input | Returns |
| --- | --- | --- | --- |
| `list_workspaces` | read | | adds `milestones` (open ones, `{id, name, due, done, total}`) and `ready` on each column |
| `list_cards`, `search_cards` | read | add `milestone` (a name, an id, or `none`) | each card adds `milestone` (`{id, name}` or null) and `claim` (`{holder: {id, name}, client, since, until}` or null) |
| `read_card` | read | | adds `milestone` and `claim`, with the claim's `id` and `mine: true` when it is the caller's own |
| `create_card` | create | adds `milestone` (name or id, open only) | |
| `update_card` | manage_cards | adds `milestone` (name, id, or null) | |
| `list_milestones` | read | `workspace_id`, optional `include_closed` | `{id, name, due, closed, done, total}` in order |
| `create_milestone` | manage_board | `workspace_id`, `name`, optional `due`, `after` (a milestone) | the milestone |
| `update_milestone` | manage_board | `workspace_id`, `milestone`, optional `name`, `due` (or null), `after` (or null for first), `closed` (true closes, false reopens) | the milestone |
| `next_card` | read + claim | `workspace_id`, optional `column`, `milestone`, `label` (names or ids), `assignee` (`me`), `minutes` | `{card, claim: {id, until}, column: {id, name}, column_rule}` with the card as `read_card` returns it, or `{card: null, skipped: {blocked, claimed, assigned_to_others, waiting}}` |
| `claim_card` | claim | `card`, optional `minutes` | `{claim: {id, until}}`; refused with the holder when claimed |
| `renew_claim` | claim | `card`, `claim_id`, optional `minutes` | `{claim: {id, until}}` |
| `release_card` | claim | `card`, `claim_id` | `{released: true}` |

- Setting a card's milestone is an `update_card` field, not a tool of its own, as priority and
  labels are.
- Closing is `update_milestone`'s `closed`, as marking the done column is `update_column`'s
  `done`. No tool deletes a milestone.
- `next_card`'s description says the order (priority, then due date, then manual position), that
  it skips blocked and claimed cards and cards assigned to others, that the caller's own claims
  count as claimed, and that the claim's `id` is needed to renew and release.
- `skipped.waiting` is 0 until dependencies exist; it is there so the shape does not change then.
- Tool count: 21 today, 28 after.

## UI

Every control is a `src/components/ui/` part. One part is pulled from the registry, `progress`
(Base UI's), with the local adaptations the decisions file lists.

### Milestones sheet

A **Milestones** button in the board header, beside Archived, opens a sheet like the Archived one:

- the open milestones in order, each a row: the name, the due date ("Due 10 Jan", "Overdue · 2
  Jan" in words, as tiles), "7 of 12 done" as text and a `progress` bar named by the same text, a
  "Show on board" link (the board filtered by it, a history entry), and a menu: Rename, Due date,
  Move up, Move down, Close, Delete…;
- **New milestone**, a name field and an optional date, as "Add a column";
- **Closed**, a collapsed section under them, each row with Reopen and Delete…;
- Delete opens an `AlertDialog` naming how many cards lose the milestone, Cancel first.
- Alt+Up and Alt+Down on a row's menu button reorder, said aloud ("M2 moved to 1 of 3."), as columns.

Why a sheet: the board keeps its context, it reuses the Archived pattern, and it needs no route.

### The board

- **Filter:** the Filter menu gains a Milestone radio group (Any, None, each open milestone, then
  closed ones under a "Closed" label); the chip reads "Milestone: M2". With a milestone filter on,
  the header shows its line: "M2 · 7 of 12 done · Due 10 Jan".
- **Tile:** the milestone's name with a flag glyph, after the priority, in the tile's description
  ("Milestone M2"). A claim reads "Claude Code" (the client's name in its consented colour) or the
  person's avatar, with a glyph, described as "Claimed by Max via Claude Code since 14:02".
- **Ready column:** the column menu gains "Mark as ready column" (or "Unmark"), and the heading
  shows "Ready" in text beside the name, as Done is shown.

### The card sheet

- **Details** gains a Milestone `Select` (None, then the open milestones; a closed one the card
  still has shows as "M1 (closed)").
- **Claim**, a row under Column:
  - unclaimed: **Claim** (the person claims it for the lease);
  - the person's own web claim: "Claimed by you since 14:02, until 18:02" and **Release**;
  - anyone else's: "Claimed by Max via Claude Code since 14:02, until 18:02", **Release…** and
    **Take over…**, each opening an `AlertDialog` that says what happens to the session ("Claude
    Code may still be working on this card"), Cancel first. Focus returns to the row's first button.
- Each change is said through the polite live region ("Claim released.") with no toast; a refusal
  (someone claimed it first) through the assertive one, with the holder's name.
- **Palette:** Claim card, Release claim and Take over claim join the Card group, through the
  board bridge, as every other card command.

### The label conversion offer

- **Trigger**: the workspace has no milestone yet, and at least two of its labels read as
  milestones: `M` then a number (`M1`, `m12`), or `Milestone` then a number, case and a space
  ignored (`src/domain/milestone-labels.ts`). Shown at the top of the Milestones sheet, never on the
  board itself: "These labels look like milestones: M1, M2, M3. Convert them?" with **Convert…**
  and **Not now**. Not now hides it on this device (`localStorage`,
  `punaise.milestone-offer.<workspace>`); creating any milestone ends it for everyone.
- **Convert…** opens a dialog: each matching label ticked, with its card count; "Delete the labels
  afterwards", unticked; the cards carrying two of them, listed by title, which get the
  lowest-numbered; Cancel first, then Convert.
- **One transaction:** `public.convert_labels_to_milestones(ws, labels, delete_labels)`, web only,
  creates a milestone per label in numeric order (named as the label, no due date), sets each
  card's milestone (live and archived), and deletes the labels when asked. Each write logs as
  usual, so the trace reads "set the milestone to M2" on each card and "deleted the label M2" once (a label's delete logs no row per card); the activity burst is
  absorbed by the coalesced reload.

## Accessibility

- **Keyboard:** every new control is a button, a menu, a select or a dialog from the existing
  parts; milestone reorder has Alt+Up and Alt+Down and the menu's Move items, so no drag is needed.
- **Words, not colour:** a claim says "Claimed by …" in text; the client's colour is the existing
  `--agent` token beside its name; progress is "7 of 12 done" in text beside the bar; overdue is
  the word.
- **Progress bar:** `role="progressbar"` from Base UI, named by its text, with `aria-valuenow` and
  `aria-valuemax`; the fill against the track and the track against the sheet at 3:1, pinned in
  `tests/contrast.test.ts` in both themes.
- **Times** are `<time datetime>` with the exact time as their title, as Connections does.
- **Dialogs** name what they act on and put Cancel first; focus returns to the button that opened
  them, or to the next row after a delete.
- **Target size:** each row's menu button and the claim buttons are at least 24 px (2.5.8).
- **375 px:** the sheet rows stack (name and menu, then the date and progress), the claim row's
  buttons wrap under its text.

## Export and deletion

- `export_my_data` adds `milestones_created` (the milestones the person created) and `claims` (their
  live and expired claim rows). The activity they wrote is already exported; the rows naming them
  without being theirs (a takeover of their claim, an expiry of it) join the "rows that name the
  person" set, as assignments do.
- Deleting an account: their claims go with the profile (cascade, no activity), `milestones.created_by`
  goes null with the label pattern (the guard checks the author's profile is gone), and the claim
  rows' ids in `data` are nulled.
- `docs/privacy.md` and the privacy notice list claims (who works which card, through which tool,
  and when) and milestones. A claim is workspace data like activity: every member and granted
  client of the workspace reads it.

## Slices

Each slice: its migration (run locally, then in production on the dispatch's go, from a clean
clone, before its deploy), `bun run db:types`, the domain code, tools, UI, tests, the README's tool
list, `docs/auth.md` where grants change, `docs/privacy.md`, the decisions entry. Checked in the
browser pane on `web` (5199) on a throwaway workspace removed afterwards, by keyboard, light and
dark, at 375 px. Migration names take the build day's timestamp, after `20261223080000`.

1. **Milestones.** `…_milestones.sql`: the table, `cards.milestone_id`, the guards and `log_card`,
   `create_card` and `update_card` replaced with `milestone`, `milestone_progress`, the delete
   trigger, `export_my_data` (`delete_my_account` stays: the key nulls a milestone's author). `board.ts`, the filter, the five tool changes
   and `list_milestones`, `create_milestone`, `update_milestone`, the Milestones sheet, the tile,
   the sheet's field, the header line. Tests: `tests/integration/milestones.test.ts` (grants for
   each write, a closed milestone refused on a card, a milestone of another workspace refused by
   the key, the delete nulling quietly with its count,
   progress with live, archived-in-done and archived-elsewhere cards, a workspace and an account
   delete), `tests/card-filter.test.ts`, an MCP case in `mcp.test.ts`.
2. **The label conversion.** `…_milestone_conversion.sql`: `convert_labels_to_milestones`. The
   offer and its dialog, `milestone-labels.ts`. Tests: `tests/milestone-labels.test.ts`,
   `tests/integration/milestones.test.ts` (one transaction, the conflicts, labels kept or deleted,
   refused to an MCP token).
3. **Claims and `next_card`.** `…_claim_grant.sql` (the enum value alone), then `…_claims.sql`:
   `card_claims`, `live_claims`, the ready column
   (`log_column` and `guard_column_insert` replaced), the RPCs, `card_ready`, `log_as`, `log_with`
   replaced (implicit renewal), the done and archive release in `log_card`, the claim log
   triggers, `export_my_data` and `delete_my_account`. `board.ts`, the four claim
   tools, `next_card`, `update_column`'s `ready`, the tile, the sheet's row and dialogs, the
   palette, the ready mark, "Claim cards" on the consent page and in Change access. Tests: `tests/integration/claims.test.ts`: two concurrent `next_card`
   calls from one client never get the same card (run 50 times, in parallel connections), a claim
   racing `next_card`, a client meeting another holder's live claim getting the holder's name and
   `next_card` moving on (never an RLS error), a direct PATCH of `ready` logged, cascades logging
   nothing, expiry at read time and its row at the next claim, implicit renewal by a
   comment and none by another person's comment, release and takeover grants (MCP never takes
   over, a wrong id refused), done and archive releasing, the order (priority, due, position),
   blocked and assigned-to-others skipped, the dependency hook replaced by a test function, a
   workspace and an account delete. `tests/integration/notifications.test.ts`: no claim kind
   notifies.
4. **The plugin.** No migration. `pickup`: "pick up the next card" (or no argument) calls
   `next_card` for the workspace of the current repository (`list_workspaces`' `repository`),
   asks before claiming, then reads and summarises as now; given a card, it offers `claim_card`.
   A refusal names the missing grant (Claim cards) and the fix, Connections, Change access.
   `handoff`: after posting, offers `release_card` (or `renew_claim` when the work goes on), and
   renews at each commit-sized handoff. The claim tools join neither skill's `allowed-tools`, so
   each claim goes through Claude Code's permission prompt. Checked with
   `claude plugin validate plugins/punaise --strict` and a scratch install.

**The slices ship in order, 1 to 4.** Slices 1 and 3 each replace `log_card`, `guard_card_update`
(1) and `export_my_data`, and slice 3 `delete_my_account`; slice 3's `next_card` filters by slice 1's
milestones; slice 4 calls slice 3's tools. Each slice still ships alone, its migration in
production just before its own deploy.

## Still open

Nothing.
