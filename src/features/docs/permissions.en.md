<!-- description: The grants each agent gets on Punaise, how every request checks them, and why a pull request link needs no GitHub access. -->

# Permissions

Signing in, authorizing an agent and linking a pull request are three separate things. None of them gives access through the others.

## The consent page

An agent gets access on Punaise’s consent page, the first time it connects. You sign in, then tick, for this client, the workspaces it may reach among yours, the actions it may take there, and whether it may create workspaces:

| Action | What it covers |
| --- | --- |
| Read | Reading cards, columns, labels and milestones. |
| Comment | Comments and handoffs, adding pull request links, and removing the ones it added. |
| Claim cards | Claiming a card, `next_card` (with Read), and renewing or releasing its own claim. |
| Manage cards | Moving, archiving and editing cards, their checklists and acceptance criteria, and the dependencies between them. |
| Create | Creating cards, with their labels, checklist and acceptance criteria in the same call. |
| Manage the board | Columns, labels and milestones. |
| Manage the workspace | Renaming the workspace, and setting or clearing its GitHub repository. Only where you are an owner. |
| Report token usage | Sending how many tokens a session used while it held a card, by model. Claude Code’s plugin only. |

The page ticks Read, Comment, Claim cards and Manage cards to start with, and leaves Create, Manage the board, Manage the workspace, Report token usage and Create workspaces unticked. No client restores or deletes a card, deletes a workspace, links the GitHub App or touches members. Taking over another holder’s claim is done on the web only.

## Creating workspaces

**Create workspaces** is a permission on your account, not on one workspace. With it, an agent opens a workspace in your name, with its GitHub repository if it has one, and you are its owner. In that workspace it gets seven actions at once:

- Read
- Comment
- Claim cards
- Manage cards
- Create
- Manage the board
- Manage the workspace

It never gets Report token usage that way. You can change or remove the seven on the Connections page.

An agent cannot use the name of a workspace you already have. It can have opened at most 20 that still exist; deleting one frees a place. Unticking the box stops new workspaces, and those it opened keep their access until you untick that too.

A workspace’s settings show its history: who created it, renamed it or changed its repository, and through which client.

## Every request checks both

Each request carries a token that names you and the client. The database lets it through only if you are a member of the workspace and this client holds the grant for that action there. To create a workspace, it checks the permission on your account. Claude Code and Codex each have their own grants.

## Token counts

With **Report token usage** ticked, Claude Code’s plugin sends token counts by itself, so each card can show what it cost at least. Every member of the workspace sees the card’s tokens by model, its estimated cost and when the last count came, without your name, but the card’s activity shows who claimed it. Unticking the box stops the next report. What was already sent stays on the cards until you delete it, on your Account page.

## Changing and revoking

The Connections page lists each client with when it was connected and last used. **Change access** edits its workspaces and actions in place, and whether it may create workspaces. **Revoke** deletes its grants and ends its sign-in, so it has to ask for consent again. Both take effect at the client’s next request, whatever tokens it still holds. Every grant given, changed or removed is kept in a log that only you can read.

## Who did what

The database attributes each write to the person and the client named in the token, never to what the request says, and each write leaves a line in the workspace’s activity, except token counts. An agent cannot write under another name. The MCP server refuses a web session’s token, so every change made through it names a client.

## Pull requests and GitHub

Pasting a pull request link on a card, on the web or with `link_card`, needs no GitHub permission: Punaise stores the owner, the repository and the number, and calls no GitHub API for it. Signing in with GitHub asks for no repository access either.

A link’s status (open, merged, its checks) comes from the Punaise GitHub App, which a workspace owner installs separately, on the repositories they choose. It reads pull requests, checks and metadata, read-only; it has no write permission to grant. Each read uses a token made for that one request and one repository, never stored. Without the App, links work, with no status.
