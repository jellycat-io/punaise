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
   comment, move, create) this client gets.
4. The consent page writes those choices to `mcp_grants`, then approves. The client exchanges the
   code (PKCE) for an access token. That token carries your `sub` **and** the client's
   `client_id`.

Every query then runs with that token, and `private.can(workspace, action)` requires both that you
are a member and that this client holds a grant for this workspace and action. Each client is
authorized separately: Claude Code and Codex each get their own `client_id` and their own grants.

Revoking (Connections page) deletes the grant rows, which cuts the client off at its very next
query whatever tokens it still holds, then revokes Supabase's consent so its refresh token dies
too. The MCP server refuses a web-session token outright, so every MCP change is attributable to a
client.

An MCP token is also a valid token at Supabase's Auth API, so a client could set the user's
password there. Password sign-in is therefore refused by an auth hook: that password opens no
session. See `docs/decisions.md`.

## 3. Linking a GitHub resource: a pointer on a card

Not built yet in this slice. An issue, branch or pull request URL attached to a card is plain data
on the card. It needs no GitHub permission and is unrelated to having signed in with GitHub: a
magic-link user can link a PR, and signing in with GitHub grants nothing on its repositories. No
sync, webhook or write to GitHub in V1. Handoffs already carry branch and PR URLs in their `links`
field.
