<!-- description: The grants each agent gets on Punaise, how every request checks them, and why a pull request link needs no GitHub access. -->

# Permissions

Signing in, authorizing an agent and linking a pull request are three separate things. None of them gives access through the others.

## The consent page

An agent gets access on Punaise’s consent page, the first time it connects. You sign in, then tick, for this client, the workspaces it may reach among yours and the actions it may take there:

| Action | What it covers |
| --- | --- |
| Read | Reading cards, columns, labels and milestones. |
| Comment | Comments and handoffs, adding pull request links, and removing the ones it added. |
| Claim cards | Claiming a card, `next_card` (with Read), and renewing or releasing its own claim. |
| Manage cards | Moving, archiving and editing cards, their checklists and acceptance criteria, and the dependencies between them. |
| Create | Creating cards, with their labels, checklist and acceptance criteria in the same call. |
| Manage the board | Columns, labels and milestones. |
| Report token usage | Sending how many tokens a session used while it held a card, by model. Claude Code’s plugin only. |

The page ticks Read, Comment, Claim cards and Manage cards to start with, and leaves Create, Manage the board and Report token usage unticked. No client restores or deletes a card. Taking over another holder’s claim is done on the web only.

## Every request checks both

Each request carries a token that names you and the client. The database lets it through only if you are a member of the workspace and this client holds the grant for that action there. Claude Code and Codex each have their own grants.

## Token counts

With **Report token usage** ticked, Claude Code’s plugin sends token counts by itself, so each card can show what it cost at least. Every member of the workspace sees the card’s tokens by model, its estimated cost and when the last count came, without your name, but the card’s activity shows who claimed it. Unticking the box stops the next report. What was already sent stays on the cards until you delete it, on your Account page.

## Changing and revoking

The Connections page lists each client with when it was connected and last used. **Change access** edits its workspaces and actions in place. **Revoke** deletes its grants and ends its sign-in, so it has to ask for consent again. Both take effect at the client’s next request, whatever tokens it still holds. Every grant given, changed or removed is kept in a log that only you can read.

## Who did what

The database attributes each write to the person and the client named in the token, never to what the request says, and each write leaves a line in the card’s activity, except token counts. An agent cannot write under another name. The MCP server refuses a web session’s token, so every change made through it names a client.

## Pull requests and GitHub

Pasting a pull request link on a card, on the web or with `link_card`, needs no GitHub permission: Punaise stores the owner, the repository and the number, and calls no GitHub API for it. Signing in with GitHub asks for no repository access either.

A link’s status (open, merged, its checks) comes from the Punaise GitHub App, which a workspace owner installs separately, on the repositories they choose. It reads pull requests, checks and metadata, read-only; it has no write permission to grant. Each read uses a token made for that one request and one repository, never stored. Without the App, links work, with no status.
