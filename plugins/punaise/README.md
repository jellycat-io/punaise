# Punaise for Claude Code

Connects Claude Code to [Punaise](https://punaise.jellycat.fr), a corkboard for software projects.

- **The MCP server**, `https://punaise.jellycat.fr/mcp`: sign in with `/mcp`, then tick the
  workspaces and actions Claude Code gets.
- **`/punaise:pickup`** reads a card as the brief for a session, and **`/punaise:handoff`** writes
  back where it stands.
- **Card costs**, off until you tick *Report token usage* for Claude Code in Punaise's Connections.

## Card costs

With the box ticked, the plugin counts the tokens Claude Code uses while the session holds a card,
subagents included, and sends the running totals to Punaise: at most once a minute, at the end of a
turn, and when the claim ends. The card then shows what it cost at least.

- **It sends** the claim's id, the model names and the token counts. Nothing you wrote, no answer,
  no file name, no path.
- **It asks no permission each time.** The plugin makes this one call itself, so permission prompts,
  rules and auto mode do not apply to it. Claude cannot use the tool. After a compaction, Claude
  Code's summary can name it.
- **It never gets in the way.** It changes none of Claude's calls, and no turn waits for its own,
  except in a run no app shows (`claude -p`), whose turns end up to three seconds later. A report
  that fails is silent, and the next round carries the same totals or larger ones.
- **It counts for the session that claimed the card**, everything that session does while it holds
  it. With two cards held, each reply counts once, for the last one claimed. After a rewind to
  before the claim it stops counting. When the claim ends on the web, or by running out, the work
  done since is left out. The one thing after an end that can count is what a subagent finishes while
  the answer to the session's own release is on its way.
- **It needs** Claude Code 2.1.287, or 2.1.286 in the desktop app, and a server whose name contains
  `punaise`, as this plugin's own does: it listens to no other, and trusts one with that name. It
  does not run in a desktop WSL session, in an SSH session when installed only locally, or where an
  organization turns mods off. A card taken with `next_card` whose text is too long for Claude Code
  to show Claude whole is not counted either. Those cards say "Not measured".
- **It does not count a card claimed through the claude.ai connector** in a cloud thread, where the
  tool that takes the counts is refused before it reaches Punaise, or in the desktop app's Code tab,
  whose code withholds that tool (read in the code, not tested). Claim the card through this plugin,
  in a session on your computer.

Untick the box to stop at the next report. *Delete my counts*, on Punaise's Account page, removes
what was sent. [Privacy](https://punaise.jellycat.fr/privacy).

## Working on it

`hooks/counting.ts` holds the rules as plain functions, tested by the repository's
`tests/plugin.test.ts`. `hooks/register.ts` connects them to Claude Code, and `bun run test:plugin`
validates the plugin and runs `tests/` in the installed Claude Code. CI runs it in a pinned version, so
run it here after each Claude Code update, since the hooks it relies on are young. The test kit cannot
rewind: to check that by hand, claim a card, rewind to a point after the claim, go on, and see that the
card's count never drops.
