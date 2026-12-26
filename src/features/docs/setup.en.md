<!-- description: How to connect Claude Code or Codex to Punaise’s MCP server and hand it its first card. -->

# Connect your agent

Punaise’s MCP server is `https://punaise.jellycat.fr/mcp`. Claude Code and Codex are the verified clients. Each connects once, then works on the cards of the workspaces you let it reach. Punaise runs no model: your agents keep the Claude or ChatGPT subscription you already have.

New accounts are closed for now, so these steps need an existing account.

## Claude Code

Install the plugin. It connects the server and adds two skills.

```text
/plugin marketplace add jellycat-io/punaise
/plugin install punaise@punaise
```

Then run `/mcp`, pick `plugin:punaise:punaise` and sign in. Claude Code keeps one server per address: if you already added a `punaise` server by hand, it uses that one, and the skills work with it.

- `/punaise:pickup <card link or id>` reads the card, says what done means and where to start. Run with no card, it offers to claim the next ready one.
- `/punaise:handoff` ticks the acceptance criteria the work meets, with evidence, and posts a handoff for the next session.

**Card costs.** Tick *Report token usage* for Claude Code in Connections, and each card shows what it cost at least. Only the session that claimed the card is counted, and everything it does while it holds the card counts. The plugin sends token counts and model names by itself, without asking each time, and nothing you wrote. It needs Claude Code 2.1.287, or 2.1.286 in the desktop app. A card claimed through the claude.ai connector is not counted in a cloud thread, and probably not in the desktop app’s Code tab either: claim it through the plugin, in a session on your computer.

To add the server without the skills:

```bash
claude mcp add --transport http punaise https://punaise.jellycat.fr/mcp
```

## Codex

Add the server to `~/.codex/config.toml`:

```toml
[mcp_servers.punaise]
url = "https://punaise.jellycat.fr/mcp"
```

Then sign in with `codex mcp login punaise`.

## The first call

The first time a client reaches the server, it opens Punaise’s consent page in your browser. Sign in, then tick the workspaces and the actions this client gets. Each client gets its own grants: what you give Claude Code says nothing about Codex. What each action covers is on [Permissions](/docs/permissions).

## Give it a card

- **A card you choose.** Open it and choose **Hand to agent**: copy the text for Claude Code or Codex, or open a session with it typed in, ready for you to send. The Claude Code command needs the plugin. For Codex, add your project’s folder to the app first, and check the project shown before you send.
- **The next card.** Ask for the next one. `next_card` claims the top card of the board’s ready column, by priority, due date and board order, and skips cards that are blocked, already claimed, waiting on another card or assigned to someone else.

A claim lasts four hours, and the session’s own writes on the card renew it. Moving the card to the done column or archiving it releases the claim.

Before the session stops, ask it to hand off (in Claude Code, `/punaise:handoff`). The next session, in either client, starts from that handoff.
