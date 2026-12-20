# Decisions

## 2026-12-20 · Name and visibility

Punaise (French for pushpin) is the working name: provisional, kept out of code identifiers where a
rename would hurt (no `punaise_` prefixes in the schema).

## 2026-12-20 · Stack

React 19, strict TypeScript, Vite, Bun, Tailwind CSS 4, shadcn/ui parts, Geist, Prettier: the
Jellycat Gestion setup. Supabase for Postgres and Auth, Vercel for hosting. Linting is oxlint, not
ESLint (the owner's call): it also lets TypeScript stay on 7, which typescript-eslint does not
support yet. No router library: four routes, matched in `src/app/routes.ts`.

## 2026-12-20 · Supabase's OAuth 2.1 server is the MCP authorization server

MCP clients authorize against Supabase Auth's OAuth server (dynamic registration, PKCE) and the
consent page is Punaise's own. Why: the tokens it issues carry `client_id`, so Postgres RLS can tell
the web app from each client, and the MCP server holds no secret and no token store. It rules out
a hand-written authorization server. Known limit: Supabase does not bind tokens to the MCP
resource (`aud` is `authenticated`), so an MCP token also works against PostgREST directly; that
is harmless because the same RLS and grants apply there.

## 2026-12-20 · One set of access rules, in Postgres

Reads go through RLS (`private.can(workspace, action)`), writes through RLS plus triggers that
stamp the author and client and write the activity log. The web app and the MCP server call the
same `src/db/board.ts` functions with the caller's own token. Grants live in `mcp_grants`, per
user, client and workspace, with the actions read, comment, move and create; only the web session
can read or change them. A client may move a card or comment on it but not edit its title or
description. Rules out a service-role key on the server.

## 2026-12-20 · Membership apart from the sign-in provider

`profiles` and `memberships` are keyed by the Supabase user id, never by a provider identity, so
company SSO later maps onto the same permissions. GitHub sign-in requests no repository scope.

## 2026-12-20 · The MCP server is stateless

One Streamable HTTP endpoint (`/mcp`), JSON responses, no MCP session: a server and transport per
request. It runs as `server/dev.ts` locally and as the Vercel function `api/mcp.ts`.

## 2026-12-20 · Handoffs are structured comments

A handoff is a comment of kind `handoff` whose `data` holds changed, decided, links and next, and
whose body renders them as text. One write path (`add_comment`), one MCP tool (`comment_on_card`
with an optional `handoff`). Rules out a separate handoff table until something needs one.

## 2026-12-20 · The web dev server listens on 5199

5173 was taken on the owner's machine by another project's dev server; Supabase's site URL and
redirect list match 5199.

## 2026-12-20 · Password sign-in is refused

An MCP token is a full Supabase user token at the Auth API: a client can call `PUT
/auth/v1/user` and set the user's password, then sign in with it and get a web session with no
`client_id`, past every grant (shown by a probe, pinned by a test). Punaise never uses
passwords, so a password-verification hook (`private.refuse_password_sign_in`) refuses every
attempt, and `secure_password_change` is on. The hosted project needs the same hook enabled. Not
closed: a client can still change the user's metadata through `/auth/v1/user`; an email change
needs both addresses confirmed (`double_confirm_changes`), so it is not a way in. Tests sign in by
magic link.

## 2026-12-20 · Public repository in jellycat-io

The repository is `jellycat-io/punaise`, public (the owner's call), as a portfolio piece. It has
no licence file, so the code is all rights reserved, which keeps selling it later open. Nothing
secret is committed: local Supabase keys are the CLI's public defaults, real ones live in
gitignored `.env` files and in Vercel.
