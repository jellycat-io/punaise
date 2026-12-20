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

## 2026-12-20 · The agency bar

Every jellycat project is client work or a public portfolio piece, so Punaise is held to it:
WCAG 2.2 AA, security by default, GDPR and French legal notice rules, and code a client could
read (the owner's call). Why: the code is public and part of the pitch, so a gap in any of them
shows.

## 2026-12-20 · Colours measured, tokens changed to pass

Measured with WCAG's formula, both themes. Before the audit these failed: light primary button
text 4.42:1 (#d93f45), both focus rings at 50% alpha (2.02:1 light, 2.41:1 dark), form field
borders (1.39 to 2.02:1), the dark destructive button (white on pink, 4.20:1). Now: light
`--primary` and `--ring` #cc363c (white text 5.05:1, as text on the page 4.63:1), `--input`
#86847c light (3.09:1 on a column, 3.75:1 on a card) and #6e6e78 dark (3.40:1), focus rings at
full colour, a `--destructive-foreground` token (dark text on the dark theme's pink, 9.37:1).
Disabled controls stay at half opacity: WCAG exempts them. `tests/contrast.test.ts` pins every
pair. Why: the theme looked right but four of its pairs were below the floor.

## 2026-12-20 · A card moves by keyboard through its Column field

The card panel has a Column select that moves the card, and a live region says each move (by
drag or by the field) aloud (the owner's call). Rules out a per-card
"Move to" menu for now: it would need a menu part and saves one step (opening the card) over the
field. Escape closes the panel from anywhere on the page, except in a comment box holding an
unsent draft.

## 2026-12-20 · Security headers and the page policy

`vercel.json` sends HSTS (two years, `includeSubDomains`, no `preload`: preloading binds the
domain for good, so it waits for the owner's domain), nosniff, `X-Frame-Options: DENY`,
`frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, COOP and a
Permissions-Policy denying the device APIs. The Content-Security-Policy that names the Supabase
origin is written into `index.html` by the build (`build/csp.ts`), since only the build knows that
origin and `vercel.json` cannot read environment variables. The theme's first-paint script is a
file so `script-src` stays `'self'`. The HSTS policy (`includeSubDomains`, and whether to preload)
waits until the domain is known (the owner's call). Not verified on Vercel: nothing is deployed.

## 2026-12-20 · The MCP endpoint answers native clients only

Claude Code and Codex send no `Origin`. A request that carries a foreign one comes from a web
page and is refused (403) before authentication, as the MCP specification asks against DNS
rebinding, and `/mcp` sends no CORS header. The protected-resource metadata is public and
readable from any origin. Every tool input has a bound at or under the database's checks, the
body is capped at 256 KiB, and caller text echoed in errors and logs is cut to 80 characters.
Rules out browser-based MCP clients until one is needed.

## 2026-12-20 · Export and account deletion

`/account` exports what Punaise holds about the person as JSON and deletes the account; both
refuse an MCP client's token. Deletion removes the workspaces the person alone belongs to; in a
shared workspace their cards and comments stay, attributed to "a deleted user", and the
longest-standing other member becomes owner; Supabase Auth's audit rows about the person are
deleted with the account (the owner's call). Why keep the words: a handoff history is the other members' record too, and deleting them leaves
holes in their cards. Today every workspace has one member, so only the first branch runs.
Details and processors: `docs/privacy.md`.

## 2026-12-20 · The publisher's identity is the owner's to fill

The legal notice and the privacy notice read the publisher's name, legal form, SIRET,
registration, VAT number, address, contact and publication director from
`src/features/legal/publisher.ts`. Every field is empty and shows as a visible blank until the
owner fills it himself; no session writes one.

## 2026-12-20 · Vulnerabilities reported through GitHub

`SECURITY.md` points reporters at GitHub's private vulnerability reporting on
`jellycat-io/punaise`, which is enabled there (the owner's call). Why: no mailbox to run, and
reports arrive as private advisories beside the code.

## 2026-12-20 · No licence: all rights reserved

The repository stays without a licence file, and the README says the code is public as a portfolio
piece and is not licensed for reuse (the owner's call). Why: it keeps selling Punaise open, and
the line saves a reader from wondering. Rules out an open-source or source-available licence for
now.
