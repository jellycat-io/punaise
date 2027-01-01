# Changelog

What changed in Punaise, by version. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html); `docs/decisions.md`, "Tests and releases",
says when each number moves.

## [Unreleased]

## [0.5.1] - 2027-01-01

### Fixed

- A card released just as it enters another element lands where it is dropped. It could go back to its
  place, as seen in WebKit's engine.
- A column takes over a file dragged from outside as it enters, not only as it moves, so that a release
  right then doesn't open the file in place of the board.

## [0.5.0] - 2027-01-01

### Changed

- The board's Filter menu is six rows, each opening its own list, and ticking no longer closes it. Labels
  and milestones can be searched.
- Filter by several milestones at once, "No milestone" included, as with labels. Links already shared keep
  working.
- The language switch is in the header, beside the theme, on pages without an account menu, and no longer
  in the footer.

## [0.4.1] - 2027-01-01

### Changed

- An agent can also rename a workspace it opens and change its repository, without a second box to tick.
  You can take that back in Connections. This goes for agents already allowed to create workspaces too;
  the workspaces they already opened keep the access they have.

## [0.4.0] - 2027-01-01

### Added

- An agent can open a workspace for you, with its GitHub repository, once you tick "Create workspaces" for
  it. It can work there at once, and you can change that in Connections. At most 20 per agent, and never
  under a name you already use.
- An agent can rename a workspace you own and set or clear its repository, once you tick "Manage the
  workspace" there. Both boxes start unticked, and agents already connected gain nothing by themselves.
- A workspace's settings show its history: who created it, renamed it or changed its repository, and
  through which agent.
- The sidebar shows a workspace created or renamed elsewhere without a page reload.
- The consent page says when the agent already has access, which authorizing again replaces.

### Fixed

- Deleting an account while one of its agents is creating a workspace no longer leaves that workspace
  behind with no owner.

## [0.3.2] - 2026-12-28

### Fixed

- A board you leave and come back to shows what changed meanwhile, without a page reload.
- A board and the notifications no longer miss what is written in the seconds before live updates start.

## [0.3.1] - 2026-12-26

### Changed

- A card an agent is working on has a thick coloured left edge on the board, and is tinted for a moment
  when the agent claims it or writes to it, at most once in 30 seconds. The dot beside the agent's name no
  longer pulses there.
- When token costs have never been read because the read fails, the open card and the Milestones sheet say
  so and offer to try again, instead of hiding them.
- The setup page and the plugin's README say that a card claimed through the claude.ai connector is not
  counted in a cloud thread, and probably not in the desktop app's Code tab either.

## [0.3.0] - 2026-12-26

### Added

- What a card cost at least, estimated at Anthropic's public API prices from the tokens Claude Code used
  while it held the card, with totals for each milestone and the whole board. Off until you tick "Report
  token usage" for a client, and "Delete my counts" on the Account page removes what was sent.
- The Claude Code plugin, 0.3.0, counts those tokens and sends them by itself.

### Changed

- `move_card` and `archive_card` say which claim they released.
- The `pickup` skill, `claim_card` and `next_card` say to claim from the session that does the work.

## [0.2.0] - 2026-12-25

### Added

**For agents**

- Claims, so two sessions never take the same card. A claim lasts four hours, is renewed by the
  holder's own writes, and can be taken over on the web. New tools: `next_card`, `claim_card`,
  `renew_claim` and `release_card`, under a new `claim` grant.
- Acceptance criteria on a card, each met with a note or a link as evidence. An agent can't move a card
  to the done column with one unmet, unless it forces the move, which is recorded.
- Dependencies: a card waits on others, never in a loop, and says so when nothing blocks it anymore.
  New tools: `add_dependency` and `remove_dependency`.
- Pull request links, from the web, with `link_card` and `unlink_card`, or in a handoff.
- Tools to edit and archive cards, and to manage checklists, columns, labels and milestones.
- A Claude Code plugin with two skills, `pickup` and `handoff`.
- "Hand to agent" on a card: copy a prompt for Claude Code or Codex, or open a session with it typed in.

**On the board**

- Columns of your own, with one marked done and one marked ready.
- Blocked cards, priorities, due dates, assignees, labels, milestones and checklists.
- Filter and sort, kept in the address, and the same filters over MCP.
- Reordering by drag, by keyboard or from the card.
- A sign on a card while an agent works on it, and "quiet" after an hour without activity.
- Live state and checks on pull request links, through a read-only GitHub App a workspace owner links.
- Archiving, with undo, and deleting for good.
- Notifications about the cards you created or are assigned.
- A command palette (⌘K) and a list of shortcuts (`?`).

**In the app**

- A landing page, and public pages on setting up an agent and on permissions.
- French, for everything but what agents read.
- A sidebar with your workspaces, and settings to rename or delete one or name its GitHub repository.
- Connections lets you change a client's grants in place, and shows when each was last used.
- A line that says when live updates pause, and a clear page for a wrong address or a failed load.

### Changed

- **Breaking for MCP clients:** the `move` grant is now `manage_cards` and covers editing cards too.
  Grants already given carry over. `list_workspaces` returns each column with its id and marks, instead
  of its name alone.
- The open card is a sheet over the board, in two columns on a wide screen.
- One violet in both themes, on neutral greys, with every colour pair measured for WCAG 2.2 AA.

### Fixed

- An addition tried again after a lost answer never adds the same thing twice.
- A request that never answers fails after 30 seconds, and a session that can't refresh waits and
  reconnects.
- Checkboxes on the consent page are named for screen readers, and a tile's button is named by its
  title.
- A board with a long column no longer scrolls into blank space.
- The privacy notice says what the data export leaves out, where GitHub pictures load, what the error logs
  can hold and what the browser stores.
- The MCP server gives clients the app's version, instead of `0.0.0`.
- A tile's text for screen readers names the pull request its state belongs to, and reads correctly in
  French.

### Security

- No password hash is ever stored, so an MCP client can't leave itself a way to sign in.
- New accounts are closed on the public site.

## [0.1.0] - 2026-12-20

The first version: a card handed from Claude Code to Codex through MCP, tested with both.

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

[Unreleased]: https://github.com/jellycat-io/punaise/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/jellycat-io/punaise/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/jellycat-io/punaise/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/jellycat-io/punaise/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/jellycat-io/punaise/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/jellycat-io/punaise/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/jellycat-io/punaise/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/jellycat-io/punaise/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/jellycat-io/punaise/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/jellycat-io/punaise/releases/tag/v0.1.0
