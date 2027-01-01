# Punaise

A shared board for coding agents. Claude Code and Codex pick up a card, work against its acceptance
criteria, and leave a handoff on it, so the next session can carry on without the old chat.

It works like a small Trello for people, and as an MCP server for agents. It is live at
[punaise.jellycat.fr](https://punaise.jellycat.fr), in English and French. New accounts are closed for
now; the landing page shows how it works.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" width="1024" alt="A Punaise board named Stargate Command with four columns: Backlog, Ready, In progress and Done. In In progress, the card “Check GDO codes before the iris opens” says “Claude Code is working”, with two of three acceptance criteria met and pull request 214 linked.">
</picture>

The board in the picture is made up.

## How it works

- **A card holds what a session needs:** a description, acceptance criteria, a checklist, pull request
  links, and the handoffs left by earlier sessions.
- **An agent claims a card before it starts,** so two sessions never take the same one. The claim runs
  out by itself if the session dies.
- **Done is checked.** An agent can't move a card to Done while a criterion is unmet, unless it says it is
  forcing the move, which the card records.
- **Every change has an author:** the person, and the client they used.
- **Each agent gets its own permissions,** per workspace and per action, and you can take them back.

```mermaid
flowchart LR
  person([You]) --> web["Web app<br/>React, on Vercel"]
  agent([Claude Code or Codex]) --> mcp["MCP server<br/>api/mcp.ts, on Vercel"]
  hub([GitHub]) -- signed webhook --> app["GitHub App routes<br/>api/github.ts, on Vercel"]

  web --> board["src/db/<br/>one query layer"]
  mcp --> board
  board -- the caller's own token --> pg[("Postgres on Supabase<br/>row-level security,<br/>guard and log triggers")]
  app -- ingest secret --> pg
  pg -- Realtime --> web
```

The access rules live in Postgres and nowhere else. The web app and the MCP server run the same queries
with the caller's own token, and no server holds a key that could skip the rules. Signing in, and giving
an agent access, both go through Supabase Auth, which is also the OAuth server.

## MCP tools

A client gets only the grants its person ticks, for the workspaces they pick. A card is named by its id
or its link.

| Grant | Tools |
| --- | --- |
| `read` | `list_workspaces`, `list_cards`, `search_cards`, `read_card`, `list_milestones` |
| `create` | `create_card` |
| `comment` | `comment_on_card` (also posts a handoff), `link_card`, `unlink_card` |
| `claim` | `next_card`, `claim_card`, `renew_claim`, `release_card` |
| `manage_cards` | `update_card`, `move_card`, `archive_card`, `add_checklist_item`, `update_checklist_item`, `remove_checklist_item`, `add_dependency`, `remove_dependency` |
| `manage_board` | `create_column`, `update_column`, `move_column`, `delete_column`, `create_label`, `update_label`, `delete_label`, `create_milestone`, `update_milestone` |
| `manage_workspace` | `update_workspace`: its name and its repository, where the person is an owner; a client gets it in a workspace it opens |
| `create_workspaces`, on the person's account | `create_workspace` |
| `report_usage` | `report_usage`, for Claude Code's plugin alone: clients that honour the tool's visibility, Claude Code included, hide it from the model |

Every tool also needs `read`, except `claim_card`, `renew_claim`, `release_card`, `create_workspace` and
`report_usage`. No tool deletes a card or a workspace, or touches its members.

To connect an agent, follow [Connect your agent](https://punaise.jellycat.fr/docs/setup). What each grant
covers is on [Permissions](https://punaise.jellycat.fr/docs/permissions). The Claude Code plugin in
`plugins/punaise/` adds two skills, `pickup` and `handoff`, and counts tokens for a card's cost once you
tick the box ([its README](plugins/punaise/README.md)).

## Run it

You need [Bun](https://bun.sh) 1.4.5 or later, the
[Supabase CLI](https://supabase.com/docs/guides/local-development) and Docker.

```bash
bun install
cp .env.example .env    # the local stack's public default keys
supabase start          # Postgres, Auth, Realtime and a local mailbox
bun run dev             # the web app, http://127.0.0.1:5199
bun run mcp             # the MCP server, http://127.0.0.1:8787/mcp
```

Sign in with an email link: the message lands in the local mailbox, at http://127.0.0.1:54324. GitHub
sign-in needs an OAuth App of your own, whose id and secret go in `supabase/.env`
(`supabase/.env.example` says how).

This folder's `.mcp.json` names the local server `punaise-local`. In Claude Code, run `/mcp` and pick it.
[`docs/debugging.md`](docs/debugging.md) follows one request through every step.

## Test it

```bash
bun run check       # lint, format, types, unit and component tests, build
bun run test:db     # the access rules and the MCP flow, on local Supabase
bun run test:e2e    # Playwright with axe, in Chromium, Firefox and WebKit
```

The last two need `supabase start`. Install the browsers once with
`node_modules/.bin/playwright install chromium firefox webkit`. The end-to-end run checks each page it
visits against WCAG 2.2 AA and removes the accounts it made.

GitHub Actions runs all three on every push to `main` and every pull request. It can't cover one thing:
in Safari a click doesn't give a button the focus, but WebKit on Linux does give it. That path is tested
only when the WebKit run happens on a Mac.

After a migration, `bun run db:types` regenerates the database types. The plugin is validated and
tested in Claude Code, which CI pins: `bun run test:plugin` uses the installed one, so run it by hand
after a Claude Code update.

**What the first version proved.** A person creates a card in the browser. Claude Code reads it through
MCP and records what changed, what was decided and the next step. A fresh Codex session, given only the
card's link, says where to pick up and updates the same card. The board shows both clients' changes, and
neither reaches a workspace it wasn't given.

## Folders

| Folder | What it holds |
| --- | --- |
| `src/app/` | the shell: routes, session, sidebar, footer, shortcuts |
| `src/features/` | the screens |
| `src/components/` | shared parts; `ui/` holds shadcn's |
| `src/query/` | the web app's data: queries, writes, live updates |
| `src/db/` | the queries the web app and the MCP server share, and the generated types |
| `src/domain/` | rules with no I/O, such as parsing links or picking blockers |
| `src/i18n/` | the English and French text |
| `src/lib/`, `src/hooks/` | small helpers |
| `server/`, `api/` | the MCP server and the GitHub App's routes, and their Vercel entries |
| `supabase/` | the schema, the access rules and the local stack's settings |
| `build/` | what the build writes into the pages: security policy, titles and previews, docs, version |
| `scripts/` | the debugging MCP client, and the landing page's screenshots |
| `plugins/punaise/` | the Claude Code plugin, listed by `.claude-plugin/marketplace.json` |
| `tests/` | unit tests, `ui/`, `integration/` and `e2e/` |
| `harness/` | commit and check tools, copied from another repository and not edited here |

## Documentation

| File | What it explains |
| --- | --- |
| [`docs/auth.md`](docs/auth.md) | who can reach what: sign-in, agents, links, the GitHub App |
| [`docs/board.md`](docs/board.md) | the board in the database: order, claims, dependencies, criteria |
| [`docs/web.md`](docs/web.md) | the web app: pages, data, languages, screens |
| [`docs/github-app.md`](docs/github-app.md) | live pull request status, and the App's set-up |
| [`docs/decisions.md`](docs/decisions.md) | what was decided, and why |
| [`docs/privacy.md`](docs/privacy.md) | the personal data kept, and for how long |
| [`docs/deploy.md`](docs/deploy.md) | production, step by step |
| [`docs/debugging.md`](docs/debugging.md) | following an MCP request |

[`CHANGELOG.md`](CHANGELOG.md) lists what each version brought. To report a vulnerability, see [`SECURITY.md`](SECURITY.md).

## Licence

There is none: the code is public to be read, and all rights are reserved.
