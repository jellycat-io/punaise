# Punaise

A digital corkboard for software projects built with AI. Pin a card, move it across columns, and
hand a task to a fresh Claude Code or Codex session through MCP: the card is the whole context.

The code is public as a portfolio piece and is not licensed for reuse: all rights reserved.
Security reports: `SECURITY.md`.

## Run it

```bash
bun install
cp .env.example .env                    # local Supabase values
supabase start                          # Postgres, Auth (+ OAuth server), Realtime, Mailpit
bun run dev                             # the board: http://127.0.0.1:5199
bun run mcp                             # the MCP server: http://127.0.0.1:8787/mcp
```

GitHub sign-in needs a GitHub OAuth App (callback `http://127.0.0.1:54321/auth/v1/callback`, no
extra scopes) with its id and secret in `supabase/.env` (see `supabase/.env.example`), then
`supabase stop && supabase start`. Without it, use the magic link; the emails land in Mailpit at
http://127.0.0.1:54324.

## Connect a client

Claude Code reads `.mcp.json` in this folder; run `/mcp` and pick `punaise` to authorize it.
Elsewhere:

```bash
claude mcp add --transport http punaise http://127.0.0.1:8787/mcp
```

Codex, in `~/.codex/config.toml`, then `codex mcp login punaise`:

```toml
[mcp_servers.punaise]
url = "http://127.0.0.1:8787/mcp"
```

Each client opens the consent page once: tick the workspaces and actions it gets. Connections in
the app lists and revokes them. How the three kinds of access differ: `docs/auth.md`. How to follow
one request through every hop: `docs/debugging.md`.

Tools: `list_workspaces` (with each workspace's GitHub repository, when its owner named one), `list_cards` and `search_cards` (both with the board's filters and sort), `read_card` (with the card's pull request
links and checklist), `create_card` (with any of the card's fields and a checklist), `comment_on_card` (with an optional structured `handoff`, whose pull request
URLs are also pinned to the card), `link_card` and `unlink_card` (a full GitHub pull request URL; only pull requests for now, and not
the short `owner/repo#12`), `move_card`, `update_card` (a card's title, description, priority, due date, assignee, block and labels), `add_checklist_item`, `update_checklist_item`, `remove_checklist_item` and `archive_card` (under the `manage_cards` grant; no tool deletes a card), `create_column`, `update_column` (rename, or mark the done column), `move_column`, `delete_column` (an empty column only), `create_label`, `update_label` and `delete_label` (under the `manage_board` grant). Every tool that takes a card takes its id or its board link.
Linking needs the `comment` grant and no GitHub permission: Punaise stores the URL's parts and
calls no GitHub API.

## Check

```bash
bun run check        # oxlint, prettier, tsc, unit tests, build
bun run test:db      # the access rules and the MCP flow against local Supabase
bun run db:types     # regenerate src/db/database.types.ts after a migration
```

## Acceptance test (V1)

Sign in with GitHub and create a Marrow card in the browser. Claude Code reads it through MCP and
records what changed, what was decided, the branch or PR, and the next step. A fresh Codex
session, given only the card link, explains where to pick up and updates the same card. The board
shows both clients' changes, and neither client can reach a workspace it was not granted.

## Map

| Folder | What it holds |
| --- | --- |
| `src/app/` | the shell: routes, navigation, session, the sidebar and account menu |
| `src/features/` | screens: sign-in, workspaces, board and card panel with its activity trace, notifications, the ⌘K command palette and shortcuts sheet, OAuth consent, connections, account, privacy and legal notices |
| `src/db/` | the board queries shared by the web and MCP, generated database types |
| `src/domain/` | pure rules: GitHub links and repositories, handoff format, card filters, palette commands, shortcuts, activity runs |
| `src/components/ui/` | shadcn/ui parts |
| `server/` | the MCP server (`mcp.ts`) and its local entry (`dev.ts`) |
| `api/` | Vercel's entry for the MCP server |
| `build/` | build-time code: the Content-Security-Policy written into `index.html` |
| `supabase/` | local config and migrations (schema, RLS, triggers) |
| `scripts/` | `mcp-client.ts`, the debugging MCP client |
| `tests/` | unit tests; `integration/` needs local Supabase |
| `docs/` | auth model, personal data (`privacy.md`), debugging guide, decisions |
| `harness/` | vendored harness tools (edited in the harness repository) |
