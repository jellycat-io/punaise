# Who can reach what

Four things look alike and are kept apart, because each answers a different question and is taken back
on its own:

| Access | Answers | Taken back by |
| --- | --- | --- |
| Signing in | who you are | signing out, or deleting the account |
| Authorizing an MCP client | what Claude Code or Codex may do as you | Revoke, on Connections |
| Linking a pull request | which pull request a card points at | removing the link |
| Linking the GitHub App | which repositories a workspace reads the status of | Disconnect, in the workspace's settings |

## 1. Signing in: who you are

Supabase Auth, with GitHub first and an email link as the other way in. It gives the browser a session
whose token holds your user id and no `client_id`, which the policies read as "the web app, acting as
this person".

- GitHub sign-in asks only for your public profile and email. It gives Punaise no repository access.
- The provider only proves who you are. What you see comes from `memberships`, keyed by your user id,
  so another provider would lead to the same account and the same permissions.

## 2. An MCP client: what a tool may do as you

Claude Code and Codex are OAuth 2.1 clients of Supabase's OAuth server. The MCP server is the resource
they ask for. On the first connection:

1. The client calls `/mcp` with no token. The server answers 401 and says where its metadata is.
2. The client reads it, finds the authorization server and registers itself. It now has a `client_id`.
3. It opens the browser on Punaise's consent page (`/oauth/consent`). You sign in if needed, then tick
   which workspaces it may reach and what it may do there, and whether it may create others.
4. The page writes your choices to `mcp_grants` and `mcp_account_grants`, then approves. The client
   exchanges its code (with PKCE) for a token that carries both your user id and its own `client_id`.

Every query then runs with that token. `private.can(workspace, action)` asks for both: you are a
member, and this client holds a grant for that workspace and action. Each client has its own grants.

| Grant | Lets the client | Ticked at first |
| --- | --- | --- |
| `read` | read boards, cards, comments and history | yes |
| `create` | pin cards, with their fields | no |
| `comment` | comment, hand off, add pull request links and remove its own | yes |
| `claim` | claim a card, renew and release its own claim | yes |
| `manage_cards` | edit, move and archive cards, with their checklist, criteria, labels and dependencies | yes |
| `manage_board` | change columns, the label palette and milestones | no |
| `manage_workspace` | rename the workspace and set or clear its repository, where you are an owner | no |
| `report_usage` | send the token counts of a claim it holds, which Claude Code's plugin does by itself | no |

Every tool also needs `read`, except those that claim a named card, renew a claim or release one,
because the others read the card or the board first. `report_usage` needs only its own grant. No client
restores or deletes a card, deletes a milestone, takes over someone else's claim, deletes a workspace,
links the GitHub App or touches members. `docs/board.md` has the full table.

**Creating workspaces** is a permission on your account rather than on a workspace, since there is no
workspace yet to hold it: `create_workspaces`, in `mcp_account_grants`, off at first. With it, a client opens
a workspace in your name, with its repository if it has one.

- You own the workspace. The client gets `read`, `create`, `comment`, `claim`, `manage_cards` and
  `manage_board` there, written by the database in the same transaction, and never `manage_workspace` nor
  `report_usage`. You take them back in Connections like any other.
- A client can't reuse the name of a workspace you already have, whatever its case, its spaces or its invisible
  characters. Otherwise it could open a copy of a board it has no access to and send another agent there.
- A client may have opened 20 workspaces that still exist. Deleting one frees a place.
- Taking the permission away stops new workspaces. Those it opened keep their own grants until you change
  them.

**Changing it.** Connections lists each client, when it was connected and when it was last used. You can
change its grants there, on the web only and for workspaces you belong to. Whatever you take away stops
working at its next query.

**Revoking** deletes the grants and the permission on your account, which cuts the client off at its next
query whatever tokens it holds, then ends Supabase's consent so its refresh token dies too.

**The trail.** Each grant given, changed or removed leaves a row in `grant_audit`, which only you can
read. Grants that go with their deleted workspace leave none. The MCP server refuses a web-session token, so every change made over MCP names a client.

**"Claude.ai or Desktop"** shows beside a client only when every one of its redirect addresses is
Claude.ai's own callback. Any other client's name is whatever it registered.

**No password.** An MCP token is also one that Supabase's account API recognizes. Supabase refuses it
there, and a trigger on `auth.users` drops every password hash before it is stored, so a client could
not leave itself a way back in.

## 3. A pull request on a card: a pointer

Pasting a pull request's address stores its owner, repository and number (`card_links`). The address
is rebuilt from those parts, and Postgres checks them, so a direct write can't point at another host.
Issues, branches and commits are refused.

It needs no GitHub permission, and nothing to do with how you signed in. By itself a link makes Punaise
call nothing on GitHub.

- On the web, any member adds a link and removes any.
- An MCP client needs `comment`. It removes only the links it added, for the same person.

A workspace's repository (`owner/name`, set by an owner) is a pointer of the same kind.

## 4. The GitHub App: live status

The App shows each linked pull request's state and checks. `docs/github-app.md` explains how it works.

- **What it reads:** pull requests, checks and metadata, on the repositories its installer picked. It
  has no write permission.
- **Who links it:** a workspace owner, on the web, and only repositories that GitHub says their own
  account can reach. When they leave the workspace, those links go.
- **How it writes:** through database functions that ask for a secret of their own. They touch
  the App's tables, a link's repository id and the workspace's activity, and nothing else. No server holds a service-role key.
- **Who sees the status:** whoever can read the card, for a repository its workspace links.

Without the App, links work and show no status.
