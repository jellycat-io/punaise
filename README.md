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

## Connect your agent

The site's docs pages say how to connect Claude Code or Codex and what each grant covers:
[Connect your agent](https://punaise.jellycat.fr/docs/setup) and
[Permissions](https://punaise.jellycat.fr/docs/permissions), in French under `/fr/docs/`. Their
source is the Markdown in `src/features/docs/`, rendered at build time by `build/docs.ts` in
shadcn's Typeset styles.

Claude.ai and Claude Desktop take the server as a custom connector added by its URL,
`https://punaise.jellycat.fr/mcp`. Not verified: no one has connected Punaise this way yet.

The plugin is `plugins/punaise/` (the `pickup` and `handoff` skills and the server's `.mcp.json`),
listed by the marketplace in `.claude-plugin/marketplace.json`. It holds Markdown, JSON and one PNG icon,
outside the app's build, type check and lint; `claude plugin validate plugins/punaise --strict`
checks it.

### The local server

This folder's `.mcp.json` names the local MCP server `punaise-local` (`http://127.0.0.1:8787/mcp`,
from `bun run mcp`), so it never clashes with the production `punaise`. In Claude Code, run `/mcp`
and pick `punaise-local` to authorize it. Codex takes the block above as
`[mcp_servers.punaise-local]` with the local URL.

Each client opens the consent page once: tick the workspaces and actions it gets. Connections in
the app lists them, changes what each one may do per workspace in place, and revokes them. How the three kinds of access differ: `docs/auth.md`. How to follow
one request through every hop: `docs/debugging.md`.

Tools: `list_workspaces` (with each workspace's GitHub repository, when its owner named one, and its open milestones), `list_milestones` (with each one's progress), `list_cards` and `search_cards` (both with the board's filters, milestone and "waiting on an open blocker" included, and sort, and each card's `blocked_by`, `blocks` and criteria count), `read_card` (with the card's acceptance criteria and their evidence, pull request
links, checklist and dependencies both ways), `create_card` (with any of the card's fields, a checklist and acceptance criteria), `comment_on_card` (with an optional structured `handoff`, whose pull request
URLs are also pinned to the card), `link_card` and `unlink_card` (a full GitHub pull request URL; only pull requests for now, and not
the short `owner/repo#12`), `move_card` (into the done column only once every acceptance criterion is met, unless `force: true`, which the card records), `update_card` (a card's title, description, priority, due date, assignee, block, labels, milestone, and its acceptance criteria as a whole list, matched by text), `add_checklist_item`, `update_checklist_item` and `remove_checklist_item` (for checklist items and acceptance criteria alike; a met criterion takes evidence: a note, an https link, or both), `add_dependency` and `remove_dependency` (a card waits on another of its workspace, never in a loop, at most 20 blockers; a blocker stays open while it is outside the done column and not archived; both also need `read`) and `archive_card` (under the `manage_cards` grant; no tool deletes a card), `create_column`, `update_column` (rename, or mark the done or ready column), `move_column`, `delete_column` (an empty column only), `create_label`, `update_label`, `delete_label`, `create_milestone` and `update_milestone` (rename, due date, order, close or reopen; under the `manage_board` grant; a milestone is deleted only on the web), and `next_card`, `claim_card`, `renew_claim` and `release_card` under the `claim` grant (`next_card` also needs `read`): `next_card` claims the top card of the ready column (the one named in the call, else the marked one, else one named Ready) by priority, due date and board order, skipping blocked, claimed, waiting and others' cards; a claim lasts 4 hours unless the call says 15 minutes to 12 hours, the holder's own writes on the card renew it, and moving the card to the done column or archiving it releases it. Every tool that takes a card takes its id or its board link.
Linking needs the `comment` grant and no GitHub permission: Punaise stores the URL's parts. Where
a workspace owner has linked the Punaise GitHub App to the repository, each pull request link
shows its state and checks, on the card, the tile and in `read_card` (`docs/plans/github-app.md`,
`docs/auth.md` §3); `link_card` returns the new link with its status when the App reads it within
2 s.

## Check

```bash
bun run check        # oxlint, prettier, tsc, unit tests, component tests, build
bun run test:ui      # component tests alone (Testing Library on happy-dom)
bun run test:db      # the access rules, catalogue guards and the MCP flow against local Supabase
bun run test:e2e     # Playwright with axe against the dev server and local Supabase
bun run db:types     # regenerate src/db/database.types.ts after a migration
```

`test:db` and `test:e2e` need `supabase start` with Mailpit running (the sign-in test reads the
magic link there). It runs in Chromium, Firefox and WebKit, installed once with
`node_modules/.bin/playwright install chromium firefox webkit`. The end-to-end run starts the dev server unless
one is already up on port 5199, scans every page it visits with axe for WCAG 2.2 AA in both
themes, and removes its `@e2e.test` users, their workspaces and its OAuth clients when it ends.

## Acceptance test (V1)

Sign in with GitHub and create a Marrow card in the browser. Claude Code reads it through MCP and
records what changed, what was decided, the branch or PR, and the next step. A fresh Codex
session, given only the card link, explains where to pick up and updates the same card. The board
shows both clients' changes, and neither client can reach a workspace it was not granted.

## Map

| Folder | What it holds |
| --- | --- |
| `src/app/` | the shell: routes, navigation, session, the sidebar and account menu |
| `src/features/` | screens: the landing page, sign-in, the signed-in `/` and workspace settings, board and card panel with its activity trace, notifications, the ⌘K command palette and shortcuts sheet, OAuth consent, connections, account, privacy and legal notices |
| `src/db/` | the board queries shared by the web and MCP, generated database types |
| `src/query/` | the web's server state on TanStack Query: query keys, queries and writes over `src/db/`, the move queue, Realtime |
| `src/lib/`, `src/hooks/` | small web helpers: errors and toasts, the Supabase client, an addition's retry-safe attempt |
| `src/domain/` | pure rules: GitHub links and repositories, handoff format, what an agent is handed, card filters, palette commands, shortcuts, activity runs |
| `src/components/ui/` | shadcn/ui parts |
| `server/` | the MCP server (`mcp.ts`), the GitHub App's routes (`github*.ts`) and their local entry (`dev.ts`) |
| `api/` | Vercel's entries for the MCP server and the GitHub App |
| `build/` | build-time code: the Content-Security-Policy written into `index.html` |
| `supabase/` | local config and migrations (schema, RLS, triggers) |
| `scripts/` | `mcp-client.ts`, the debugging MCP client |
| `tests/` | unit tests; `ui/` component tests; `integration/` needs local Supabase; `e2e/` Playwright flows |
| `docs/` | auth model, personal data (`privacy.md`), debugging guide, decisions |
| `plugins/punaise/` | the Claude Code plugin: the production MCP server and the `pickup` and `handoff` skills; `.claude-plugin/marketplace.json` lists it |
| `harness/` | vendored harness tools (edited in the harness repository) |
