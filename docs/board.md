# The board

How the board works in the database: its tables, who may do what, how order and moves work, and how
a claim, a dependency and a criterion hold when two sessions act at once. The access model is in
`docs/auth.md`, the reasons for the product's rules in `docs/decisions.md`.

Everything goes through Postgres. The web app and the MCP server call the same functions in
`src/db/board.ts` with the caller's own token. Policies decide what the caller may touch, guard
triggers check and stamp what is written, and log triggers write the activity.

## Tables

| Table | What it holds |
| --- | --- |
| `workspaces`, `memberships` | a workspace, its GitHub repository if it has one, and its people (`owner` or `member`) |
| `columns` | name, place, and two marks: `done` and `ready`, each on one column at most, never the same one |
| `cards` | title, description, column, place, blocked mark and reason, priority, due date, assignee, milestone, `archived_at` |
| `checklist_items` | a card's checklist and its acceptance criteria, told apart by `kind` (`task` or `criterion`) |
| `labels`, `card_labels` | the workspace's palette, and which card carries what |
| `milestones` | name, due date, order, `closed_at` |
| `comments` | comments and handoffs; a handoff is a comment with structured fields |
| `card_links` | pull requests, as owner, repository and number |
| `card_dependencies` | which card waits on which |
| `card_claims` | who holds a card, through which client, until when |
| `claim_usage`, `claim_usage_models` | the tokens a claim's session used, by model; reached through functions only |
| `activity` | one row per change, written by triggers only |

Five views feed the screens and the tools: `live_claims`, `milestone_progress`,
`checklist_progress`, `card_dependency_state` and `card_link_status`. Each is `security_invoker`, so the caller's own
policies apply.

A foreign key on `(workspace_id, id)` keeps a card's milestone and its dependencies inside its own
workspace, with no check to forget.

## Who may do what

| Action | On the web | Over MCP |
| --- | --- | --- |
| Pin a card with its fields | any member | `create` |
| Edit, move, archive a card; labels, checklist, criteria, dependencies | any member | `manage_cards` |
| Comment, hand off, add a pull request link | any member | `comment` |
| Remove a pull request link | any member | `comment`, and only a link the same person added through the same client |
| Claim a card, renew and release one's own claim | any member | `claim` |
| Release or take over someone else's claim | any member | no |
| Report the tokens of a claim one holds | no | `report_usage` |
| Read what cards cost | any member | no |
| Columns, label palette, milestones | any member | `manage_board`, except deleting a milestone |
| Restore a card | any member | no |
| Delete a card | its author or a workspace owner | no |
| Create a workspace | any person | `create_workspaces`, on the person's account |
| Rename the workspace, set its repository | a workspace owner | `manage_workspace`, for a workspace owner's client; a client gets it in a workspace it opens |
| Delete the workspace, link the GitHub App | a workspace owner | no |

Over MCP, `read` is needed beside the grant in the table, except to claim a named card, renew a claim,
release one or report its tokens. A client's grant never gives more than its person has.

## Order

Cards, columns, checklist items and milestones each have a `position`, a floating-point number. A
drop between two neighbours takes the midpoint. The caller names the neighbours by id and the
database reads their positions when the write runs, so a stale screen never places a card wrong.

When two neighbours leave no room between them, the list is renumbered in the same transaction. A
renumber writes no activity and keeps each row's edit time.

`move_card_between` locks the moved card and the target column's live cards in id order, `for no key
update`. The weaker lock matters: `for update` would block the foreign-key check of an activity row
and close a deadlock.

## Columns

- A new workspace starts with four: Backlog, In progress, Review, Done, or their French names when
  the page that creates it is in French. None is marked done or ready.
- `set_done_column` and `set_ready_column` move a mark in one statement.
- Deleting a column clears `column_id` on its archived cards and keeps their edit time. A live card
  always has a column: a check constraint holds it.

## Acceptance criteria

A criterion is a checklist item with `kind = 'criterion'`. Order, limits and completion are counted
per kind.

- **Evidence** is `evidence_note` and `evidence_url`. Check constraints allow it only on a criterion,
  and only while it is met. Unticking clears both.
- **`update_card` with `criteria`** makes the card's criteria exactly that list. One whose text
  matches keeps its id, tick and evidence, so sending the same list again changes nothing.
- **The done check** is in `private.guard_card_update`. When a card enters the done column with a
  criterion unmet, a call from an MCP client is refused. `move_card_between(…, force => true)` lets it
  through, by a transaction-local setting that no request can set itself. The web is not refused: it
  asks the person first. Either way `card.moved` records `criteria_unmet` and `criteria_total`.
- A card created in the done column, or restored into it, is not checked.

## Claims

A claim is a row in `card_claims`, whose primary key is the card: that key is what makes it
exclusive. It lives apart from `cards`, so claiming changes no edit time.

**Taking one.** `claim_card` deletes the card's claim if it has expired, then runs `insert … on
conflict (card_id) do nothing`. Two callers at once: the second waits for the first to commit, finds
the conflict and gets nothing back, and the refusal names the holder. `do update` would not do: under
row-level security a caller meeting someone else's row gets an error instead of a skipped row.

**`next_card`.**

1. It deletes the workspace's expired claims, which logs each expiry.
2. It picks the column: the one named, else the marked ready column, else one called "Ready". The
   answer says which rule chose it.
3. It reads the live cards there that are not blocked, not claimed, not waiting on another card and
   not assigned to someone else, by priority, due date and place.
4. It tries them in order under an advisory lock, which skips a card another call is taking, and
   claims the first with the same insert.

The advisory lock only saves time. The primary key is the guarantee. `for update skip locked` was no
option: under row-level security it returns only rows the caller may update, and a client that may
claim need not be one that may edit.

**The claim's id.** Two sessions of one person share one OAuth client, so person and client can't
tell them apart. The claim's `id` can: renewing and releasing over MCP ask for it, and `read_card`
shows it only to the claim's own person and client. It prevents accidents; it is not a secret.

**The lease.** Four hours, or 15 minutes to 12 hours over MCP. `renew_claim` extends it, and so does
any write by the holder on that card, as long as its client still has the `claim` grant and the claim
has lost five minutes of its lease. The web reads the last activity from that same lease
(`src/domain/agent-work.ts`).

**Expiry needs no job.** A claim is live while `expires_at > now()`, which every read checks. The
expired row is deleted, and its activity written, by whatever meets it next: a later claim,
`next_card`, the card's archive or move to Done, or its holder leaving. The activity carries the true
time and names the old holder, not whoever met the row.

**Release.** Moving the card to the done column or archiving it releases the claim, with the reason
recorded. So does the holder leaving the workspace.

## Token counts

A card shows what it cost at least: the tokens Claude Code used while it held the card, at Anthropic's
public API prices. Punaise can't check a count, so it feeds no limit, alert, order or comparison.

**Counting.** The Claude Code plugin (`plugins/punaise/README.md`) counts what its session uses after a
claim answered with `report_usage: true`, and sends running totals through the MCP tool of that name.
The tool is hidden from the model in the clients that honour its `visibility`, Claude Code included. In
another one, a model with the grant could send made-up totals for its own claim.

**Not counted.** A card claimed through the claude.ai connector is not measured in a cloud thread, where
the connector refuses the hidden tool before the call reaches Punaise, or in the desktop app's Code tab,
which withholds it. The Code tab part is read in the app's code and not verified: claiming a card there
through the connector, with the box ticked, then looking at its cost would settle it. The same card is
counted when it is claimed through the plugin, in a session on the person's computer.

**Storing.** A claim made by a client with the `report_usage` grant opens a row in `claim_usage`; a
claim on the web, or without the grant, opens none, so it stores nothing. `report_usage()` takes totals
from that claim's person and client only:

- each count keeps the larger of the stored and the sent one, so a repeat, a late report or a rewound
  session does no harm;
- once the claim has ended, by its session, on the web or by running out, it refuses later totals and
  says how long ago that was; for ten minutes it still takes the claim's last ones, sent as `closing`;
- at most 8 models, and whole counts up to five billion;
- every other refusal is the same `false`, which says nothing about someone else's claim.

When a claim ends without its session, the plugin sends its totals as they stood at that moment, so the
only work after an end that can count is what a subagent finishes while the answer to the session's own
release is on its way.

A report writes no activity row and doesn't renew the claim: one a minute would bury the card's history.
`delete_my_usage()` writes none either.

**Reading.** `card_costs(workspace)` gives members on the web one entry per card and model, archived cards
included, with days instead of times and no person, client or claim. That blurs who used which model
and doesn't hide it: the activity names whoever claimed the card.

**Pricing.** Only tokens are stored. `src/domain/prices.ts` holds the prices with the day each took
effect, and an amount takes the lowest in force between the claims' first and last day. A new price is a
new entry, so old cards keep their figure. A model with no price shows its tokens and stays out of the
estimate. Amounts are cut to the cent, never rounded up.

Until one card of the workspace is measured, no cost shows anywhere. When the counts have never been read
because the read fails, nobody knows which case it is: the open card and the Milestones sheet say "Costs,
if any, could not load." with a way to try again. A later read that fails keeps the last costs.

## Dependencies

A row says that one card waits on another. It is open while the blocker is live and outside the done
column. One view, `card_dependency_state`, holds that definition for the board, the tools and
`next_card`.

**No loops.** Adding a link takes one advisory lock per workspace, then walks what the blocker already
waits on, and refuses if it reaches the waiting card. The lock comes first so that two links that
would close a loop together can't both pass. The guard refuses to run outside read committed, where
the walk could miss a link just committed.

**Ready.** When a blocker moves to Done, is archived, is unlinked or is deleted, each card that waited
on it is checked under an advisory lock of its own. If nothing open is left, one `card.ready` row is
written. Two blockers closing at once give one row, never two and never none. Changing which column
is done writes none.

**Known race.** A link added while the last blocker closes can leave a `card.ready` row on a card that
waits again. The card's state is always read live, so only the trace is off.

**Deleting a card** removes its links first, while its title can still be named on the cards that
remain.

## Lock order

A new path that locks more than one of these keeps this order, or it can deadlock:

1. the moved card and its target column's cards, in id order;
2. `punaise.checklist:<card>`, held by the done check and by adding, removing, ticking or unticking an
   item; while holding it,
   take nothing stronger than `key share` on that card;
3. `punaise.ready:<card>`, in id order;
4. the `claim_usage` rows of claims that end or whose counts are deleted, in claim id order.

`punaise.dependency:<workspace>` is taken only when adding a link, and `punaise.claim:<card>` only by
`next_card`, which never waits for it.

## Activity

Triggers write it, so a call straight to PostgREST leaves the same trace as the app. Token counts are the one
write that leaves no row ("Token counts"). The actor and
the client come from the token. `activity.source` is `github` for what the GitHub App does, with no
actor.

| Subject | Kinds |
| --- | --- |
| Cards | `card.created`, `card.moved`, `card.reordered`, `card.edited`, `card.archived`, `card.restored`, `card.deleted`, `card.blocked`, `card.unblocked`, `card.block_reason_changed`, `card.priority_changed`, `card.due_changed`, `card.assigned`, `card.label_added`, `card.label_removed`, `card.milestone_set` |
| Dependencies | `card.dependency_added`, `card.dependency_removed`, `card.ready` |
| Claims | `card.claimed`, `card.claim_released`, `card.claim_taken_over`, `card.claim_expired` |
| Checklist and criteria | `checklist.item_added`, `item_checked`, `item_unchecked`, `item_edited`, `item_moved`, `item_removed`, `checklist.evidence_changed` |
| Comments, handoffs and links | `comment.added`, `link.added`, `link.removed` |
| Columns | `column.created`, `renamed`, `moved`, `deleted`, `done_set`, `done_cleared`, `ready_set`, `ready_cleared` |
| Labels | `label.created`, `changed`, `deleted` |
| Milestones | `milestone.created`, `changed`, `moved`, `closed`, `reopened`, `deleted` |
| Workspace | `workspace.created`, `workspace.renamed`, `workspace.repository_changed`, `member.deleted`, `owner.changed`, `github.installation_linked`, `installation_unlinked`, `installation_removed` |

Notifications read this table (`private.notifications`), under two partial indexes whose list of
kinds must match the function word for word. A new kind that notifies changes all three.

`workspace.created`, `workspace.renamed` and `workspace.repository_changed` make the History list in the
workspace's settings, its 50 latest, for every member. A workspace with no `workspace.created` row shows
its creation date alone.

## Limits

| What | At most |
| --- | --- |
| Workspaces one client opened for a person, and that still exist | 20 |
| Columns, labels, milestones per workspace | 20, 50, 50 |
| Labels per card | 10 |
| Checklist items, acceptance criteria per card | 100, 20 |
| Cards one card waits on | 20 |

## Adding a kind of link

Only pull requests are links. The `link_kind` enum already names issues, branches and commits, so
another kind is one migration, which replaces `card_links_kind_supported`, `card_links_ref_valid` and
`private.github_url`, and a case in `src/domain/github-link.ts`. Text read as a pull request stays
one: nothing rewrites a stored link's kind.
