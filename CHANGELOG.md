# Changelog

Every notable change to Punaise. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html); when a version is bumped
is in `docs/decisions.md`, "Versioning".

## [Unreleased]

### Added

- Pull request links on cards: paste a full GitHub pull request URL in the card panel; each link opens GitHub in a new tab, and a tile shows its one PR's number or the count of
  several. Stored as parsed parts with the URL rebuilt from them, checked in Postgres too. Issues,
  branches and commits are refused for now.
- A workspace's GitHub repository: optional, asked for when the workspace is created and changed
  in its settings by an owner, as `owner/name` or its URL; the board header links to it.
  `list_workspaces` returns it. Checked in Postgres too.
- MCP tools `link_card` and `unlink_card`; `read_card` returns the links, and a handoff's pull
  request URLs are pinned to the card as well. Linking is covered by the `comment` grant.
- MCP tool `update_card`: a client edits a card's title and description, attributed to it.
- Columns per workspace: add, rename, reorder (drag the heading, Alt+Left and Alt+Right on its
  menu button, or the menu's Move items) and delete an empty one. Archived cards of a deleted
  column are restored to a column the person picks. A workspace may mark one done column. MCP
  tools `create_column`, `update_column`, `move_column` and `delete_column` under the new
  `manage_board` grant, which the consent page offers unticked.
- Card fields: blocked (with an optional reason), priority, due date and assignee, set in the card
  sheet's Details and shown on the tile; a card in the done column is never overdue. `create_card`
  takes them, `update_card` changes them, and `list_workspaces` lists each workspace's members.
  The data export adds the cards assigned to the person and the activity rows that name them;
  deleting an account unassigns them and removes their id from those rows.
- Labels: a palette per workspace (a name and one of eight colours), kept in the workspace's
  settings by any member, and up to 10 on a card, chosen in the card sheet, where a new one can be
  made too; the tile shows them as chips. MCP tools `create_label`, `update_label` and
  `delete_label` under `manage_board`; `create_card` takes labels, `update_card` adds and removes
  them, and the reading tools return them. The data export adds the labels the person made and put
  on cards.
- Checklists: up to 100 items on a card, added, ticked, edited, reordered (Move up and Move down,
  or Alt+Up and Alt+Down) and removed in the card sheet; the tile shows how many are done. MCP
  tools `add_checklist_item`, `update_checklist_item` and `remove_checklist_item` under
  `manage_cards`; `create_card` takes a checklist, `list_cards` returns each card's done and total,
  `read_card` the items. The data export adds the items the person wrote.
- Filter and sort on the board: a search field, a Filter menu (labels, priority, blocked,
  assignee, due) and a Sort select (manual, priority, due date, last edited), kept in the URL so a
  link, Back and an opened card keep them, with a chip per filter and "5 of 12" column counts.
  Reordering needs Manual sort. MCP `list_cards` and `search_cards` take the same filters
  (`list_cards` the sort too), and `search_cards` matches text the board's way.
- Notifications: a bell in the top bar with the unread count, and a panel listing what others,
  and the person's own MCP clients, did to the cards they created or are assigned (comments,
  handoffs, assignments, moves, blocks, due dates, priorities, archiving, deletion, a finished
  checklist), newest first, live. Opening one opens its card and reads its card's items;
  Mark all read. Also on the ⌘K palette. Web only; the data export adds them.
- Milestones: per workspace, a name, an optional due date, an order and an open or closed state,
  kept in a sheet from the board header with each one's progress; a card carries one, set in its
  sheet and shown on its tile, and the board filters by it. MCP tools `list_milestones`,
  `create_milestone` and `update_milestone` (under `manage_board`); `create_card`, `update_card`
  and the reading tools take and return a card's milestone. A workspace with no milestone and two
  or more labels named like `M1` or `Milestone 2` is offered to convert them.
- Claims: a person or an MCP client claims a card so two sessions never take the same one, for 4
  hours (15 minutes to 12 hours over MCP), renewed by the holder's own writes and released when
  the card reaches the done column or is archived. The tile and the card sheet say who holds it,
  through which client and until when; a member releases or takes over a claim on the web, after
  a confirmation. A workspace may mark one ready column. MCP tools `next_card` (claims the top
  ready card by priority, due date and board order, skipping blocked, claimed and others' cards),
  `claim_card`, `renew_claim` and `release_card`, under the new `claim` grant, which the consent
  page ticks by default; grants given before it gain it only through Change access. The data
  export adds the person's claims.
- The Claude Code plugin's `pickup` picks up the next ready card when none is named, and offers to
  claim a card; `handoff` renews or releases the session's claim.
- The Claude Code plugin (0.2.3) has the display name Punaise and carries the app's mark as its
  icon.
- The Claude Code plugin's skills (0.2.4) say when a tool or field they name is missing that the
  session's tool list is older than the server, and suggest `/reload-plugins` or a fresh session.

### Changed

- Checklist items are dragged by a grip to reorder, with the board's drag; Move up, Move down and
  Remove are in each item's menu instead of three buttons on every row. Alt+Up and Alt+Down still
  move an item.
- `list_workspaces` returns each column as `{id, name, done}` instead of its name alone.
- The `move` grant is now `manage_cards` ("Manage cards"), and it covers editing a card's title
  and description, and now a card's fields too. Grants already given keep working under the new
  name. `manage_board` covers the board's own structure; no existing grant holds it.

### Fixed

- A board with a long column no longer scrolls up and down into blank space: the tiles'
  screen-reader text is positioned inside its column's list, which clips it.
- The consent page's checkboxes are named by their labels for a screen reader: Base UI moves the
  `id` to its hidden input, so each checkbox now points at its label by `aria-labelledby`.

## [0.1.0] - 2026-12-20

The first version: V1's handoff loop, with its acceptance test passed against real Claude Code and
Codex clients.

### Added

- Sign-in with GitHub (no repository scope) or a magic link; password sign-in is refused.
- Workspaces with a board of columns and cards: create, edit, drag between columns, or move one
  by keyboard through the card's Column field, with each move announced.
- A card panel with the description, comments, structured handoffs (what changed, what was
  decided, links, next step) and the card's activity, beside the board from 768 px and a sheet
  below.
- A remote MCP server (Streamable HTTP, stateless) with `list_workspaces`, `list_cards`,
  `search_cards`, `read_card`, `create_card`, `comment_on_card` and `move_card`; the tools that act on
  a card take its id or its board link.
- MCP clients authorize through Supabase's OAuth 2.1 server with dynamic registration and PKCE,
  on Punaise's own consent page, per workspace and per action (read, comment, move, create).
- Access rules in Postgres only: RLS and triggers that stamp the author and client on every
  write and log it, so the board, comments and activity show which client made each change.
- Connections, to list and revoke authorized clients.
- Data export and account deletion, a privacy notice and a legal notice.
- The brand theme in light and dark, with every colour pair measured against WCAG 2.2 AA, and a
  site footer with the version and the build's commit.
- Security headers and a strict Content-Security-Policy written into the built page.

<!-- The links resolve once the owner tags v0.1.0. -->

[Unreleased]: https://github.com/jellycat-io/punaise/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/jellycat-io/punaise/releases/tag/v0.1.0
