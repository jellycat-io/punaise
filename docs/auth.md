# Three kinds of access

Punaise keeps three things apart that look alike, because each answers a different question and
each must be revocable on its own.

## 1. Signing in to the web app: who you are

Supabase Auth, with GitHub as the main way in and an email magic link as fallback. The result is a
Supabase session in the browser: a JWT whose `sub` is your user id and which has no `client_id`
claim. RLS reads that token as "the web app, acting as this user".

- GitHub sign-in asks GitHub for no scope beyond the default (your public profile and email), so
  Punaise gets no repository access from it. The GitHub OAuth App is configured in Supabase, not
  in this code.
- The provider only proves identity. What you can see is decided by `memberships`, keyed by your
  user id, so a later SAML/SSO provider maps onto the same user and the same permissions.

## 2. Authorizing an MCP client: what a tool may do as you

Claude Code and Codex are OAuth 2.1 clients of Supabase's OAuth server; the MCP server is the
protected resource. The flow on first connect:

1. The client calls `POST /mcp` with no token; the server answers `401` with
   `WWW-Authenticate: … resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. The client reads that metadata, finds the authorization server (`<supabase>/auth/v1`), reads its
   metadata, and registers itself (dynamic client registration). It now has a `client_id`.
3. It opens your browser on Supabase's authorize endpoint, which sends you to Punaise's own consent
   page (`/oauth/consent`). You sign in if needed, then tick the workspaces and actions (read,
   create, comment, claim cards, manage cards) this client gets. Comment also covers adding and
   removing GitHub links; manage cards covers moving, archiving and editing cards and adding and removing
   the dependencies between them (with read, as the tools read the card), and no client restores or deletes one. Claim cards covers claiming a card (`claim_card`, and `next_card`, which
   needs read too) and renewing and releasing the client's own claim; it is ticked by default,
   since a claim changes nothing on the card, and a grant given before it existed gains it only
   through Change access. Taking over another holder's claim is done on the web only. Manage the
   board covers the columns (add, rename, reorder, delete an empty one, mark the done or ready
   column), the labels and the milestones; it is a grant of its own and unticked by default.
4. The consent page writes those choices to `mcp_grants`, then approves. The client exchanges the
   code (PKCE) for an access token. That token carries your `sub` **and** the client's
   `client_id`.

Every query then runs with that token, and `private.can(workspace, action)` requires both that you
are a member and that this client holds a grant for this workspace and action. Each client is
authorized separately: Claude Code and Codex each get their own `client_id` and their own grants.

Connections also changes a client's grants in place (`edit_client_grants`): per workspace, the
actions ticked, and which workspaces it keeps. Only on the web session, only the person's own
grants, only workspaces they belong to; a grant row never changes its person, client or workspace,
and its client name is Supabase's record of the client, never the request's. An action or a
workspace taken away stops working at the client's next query, as revoking does.

Connections lists each client with when it was connected (the earlier of its first grant still
held and Supabase's live consent) and last used. The MCP server stamps the last use through
`touch_client`, with the client's own token: the database takes its own clock, writes at most once
per five minutes, only for the calling client and only while it holds a grant, and only the person
reads the stamp, on the web. A client whose every redirect URI is Claude.ai's callback is also
marked "Claude.ai or Desktop": a code sent there reaches only Claude.ai.

Revoking (Connections page) deletes the grant rows, which cuts the client off at its very next
query whatever tokens it still holds and clears its last-use stamp, then revokes Supabase's consent so its refresh token dies
too. Every grant given (consent), changed or removed (Connections, revoking) leaves a row in the
person's private `grant_audit`, which only they read, on the web, and which goes with the account. The MCP server refuses a web-session token outright, so every MCP change is attributable to a
client.

An MCP token is also a token Supabase's Auth API recognizes. Supabase Auth refuses it at the user
endpoint (`/auth/v1/user`), so a client cannot set the user's password there, and nothing could
use one anyway: a trigger on `auth.users` drops every password hash before it is stored, on any
Supabase plan, and where the plan offers auth hooks a password-verification hook also refuses every
password sign-in. See `docs/decisions.md`.

## 3. Linking a GitHub resource: a pointer on a card

A pull request attached to a card is a row of `card_links`: the owner, repository, kind and number
parsed from the pasted URL (`src/domain/github-link.ts`), with the URL rebuilt from them. Only pull
requests for now; issues, branches and commits are refused. It needs no GitHub permission and is unrelated to having signed in with GitHub:
a magic-link user can link a PR, and signing in with GitHub grants nothing on its repositories.
Punaise calls no GitHub API and stores no GitHub token; it never learns whether the repository is
private or the link still resolves.

- In the web app, a member adds a link from the card panel and removes any link.
- An MCP client adds links with `link_card`, or by putting pull request URLs in a handoff's `links`, and
  removes them with `unlink_card`. Both need the client's `comment` grant on that workspace, and a
  client removes only the links it added itself, for the same person. The author and client are stamped from the token
  and each add and remove leaves an activity row, as for a comment.
- Postgres checks the parts (GitHub's account and repository name rules, the kind, a number), so a
  direct write cannot store a link to another host.

A workspace's repository (`owner/name`, set by a workspace owner on the web) is the same kind of
pointer: the board links to it on github.com, and Punaise asks GitHub nothing about it.

A read-only GitHub App may later show each link's status, on the same rows: it would read GitHub
and write only a status cache of its own, never these rows (`docs/decisions.md`, "Pull request links
on cards"). How it is installed and what it is granted is decided when it is built.
