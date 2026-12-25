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
user, client and workspace, with the actions read, create, comment, `manage_cards` and
`manage_board` ("Kanban v2", below); only the web session can read or change them. Rules out a
service-role key on the server.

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
attempt, and `secure_password_change` is on. Superseded in part by "No account holds a password": Supabase Auth
v2.200.0 refuses OAuth client tokens at `/auth/v1/user`, metadata changes included. The hosted project needs the same hook enabled. Not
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

## 2026-12-20 · The brand: logo kit v3

The owner's logo kit v3 is the identity: the wordmark (`punaise-v3-light.svg`,
`punaise-v3-dark.svg`), the "p" pin mark and the favicon tile, in `public/assets/`; `pin.svg` is
gone. Brand colours: violet #7c4dff, ink #211833, cream #faf7f1 ("One violet for both themes"). The
header shows the wordmark as a CSS background on the home link, so only the current theme's file
downloads and it follows the `.dark` class the theme control sets (`<picture>` would follow only the
system setting); the link's name is its sr-only "Punaise", shown as text in forced-colours mode
where backgrounds are dropped. Favicon: the SVG, a 32 px PNG fallback, and a 180 px
`apple-touch-icon` rendered from the favicon with square corners and no transparency, because iOS
rounds the corners itself and fills transparent ones with black. The bare mark
(`punaise-v3-mark.svg`) is unused for now and kept as the kit's master for later icons.

## 2026-12-20 · The brand theme

`src/styles.css` is a complete shadcn/ui theme in shadcn's Tailwind 4 layout (`:root`, `.dark`,
`@theme inline`): background, foreground, card, popover, primary, secondary, muted, accent
with their foregrounds, destructive, border, input, ring, chart-1 to 5, radius and the sidebar
tokens, plus Punaise's own `--column` and `--agent`. Values are hex rather than shadcn's oklch, so
the brand colours stay exact and the contrast test reads them directly. It replaces the pin-red
palette and supersedes the values in "Colours measured, tokens changed to pass".

- Neutrals are the brand's cream and ink families, not zinc: light background is cream, text ink
  (15.80:1); dark background #17121f, cards ink, text cream (17.19:1).
- Primary is the brand's violet with white text in both themes ("One violet for both themes").
- Focus rings and outlines are the violet at full colour and hold 3:1: the ui parts' rings
  ("Stock shadcn parts, at AA"), the page's `:focus-visible` outline on links and plain buttons,
  the toasts', the sidebar's, the trace's and Punaise's own components'.
- `--agent`, the colour of an MCP client's work, is teal (#0f766e light, #5eead4 dark), about 80°
  of hue from the violet, so a client's activity never reads as the person's own. A test holds it
  at least 60° away. Light teal on a column is the tightest plain token text pair, 4.69:1.
- Destructive is #9f0712 in light and #ffa2a2 in dark, with no foreground token ("Stock shadcn
  parts, at AA"); as text it holds 4.5:1 on the page, a card, a column and its own tint.
- Field borders (`--input`) hold 3:1 on every surface ("Stock shadcn parts, at AA"). Dark fields
  are filled with `--input` at 30%, so the placeholder there is measured on the blend.
- Chart colours reach 3:1 on a card in both themes; nothing draws a chart yet.

`tests/contrast.test.ts` pins every pair in both themes (dark adds the field blends), and the
agent hue rule for both.

## 2026-12-20 · shadcn parts on Base UI, from the CLI, with local adaptations

The parts are shadcn's Base UI parts, not Radix (the owner's call): Base UI has been shadcn's
default since July 2026, and `components.json` was a copy of Jellycat Gestion's, whose `new-york`
style pulled Radix. The config comes from `shadcn init --base base`, run from
`node_modules/.bin` (`shadcn` 4.24.1, a pinned dev dependency that pulls about 200 packages into
the lockfile; none ship to the browser). The style is `base-nova`, shadcn's default, with its
denser sizes (`h-8` fields and buttons, `rounded-lg`) ("Stock shadcn parts, at AA"). `radix-ui` is no
longer a dependency; `@base-ui/react` is.

`init` also rewrites the theme, `src/lib/utils.ts` and the font; those are kept as they were: the
brand tokens, Punaise's own `cn` on clsx and tailwind-merge (the registry imports shadcn's new 0.x
`cn` package, so the import is rewritten when a part comes in), and Geist (it adds Inter). It adds
`@import 'shadcn/tailwind.css'` to `src/styles.css`, which stays: the Base UI parts use its
`data-open`, `data-checked` and similar variants.

The parts' classes are the registry's own ("Stock shadcn parts, at AA"). Pulled: button, badge, input,
label, textarea, checkbox, select, sheet. Removed earlier: `native-select`.

The card's Column field is a shadcn Select and the consent page's boxes are shadcn Checkboxes.
Checked in the browser on Base UI, by keyboard, at desktop width and at 375 px: the select is a
`<button role="combobox">` named by its label that opens with Enter or the arrows, moves with the
arrows, selects with Enter, returns focus to itself and closes alone on Escape (the panel or sheet
stays open); the move is announced in both layouts. Each checkbox (a `<span role="checkbox">`) is
named by its label (a click on the label toggles) and described by its hint; Space toggles, Enter
does not, and focus shows the ring. A focused field marked invalid shows the registry's invalid
ring and border, which win over the focus ring. Not verified with VoiceOver or NVDA themselves:
the probe is a pass with each.

## 2026-12-20 · The card panel below md is a sheet

Superseded by "The card is a modal sheet at every width", below.

From 768 px up the card panel stays a labelled region beside the board, 28 rem wide. Below, it is
a full-width modal shadcn Sheet (Base UI's Dialog): focus goes to the card's title, Tab stays inside, Escape closes it
unless the comment box holds a draft, the description saves first, and focus returns to the card's
tile. The modal sheet hides the board from screen readers, so below md the panel repeats the
board's move announcement and move failure itself. Crossing 768 px with the card open swaps the
frame and remounts its content: the description is saved and focus goes to the title. Checked at
360 and 375 px, and across the breakpoint.

Base UI's dialog locks the page's scroll through the elements' style properties (CSSOM), which a
page policy does not block; its select injects a `<style>` element (next entry).

## 2026-12-20 · Inline styles allowed in the page policy

`style-src` is `'self' 'unsafe-inline'`; `script-src` and every other directive stay as strict as
before (the owner's call, made for Radix and applied once Base UI was shown to need it too). Why:
an injected style is far less dangerous than an injected script, and rules copied into
`src/styles.css` would break silently when the library changes them. Measured on the production
build under the strict policy: Base UI's dialog injects nothing, but opening its select injects a
`<style>` element (`.base-ui-disable-scrollbar`) that the policy blocked, with a console error.
With the exception, opening the sheet and the select logs no policy error. The Radix rules once
copied into `src/styles.css` are gone. `tests/security-headers.test.ts` pins every directive
whole, so no source can slip into `script-src` or any other. Not taken: a hash of that one static
`<style>` instead of `'unsafe-inline'`; it keeps styles strict but breaks whenever Base UI changes
the rule's text.

## 2026-12-20 · The site footer, slim on boards

_Superseded on 2026-12-21 by "One slim footer, toasts at the bottom right": one slim footer on
every page._

Every page but a board scrolls as a whole and ends with the full footer: the mark and a line on
what Punaise is, then link groups (Product when signed in, Legal always, Project), then
"© 2026" with the publisher's name from `src/features/legal/publisher.ts` (a visible blank while
it is null) and the version from `package.json`. A signed-in board keeps the fixed-height shell
it needs and gets one 33 px row instead: the two legal links and the version, the same height as
the bar it replaces. Why: the board scrolls inside itself and needs every pixel of height, while
the other pages are short documents where a footer after the content costs nothing. Before this,
the shell was fixed-height everywhere, so a long workspace list or account page scrolled inside
`main`; now only the board does. A page change scrolls the window back to the top, and the html
element reserves the scrollbar's gutter so the header does not shift between pages.

- The footer is the `contentinfo` landmark; each link group is a `<nav>` named by its visible
  heading. The slim row's nav is labelled "Legal".
- The GitHub links open in the same tab and their name says so (the footer's "Source" carries an
  sr-only "on GitHub"; "Security policy on GitHub", "MCP setup on GitHub"), so no new-tab warning
  is needed. The security link
  is `SECURITY.md`, which itself links the private reporting page.
- Every link is at least 24 px tall (2.5.8). The links are muted text, full text when hovered or
  current; hover only adds an underline and reveals nothing. No new token: the pairs the footer
  uses are pinned by name in `tests/contrast.test.ts` (muted link 4.5:1, mark as a graphic 3:1,
  the blank on `--muted`).
- The mark is `public/assets/punaise-v3-mark.svg` used as a CSS mask painted in `--primary`, so
  it follows `--primary` rather than the file's own colour. It is decorative next to the name.
- The version reaches the bundle through Vite's `define` as `import.meta.env.APP_VERSION`; the
  rest of `package.json` stays out of it.
- The theme control stays in the header. Moving it to the footer would bury it below the fold on
  long pages and leave it out of the slim board row, where people spend their time.
- The focus ring shows on every footer link by keyboard.

## 2026-12-20 · Integration tests clean up after themselves

`bun run test:db` runs against the same local Supabase the owner develops in, so each test
removes what it created: `testUser` and `registerClient` in `tests/integration/oauth-fixture.ts`
record the ids, and `cleanUp`, an `afterEach` in every file, deletes in one transaction the
workspaces those users belong to, Auth's audit rows naming them, the users (profiles,
memberships, grants, sessions and identities cascade) and the OAuth clients (their
authorizations and consents cascade). Two runs leave every table in `auth` and `public` at the
same count, and the suite still runs in about 3.5 s. `afterEach` also runs after a failed test, and
a cleanup that fails keeps its ids for the next one; a run killed mid-test still leaves rows, with
their users on `@test.local` addresses and their clients on the fixture's redirect,
`http://127.0.0.1:9/callback`.

- It goes through SQL on the database URL, not the admin API: the admin API's OAuth client
  delete only sets `deleted_at` (checked), and deleting a user leaves its workspaces behind
  with no members, since `workspaces.created_by` is set null rather than cascading.
- A second local stack (its own `project_id` and ports) was turned down: a second copy of
  `supabase/config.toml` to keep in step, a second set of containers running beside the dev
  stack, and a start of tens of seconds whenever it is down. CI gains nothing from it, since its
  database job starts a fresh stack anyway.
- Rolling each test back in a transaction is not possible: Auth and PostgREST write through
  their own connections.

## 2026-12-20 · V1's acceptance test passed

The README's acceptance test passed on 2026-12-20 with real clients, on the local stack (the web
app on 5199, the MCP server on 8787, local Supabase): GitHub sign-in, a Marrow card
handed off by Claude Code through MCP, a fresh Codex session given only the card link updating the
same card, both clients' changes attributed on the board, and an ungranted `Test` workspace
invisible to a granted client. The Vercel deployment is still not verified. That closes V1's handoff loop, so the features V1 held back
(billing, chat, orchestration, GitHub sync, webhooks, GitHub writes) may now be considered, each
on the owner's call.

## 2026-12-20 · Versioning

Semantic versioning, starting at 0.1.0 for V1 (the owner's call). While the major is 0, a minor
bump marks a new capability or a change that breaks an MCP tool's input or output, and a patch
bump a fix or a change nobody outside notices; 1.0.0 waits until Punaise has outside users whose
clients depend on its tools. `package.json` holds the version and `CHANGELOG.md` (Keep a
Changelog) says what each one holds, with an Unreleased section collecting changes in between.
The footer shows `v<version> · <short sha>`: the build reads the commit from Vercel's
`VERCEL_GIT_COMMIT_SHA`, else from `git rev-parse`, and adds `-dev` when the tree has uncommitted
changes (`build/revision.ts`). Tags (`v0.1.0`) and GitHub releases are the owner's go; no session
creates or pushes one.

## 2026-12-20 · A neutral theme

The page, cards, popovers, muted, secondary and accent surfaces, the sidebar tokens and borders
are shadcn's `neutral` greys in both themes,
as in shadcn's dashboard and tasks examples and Vercel's dashboard; the brand shows in the logo,
primary buttons, focus rings, the checked checkbox and the footer's mark, not in the page (the
owner's call: the cream and ink-violet backgrounds read as "not very shadcn/vercel"). The ruling's
"accents" is read as those brand touches: the `--accent` token, which shadcn paints behind a
highlighted menu item or a pressed toggle, is neutral like shadcn's own, so a hovered item never
reads as a primary action. It supersedes the neutrals in "The brand theme" and every ratio
measured there; primary, ring, `--agent` and the chart colours keep their values, and
destructive is shadcn's stock red ("The card sheet"). `neutral` rather than `zinc`: zinc leans blue, which
neither the violet nor Vercel's greys want.

- Light: page and cards white, text #0a0a0a (19.80:1), muted and columns #f5f5f5, muted text
  #666666 (5.27:1 on a column, the tightest), borders #e5e5e5, field edges #8a8a8a (3.17:1 on a
  column). Primary text is white on violet (4.81:1).
- Dark: page #0a0a0a, cards and popovers #171717, columns #121212, muted and secondary #262626,
  text #fafafa (18.97:1), muted text #b3b3b3 (4.57:1 in a hovered select, the tightest, where
  shadcn's #a1a1a1 would give 3.7:1), borders white at 10% (`#ffffff1a`, shadcn's own) and field
  edges white at 38% (`#ffffff61`). Primary is the same violet with white text (4.81:1).
- shadcn's own `muted-foreground` (#737373 light) gives 4.35:1 on #f5f5f5, so it is darker here:
  for text the contrast floor wins over the stock value.
- The wordmarks were checked in the browser in both themes and measured: the light file's ink text
  on white is 16.9:1 and its violet mark 4.81:1; the dark file's cream text on #0a0a0a 18.5:1 and
  its violet mark 4.11:1.
- In light the ghost "Add a card" button's hover (`bg-muted`) is the column's own grey, so the
  hover barely shows; its focus ring and pointer still do. Not a WCAG failure.

`tests/contrast.test.ts` adds, in dark, the placeholder in a field on a column and in a hovered
select.

## 2026-12-20 · Client colours after consent, no marks

Claude Code and Codex get their own colour beside their written name, only where the person has
already granted the client: the "via" badge on comments and activity, and the tile before the
name in Connections. The consent page treats every name alike: a neutral plug icon, the heading
"Authorize an MCP client", and the name quoted as a claim ("A client that calls itself …"), with a
line saying any app can pick that name (the owner's call). Why: `client_name` comes from dynamic
registration and is self-declared, so a mark or colour at consent would lend a fake the trust of
the real client at the one moment that matters.

- `src/domain/clients.ts` matches the stored name, case ignored: "Claude Code", optionally
  followed by one parenthesised server name, and "Codex". Both are the names the real clients
  registered with in V1's acceptance test, read from `auth.oauth_clients` in the local database:
  "Claude Code (punaise)" and "Codex". A name that only contains one of them matches
  nothing. Every other client keeps the teal `--agent` outline.
- The limit: after consent, a fake named "Claude Code" that any member of the workspace approved
  gets Claude's colour too, and every other member sees it, though they never saw its consent
  page. The colour says what the client calls itself, not what it is; the badge still shows
  the full name, and Connections shows each client's id.
- No Anthropic or OpenAI marks (the owner's call, option A of three). Anthropic's trademark
  guidelines (https://www.anthropic.com/legal/trademark-guidelines) allow the marks only as
  Anthropic permits, and its Agent SDK branding
  (https://code.claude.com/docs/en/agent-sdk/overview) rules out Claude Code-branded visual
  elements in other products. OpenAI's brand page (https://openai.com/brand/) says not to use the
  logo without permission and to name OpenAI in words in a third-party product; Codex has no
  standalone mark, only a lockup that may not be cropped. Neither permits a small attribution
  icon, so both clients show lucide's generic bot glyph.
- Colours: Claude is clay #d97757, the colour of Anthropic's own spark, as a fill with #0a0a0a
  text (6.34:1) in both themes; it is not used as text or a border, where it would give 3.12:1 on
  white. Codex is neutral: a #0a0a0a fill with white text in light (19.80:1), a #fafafa fill with
  #0a0a0a text in dark (18.97:1). Tokens `--client-claude`, `--client-codex` and their
  `-foreground` pairs, pinned in `tests/contrast.test.ts`; the glyphs are `aria-hidden` beside
  the written name.
- Checked in the browser with two local test clients registered under those names through
  `scripts/mcp-client.ts` (`MCP_CLIENT_NAME`): both consent pages look the same, and the badges
  and tiles show in light and dark, at 1024 px and 375 px.

## 2026-12-20 · Text a person reads is never blank, and a handoff needs a summary

The owner's ruling. A comment's body, a card's title and a workspace's or column's name must hold
more than whitespace, in every layer:

- Postgres: `check (x ~ '\S')` on `comments.body`, `cards.title`, `workspaces.name` and
  `columns.name` (`20261220020000_not_blank.sql`), so a caller that skips the app, a direct
  `add_comment` RPC included, is refused too. `\S` rather than `btrim()`, which strips only
  spaces and would let `E'\n\t'` through. Whitespace there is what the database locale says:
  locally (en_US.UTF-8) a no-break space or an ideographic space is refused, but a BOM, which
  JavaScript's `trim()` strips, counts as text, and a zero-width space passes every layer. The
  hosted project has the same locale (en_US.UTF-8) and gives the same answers for both spaces.
- `src/db/board.ts` turns those four refusals into words ("a card needs a title"), so neither
  the web app nor an MCP client ever shows a constraint name.
- The MCP server trims a comment's body, a handoff's next step and items, and a new card's title
  before checking them, as the web app already trims what people type, and stores them trimmed.

A handoff needs a summary: `comment_on_card` refuses a handoff whose `body` is blank. Before, a
blank body passed and the handoff was stored as its sections alone. The summary is what the
card panel shows first and what the next session reads first, so a handoff without one is
refused.

## 2026-12-20 · The account menu

The header's Account link and sign-out button became one menu behind the person's avatar, at
the header's right (the owner's call): a shadcn DropdownMenu and Avatar on Base UI. The menu
holds the name and email, Account, Connections and Sign out; the nav keeps Workspaces.

- Connections moved into the menu: like Account, it is about the person (the clients they
  authorized), visited once per client, not a place work happens. The footer still links both.
- The theme control stays in the header, not in the menu as shadcn's radio group: signed-out
  pages need one too, and two controls in two places for one setting is worse than one control
  everywhere. It stays one click away and visible, as "The site footer" entry already argued.
- The avatar is `profiles.avatar_url` (from GitHub's sign-in metadata), shown only when it is an
  https URL on `avatars.githubusercontent.com` with no port or credentials
  (`src/domain/avatar.ts`), loaded with no referrer. Anything else, and every magic-link user,
  gets up to two initials of the display name, or a generic person icon. The page policy's
  `img-src` names that one host; checked on the production build: the host loads, `github.com`
  is refused. Loading it tells GitHub the visitor's IP address, said in `docs/privacy.md` and the
  privacy notice.
- The trigger is named "Account menu, <name>". Checked by keyboard: Enter, Space and the down
  arrow open it on the first item, the arrows move, Escape closes it and returns focus to the
  trigger with its ring; a link item closes the menu and focus goes to the new page. At 375 px
  the menu fits with no horizontal scroll.
- A highlighted menu or select item shows `bg-accent` and a 2 px inset violet ring ("Stock
  shadcn parts, at AA"). Base UI's
  link item has no shadcn wrapper; `DropdownMenuLinkItem` is added to
  the part with an item's styles. The registry's `cn` import is rewritten to Punaise's own.
- Not verified: a real GitHub sign-in in the browser pane, which needs the owner's GitHub
  password; the avatar was checked by setting a GitHub avatar URL on the local test user's
  profile, then set back to null. The probe: sign in with GitHub and open the menu.

## 2026-12-20 · The sidebar

The header's lone Workspaces link became a collapsible sidebar, shadcn's Sidebar on Base UI in
the shape of the `sidebar-07` block (the owner's call, over a workspace switcher in the top bar).
It holds the logo, the workspaces with the current one marked (`aria-current="page"` and a filled
tile with its first letter), New workspace, and at its foot the account menu, which left the
header. From md up it collapses to a 48 px icon rail; below md it is an off-canvas sheet. The
trigger sits at the header's left, and shadcn's shortcut toggles it: Cmd+B on a Mac, Ctrl+B
elsewhere (a Mac's Ctrl+B moves the caret back in a text field, so it is left alone), not while
another dialog, sheet or menu is open.

- **Where it shows.** On every signed-in page but the OAuth consent screen, privacy and legal
  notices included. Signed out, the header stays as it was. The consent screen is one decision
  an MCP client is waiting on, so nothing in its frame leads away from it.
- **The sidebar and a signed-in `/` read one list** (`src/app/workspaces.ts`), so a workspace
  created anywhere shows everywhere, and `/` fetches it again before it picks a workspace. A
  failed load shows in the sidebar and on `/`, each with a button to load it again; the sidebar
  announces it everywhere but `/`, which announces its own. Overlapping loads apply only the
  latest answer.
- **New workspace is a dialog** (shadcn's Dialog), reachable from the rail and the sheet alike;
  an inline field does not fit the 48 px rail. It and the dialog of an empty `/` share one form
  (`src/features/workspaces/new-workspace-form.tsx`). The new board opens and takes focus;
  closed without creating, focus goes back to New workspace. Known limit: resizing the window
  across md while the dialog is open remounts the sidebar, and the typed name is lost.
- **The default state is measured.** The open sidebar takes 256 px, the rail 48 px. At 1280 px
  the board is 1024 px open (3 of the 4 default columns, 192 px hidden) and 1232 px as a rail (all
  4); at 1024 px, 768 px open (2 columns, 448 px hidden) and 976 px as a rail (3). Columns went
  from 288 to 280 px so the four fit beside the rail at 1280 px with no scroll; at 288 they missed
  by 16 px. Until the person chooses, the sidebar starts open only from 1472 px, where the four
  columns fit beside it, and as the rail below. Toggling changes only the board's width.
- **The state is kept in local storage** (`punaise.sidebar`), not shadcn's cookie: nothing on a
  server reads it, and a cookie would travel with every request for no reason. It is strictly
  functional, so no consent is asked; `docs/privacy.md` and the privacy notice say so.
- **Accessibility.** The logo and the workspaces sit in a `nav` named "Main". The trigger is a
  button named "Sidebar" with `aria-expanded` (the sheet's state below md) and
  `aria-keyshortcuts`; its tooltip shows the shortcut. In the rail every control keeps its name
  (the text stays in the DOM, clipped) and shows it in a tooltip on hover and on keyboard focus.
  Tooltips are disabled, not only hidden, while the labels show, because a hidden tooltip still
  took the first Escape meant for the sheet. The account button's name is its visible text, the
  name and email; in the rail its tooltip shows the name. The sheet (Base UI's Dialog) traps
  focus, closes on Escape and on its close button, returns focus to the trigger, and following a
  link inside it closes it and puts focus on the new page's `main`. The global
  `prefers-reduced-motion` rule in `src/styles.css` stops the width animation. The profile is
  loaded once by the shell (`src/app/my-profile.ts`), since the sheet remounts the account menu
  each time it opens.
- **Local changes to the registry parts.** `sidebar.tsx`: no cookie, `aria-expanded` and a
  per-platform `aria-keyshortcuts` on the trigger, the shortcut rules above, "Navigation" as the
  sheet's title with no description, the sheet's close button kept, tooltips disabled while
  labels show. `use-mobile.ts` reads the media query synchronously, so the first render already
  picks rail or sheet; the card panel uses it too instead of its own copy. The registry's `cn`
  imports point at Punaise's own, the `cn` package the CLI added was removed again, and the
  Next.js `'use client'` lines are gone. Parts nothing uses were deleted rather than shipped:
  `SidebarRail` (an edge button the keyboard cannot reach, a second toggle for screen readers),
  `SidebarInset` (a second `main`), the sidebar's input, separator, group action and content,
  menu action, badge and sub-menu, `separator.tsx`, and the dialog's trigger, close and footer.
- **Contrast.** New pairs pinned in `tests/contrast.test.ts`, light and dark: the group label at
  70% (7.49 and 8.84:1), muted text on the sidebar (5.50, 8.55) and on a hovered row (5.27, 7.22),
  the focus ring on a hovered row (6.22, 8.59), the current tile and the rail's mark on the sidebar
  (6.50, 10.18) and on a hovered row (6.22, 8.59), tooltip text (19.80, 18.97).
- **Checked in the browser** at 1280, 1024, 375 and 320 px, light and dark, by keyboard: Tab
  order skip link, sidebar, header, page; rail tooltips on focus; the dialog and the account menu
  open, close on Escape and return focus; the sheet traps focus; no horizontal scroll at 320 px.
  Not verified with VoiceOver or NVDA themselves: the probe is a pass with each.

## 2026-12-20 · Features after V1 are decided one by one

The hold on billing, built-in chat, agent orchestration, GitHub sync, webhooks and GitHub writes
until V1's acceptance test passed is dropped (the owner's call). Each feature is now the owner's
call when it comes up, rather than waiting on a list. The README's acceptance-test section stays as
the record of what V1 proved. Why: the test passed, so the hold has done its job, and a standing
list would read as a roadmap nobody decided.

## 2026-12-20 · Pull request links on cards

Structured links now, the read-only GitHub App later on the same data, and pull requests only for
now (the owner's calls). A link is a `card_links` row: `owner`, `repo`, `kind` and `ref` (the PR
number as text), with `url` a generated column rebuilt from them, so a pasted URL is never stored
raw. `workspace_id`, `created_by`, `client_id`, `client_name` and `created_at` are stamped by
trigger from the card and the token, as for a comment. Unique per card on kind, owner and
repository (case ignored, as GitHub ignores it) and ref. No GitHub API call and no GitHub
permission (`docs/auth.md`).

- **Pull requests only, until the GitHub sync lands** (the owner's call: "We do PRs only until we
  sync github properly"). Links are PRs only until the read-only GitHub App's sync is built;
  issues, branches and commits come back with it. Only `https://github.com/<owner>/<repo>/pull/<n>`
  with any suffix (`/files`, `/commits/…`) is a link. GitHub's issue, branch and commit pages are
  refused with "Only pull request links for now"; in a handoff they stay text in the comment and
  make no row.
- **Full PR URLs only** (the owner's call). The short `owner/repo#<n>` is refused with "Paste the
  pull request URL", by the panel and by `link_card` and `unlink_card` alike, and in a handoff it
  stays text. Why: GitHub numbers issues and PRs in one sequence (it answers `/pull/<n>` with a 302
  to `/issues/<n>` when n is an issue, checked on a public repository without signing in), so `#n`
  cannot say which it is. Stored as a PR, an issue would read `· PR` and stay `kind = 'pr'` once
  issues are admitted, since the App never rewrites these rows. `unlink_card` takes the URL too
  rather than keeping `#n` as a lookup key: one input form for both tools is simpler to describe,
  and the URL is what `read_card` returns. The SQL checks have nothing to add here: they see the
  parts, not the form the person pasted.
- **Adding issues, branches or commits later is one migration.** `link_kind` already names
  `issue`, `pr`, `branch` and `commit`; `card_links_kind_supported` (`kind = 'pr'`) is what admits
  only PRs, and `ref` is text so a branch name or a sha fits the same column. The migration that
  admits a kind replaces that check, widens `card_links_ref_valid` with the kind's rule (git's
  ref-name rules for a branch, 7 to 40 hex digits for a commit) and adds its case to
  `private.github_url` and to `githubUrl()`, whose switch the compiler holds exhaustive; a branch
  also needs its name percent-encoded in the URL, in SQL as JavaScript's `encodeURIComponent` does
  per path segment. Existing rows are PRs, whose stored URL does not change (checked in a
  rolled-back transaction: replacing the function and the check, then inserting an issue, works). No enum value is added,
  which matters because Postgres cannot use a value added in the same transaction. The parser
  grows the same rules, and the UI and MCP labels gain a kind word.
- **The `comment` grant covers links**, not a new `link` action (the owner's call). Adding a link
  puts attributable text on a card without editing it, which is what `comment` already allows; a
  comment can hold the same URL, and a handoff's `links` already did. A separate action would make
  a handoff from a client with `comment` but not `link` keep its text and drop its links. The
  consent page's hint for Comment says "add comments, handoffs and GitHub links". What `comment`
  does not give: a client removes only the links it added itself for the same person (a client id
  names an app registration, which several people could share), so it cannot erase anyone else's
  links; the web session removes any.
- **Parsing** (`src/domain/github-link.ts`): `github.com` or `www.github.com`, http or https or no
  scheme, no port or credentials; the query string and fragment are dropped. Names follow GitHub's
  rules (account: letters, digits, single inner hyphens, 39 at most; repository: letters, digits,
  `.`, `_`, `-`, 100 at most).
- **The same rules in SQL**: check constraints on the parts, and `private.github_url` builds the
  URL the way `githubUrl()` does. A direct insert, an owner-role one included, cannot store another
  host, a `javascript:` or `data:` URL, a name GitHub would refuse or a kind other than `pr`; `url`
  cannot be written at all.
- **Writes** go through `add_card_link`, as comments go through `add_comment`, and an activity row
  records each add and remove with the link's parts (`link.added`, `link.removed`). A link deleted
  with its card or workspace logs nothing, since there is no card left to log on. Rows are never
  updated: there is no update policy.
- **The board** shows one PR's number with lucide's generic pull request glyph on the tile, or a
  count of several; no GitHub mark (the brand ruling). Each link reads `owner/repo#12 · PR` and
  opens github.com in a new tab with `rel="noopener noreferrer"`, an external-link icon and "(opens
  GitHub in a new tab)" for screen readers.
- **The App's status cache** goes in a table of its own, keyed by what a link points at (`kind`,
  `lower(owner)`, `lower(repo)`, `ref`) rather than by link id, so one fetch or webhook serves every
  card that links the same PR and the App never writes `card_links`. The board joins the two at
  read time. Not built: the key is all this table needs to keep stable.
- The links a person added are in their data export; on account deletion, in a shared workspace,
  they stay with no author, like comments.

## 2026-12-20 · No account holds a password

A trigger on `auth.users` (`20261220040000_no_passwords.sql`) sets `encrypted_password` to null on
every insert and update, and the migration clears any hash already stored (the owner's call, over a
custom access token hook, the Team plan, or launching with the hole open). Why: the free plan
refuses the password-verification hook ("auth hooks cannot be configured for this organization"),
and a password that is never stored opens no session on any plan. The hook stays in `config.toml`
as a further layer wherever the plan offers it. The trigger names no column, so it pins none an
Auth migration might alter.

Found while testing it: Supabase Auth v2.200.0, the version both locally and on the hosted project,
refuses OAuth client tokens at `/auth/v1/user` (403, "OAuth client access tokens are not allowed to
access this endpoint"), so the escalation in "Password sign-in is refused" is closed upstream as
well. Whether the version the original probe ran on accepted the PUT is not verified (the probe:
the same PUT against an older Auth image); the password tests of that time passed whatever the
PUT answered. The trigger stays as the layer that does
not depend on that check. Only a web session can still set a password, and it then holds no hash.
Pinned by `tests/integration/mcp.test.ts`: an MCP token's password change answers 403 and opens no
session, and a web session's password change leaves the row with no hash. That second test fails
with the trigger dropped (run once locally) and passes with it. Magic-link sign-in and an email
change still work locally; a GitHub sign-in on a user row with the trigger is not verified end to
end (it needs the owner's GitHub login), though users created by the Auth admin API, which insert
the same row, pass.

## 2026-12-20 · Rate limit on the MCP endpoint: Vercel's firewall

One Vercel WAF rule, "MCP rate limit": 60 requests per 60 s per IP, fixed window, answering 429,
on `/mcp`, any path starting `/api/mcp` and the protected-resource metadata (the owner's call).
Cost: Pro has no included allowance, "starting at $0.50 per 1M allowed requests" (vercel.com/pricing),
cents a month at Punaise's traffic; mitigated requests incur no CDN or transfer charges. Why not in
code: the function is stateless, so an in-memory limit counts per instance, and a shared one needs
Postgres (an anonymous counter, one write per request) or a new store and processor. Counters are
per Vercel region, so a client spread across regions can exceed 60. The rule lives in Vercel's
project settings, not in the repository. Matching is on `path`: a `target_path` condition on
`/api/mcp` did not match the rewritten `/mcp` nor direct calls (measured). Checked on a deployment:
for each of the three paths, a burst of 80 gave 60 answers from the function and 20 429s with
`x-vercel-mitigated: deny`; `/legal` stayed 200.

## 2026-12-20 · The publisher's identity comes from the build environment

`src/features/legal/publisher.ts` reads the publisher from `VITE_PUBLISHER_NAME`, `_STATUS`,
`_ADDRESS`, `_EMAIL`, `_PHONE` and `VITE_PUBLICATION_DIRECTOR`, set in Vercel's production
environment, so the owner's identity stays out of the public repository (the owner's call).
`.env.example` lists the names only. Unset, each shows as a visible blank, as before; a build with
`VERCEL_ENV=production` fails naming every missing one (`build/publisher.ts`). It does not fail closed: a
`--prebuilt` deploy or system variables turned off would skip it, so the launch checks in
`docs/deploy.md` read the build log and `/legal`. The owner publishes in his own name, for Jellycat Studio, a SASU
being formed; the wording of that status is an env value, not code. SIRET, registration and VAT
fields are gone until the company is registered. The phone is required because LCEN article 6
III-1 asks a natural person for name, address and phone (the dispatch's list had no phone; to
confirm with the owner). The notice names both hosts from their own legal pages, Vercel Inc.
(vercel.com/legal/privacy-notice) and Supabase Pte. Ltd. (supabase.com/terms); neither publishes a
phone number, so their published contact address stands in. Not verified: no published number
found. Looked on 2026-12-20 at vercel.com/legal/dpa, /legal/privacy-notice, /legal/terms (its only
number is JAMS, the arbitration body), /contact and /contact/sales (/legal/imprint and
/legal/eu-dsa are 404), and at supabase.com/legal/dpa, /privacy, /terms, /legal, /company,
/contact/sales, /contact-us and /security. The long pages were read partly through a summary. Supersedes "The publisher's identity
is the owner's to fill".

## 2026-12-20 · Launch closed: new accounts refused until the DPA question is settled

Production opens with sign-ups disabled on the hosted project (`disable_signup`), once the owner's
own account exists, so Punaise processes no one else's personal data (the owner's call, "Launch
closed, ask Supabase"). Why: Supabase's terms (supabase.com/terms, section 7, read 2026-12-20)
incorporate its Data Processing Addendum except that it "does not apply to Customer's use of any
free tier", until the customer upgrades to a paid plan, and they leave the customer responsible for
keeping personal information out of a free tier where the law requires a DPA. The clause names "the
Turso Services", which reads as a drafting slip, so whether it covers this project is unclear; the
owner asks privacy@supabase.com himself.

- **Reopening:** Supabase confirms in writing that its DPA covers the free plan, or the project
  moves to a paid plan with the DPA in force. Then sign-ups reopen (`disable_signup` false), and
  `docs/privacy.md` names the email provider once an EU SMTP sender replaces the built-in mailer.
- **The sign-in page says so.** It reads `disable_signup` from Supabase Auth's public
  `/auth/v1/settings` rather than keeping a copy, so reopening is one setting: while sign-ups are
  closed it shows "New accounts are closed for now. Existing accounts sign in as usual." A refused
  new account, by GitHub (`signup_disabled`, sent back in the address) or by email link
  (`otp_disabled`), shows the same sentence instead of Supabase's message
  (`src/features/auth/sign-ups.ts`).
- Existing accounts keep signing in, and their MCP clients (Claude Code and Codex) keep
  authorizing: consent and grants need no new account.
- **The privacy notice's transfers line** (the dispatch's call on the owner's behalf, who is the only
  user for now): transfers to Vercel rely on the standard contractual clauses in its DPA; for
  Supabase, the data is in Paris and whether its DPA covers this free project is being confirmed
  with Supabase, with new accounts closed meanwhile. It replaces "the standard contractual clauses
  in each provider's DPA", which may not hold for Supabase's free tier. To revisit before sign-ups
  open.

## 2026-12-20 · A provider linked later fills the profile's gaps

Linking GitHub to an account first opened by magic link left its profile with the email's local
part as name and no avatar: the profile was filled only when the account was created. Supabase Auth
links an identity by inserting into `auth.identities` and merging the identity's data into
`auth.users.raw_user_meta_data` (auth v2.200.0, `internal/api/external.go`, LinkAccount), and it
merges that data again on every later sign-in. A trigger on the `auth.users` update now fills the
profile (migration `20261220050000_profile_from_linked_identity.sql`):

- **The avatar** when the profile has none; **the name** while it is still the fallback the account
  got at creation (the email's local part, or "someone"). The brief said "when empty", but the name
  is never empty, so the fallback is what counts as empty (the session's reading, reported to the
  owner).
- **Only data new to the metadata counts**, so a later sign-in never puts back an avatar or a name
  the person cleared. A name the person set to exactly their email's local part reads as the
  fallback; no screen edits the profile yet, so only a direct API write can reach that case.
- The trigger is on `auth.users`, as the other two are, rather than on `auth.identities`: a trigger
  there is known to work on the hosted project.
- An idempotent backfill in the same migration fixes profiles linked before it.

## 2026-12-20 · Toasts: what they say, where, and to whom

The owner asked for toasts wherever an action succeeds or fails silently or with easy-to-miss text.
They are shadcn's Sonner (`src/components/ui/sonner.tsx`), called only through
`src/lib/notify.ts`:

- **What gets one:** a workspace created; a card pinned, moved or its description saved; a comment
  posted; a pull request link added or removed; a client revoked; the data export downloaded; the
  account deleted; the magic link sent; and a failure the page shows nowhere else (the board's live
  refresh, sign-out, a GitHub sign-in that Supabase refuses before leaving the page). The consent
  page's Deny and its workspace list, which failed silently, now show their error inline instead. A failure
  already shown inline (`role="alert"` next to its form) gets no toast.
- **What screen readers hear:** each message once. Sonner's own region is set to `aria-live="off"`
  and the Toaster's two regions speak instead, polite for news and assertive for errors. Base UI's
  modal sheet keeps live regions exposed, so a toast is heard from inside the card sheet too. The
  magic-link toast is silent: the form's own `role="status"` line, kept, says it.
- **Time (2.2.1):** a success lasts 6 s, paused on hover, on Sonner's hotkey (Alt+T) and while
  keyboard focus is in the stack, which also spreads the stack so the focused toast is seen; an
  error stays until closed. Closing the toast that has focus moves it to the next toast or back
  where it came from, never to the page; a pointer close leaves focus where it was.
- **A failure that repeats** (the board's live refresh) is one toast, said aloud once, and it goes
  when a refresh works or the board is left.
- **Where** (superseded on 2026-12-21: bottom right from md up, see "One slim footer, toasts at
  the bottom right"): top centre, over the header's empty middle; below 600 px, just under the header, above
  the board's first card. At the bottom, a lasting error hid the footer's links and a long
  column's "Add a card" at 375 px (2.4.11).
- Copy is short and plain, with no exclamation marks. The CSP needs no new allowance: Sonner's
  injected `<style>` falls under the existing `style-src 'unsafe-inline'`, checked against the
  production build.

## 2026-12-20 · The card is a modal sheet at every width

The owner found that Escape and a click outside did not close the card on a wide screen: from
768 px up it was a non-modal region beside the board, so neither did anything there. The card is
now shadcn's Sheet (Base UI's Dialog) at every width, full width on a phone, 28 rem from 640 px.

- Escape, a click outside and the close button close it; the description saves first and focus
  returns to the card's tile. A click on a toast is not a click outside, and the Escape that ends
  an input method's composition does not close it.
- It slides in and out with shadcn's own transition (a fade and 2.5 rem of travel, the overlay
  fading with it): the board keeps the sheet mounted until Base UI says the exit has played, and
  opens it a frame after mounting so the entry plays too. With reduced motion asked for, the
  app's global rule cuts every transition to nothing: no slide, no fade.
- **No non-modal side panel kept.** It would need its own Escape, outside-click and focus-return
  code next to the Sheet's, and with the board still live beside it the keyboard has two places to
  be. One kind of card view is one set of behaviour to keep right.
- The modal hides the board from screen readers, so the move failure shows inside the sheet; a
  move's toast is heard there because Base UI keeps live regions exposed.
- **An unsent comment is kept, not asked about.** Closing the card keeps its draft, per card, in
  the tab's memory; reopening it shows the draft again, and a reload drops it. A question on every
  close would get in the way of the close the owner asked for, and nothing is stored anywhere.

## 2026-12-20 · Archiving and deleting cards

- **Archive** is reversible. `cards.archived_at` hides the card from the board, search and
  `list_cards`; the board's Archived sheet lists a workspace's archived cards, newest first, and
  restores one to the column it left. Archive and restore each leave an activity row; archiving
  twice keeps the first date.
- **Delete** is permanent, behind a dialog that names the card, Cancel first. Its comments and
  links go with it.
- **A deleted card's history goes too.** `activity.card_id` cascades and stays so: deleting for
  good means its comments' text and its log go, not linger in rows that point at nothing. The
  workspace keeps one `card.deleted` row naming the title and the old id, stamped with who did it
  and through which client. Deleting a whole workspace writes no such row.
- **Who** (the owner's ruling, on the session's proposal): any member archives and restores;
  deleting is for the web app only (`private.is_web()`), by the card's author or a workspace
  owner, so a member cannot erase someone else's work. An MCP client archives with `archive_card` under the
  `manage_cards` grant, since it takes a card off the board as a move does; it never restores or deletes. The
  guard trigger refuses a client's restore and the delete policy refuses any client.
- **Undo:** archiving says "Card archived." with an Undo action that restores the card; the toast
  lasts 10 s, pauses like any toast and is reached with Alt+T. Focus goes to the Archived button,
  where the card can be found again. A delete has no undo; its toast names the card.

## 2026-12-20 · Renaming and deleting workspaces

- **Who** (proposed in the task the dispatch relayed from the owner, recorded as proposed; not yet
  confirmed by the owner in his own words): a workspace owner renames and deletes it, from the web
  app only (`private.is_web()` and `private.is_owner()` in the update and delete policies). A plain
  member can do neither, and no MCP client can, whatever its grants: no tool exists, and the
  policies refuse a client's token on PostgREST too. Open with it: an owner deletes the other
  members' words too, with no warning or export (`docs/deploy.md`, "Before opening sign-ups").
- **Rename** keeps the name checks (1 to 80 characters, not blank) and writes a
  `workspace.renamed` activity row with the old and new names. A guard trigger keeps the id,
  creator and creation time, so the update can change the name only; the creator may still become
  null when that person's account is deleted.
- **Delete** is permanent and cascades through the existing foreign keys: columns, cards,
  comments, card links, activity, memberships and MCP grants go with the workspace, and no other
  workspace's rows are touched (`tests/integration/workspaces.test.ts` counts both). It leaves no
  activity row, as there is no workspace left to log in. A client that held a grant on it keeps its
  grants elsewhere. The privacy notice's "How long" says what someone wrote can also go with its
  workspace.
- **Where: a settings page, `/w/<id>/settings`**, linked as Settings from the board's header for
  owners, over a dialog from the sidebar item's menu. A page has an address, needs no menu part the
  icon rail would have to hide, does not stack the delete confirmation on top of another dialog,
  and fits 375 px as any page does. A member who opens the address reads that only an owner can
  rename or delete it.
- **Confirmation:** the delete dialog asks the person to type the workspace's name, and focus
  starts in that field; a wrong name is refused in words next to it. The button stays enabled, so
  focus never drops out of the dialog.
- **A workspace that is gone** (deleted here or in another tab, or the person removed): its board,
  a card link into it and its settings page say so in an error toast, reload the sidebar's list,
  then replace their history entry with `/`, which opens another workspace. Another tab that still shows the board
  finds out at its next load or write: the deletion sends nothing over Realtime, because a delete
  event cannot be filtered by the policies and would tell every subscriber which workspace went.
- **A deleted card leaves the history.** The board opens a card with a history entry that
  remembers the board it came from. Deleting the card, or finding it gone, goes Back to that board
  entry instead of replacing the card's entry with a second copy of the board, which made the next
  Back seem to do nothing; a card reached any other way (a link) still replaces its own entry.
  Closing a card (Escape, a click outside, the close button) and archiving one still push the board,
  so Back reopens the card, archived or not, as before.


## 2026-12-21 · Moving cards by drag, by key and from the sheet

- **Dragging a card** draws it above the board in a portal, with a dashed slot where it will land;
  the browser's own translucent drag image is replaced by a blank one. Native HTML5 drag events
  stay, with no library: dnd-kit's stable packages have not shipped since 2024, and Pragmatic drag
  and drop is native underneath, so its drag image would be translucent too. A drop between cards
  sets the card's place; the sheet's Column select and MCP `move_card` still put it last.
  Verified by the owner with a real mouse drag in Chrome, Firefox and Safari on 2026-12-21: the
  blank drag image hides the browser's own, hiding the source tile keeps the drag going, and drop
  and Escape land as the slot showed. Touch drag is not verified; at 375 px the sheet's Column
  select and Move buttons cover every move.
- **Reordering without dragging** (the owner's ruling, for WCAG 2.1.1 and 2.5.7): on a focused
  tile, Alt+Up and Alt+Down move the card a place within its column, Alt+Left and Alt+Right move it
  to the end of the column beside. The sheet has Move up and Move down buttons, disabled at the
  ends but still focusable, so the last step keeps focus. Focus stays on the moved card's tile.
- **What is said:** a move by key or by the sheet's buttons is said through the polite live region,
  with the card's new place ("2 of 5 in Backlog"), and shows no toast; at an end it says the card is
  already first or last. **A reorder shows no toast**, by drag either. A drag or a select across
  columns keeps its toast, as before.
- **The keys:** Alt with an arrow is not a macOS shortcut on a button (Option+arrows move by word
  only in text), and VoiceOver's own commands add Control. In Chrome and Firefox on Windows and
  Linux, Alt+Left and Alt+Right are Back and Forward; the tile takes them first and cancels them,
  so they never leave the board while a tile has focus. NVDA and JAWS in browse mode keep the arrow
  keys for reading: a screen reader user moves by key in focus mode, or with the sheet's buttons.
  Not verified with NVDA or JAWS.
- **Positions** are epoch seconds in a double. The web names the dropped card's neighbours and
  `public.move_card_between` takes the midpoint of their current positions, so a board with stale
  positions still lands the card where it was dropped. When the gap is too small for a midpoint
  (about a dozen drops into the same slot), it first renumbers the column one second apart in its
  current order (the owner's ruling: quiet renumber). The renumber is no one's action: it writes
  no activity row and leaves `updated_at` alone, so search's "recent first" does not change.
- **Why no move can be made quiet:** `move_card_between` runs as the caller, so RLS, the guard
  and the log apply to the move as to any update. Only `private.renumber_column`, security definer
  and refused to anyone who may not move cards in that workspace, turns `punaise.renumbering` on,
  transaction-local, for its own update of positions in their existing order, and turns it off
  before it returns. The log and guard triggers skip only a position-only change while it is on.
  No API caller can set it: PostgREST runs no SET and exposes neither `set_config` nor the private
  schema. The renumber locks the column's cards first and skips any row that changed under it, so
  a move committed meanwhile is never written back quietly; and `cards_position_bounded` keeps
  positions finite and within epoch range, so a renumber can never collapse a column into a tie;
  a move that would push a position past the bound is refused, which epoch seconds never near.
  `tests/integration/card-order.test.ts` checks each of these, and a client granted read only that
  names two tied neighbours is refused the renumber.

## 2026-12-21 · One slim footer, toasts at the bottom right

The owner's calls: "The out close on the toast is weird and they should be on the bottom right",
and one slim footer everywhere instead of the full one on pages and the slim one on boards.

- **One footer, every page**, signed in or out: Privacy, Legal notice, Source, the other
  language, then "© 2026" with the publisher and, from `sm` up, the version with its sha, in one
  33 px line ("A footer on one line"); where the links don't fit on one line (French at 320 px),
  it wraps instead of cutting a link off. The full footer's brand block, Product and
  Project groups are gone: the sidebar is the navigation, and the security policy and MCP setup
  are reached from the repository. The footer stays the `contentinfo` landmark with one `<nav>`,
  "Legal and source"; every link stays 24 px tall. The mark's contrast pair goes with it.
- **Toasts at the bottom right from md (768 px) up**, above the footer: the footer publishes its
  height as `--footer-height` and the stack sits 12 px over it, so a toast never covers its links.
  Below md they stay at the top centre, under the header, as before.
- **A lasting error never covers a control.** While an error waits at the bottom, the toaster
  measures how far the stack reaches up, every frame while it slides and again on resize or any
  change to the stack, skipping toasts sonner hides. The board pads its bottom by
  `--toast-clearance` (the reach above the footer), so the columns and a full column's "Add a
  card" end above it; other pages pad `main` by it and `scroll-padding-bottom` keeps a control
  scrolled into view above it; the card and archived sheets, which cover the footer, pad their
  scroll by `--toast-reach` (from the window's bottom), so Archive and Delete stay clear. Checked at
  1280 and 1024 px. A success leaves the layout alone: it is gone in six seconds.
- **The close button** is the app's own, not sonner's corner badge: passed as the toast's action,
  with an Undo passed as its cancel, so the toast reads and tabs Undo, then Close, in the order
  they are seen. A 24 px icon button named "Close the notification", muted text (3:1 as a graphic
  on the popover, pinned), the accent on hover. The live regions and the timing rules are
  unchanged.

## 2026-12-23 · A workspace names its GitHub repository

The owner's ruling: a workspace may name one GitHub repository, optional, asked for when it is
created and changed in its settings.

- **Data:** `workspaces.repository`, `owner/name` or null (`20261223000000_workspace_repository.sql`).
  `workspaces_repository_valid` holds GitHub's name rules, the same as `card_links`' (account:
  letters, digits, single inner hyphens, 39 at most; repository: letters, digits, `.`, `_`, `-`, 100
  at most, not `.` or `..`), so a direct write, an owner-role one included, stores nothing else.
  The case is kept as given; GitHub ignores it. The check admits a `.git` suffix, which the app
  strips before writing, so only a direct write can store one, and it still points at github.com.
- **Input:** `parseGithubRepository` in `src/domain/github-link.ts`, on the same URL reading as
  pull request links, takes `owner/name` or the repository's URL, with or without the scheme, `www`,
  `.git` or a trailing slash, and drops a query string or fragment. A deeper page (`/tree/main`,
  `/pull/12`) is refused rather than cut, so a pasted link never names the wrong thing.
  `src/db/board.ts` parses before writing; a blank value clears it.
- **Who:** the same rights as a rename, a workspace owner on the web; the existing update and
  insert policies already say so. A member and an MCP client are refused, on PostgREST too.
  Setting, changing or clearing it writes a `workspace.repository_changed` activity row with `from`
  and `to`, at creation included; a rename writes none.
- **Where:** the creation form (the dialogs of the sidebar and of an empty `/`) has an optional "GitHub
  repository" field under the name, with the hint "owner/name or a GitHub URL"; a value it refuses
  is said next to that field and focus goes there. Settings has a "GitHub repository" section
  under the name, with Save and, when one is set, Clear; focus stays in the field after a clear.
- **The board header** shows, when one is set, a 32 px icon link to `https://github.com/owner/name`
  in a new tab, `rel="noopener noreferrer"`, named "Open owner/name on GitHub, in a new tab", with
  the tooltip "owner/name on GitHub" on hover and keyboard focus. It is a plain link: no GitHub API
  call and no GitHub permission (`docs/auth.md`).
- **No GitHub mark:** lucide's generic `folder-git-2` glyph, as the board's pull request badges use
  a generic glyph. GitHub's logo page (brand.github.com/foundations/logo, read 2026-12-23) lists
  "Use a permitted GitHub logo to link to GitHub" as allowed, but also says not to use its logos
  "without GitHub's prior written permission", keeps the standalone Invertocat for "GitHub-owned
  environments or where the brand is already clearly established", allows it only in white, black,
  grey or green, and gives its size and clear-space rules only as an image. That leaves the use
  unclear without asking GitHub, and the brand ruling for Claude and Codex already chose words over
  marks, so the name "GitHub" is in the link's name and tooltip instead.
- **MCP:** `list_workspaces` returns each workspace's `repository` (or null), read-only, so a client
  knows where the workspace's code lives. No tool sets it.

## 2026-12-23 · Kanban v2: columns, two management grants, card fields, filters

The owner's rulings; the build follows `docs/plans/kanban-v2.md`, slice by slice, and each
slice's own entry says what it built.

- **Columns** are per workspace: any member, and a client with board management, creates,
  renames, reorders (by drag and by keyboard, as cards) and deletes them. A workspace keeps at
  least one column and holds at most 20.
- **Only an empty column is deleted**, for every caller. Empty means no live card. Archived cards
  in it lose their column (only an archived card may have none) and are restored to a column the
  person picks. Why: clients archive but never restore or delete, so if archived cards blocked
  the delete, a client could empty a column and never finish; this way nothing is lost.
- **The done column:** a workspace may mark one column as done, from that column's menu. Cards in
  it never show overdue, and MCP says which column it is. Why: the column is the status, so only
  the board can say which one means finished.
- **Two management grants instead of `move`** (the owner's words: "we should separate card and
  column management grants"). `manage_cards` covers moving, reordering and archiving cards,
  editing their title, description and fields, setting their labels and their checklist items.
  `manage_board` covers columns (create, rename, reorder, delete when empty), the label palette
  (create, edit, delete) and the done column. Grants given as `move` become `manage_cards` only and
  keep working with the tokens already issued; a client asks for board management at its next
  consent, where it is unticked by default. Why: a client trusted to work cards is not thereby
  trusted to reshape the board everyone's cards sit in.
- **Title and description are card management** ("Yes, under manage"): a client with
  `manage_cards` edits them, stamped and logged like every other change. It replaces the V1 rule
  that a client may not edit them.
- **Card fields at creation follow `create`**, changes after creation follow `manage_cards`.
  Restoring and deleting a card stay the web's own.
- **Card fields:** blocked with an optional reason, priority (none, low, medium, high, urgent),
  labels (per workspace, a name and a colour from a fixed palette measured for contrast, several
  per card), an optional due date (a date; overdue is said in words, never by colour alone), an
  optional assignee who is a workspace member (an agent acts under the person who authorized it,
  so there is no agent assignee), and a checklist with done ticks, an order and a progress count on
  the tile. There is no status field.
- **Caps** as abuse bounds: 20 columns and 50 labels per workspace, 10 labels and 100 checklist
  items per card.
- **Filter and sort** per board, in the URL so a view is shareable and Back undoes a change: text,
  label, assignee, priority, blocked, due (overdue, this week, none); sort within columns by manual
  (the default), priority, due or last edited. Outside manual sort, drag is off and reorder keys
  explain why, while moves to another column keep working. MCP `list_cards` and `search_cards`
  take the same filters, through the same code.
- **On the web** any member manages cards, columns, labels and the done column; an owner's own
  powers stay renaming and deleting the workspace.

## 2026-12-23 · The two management grants, built

Slice 1 of `docs/plans/kanban-v2.md` (`20261223005000_management_grants.sql`).

- `move` is renamed `manage_cards` in place (`alter type … rename value`): grant rows and policies
  hold the value by its OID, so every grant follows with no row rewritten, and tokens already
  issued keep working, since grants are read per query. `private.renumber_column`, the one
  function body that named `move`, is replaced. Checked once locally on three real grant rows: they
  read `{read,comment,move}` and `{read,comment,move,create}` before the migration and
  `manage_cards` in place of `move` after it.
- `manage_board` is added to the enum and named by nothing yet; the consent page offers it once
  it covers columns. No existing grant gets it.
- The card guard no longer refuses a client's title and description edit: `manage_cards`, the
  update policy's grant, covers the whole card, and the edit logs `card.edited` with the client's
  name like any other change. The new MCP tool `update_card` takes a title, a description or both.
- The consent page reads "Manage cards: move and archive cards, edit their title and
  description", ticked by default with Read and Comment, as Move was. Connections shows each
  action by its label rather than its enum value.
- Deploy order: the migration, then the deploy, back to back. In between, a consent page still on
  the old bundle sends `move` and is refused with an error.

## 2026-12-23 · Columns, built

Slice 2 of `docs/plans/kanban-v2.md` (`20261223010000_columns.sql`).

- **Positions** are doubles, as cards' are: `create_column` and `move_column_between` take the
  midpoint of the neighbours (refusing a neighbour from another workspace) and renumber the workspace's columns quietly when no room is left
  (`private.renumber_columns`, refused without `manage_board`, no activity). The old unique
  `(workspace_id, position)` is gone; `listColumns` orders by position, then id.
- **Who:** the insert, update and delete policies ask `private.can(workspace, 'manage_board')`, so
  any member on the web and a client with board management. Columns carry no author column: the
  log says who did what.
- **The log:** `column.created`, `column.renamed`, `column.moved`, `column.done_set`,
  `column.done_cleared`, `column.deleted` (with how many archived cards lost their column), all with
  `card_id` null. A new workspace's four default columns log nothing: they are part of its creation,
  and a column inserted in the transaction that stamped its workspace's `created_at` is skipped.
- **The done column** is `columns.done`, at most one per workspace (a partial unique index).
  `set_done_column(ws, column)` takes the workspace's column locks, refuses a column outside the
  workspace before changing anything, then clears the old one and marks the new one, or none; two
  calls at once run one after the other; a caller without board management is refused, even to
  clear. A new column is never born done.
- **Deleting** goes through a `before delete` trigger: it lets a workspace's own cascade through, then
  locks the workspace row, refuses a column holding a live card and the workspace's last column,
  and nulls the column of its archived cards under `punaise.deleting_column`, leaving their
  `updated_at`, as a renumber does. The trigger is security definer, so board management alone
  deletes a column that holds archived cards. The card guard allows
  a null column only under that flag, for that column, so no caller can null one itself; a restore
  of a card with no column must name one. Checked: two concurrent deletes of the last two columns
  leave one; four moves racing a delete leave every live card in a column that exists.
  A column write racing its workspace's own delete can end in a deadlock that Postgres detects,
  aborting one side with nothing half done, as card writes against a workspace delete already do.
- **The board:** each heading has a menu button ("Column actions, Backlog") with Rename, Mark as
  done column, Move left, Move right and Delete column. Alt+Left and Alt+Right on that button move
  the column, said aloud ("Backlog moved to 2 of 4.") with focus kept on it. The heading itself
  drags, with the cards' overlay and a dashed slot (`use-drag.ts` serves both kinds). Rename turns
  the heading into a field (the heading stays, visually hidden, so the column's region keeps its
  name): Enter saves and Escape cancels, each returning focus to the menu button; leaving the
  field cancels and leaves focus where it went. Delete always opens a dialog: with live cards it says how many and offers only Close;
  empty, it explains the archived cards and offers Cancel first. "Add a column" closes the lane.
- **MCP `update_column`** with both a name and `done` sets the mark first: a refused mark changes
  nothing, and the rename after it has no race to lose.
- **Restoring** a card whose column is gone: the Archived sheet shows "Its column was deleted"
  and a column picker; the card sheet's Column field picks it too. An Undo toast left from the
  archive says the database's refusal if the column went meanwhile.
- **Reloads** coalesce: the board runs at most one live fetch and queues one, so a burst of activity
  rows costs two fetches. Each fetch's answer is applied unless a newer fetch's already was, so an
  awaited reload always ends with a board at least as new as its own fetch, and the focus move
  after it finds the new column.
- Checked in the browser pane on a throwaway workspace, by keyboard, in dark and light and at
  375 px: move by Alt+Right, mark done, rename, the two delete dialogs and focus after each, restore
  to a picked column, add a column. Not verified: a real mouse drag of a column (the probe: drag a
  heading in Chrome, Firefox and Safari, as the owner did for cards).

## 2026-12-23 · Card fields, built

Slice 3 of `docs/plans/kanban-v2.md` (`20261223020000_card_fields.sql`).

- **The fields** are columns of `cards`: `blocked_at`, `blocked_reason`, `priority`
  (`card_priority`, none to urgent), `due_on` (a date) and `assignee_id` (a profile, null on the
  account's deletion). The guards stamp `blocked_at` from the clock and keep it while the card
  stays blocked; unblocking clears the reason, and a reason on a card that stays unblocked is
  refused by a check rather than dropped. The assignee is a member of the card's workspace
  (`private.has_member`), at creation and after.
- **Who:** the update policy's `manage_cards` covers every field; at creation they are under
  `create`, through `public.create_card` (security invoker, so the insert policy and guard
  apply), which pins the card in its first column unless one is named. Creation is one
  `card.created` row; each later change is its own row (`card.blocked`, `card.unblocked`,
  `card.block_reason_changed`, `card.priority_changed`, `card.due_changed`, `card.assigned`).
- **A deleted account** unassigns its cards through the foreign key, with no activity row and the
  card's `updated_at` kept (the guard compares the whole row with the author and assignee put
  back), and `delete_my_account` nulls the person's id in `card.assigned` and `owner.changed`
  rows. The export adds `cards_assigned` and the activity rows that name the person without
  being theirs: an assignment someone else made, an ownership handed to them
  (`20261223021000_card_fields_fixes.sql`, since the fields migration has run in production). A
  scrubbed assignment row carries `from_deleted` or `to_deleted`, so the sheet says "assigned the
  card to a deleted user" rather than reading it as an unassignment.
- **Blocked and a reason at once:** `blocked: false` with a reason is refused, at creation and
  after (`board.ts`), rather than one silently winning.
- **MCP:** `create_card` takes `priority`, `due`, `assignee`, `blocked` and `blocked_reason`;
  `update_card` takes the same, with null to clear. The owner's rulings: `assignee` is `me`, a
  member's id or their name, case ignored, and a name two members share is refused with their ids,
  as columns are found by name; a reason given alone blocks the card, at creation and after.
  Every card the tools return carries its fields, the assignee as `{id, name}`;
  `list_workspaces` lists each workspace's members.
- **The board:** a tile's button is named by its title and described by its details (Blocked, the
  priority, "Due 3 Jan" or "Overdue · 2 Jan", the assignee's avatar read as "Assigned to …",
  links), each with visible text; overdue never shows in the done column, and the date is the
  viewer's, checked each minute (`use-today.ts`, `src/domain/due.ts`). The card sheet's Details,
  after the description, holds Priority, Assignee, Due date with Clear, and Blocked with its
  reason; each saves on its own (the date and the reason on leaving the field) and is said
  through the polite live region. Saves run one after another, so a field saved on leaving it
  lands before the click that left it; a half-typed date is refused, not taken as a clear. The
  activity list names the new value ("set the priority to
  High", "assigned the card to Ana").
- **Avatars** are one part, `src/components/member-avatar.tsx`, for the account menu, tiles and
  the assignee list.
- **Checkboxes** point at their label by `aria-labelledby`: Base UI puts the `id` on its hidden
  input, so `<label for>` alone names nothing a screen reader reaches.
- Checked in the browser pane on a throwaway workspace, by keyboard, in light and dark and at
  375 px: priority, assignee, due date and the overdue tile, block and reason, the activity
  wording, and focus kept on each field.

## 2026-12-23 · Labels, built

Slice 4 of `docs/plans/kanban-v2.md` (`20261223030000_labels.sql`).

- **The palette** is `labels` (a name of 1 to 30 characters, unique per workspace with case
  ignored, and a `label_color`), at most 50 per workspace; a card carries at most 10
  (`card_labels`). Both caps count under a lock on the workspace or the card row.
- **One write path** for a card's own fields and labels: `public.update_card(card, fields,
  add_labels, remove_labels)`, one transaction as the caller, so all of it lands or none of it
  does; `fields` names only what changes and any other key is refused. `updateCard` and MCP's
  `update_card` both call it. The sheet's label picker calls `public.set_card_labels(card, add,
  remove)`, which `update_card` uses for its labels. `set_card_labels` says "you may not change
  this card's labels" before writing when the caller holds
  neither `manage_cards` nor `create` on a card it pinned in the same call, since a removal the
  policy refuses would otherwise do nothing quietly. `create_card` gains `labels`, written in its
  own transaction under `private.created_here`.
- **The log:** `label.created`, `label.changed` and `label.deleted` (with how many cards carried
  it), `card.label_added` and `card.label_removed` with the label's name at the time. A label taken
  off with its label or its card is not logged on the card.
- **MCP:** `create_label`, `update_label` and `delete_label` resolve a label by id or by name, case
  ignored; `create_card` takes `labels` and `update_card` takes `add_labels` and `remove_labels`.
  A label that does not exist is refused, never created. The reading tools return labels as
  `{id, name, color}`, in the order they were put on (one call's labels by id).
- **Authorship:** a label keeps its `created_by`, which only an account deletion clears (the
  guard checks the author's profile is gone), as cards do. `log_card_label` returns early when the
  workspace is gone, so a workspace delete never depends on the order of its cascades.
- **Settings:** the Labels section is shown to every member, since the palette is board
  management, which every member holds on the web; the name, repository and danger zone stay the
  owner's. Each row renames in place, recolours through a menu and deletes behind an
  `AlertDialog` that names how many cards carry the label; after a delete, focus goes to the new
  label's name field.
- **Colours** are picked from `DropdownMenu`'s radio items, each named in words with its swatch;
  there is no radio group part. An item closes the menu on its pick.
- **The card sheet's picker** is the multi-select (below): labels are put on and taken off one
  by one, each shown at once while it saves, and at the cap the rest are off with the reason. "New
  label" beside it opens `popover` (pulled from the registry, its `cn` import rewritten to
  Punaise's own, and an `anchor` passed through) with the name field focused; focus goes back to
  "New label" when it closes.
- **Contrast:** each colour's text on its tint is pinned at 4.5:1 and its dot on the card at 3:1,
  in both themes, in `tests/contrast.test.ts`.
- Checked in the browser pane on a throwaway workspace, by keyboard, in light and dark and at
  375 px: creating, renaming, recolouring and the delete dialog in the settings; putting a label on,
  creating one from the sheet, the announcements, focus, the tile chips and the activity wording.

## 2026-12-23 · Production migrations run from a clean clone

Production migrations run only from a clean clone of the commit being shipped, never from the
working folder (`docs/deploy.md`, step 2). Why: `supabase db push` reads the migrations folder,
not git, so a migration still being written, uncommitted and unreviewed, runs in production with
the rest; once it has run there it is frozen, and every fix to it needs a migration of its own.

## 2026-12-23 · Checklists, built

Slice 5 of `docs/plans/kanban-v2.md` (`20261223040000_checklists.sql`).

- **The items** are `checklist_items` (a body of 1 to 500 characters, a `done_at` the guard stamps
  from the clock and keeps from the first tick, a fractional `position`), at most 100 per card,
  counted under a lock on the card row. Changed under `manage_cards`; added under `create` only to
  the card the same transaction pinned (`private.created_here`), which is how `create_card` writes
  its `checklist`.
- **Order** follows the midpoint rule: `add_checklist_item(card, body, after)` and
  `move_checklist_item_between(item, above, below)` share `private.checklist_slot`, which
  renumbers the card's items quietly when no room is left (no activity row, `updated_at` kept).
  One neighbour stands for its place (the item after `above`, or before `below`, is found there);
  two must be next to each other. A neighbour from another card, the item itself, or two that are
  not adjacent is refused, so a stale request fails instead of landing elsewhere.
- **Progress** comes from the view `checklist_progress` (security invoker, so RLS applies): the
  board embeds one `{done, total}` row per card rather than every item.
- **The log:** `checklist.item_added`, `item_checked`, `item_unchecked`, `item_edited` (from and
  to), `item_moved` and `item_removed`; nothing when the card or the workspace goes.
- **MCP:** three tools of their own, since an item has an id and a place; `update_checklist_item`
  moves first, then changes the text or the tick, as two writes: when the second fails after the
  move, the error says the item moved. Each returns the card's checklist as `{id, text, done}`.
- **The sheet:** each item is a grip, a checkbox named by its text, a button that opens the text
  for editing (Enter saves, Escape cancels without closing the sheet), and an "Item actions" menu
  with Move up and Move down (disabled at the ends) and Remove; the menu gives focus back to its
  button, and once a removal has redrawn, focus goes to the next item, the one before, or the add
  field. Alt+Up and
  Alt+Down move an item from any of its controls, the menu button included, which they do not
  open. The grip drags the item with the board's native drag (`use-drag.ts`: a blank drag image,
  the row drawn in a portal, a slot where it lands, Escape cancels) and saves through the same
  `move_checklist_item_between`; a drop names the items it landed between, so a save still
  queued ahead of it cannot shift it. The grip is for the pointer only, hidden from screen readers
  and out of the tab order (the owner's ruling, 2026-12-23: a button that does nothing on Enter
  would be a dead stop, and the keyboard already has the shortcut and the menu, which is also the
  single-pointer way to move an item). Saves run one at a
  time, each reading the items as the one before left them, and each says what changed and the
  new count once the sheet has redrawn.

## 2026-12-23 · Filter and sort, built

Slice 6 of `docs/plans/kanban-v2.md`, with no migration.

- **One copy:** `src/domain/card-filter.ts` filters (text in the title or description, labels,
  assignee, priorities, blocked, due) and sorts (manual, priority, due, updated, each falling back
  to the manual order) after one fetch. The web applies it to the board it holds, so typing filters
  with no request; `listCards(db, ws, { view, me, today })` applies it for MCP. `searchCards` is
  `listCards` with the text set, over one workspace or each readable one, merged latest change
  first and cut to 50 after every filter; there is no `ilike` any more.
- **The URL** holds the view (`?q=…&label=<id>,<id>&assignee=me&priority=high,urgent&blocked=1&due=overdue&sort=priority`);
  `parseView` drops what it does not know, and the board writes back only what it read, so a bad
  link loses its junk on the first change. A menu or select change pushes a history entry, the
  search field's first keystroke pushes and the rest replace, and opening or closing a card keeps
  the query string (`boardPath`, `cardPath`).
- **Reordering** needs Manual sort: in any other, tiles are not draggable and Alt+Up or Alt+Down
  says "Reordering needs Manual sort.", and the sheet shows no Move up or Move down; moving to
  another column still works and lands last in manual order, said as hidden when the filter no
  longer shows the card there. Under a filter, a move places the card between the visible
  neighbours.
- **The header:** the search field, the Filter menu (a labelled group per filter) and the Sort
  select, then a chip per filter on, each a button named "Remove filter …", and Clear filters.
  Removing a chip moves focus to the next chip, the one before, or the search field. Column counts
  read "2 of 4 cards shown"; the result is said 500 ms after the last change.
- **MCP:** `list_cards` (with `q`) and `search_cards` take `labels` (names or ids; a name stands
  for that label in every workspace searched), `assignee` (`me`, `none` or a member id),
  `priority`, `blocked`, `due` and `today` (`YYYY-MM-DD`, the UTC date by default); `list_cards`
  also takes `sort`, since a search is a flat list kept latest change first. An unknown label, a
  malformed date or assignee, and a blank query are refused.


## 2026-12-23 · The command palette and the shortcuts sheet

⌘K (Ctrl+K off macOS) opens the palette; `?` opens the list of shortcuts. No migration.

- **The parts:** shadcn's Command, on `cmdk` 1.1.1, which brings `@radix-ui/react-dialog`,
  `primitive`, `id` and `compose-refs` with it; only cmdk's list and input render, inside Base UI's
  Dialog. Local changes to the registry's file: the sr-only title and description sit inside the
  popup, so the dialog is named and described; the input's `aria-activedescendant` follows the highlighted item, which cmdk 1.1
  leaves unset for the first one; the input takes focus as it mounts, so keys typed straight after
  ⌘K land in it. Keys show in shadcn's Kbd, with a spoken name for each glyph. Every registry part
  imports `cn` from `@/lib/utils` (clsx with tailwind-merge); the npm `cn` package the registry
  adds is removed.
- **The commands** come from `src/domain/commands.ts`, pure and tested: on the open card, move to
  another column, assign or unassign, set or clear the priority, block or unblock, archive (none on
  an archived card); on the board, each filter on or off, Clear filters (the sort kept), each other
  sort, Workspace settings for the owner; every other workspace; each other theme; Keyboard
  shortcuts. Typing ranks a label's prefix first, then every term starting a word, then a
  substring, accents ignored, groups in a fixed order (Card, Board, Go to, Filter, App); from two
  characters, cards found by title in every readable workspace follow (`searchCards`, after a
  250 ms pause), and Create card "…" on the board on screen comes last, so Enter never pins a card
  by accident.
- **One write path:** the board on screen hands the palette its actions (`board-bridge.ts`), the
  same functions its tiles, menus and sheet use. A card field joins the open sheet's save queue
  (`cardFieldSave`), so a field the palette's opening blurred saves first, and is said the way the
  sheet says it, with no toast. No board lends anything while its data still belongs to the
  workspace left behind.
- **Focus:** archive keeps its Undo toast and moves focus to the Archived button; open, create,
  settings and the shortcuts sheet move focus to what they open. Every other command, and closing
  the shortcuts sheet, returns focus where it was when the first of the two opened (the account
  menu's button when opened from that menu), or to the main content when that element is gone.
  Each opening highlights the first command.
- **Over the card sheet:** the palette and the shortcuts sheet own Escape while open, and the card
  sheet ignores the Escape or outside press that closed them (`overlayOwns`). ⌘K does not open the
  palette over a menu, a select, a popover or another dialog.
- **Single keys:** `?` is the only one. It never fires in a field, a combobox, a listbox, a menu
  or a slider, or over a modal, and the sheet's "Single-key shortcuts" checkbox turns it off (WCAG 2.1.4), kept per device in `localStorage` as `punaise.single-key-shortcuts`
  (`off`, or no key when on). The sheet stays reachable from the palette and the account menu.
  ⌘K's handler cancels the browser's default, such as Firefox's ⌘K to its search field; that no
  VoiceOver or macOS command takes ⌘K first is not verified (probe: VoiceOver on, ⌘K in Safari).
- **Shared words:** `src/domain/card-words.ts` holds the priority, sort and due labels the board,
  the sheet, the filter and the palette all use.

## 2026-12-23 · Card activity as a trace

A card's activity renders with shadcn's Trace, in `created_at` then `id` order. No migration.

- **Runs:** consecutive rows from one MCP client for one person, with no other client, person or
  web action between, fold into one collapsible run (`traceSteps` in
  `src/domain/activity-runs.ts`, pure and tested). Its header is a button with `aria-expanded`,
  collapsed by default, reading the client's name in its consented colour, "· 8 steps", the person
  and the time span; a run of one stays a plain line. Inside, each step shows its time, or its date
  when the day differs.
- **Comments and handoffs** keep their own Comments section, where the text is read in full; the
  trace shows each as one line ("commented", "handed off"), so the order of events stays whole.
- **Local change** to the registry's file: the time uses `text-muted-foreground` at full
  strength, for text contrast.
- **Contrast** is pinned in `tests/contrast.test.ts` for the trace line and the step count, and
  for the palette's heading, chosen item, placeholder and keys, in both themes.

## 2026-12-23 · Notifications

The owner's rulings: in-app only, no email and no push; built on the activity log at read time,
with no event pipeline and no rows fanned out at write time; a per-person read marker; web only.
Migration `20261223050000_notifications.sql`.

- **The rule.** A person is notified, in any workspace they belong to, of an activity row written
  by anyone but themselves on the web: another member, a deleted account, or any MCP client, their
  own included, since handoffs from their own Claude Code are the main use. As the card's
  assignee: `card.assigned` (assigned to them), `card.created` (pinned already assigned to them)
  and everything a creator hears. As its creator: `comment.added` (comments and handoffs),
  `card.moved`, `card.blocked`, `card.unblocked`, `card.due_changed`, `card.priority_changed`,
  `card.archived`, `card.deleted`, and the `checklist.item_checked` or `checklist.item_removed`
  that completes the card's checklist. Edits, labels, links, reorders, restores and the other
  checklist changes notify no one.
- **Checklist done** (the owner's ruling, 2026-12-23: a tick is too fine a grain to hear about;
  a finished list is the news). Only the change that leaves a non-empty checklist all done
  notifies, as "finished the checklist on Fix login (8/8)": the tick of its last open item, or the
  removal of its last open item (the owner's ruling, 2026-12-23: "it completes the list",
  `20261223060000_checklist_done_by_removal.sql`). Each tick and removal stays in the card's
  history and the others notify no one; removing items until none is left finishes nothing.
  `private.log_checklist_item` marks that row's `data` with `completes`, `done` and `total`.
  Adding, ticking, unticking and removing an item take a per-card advisory lock, so a change
  counts the list as every other committed change left it: of two last ticks or removals at once
  exactly one completes it. One statement that ticks or removes several items at once (only direct
  PostgREST can) counts after all of them, so each of its rows says `completes`. Unticking an item
  and ticking it again completes the list again, and so notifies again; an item added to a
  finished list reopens it, and the change that finishes it notifies. The partial indexes keep
  every tick and removal, and `private.notifications` drops the others after the scan, since a
  test on `data` is not leakproof and would cost the index under RLS (under 15 ms on 200,000
  rows either way).
- **Event time, not the card as it is now.** Each activity row carries `card_creator` and
  `card_assignee`, stamped by `private.log` from the card the change left (every caller is an
  AFTER trigger) and passed in by `log_card_deleted`, since a deleted card cannot be joined. So
  being assigned a card later does not surface its past, and being unassigned does not hide what
  was. Rows written before the migration take the card's current author and assignee, and an
  assignment row its own new assignee.
- **Why typed columns:** under RLS the planner keeps only leakproof conditions in an index scan.
  `->>` on `data` is not leakproof, nor is `auth.uid()`, so `private.notifications` takes the
  caller's id as a parameter. Two partial indexes, `activity_for_assignee` and
  `activity_for_creator` on (person, id desc), hold each role's kinds and the self-exclusion, and
  the query merges them by id. Measured on 200,000 rows over 30 workspaces as `authenticated` with
  RLS on: a page of 30 and the unread count take about 12 ms each; with the conditions written
  against `auth.uid()` the same page took 16 s.
- **Read state:** `notification_marks` holds one `read_up_to` activity id per person, and
  `notification_reads` the items opened one by one above it. Opening an item reads every item of
  its card (`read_card_notifications`), those past the loaded page too; a deleted card's item is
  read alone. Mark all read moves the marker to the newest id the panel listed, never back, and
  drops the reads it now covers. A row with a lower id that commits after the list loaded is
  marked with the rest, since ids are handed out before commit: one item, accepted. One marker per
  person rather than per workspace, because the panel and Mark all read span every workspace.
  Every existing profile starts with the marker at the newest row, so the deploy lights up no
  history; an account made later starts at 0, with nothing about it yet.
- **Access:** both tables allow the person's own rows on the web only (`private.is_web()`), so
  another member reads and changes none of them; the five functions are security invoker, so
  activity's own read policy decides which workspaces count, and each refuses an MCP client's
  token by name. No MCP tool reads notifications. Neither table is in the Realtime publication: a
  delete event there is not filtered by the policies.
- **Live:** the web listens to activity inserts, which Realtime filters by RLS, keeps only rows
  naming the person as a card's author or assignee and not their own web work, and reloads
  through `coalesce` (`src/lib/coalesce.ts`), the board's own coalesced reload, now shared: a burst
  costs two fetches. It checks again when the tab becomes visible, for reads done in another tab.
  New unread items are said once per reload through the polite live region ("3 new
  notifications."), never per row and never on the first load.
- **The panel** is a Popover from the bell, at the top bar's right beside the theme control. The
  bell is named "Notifications, 3 unread" ("more than 99" past the database's count of 100; the
  badge shows "99+"). Each item is a link to its card (a deleted card's to its board) with the
  actor's avatar and name, "via" the client in its consented colour, what was done, the card, the
  workspace and the time; unread items are bold with a dot and "Unread:" for screen readers. Focus
  goes to the newest item on opening, not Mark all read, where a stray Enter would read
  everything; Mark all read stays focusable when there is nothing to read (`aria-disabled`).
  Escape and an outside click close it and focus goes back to the bell, or wherever it was opened
  from; an item that opens a card hands focus to the card's sheet. It shares the overlay store
  with the palette and the shortcuts sheet, so one is open at a time. ⌘K has "Open
  notifications", which reaches the panel over an open card, whose modal sheet covers the bell.
  Base UI gives the sheet an Escape meant for the panel, so the sheet closes the panel itself. No
  single key opens it.
- **Privacy:** these are the person's own data, derived from existing rows. The export adds
  `notifications` (every item, as the panel lists them), `notification_marks` and
  `notification_reads`; deleting the account removes both tables' rows through the profile and
  nulls the person's id in `card_creator` and `card_assignee`. The export runs as the owner,
  outside RLS, so it keeps only the workspaces the person still belongs to. That null costs a scan
  of `activity` per deletion, since the partial indexes do not serve it, as `actor_id` already
  did; a rare path, so no plain index is added to every insert.
- **No probing:** a read row names an activity row the person can read, checked in its policy
  under their RLS before the foreign key, which would otherwise say whether a row of that id
  exists in any workspace. `read_notifications` marks only the caller's own notifications.
- **Contrast** is pinned in `tests/contrast.test.ts`: the bell, the count on its badge, read and
  unread item text on the popover and on a hovered item, the unread dot and the focus ring.
- Checked in the browser pane with two members on a throwaway workspace, the second acting from a
  script: the count and list updating live, one announcement per burst, a card the person is not
  involved in staying silent, opening by keyboard, Escape over the card sheet, Mark all read, light,
  dark and 375 px. Not verified with VoiceOver or NVDA themselves: the probe is a pass with each.

## 2026-12-23 · Editing a client's grants in place

The owner asked to change a connected client's grants from Connections instead of revoking and
reconnecting. Migration `20261223070000_edit_client_grants.sql`.

- **The editor:** Change access on each client opens one fieldset per workspace of the person's,
  its legend the workspace's name, with the consent page's five action checkboxes
  (`src/features/oauth/action-checkboxes.tsx`, the one part both pages use). A workspace with
  nothing ticked is removed; at least one action somewhere must stay, and dropping every one is
  Revoke's job, since only Revoke also ends Supabase's consent. Saving shows a toast and puts focus
  back on Change access, as Cancel does.
- **The rules, in Postgres:** `edit_client_grants(client, grants)` runs as the caller, refuses an
  MCP client's token, edits only a client that already holds a grant of the caller's (a new client
  goes through consent), and refuses a workspace the caller does not belong to; the update policy
  checks membership too. `private.guard_grant` keeps a grant row's person, client and workspace
  fixed, refuses a null action, and stamps the client's name from `auth.oauth_clients`, on every
  path, the consent page's included.
- **Grant history is private** (the owner's ruling, 2026-12-23: "Private audit, mine only"). Each
  grant given, changed or removed, from consent, the editor or revoking, writes a row of
  `grant_audit`, which only its person reads, on the web. It is in the data export and goes with
  the account. Why: in the workspace's activity log, co-members and their MCP clients would learn
  which tools someone connected and what each may do. Nothing about grants is workspace activity.
  A deleted workspace keeps its name in the rows that named it; the grants a workspace's or an
  account's deletion takes log nothing.
- Tests: `tests/integration/grants.test.ts`. Checked in the browser pane with a throwaway user and
  client: by keyboard, the toast, focus after save and cancel, light, dark and 375 px.

## 2026-12-23 · The Claude Code plugin

The owner asked for one install that connects a fresh Claude Code session to Punaise and teaches it
to pick up and hand off cards.

- **Where:** the marketplace is `.claude-plugin/marketplace.json` at the repository's root, where
  `/plugin marketplace add jellycat-io/punaise` looks for it; the plugin is `plugins/punaise/`,
  Markdown, JSON and one PNG icon, outside the app's build, type check and lint. Installed as
  `punaise@punaise`. `claude plugin validate plugins/punaise --strict` checks it.
- **The server** is production's, `https://punaise.jellycat.fr/mcp` over HTTP, named `punaise`;
  Claude Code lists it as `plugin:punaise:punaise`. Claude Code keeps one server per URL, so a
  `punaise` added by hand at the same address wins and the plugin's copy is skipped; the skills
  allow both tool name forms (`mcp__plugin_punaise_punaise__*` and `mcp__punaise__*`).
- **Skills, no commands:** `pickup` and `handoff` are `/punaise:pickup` and `/punaise:handoff`.
  Claude Code merged commands into skills, so a `commands/` folder would only repeat them, and a
  command and a skill of the same name is undocumented.
- **What the skills may do unasked:** each pre-allows only the read tools it needs (`read_card`,
  `search_cards`, and for pickup `list_workspaces`, `list_cards`). Every write, the handoff
  comment included, goes through Claude Code's own permission prompt and the person's yes in the
  chat. Pickup changes nothing, the working tree included, except the claim it asks for: with no
  card named, it asks before `next_card` (which claims what it returns) in the workspace of this
  repository; given a card, it offers `claim_card`. Handoff renews the session's claim when the
  work goes on, or offers `release_card` when it stops. The claim tools stay out of both skills'
  `allowed-tools`, so each claim also goes through the permission prompt.
- **Grants:** both skills work within what the client was granted, name the missing grant on a
  refusal, and send the person to Connections, Change access. A handoff needs Comment, and
  Manage cards for the checklist, fields and column; a claim needs Claim cards, which a grant
  given before claims existed lacks; Manage the board is never needed.
- **Brand:** the icon is Punaise's own mark (`plugins/punaise/icon.png`, 512×512, transparent,
  rendered from `public/assets/punaise-v3-mark.svg`), declared in `plugin.json` with a display
  name so the Claude Desktop app can show the plugin as Punaise by jellycat-io; no Anthropic or
  Claude mark; "for Claude Code" in words only. Claude Code reads only the display name; the
  icon is for Anthropic's directory and may show nowhere locally.
- The repository's `.mcp.json` names the local server `punaise-local`, so it never clashes with
  production's `punaise`.
- Checked in a scratch folder at project scope: validation, install from the local path, both
  skills loaded as slash commands, the server listed as needing authentication. Not verified: the
  sign-in from the plugin against production, which is the owner's to do; Claude.ai and Claude
  Desktop as a custom connector.

## 2026-12-23 · When each client was connected and last used

The owner asked to tell apart the several "Claude" rows on Connections: Claude.ai and Claude
Desktop register a new OAuth client for each connection. Migration
`20261223080000_client_use.sql`.

- **The stamp:** one row of `client_use` per person and client, written only by `touch_client`,
  which the MCP server calls with the client's own token. It takes no argument and uses the
  database's clock, so a client stamps only itself and never picks the time; it writes only while
  the client holds a grant of the person's, and at most once per five minutes. The server also
  skips the call for five minutes per warm instance, so a busy agent costs one call per five
  minutes, not one per tool call. A failed stamp only logs; the request goes on. The stamp locks the client's grants, so a
  revoke in flight finishes first and no stamp outlives the last grant. If the dates fail to
  load, Connections still lists the clients and Revoke.
- **Private, like the grant audit:** only its person reads it, on the web. It is not workspace
  activity, so co-members and MCP clients never see it. It is in the data export, goes with the
  account, and goes when the client's last grant does, revoking included (checked at commit, so
  an edit that swaps every workspace keeps it).
- **Connected on** is the earlier of the client's first grant still held and Supabase's live
  consent (`auth.oauth_consents.granted_at`): both are written when the person approves, neither
  ever moves earlier. Re-authorizing after a revoke sets a new consent time, and the revoke
  removed the grants, so a reconnected client shows its new date.
- **The source hint** is shown only when the registration settles it: "Claude.ai or Desktop"
  when every redirect URI is Anthropic's documented callback
  (`https://claude.ai/api/mcp/auth_callback` or its `claude.com` twin), since a code sent there
  reaches only Claude.ai. Claude Code and Codex get none: their callback is on the person's
  machine, where any program can register under their name, and their name is already on the
  card. Not verified: production's Claude.ai clients' redirect URIs, probe
  `select client_name, redirect_uris from auth.oauth_clients` on production.
- **The card:** "Last used 3 hours ago · Connected 23 Dec 2026", or "Never used", each time in a
  `<time datetime>` with the exact time as its title.
- **Order:** last used first, never used last, then the latest connected: the client in use is
  on top, and stale duplicates sink to where they can be revoked.
- Tests: `tests/integration/client-use.test.ts`, `tests/clients.test.ts`, `tests/when.test.ts`.

## 2026-12-23 · Claims, `next_card` and milestones

The owner's rulings; the build follows `docs/plans/claim-and-milestones.md`, slice by slice, and
each slice's own entry says what it built.

- **A `claim` grant** covers claiming a card, `next_card`'s claim, and renewing and releasing the
  client's own claim. The consent page ticks it by default, since a claim changes nothing on the
  card; Change access lists it. Grants already given do not gain it: the person adds it, as
  `manage_board`. `next_card` needs `read` and `claim`. Taking over another holder's claim is the
  web's own.
- **The lease** is 4 hours; an MCP caller picks 15 minutes to 12 hours, the web takes the default.
  Why: an agent codes for an hour without touching the board, and a dead session costs at most the
  lease, which a member can cut short on the web.
- **`next_card`'s column:** the one named in the call; else the workspace's marked ready column;
  else a column named "Ready", trimmed and case ignored; else the call is refused with how to fix
  it. The result says which rule chose the column.
- **`next_card` skips** blocked cards, claimed cards (the caller's own included) and cards assigned
  to someone else, in the order priority, due date, manual position.
- **Done and archive release the claim**, logged with the reason.
- **Claims notify no one.** Why: for a person working with their own agents, every pickup would
  ping them, and the move after it again.
- **Milestone progress** counts the cards in the done column, live or archived, out of the live
  cards plus those archived from the done column; work archived elsewhere drops out.
- **Milestones live in a sheet** from the board header, beside Archived. Any member deletes one on
  the web; over MCP a milestone is closed, never deleted.
- **The label conversion** is offered when a workspace with no milestone has two or more labels
  named `M<n>` or `Milestone <n>`; a card carrying several takes the lowest number.

### Milestones, built

- A milestone has a name (1 to 40 characters, unique in the workspace, case ignored), an optional
  due date, a manual order and an open or closed state; a workspace holds at most 50. A card
  carries at most one; a closed milestone takes no new card, and its cards keep it.
- Deleting a milestone takes it off its cards quietly: the delete itself is the activity row,
  with how many cards it held, and the confirmation names that count first.
- The export lists the milestones a person created. Account deletion needs no change for them:
  the foreign key nulls their author, as for labels.
- The sheet's row menu has "Edit name and date", Move up and down (also Alt+Up and Alt+Down on the
  menu button), Close or Reopen, and Delete…; each row has "Show on board", which closes the sheet
  and filters the board to the milestone.
- The progress bar's fill is checked at 3:1 against the card behind it, not against its track: the
  track stays muted, and the text beside the bar ("7 of 12 done") carries the value, so the bar is
  never the only cue.
- Tests: `tests/integration/milestones.test.ts`, the milestone part of
  `tests/integration/mcp.test.ts`, `tests/milestone-words.test.ts`, `tests/card-filter.test.ts`.

### The label conversion, built

- `convert_labels_to_milestones` refuses an MCP token, a workspace that already has milestones,
  and any label that is not the workspace's or not named like a milestone (`M` or `Milestone`, then
  up to six digits; case, ASCII spaces and tabs ignored), the same rule as `src/domain/milestone-labels.ts`.
  Labels with the same number go in name order.
- Deleting the labels afterwards logs one `label.deleted` per label with its card count, as any
  label delete; a card's own history shows the milestone set, not the label coming off.
- The dialog counts each label's cards, archived ones included, and lists the cards that carry
  several with the milestone each one takes.
- Tests: the conversion case in `tests/integration/milestones.test.ts`,
  `tests/milestone-labels.test.ts`.

### Claims, built

- A claim row holds the card, its holder, the client and its name, when it was claimed, its lease
  and when it ends; a card has at most one. Live claims are read through `live_claims`, which
  hides the expired. Who may read claims is "claim or read": a client with only the claim grant
  still gets its own claim back from the insert.
- A takeover is an update of the row that gives it a new id, so the old holder's id stops working;
  the triggers stamp the holder and the client from the token, never from the request.
- The holder's own writes on the card renew its claim, at most once every five minutes; a claim's
  own rows do not count. A renewal writes no activity row; the board refetches when the first
  claim it shows runs out, or an agent's goes quiet, in case it was renewed.
- An expired claim is noticed, logged as `card.claim_expired` under its holder's name, and removed
  by the next `next_card` in the workspace, a new claim on the card, or its archive or move to the
  done column. Released and taken-over rows name the holder; account deletion removes that id.
- Done and archive release the claim through a trigger of their own on cards, beside the card's
  log, so the reason (`done`, `archived`) is in the release row.
- Refusals name the holder and the end in UTC ("already claimed by max through Claude Code, until
  2026-12-23 18:02 UTC"): the words reach an agent through MCP, with no time zone of its own.
- `next_card` locks each candidate with a transaction-scoped advisory lock and skips it when it is
  taken, so parallel calls hand out different cards and none waits. It skips blocked cards itself,
  and cards with an open blocker through `private.card_ready`.
- `claim_card` needs the claim grant alone: it finds the card's workspace and whether the card is
  live through definer helpers, so a client with no read grant can still claim a card it was
  given. Only a caller who may see the workspace's claims (read or claim) is told who holds one;
  anyone else's refusal says only that the claim is not theirs.
- The implicit renewal needs the claim grant still held: a client that loses it keeps writing
  under its other grants, and its claim runs out.
- When `next_card` finds nothing, its result counts the cards it passed over in that column:
  blocked, claimed, assigned to others, and with `assignee: me` the unassigned ones.
- The board sets a timer for the first claim it shows to run out or go quiet and refetches then, again at
  each fetch, at least five seconds apart, so a browser clock ahead of the server's never leaves
  an expired claim on screen.
- On the web, a person claims a card and releases their own web claim in one press, from the card
  sheet or the palette; releasing or taking over anyone else's claim (their own agent's included)
  goes through the sheet's confirmation, which says the session may still be working, whether
  asked from the sheet or the palette.
- A column is marked as the ready column from its menu, at most one per workspace and never the
  done column; the heading says "Ready column".
- Tests: `tests/integration/claims.test.ts` (another holder's claim, 50 parallel `next_card`
  calls, expiry, renewal, done and archive, deletion and export), the claim part of
  `tests/integration/mcp.test.ts`, `tests/claim-words.test.ts`.

### A removed member's claims

- When a membership goes, that person's live claims in that workspace are released at once, with
  the reason `left` ("released the claim: its holder left the workspace"), logged as any release
  and notifying no one; an expired one is logged as expired, as at any sweep; their claims in other
  workspaces stay. Why (the owner's call): a claim of
  someone no longer in the workspace would keep `next_card` off the card for up to its lease, and
  the board could no longer even name its holder.
- A trigger on memberships does it (`20261223130000_claims_on_leave.sql`), so any removal is
  covered: no product path removes a member yet, only a workspace's or an account's deletion,
  where the release logs nothing, as before.
- Tests: the removal case in `tests/integration/claims.test.ts`, the claim case in
  `tests/integration/notifications.test.ts`.

## 2026-12-23 · Card dependencies

The owner's rulings; the build follows `docs/plans/dependencies.md`.

- **A card waits on other cards of its workspace**, never on itself, and no link closes a loop. The
  blocked flag stays a separate, manual mark.
- **A link is open while its blocker is live and outside the done column.** Moving the blocker into
  Done closes it, and so does archiving it from any column. Why (the owner's call): an archived card
  is off the board, so it no longer stands in the way; and a finished blocker archived from a done
  column that is later deleted stays closed. Restoring a blocker, or moving it out of Done, reopens
  its links, with no activity row.
- **`next_card` skips a card with an open blocker** and counts it under `skipped.waiting`.
- **Adding and removing a link is `manage_cards`'s**, as editing the blocked flag is; reading links is
  `read`'s.
- **At most 20 blockers per card.**
- **"Ready: nothing blocks it anymore"** is written on a card when its last open blocker closes, and
  notifies its assignee and creator under the existing rule (never the person's own web action).
  Adding and removing a link leaves a row on both cards and notifies no one.
- **"Waiting on others"** joins the board's filters, in the URL as `?waiting=1`, and MCP's filter
  input.

### Card dependencies, built

- A link is a `card_dependencies` row: the waiting card, its blocker, the workspace, the author
  and the client, stamped from the token. Composite keys on `(workspace_id, card id)` keep both
  cards in the link's workspace; the board reads links through `card_dependency_state`, which says
  whether each is open (`private.blocker_open`, the one definition).
- The loop check takes a lock per workspace, then walks the links in a later statement, so two
  sessions closing a loop from both ends cannot both pass; it refuses any isolation level but
  read committed, where that later statement sees the other's commit. A loop refusal names the
  card only to a caller with read.
- The ready row is written once per waiter: each waiter's check takes a lock of its own, in id
  order, so two blockers closing at once write one row. Its reason is `done`, `archived`,
  `removed` or `deleted`.
- `move_card_between` and `renumber_column` lock cards `for no key update`: `for update` waited
  on, and deadlocked with, the key share an activity row's foreign key takes on its card.
- Deleting a card deletes its links first, under the same waiter locks, and its waiters get the
  ready row when it was their last open blocker.
- MCP has `add_dependency` and `remove_dependency`; `read_card` and `list_cards` return
  `blocked_by` and `blocks`. Both tools need read with manage cards: they read the card, and a
  remove's delete finds its row through the read policy. On the web, the picker closes once the link
  is made and stays open on a refusal; its input's description counts the cards that would loop,
  since the list's arrow keys skip them.
- The plugin's pickup skill (0.2.1) names the open cards a card waits on and asks before starting.
- Measured on a seeded board of 220 cards, `card_ready` over every card takes about 160 ms (about
  0.7 ms a card), mostly the workspace check of each row read (`explain analyze` in
  `tests/integration/dependencies.test.ts`).
- Tests: `tests/integration/dependencies.test.ts`, the dependency parts of `mcp.test.ts`,
  `notifications.test.ts` and `claims.test.ts`, `tests/dependencies.test.ts`,
  `tests/card-filter.test.ts`.

## 2026-12-23 · Acceptance criteria

The owner's rulings, all as `docs/plans/acceptance-criteria.md` recommended; the build follows it.

- **Criteria are checklist items of kind `criterion`**, so they reuse the checklist's table, guard,
  order, log, completion notice and sheet part (one part per job). A card's criteria are its items
  of that kind; order, caps and completion count per kind.
- **Evidence is a note and an `https` link on the item**, both optional, only on a met criterion;
  unticking clears it, since evidence of an unmet criterion no longer holds. The trace keeps it.
- **The done column:** moving a card into it with an unmet criterion asks for confirmation on the
  web; over MCP it is refused unless `move_card` says `force: true`. Either way the `card.moved`
  row records how many criteria were unmet. The check is in the card's update guard, so a direct
  PostgREST call with an MCP token meets it too.
- **The tile** shows the criteria count beside the checklist count, not instead of it: the work's
  steps and the brief's definition of done say different things.
- **Meeting every criterion notifies** the assignee and creator, as a finished checklist does.
- **At most 20 criteria per card**, apart from the checklist's 100.
- **The plugin (0.2.2):** pickup leads with the criteria as the definition of done; handoff ticks a
  criterion only with evidence, lists the unmet ones as the next step, and never forces a move into
  Done without the person's yes.

### Acceptance criteria, built

- `checklist_items.kind` (`task` or `criterion`) is set at insert and never changes;
  `evidence_note` (up to 500 characters) and `evidence_url` (`https`, up to 2048) are checked on the
  table, which refuses evidence on a task or on an unmet criterion. A criterion's text is trimmed
  (`private.trimmed`, the same whitespace as JavaScript's `trim`), since restating matches by it.
  Evidence sent with an untick is refused rather than dropped.
- `checklist_progress` keeps `security_invoker` and counts tasks in `done` and `total`, criteria in
  `criteria_met` and `criteria_total`. Order, the caps, completion and `item_moved` all count
  within a kind.
- `private.set_criteria` restates a card's criteria as a whole list: the same text keeps its id,
  tick and evidence (of duplicates, the first by position), the rest go, new texts are added, and
  the order follows the list. It needs `manage_cards` before it reads anything, and locks the card
  row, then its items in id order, before any write, the order a tick takes, so a restate racing
  ticks neither deadlocks nor half-applies.
- The done check is in `private.guard_card_update`, under the card's checklist lock: a caller with an
  OAuth client is refused while a criterion is unmet, unless `move_card_between(..., force)` set the
  transaction's `punaise.force_done` for that card. The web's session has no client, so its
  confirmation is the web's own. `card.moved` carries `criteria_unmet` and `criteria_total`.
- `checklist.evidence_changed` records a met criterion's evidence changing without its tick, from
  and to; the activity reads it as given, changed or cleared.
- MCP: `read_card` returns `criteria` (`id`, `text`, `met`, `met_at`, `evidence`); `create_card`
  and `update_card` take `criteria`, and an empty list removes them all; the checklist tools work on
  either list and refuse an `after` from the other one; `move_card` names the unmet criteria in its
  refusal and takes `force`. `list_cards` and `search_cards` count them.
- Web: the sheet's Acceptance criteria section, after the description, is the checklist part with
  `kind="criterion"`; evidence is edited in a popover from the row menu, once the criterion is met,
  and shown under it, the link opening in a new tab. The question before Done is an alert dialog
  with Cancel focused; while a card is open it renders inside the sheet, so Escape closes the
  question and not the card. From the palette, a move runs once the palette has closed and given
  focus back, so the question opens from there. A drag never moves an item between the two lists.
- Migration: `supabase/migrations/20261223150000_acceptance_criteria.sql`.
- Tests: `tests/integration/criteria.test.ts` (grants, caps, order, evidence, restating, the done
  check, a direct PostgREST update, `security_invoker`, races, renumbering per kind, the export),
  the criteria parts of `mcp.test.ts`, `notifications.test.ts` and `checklists.test.ts`,
  `tests/criteria.test.ts`, `tests/activity-words.test.ts`, `tests/notification-words.test.ts`.

## 2026-12-24 · Stock shadcn parts, at AA

The parts in `src/components/ui/` are shadcn's `base-nova` registry parts with the registry's own
classes, and the theme keeps shadcn's neutral values, except where a stock value fails WCAG 2.2
AA: those tokens and variants are retuned to pass (the owner's ruling of 2026-12-24, "Retune only
the failing tokens"). Why: the app should look like stock shadcn, and AA is part of done, so the
look moves only where AA requires it.

What the retune changes, each pair measured in `tests/contrast.test.ts` in both themes:

- Field edges: `--input` is #8a8a8a in light (3.17:1 on a column, 3.45:1 on white) and white at
  38% in dark (#ffffff61, at least 3.48:1). Dark fields stay filled with `--input` at 30%, and
  the palette's search field is a field like the others.
- Focus rings: the parts' rings are `ring-ring` at full colour (3.1:1 at the tightest, a focused
  destructive menu item in dark). A button's ring is 2 px with a 2 px offset in the page colour,
  so it stays apart from a violet fill; a field's ring sits on its violet edge. A destructive
  control takes the same violet ring as any other. A highlighted menu, select, combobox or palette
  item adds a 2 px inset ring to its `--accent` or `--muted` fill, which alone is 1.09:1 on the
  popover. A focused destructive menu item is a 10% tint in both themes, so its ring holds.
- Invalid fields keep their red edge and lose the stock red halo, which sorted after the focus
  ring and hid it, so a focused invalid field shows the violet ring like any other.
- Disabled fields fill with `--muted` in light (the stock look, which the darker `--input` would
  have changed) and `--input` at 30% in dark, as enabled ones.
- Destructive: `--destructive` is Tailwind's red-800 (#9f0712) in light and red-300 (#ffa2a2) in
  dark, the first steps from shadcn's red-600 and red-400 whose text holds 4.5:1 on its own tint,
  hovered included (4.6:1 and 4.76:1 at the tightest).
- Hovered primary: a primary button or badge hovers to `--primary-hover` (#6842d1, white text at
  6.39:1), the colour the stock `bg-primary/80` lands on in dark, instead of a lighter tint that
  held white text at 3.44:1 in light.
- The pressed theme button in the top bar has an `--input` edge besides its `--accent` fill.

What stays: every behaviour, label, aria and focus change the parts carried, the local `cn`
import, Geist, the brand tokens, and Punaise's own components outside `src/components/ui/`.
`tests/contrast.test.ts` holds every text pair at 4.5:1 and every edge and focus indicator at
3:1, and checks that no part goes back to a translucent focus ring, a tinted primary hover, a
destructive focus ring or a red ring on an invalid control, and that every highlighted item
carries its inset ring.
Each part's remaining difference from the registry:

- alert-dialog, avatar, badge, checkbox, collapsible, input, input-group, kbd, label, select,
  sheet, skeleton, textarea, tooltip: none.
- button: `aria-disabled:opacity-50`, so a control that stays focusable while disabled looks it.
- command: `aria-activedescendant` follows the highlighted item; `finalFocus` passes through
  to the dialog; the sr-only title and description sit inside the popup.
- dialog: only the parts the app uses are kept and exported.
- dropdown-menu: `DropdownMenuLinkItem`, Base UI's link item with an item's classes.
- popover: an `anchor` prop passes through to the positioner.
- progress: a comment on the fill's contrast.
- sidebar: the shortcut is Cmd+B on a Mac and Ctrl+B elsewhere, ignored while another modal is
  open; the trigger is named "Sidebar", with `aria-expanded`, `aria-keyshortcuts` and its icon
  `aria-hidden`; the mobile sheet is named "Navigation", has no description and keeps its close
  button; tooltips are disabled while the labels show; no
  cookie; unused parts removed.
- sonner: Punaise's own toaster (live regions, keyboard focus in the stack, error clearance).
- trace: the time at full `text-muted-foreground`, for text contrast, and a full 2 px
  `ring-ring` focus ring on its lines and disclosure.

## 2026-12-23 · One violet for both themes

`--primary`, `--ring`, `--sidebar-primary`, `--sidebar-ring` and `--chart-1` are one violet,
#7c4dff, in both themes, with white text (`--primary-foreground`), and the logos are recoloured
to it (the owner's call: the dark theme's lavender "doesn't pop enough"; #7c4dff was the pick of
three measured candidates, with #7c3aed and #7444ff). Why this one: it is the only candidate that
holds every dark graphic pair at 3:1, the full focus outline on a hovered row included. Every focus ring is
this violet at full colour.

- White text on it is 4.81:1. As a graphic it is 4.81:1 on the light page, 4.42:1 on a light
  column, 4.11:1 on the dark page, 3.72:1 on a dark card and 3.14:1 on a dark hovered row
  (`--accent`). Its hue is 256°, 81° from the light `--agent` and 85° from the dark one.
- Dark never uses primary as text: a violet light enough for 4.5:1 on a dark card could not carry
  white text at 4.5:1. The only text uses are the `link` variants of Button and Badge, which the
  app does not use and which stay as the registry ships them; the "primary as text" pins are
  light only. If a `link` variant is ever used, its violet text is below 4.5:1 in dark (4.11:1
  on the page, 3.72:1 on a card) and needs a text colour of its own there.
- The logos: the wordmarks' mark, the bare mark and the plugin icon are #7c4dff; the favicon tile
  is #7c4dff with a white mark (4.81:1). The PNGs (`punaise-v3-favicon-32.png`,
  `apple-touch-icon.png`, `plugins/punaise/icon.png`) are rendered from the
  SVGs with headless Chrome.

## 2026-12-23 · A footer on one line

The owner's call: "The footer wraps on mobile and the footer style is ugly to say the least", then
"Commit it" on the before and after.

- The footer is one quiet line, muted and small, that never wraps: the links Privacy, Legal notice
  and Source keep their width, and "© 2026" with the publisher takes the rest and truncates. The
  version and its sha show from `sm` (640 px) up. The legal notice and the privacy notice stay one
  click from every page; the publisher's identity lives on the legal notice itself.
- Links stay 24 px tall, 12 px apart.

## 2026-12-24 · The GitHub App

The owner approved `docs/plans/github-app.md` as written, with these rulings; the build follows it.

- **A read-only App under `jellycat-io`, installable on any account** (the owner's call:
  "jellycat-io, installable anywhere"), so it installs on `salty-max` too, where Marrow lives. It
  asks for Pull requests, Checks and Metadata, all read, and Punaise never writes to GitHub. Why
  any account is safe: a workspace links only the repositories the linker's own GitHub token can
  reach in the installation.
- **The webhook writes through `security definer` functions and an ingest secret**, not a login
  role or a signature check in SQL. Only `anon` can run them; the database keeps the secret's
  SHA-256; each one sets `punaise.source = 'github'`, which stamps activity as GitHub. Why: one way
  into the database for both webhook and refresh writes, with no service-role key; every option
  trusts Vercel's production environment, which already holds the private key.
- **The webhook secret lives only in Vercel** (the owner's call, as recommended): the signature is
  checked in the function, over the raw body, in constant time, before any parse or database call.
- **The per-repository proof covers organization installations from the start** (as recommended):
  the callback reads `GET /user/installations/{id}/repositories` with the person's token, revoked
  at once, and only those repository ids are linked.
- **Checks only** (as recommended): no commit statuses permission or `status` event, since GitHub
  Actions reports checks.
- **Card moves** (ship 2), all as recommended: a draft opening moves nothing until it is ready for
  review; a card with several pull requests moves to Done once the last one is closed and at least
  one merged; a merge with unmet criteria notifies and shows a marker derived at read time, and
  the card stays.
- **Two ships:** status first (no card ever moves), card moves after it has run a while.
- **Linking never exchanges a code it cannot tie to the browser** (the owner's call: "Confirm the
  bounce"). GitHub's install page comes back without `state`, so the callback sends the person
  once through the authorize page with the linking cookie's nonce as `state`, and exchanges only
  the code that comes back with it. Why: a code that arrives with the cookie alone could be an
  attacker's, filling the owner's linking with the attacker's installations.

## 2026-12-24 · GitHub links by repository

- **A link matches its repository by GitHub's id first, then by name** (the owner's call: "do it
  in the same session"). A link keeps the id of the covered repository its name first matched, so
  a rename or a transfer keeps its status; a link made under a name that no longer exists is
  resolved once through GitHub's redirect, with a token reaching only the repositories the
  workspace covers, metadata alone. Why: Marrow moved from `salty-max` to `jellycat-io`, and links
  by name alone lost their status at every move; the scoped token keeps the resolve from reaching
  any repository the workspace has not proved (the architect's review).
- **A workspace links chosen repositories, not whole installations** (the owner's call: "marrow's
  workspace should not have access to punaise"). The choice lists the repositories GitHub showed
  the owner, grouped by installation; only the workspace's own repository and those it covers
  start picked. It covers exactly what is linked, an installation stays linked while it covers
  one repository, and a repository that leaves the installation on GitHub leaves the workspace.
  A save makes coverage in that installation exactly the saving owner's picks, as their proof, so
  leaving takes it with them; a repository another owner linked that this one cannot see is
  dropped, and the choice says so before the save. Why: one installation often holds several
  projects, and linking it whole showed every one's pull requests to every member of each
  workspace; the per-repository proof stays as it was.
- **Several of a set are picked in a multi-select with chips, not a checkbox list** (the owner's
  call, on the repository choice: "We are not in 2005 anymore"; then "A and B" for where it
  goes). `src/components/multi-select.tsx`, on Base UI's Combobox with `multiple`
  (`src/components/ui/combobox.tsx`): named remove buttons, the count announced, options grouped
  and marked (a label's colour dot). It picks the GitHub repositories, a client's workspaces on
  the consent page, the labels to convert into milestones, a card's labels, and the board
  filter's labels, in a popover the Filter menu opens. Escape never clears the picks, as Base UI
  would by default: a card's labels save one by one. The grant actions stay checkboxes, since
  each carries a hint, and single on/off settings stay checkboxes or switches.

## 2026-12-24 · The landing page

- **Visitors at `/` get a landing page** (the owner's
  brief: "a proper nice landing page", "fancy", "a dynamic background on hover"). Of the
  prototyped directions the owner picked pins and board: pin holes around a light that follows
  the pointer, lifting into violet pin heads near it, and a small board that plays the handoff
  loop. The plan is `docs/plans/landing.md`.
- **No colour wash behind the hero, and no dotted wallpaper** (the owner, 2026-12-24: "Tone down
  the hero glow"). The holes show only around the light and fade out, so the lavender pins and the
  board carry the identity; only the primary button keeps a faint glow. Why: an external review read the
  violet glow and the even dot grid as stock AI-SaaS styling.
- **Sign-in has its own page, `/sign-in`** (the owner's call, over a dialog on the landing page).
  Why: a dialog would pull supabase-js into the landing page's bundle; a page keeps the visitor's
  download small and the sign-in page as it is.
- **`/`, `/privacy` and `/legal` are indexed, nothing else** (the owner's call). `/sign-in`, the
  consent screen, boards, cards, account pages and the server's routes send
  `X-Robots-Tag: noindex, nofollow`. Why: the landing page and the notices are public pages meant
  to be found; the rest is either behind a sign-in or a page no search result should lead to.
- **The heading is "A shared board for your coding agents."** and the subline the external
  review's line, "Claude Code and Codex pick up tasks, work against acceptance criteria, and hand
  off to the next session. No need to paste the previous conversation." (the owner, 2026-12-25,
  endorsing the review). The French follows in the same voice. Why: it names who uses it and the
  problem in one breath, with concrete nouns.
- **While sign-ups are closed, the hero leads with "Watch the workflow"** and Sign in waits in the
  header and the closing (the owner, 2026-12-25). One constant, `LEAD` in `landing.tsx`, switches
  both places to "Get started" when sign-ups open; no feature flag. The primary button's glow is
  faint. Why: a visitor who cannot sign up should first see the product work.
- **One continuous story on one card** (the owner, 2026-12-25): the demo, the screenshots and the
  transcript all follow "Check GDO codes before the iris opens". Claude Code claims it, is refused
  Done with a criterion unmet and hands off; Codex resumes from the handoff and finishes it. Why:
  the handoff between two clients is the product's point, and Codex is a verified client.
- **The feature rows are benefit-led, the mechanics in the text** (the owner, 2026-12-25: the
  review's headings, minus the repeat): "Pick up exactly where you left off" over "Two agents won’t
  pick up the same task", "Know exactly who did what", "Track pull requests without giving agents
  repository access", "The next session starts from the handoff" and "Grant each agent only what
  it needs". The text says "attributes", not "signs", since nothing is signed cryptographically,
  and names the separately installed, read-only GitHub App. The grants row shows the Connections
  page without the raw client ids (the owner: "Hide the client_id lines").
- **The transcript shows six main calls, the other six behind a disclosure** (the owner,
  2026-12-25). Why: the refusal, the handoff and the resumed session carry the story; the rest is
  there for whoever wants it.
- **Credibility without social proof** (the owner, 2026-12-25): the Stargate data carries a "Demo
  scenario" tag, the closing says "Built and used by Jellycat Studio" linking to jellycat.fr, and
  the page has no user counts, logos or testimonials. "Source on GitHub", never "open source": the
  repository is all rights reserved.
- **Link previews come from the HTML** (the review's QA, 2026-12-25): the build writes the title,
  description and Open Graph and Twitter tags per language, `fr.html` serves `/fr`, and each
  language has a real 1200 × 630 image from `bun run landing:shots`. Canonical addresses go in the
  `Link` headers, since one `index.html` serves every path.
- **The page shows the real app, on a Stargate Command board** (the owner, 2026-12-24: "We can
  put a fixtured real board no ?", "Screenshot from the real app", then "use a pop culture
  reference for the fake board. Like the stargate program"). `bun run landing:shots` seeds the
  SGC's dialing-computer workspace on the local stack (fictional names only, no real person),
  captures the board and crops of a claimed card's sheet with Playwright, and removes the seed.
  The board is the SGC's, so its words are English on both pages. The crops are taken at 2× and
  shown at their CSS size from md up, so their text is the app's own size; the footer is never in a
  frame, since its legal line and build stamp belong to the machine. The layout is the board in a
  window frame with the sheet over it, then rows of text beside a crop (the owner: "A: frame
  + rows"); below `md` each crop comes from a 375 px window, so its text stays readable on a
  phone. WebP from Chromium's own
  encoder, so no image library joins the dependencies. Why: the review asked for real proof, a
  fixture can be regenerated whenever the app changes, and a known universe reads as a real team's
  board without being anyone's.
- **A caption names one detail the eye would miss, or there is none** (the owner, 2026-12-24, on
  "A board on made-up data": "lame, useless and pure AI slop"). No line narrates what the image
  already shows.
- **The page shows how to connect Claude Code and Codex** (the owner's call, then the review,
  2026-12-25): three steps, the plugin's lines and Codex's config, one line naming them as the
  only verified clients and saying the agents keep the person's own subscription, and links to
  the detailed setup and permissions.
- **No waitlist or beta form for now** (the owner, 2026-12-25: "Now, beta form deferred"). Sign-ups
  stay closed; collecting emails waits for a GDPR basis, retention and the privacy notice's line.

## 2026-12-24 · No workspaces page

- **A signed-in `/` opens the last workspace opened, else the first** (the owner: "the workspaces
  page can go"). It replaces itself, so Back never returns to it, and a workspace created from
  an empty `/` replaces it too. A board counts once it has loaded, so a link to someone else's
  workspace leaves the choice alone. The last workspace is kept per user id in local storage,
  removed when the account is deleted in that browser, so it is per browser: following a person across devices would need a
  profile column and a migration for little gain. An account with no workspace sees one line and
  Create workspace. Why: the page was a list the sidebar already shows, one click away from every
  board.
- **The logo leads to `/`, signed in or not; no landing page for a signed-in person** (the owner,
  on a separate landing address: "Forget that actually it is silly isn't it ?"). Signed in, the
  logo is a shortcut back to the board last opened.
- **Leaving a workspace that went (deleted, or no longer a member) reloads the list before going
  to `/`**, and `/` never forwards from a list whose last load failed, so it never opens the
  workspace just lost. A person who moved to another page meanwhile stays there.

## 2026-12-24 · The card sheet

- **Two columns, the card's properties in a rail** (the owner's pick of three prototypes: "A with
  B's rows"). The sheet is 896 px wide from lg: description, criteria, checklist and links on the
  left, then Comments and Activity as tabs; on the right, label-left rows for column, claim,
  priority, assignee, milestone, due date and labels, then Dependencies. Below lg it is one column
  in DOM order, properties first. Why: the single column was 3,400 px tall for a busy card, with
  its properties in three places. The plan is `docs/plans/card-sheet.md`.
- **Blocked sits with the dependencies** (the owner: "Blocked should not be alone lost in the
  middle"), first under the heading, with its reason.
- **Archive and Delete are in the header** (the owner: "Actions should be more visible"), as
  buttons with their words from sm; Delete still asks first. No other action was added.
- **Below sm they go in a "Card actions" ⋯ menu and the title wraps** (the owner's pick: "⋯ menu,
  title wraps"), never truncated. Why: two buttons beside Close left a 375 px title a third of
  the width.
- **The properties come first in focus and reading order at every width** (the owner: "Keep it"),
  right after the header, though from lg the rail sits on the right.
- **`--destructive` follows shadcn's red, at AA**: Tailwind's red-800 in light and red-300 in
  dark, with no `--destructive-foreground`, which stock shadcn does not have, and the stock button
  and badge variants (values and ratios under "Stock shadcn parts, at AA"). Why: the stock red's
  look, at the first steps whose text holds 4.5:1 on its tint.

## 2026-12-24 · Chips, sheet headings, the Blocked chip and the mini board

- **A multi-select's chips have an edge** (the owner: "pills are blended in the input bg"). A
  chip keeps the stock secondary fill, which is within 1.2:1 of the field, and gets a 1 px
  `muted-foreground` edge, at least 5.27:1 on the field over every surface the part sits on
  (`tests/contrast.test.ts`). The search input after the chips needs 48 px, so it follows the
  last chip on its line instead of opening an empty one. Why: a fill alone dark or light enough
  for 3:1 would outweigh the chip's text.
- **Every section of the card sheet has the same heading and gap** (the owner: "textarea label is
  too close from the input. Isn't this serialized ?"). `SheetSection` draws the description,
  acceptance criteria, checklist, links and dependencies headings as one block, 12 px above the
  content. Why: the description's label was inline, so its gap never applied.
- **A tile's Blocked chip shows a plain X** (the owner: "should just be a X or times icon"),
  keeping the red word in a red outline.
- **The mini board stacks its cards from the top of each column** (the owner: "a huge gap
  between two cards in the same column, cards do not move in their columns"). The demo card is
  the top of Ready and goes last in each column it moves to; the others slide into place by a
  transform (FLIP), so a step is still not a layout shift.
- **The hero's actions are "Sign in →" and "Watch it run ↓"** (the owner picked "4A: two
  buttons"). The primary is a step larger with a glow in the pin field's violet; the outline one
  scrolls to the live board. Only the arrows move, and not under reduced motion. Why: the plain
  pair read as any page's buttons; the board is the page's best argument, so the second action
  points at it.
- **"How the session got there" is the transcript of the session behind the Stargate card** (the
  owner picked "6B", "shadcn has components for AI we could use here", then on 2026-12-25 "the same
  elbow grease"): its seven tool calls in one panel, the refused move to Done as the turning point, a
  note only where it says something the call can't, and no list of facts under it. The hero's
  demo runs on another card of the same board, so the page tells one story. It is drawn with the stock Trace
  part, which shadcn's AI Elements "Tool" pattern is built on. The pattern's other half, Code
  Block, is not installed: its registry entry brings `use-highlighted-code` and with it Shiki, a
  highlighter the transcript doesn't need, and Message is a chat bubble, not a transcript. Why:
  the grid of five equal boxes read as generated; a transcript shows the tool doing the thing.
- **Trace's collapsible parts live in `src/components/ui/trace-collapsible.tsx`**, a local
  adaptation of the stock part. Why: the card activity uses them and the landing page doesn't, so
  in one file they put Base UI's Collapsible in the chunk both share, in every visitor's download.
- **The live board ends in a slim strip** (the owner: "The bottom of the board animation in the
  hero could use some work too (the pause button and the line next to it)"): six step segments,
  the current one filling over its step and freezing on pause, then a ghost pause button beside
  the caption. The violet fill holds 3:1 on its track and on the page. Why: the outlined square
  and the bare line read as unfinished, and the segments show where the loop is without more
  text.

## 2026-12-24 · French

- **The app speaks English and French** (the owner: "The app is named Punaise and we don't have a
  french translation, we should do it"): the web app, the landing page, sign-in, the legal notice,
  the privacy notice and the MCP consent page. What agents read stays English: the MCP tools'
  names, descriptions and messages, and the database's errors, which the UI shows as they come.
  The plan is `docs/plans/i18n.md`.
- **Only the public pages have a French address under `/fr`, with `hreflang`** (the owner's
  pick, "/fr only on public pages"): `/fr`, `/fr/sign-in`, `/fr/legal`
  and `/fr/privacy`. The indexed ones (`/fr`, `/fr/legal`, `/fr/privacy`) name the three
  addresses (`en`, `fr`, `x-default`) in a `Link` header and in the page's head. Why: crawlers
  send no language, so only a separate address gets a French page indexed, and only public pages
  are indexed; an app address that carries a language is noise in every link someone shares.
- **App pages carry no language in their address**: the board, its cards, settings, the account,
  connections and the consent page follow the stored choice, else the browser. An app page opened
  from a public page keeps that page's language for a reader with no choice picked or stored, so a sign-in
  from `/fr/sign-in` lands in French. An old `/fr` app link moves to its unprefixed path, French
  for that visit, so no link breaks.
- **A public page load at an English address moves to its French twin** for someone who picked
  French, or a French browser with no choice yet, before the first render; whoever picked English
  is never moved. Why: the owner's ruling (French for French browsers) without a server redirect,
  which crawlers would never trigger anyway and which could not read the stored choice.
- **The choice is made in the account menu, the footer and the landing page's header, and kept
  per browser** (`punaise.lang`), as the theme (the owner, for the header: "In the header"). On an
  app page it switches in place; on a public page it moves to the twin. Why: the landing page and
  sign-in have no account to read, and a visitor looks for the language at the top.
- **i18next with react-i18next** (the owner: "Go i18next/react-i18next"), namespaces per area,
  each language a chunk loaded when needed, typed against the English catalogue so a missing key
  fails `tsc`; `tests/i18n.test.ts` checks both catalogues hold the same keys and that the French
  keeps its typography.
- **No size budget for the landing page** (the owner: "nobody asked for it"). The landing page
  keeps its own chunk apart from the app, with no supabase-js and no board code, and its size is
  reported, not limited.
- **"Vous", and times as "12:50"** (the owner picked both). Buttons are infinitives; French
  typography throughout (a non-breaking space before `:` and inside « », a narrow one before `;`,
  `?` and `!`, the apostrophe ’).
- **A workspace created in French gets French default columns** (the owner: "French defaults"):
  "À faire", "En cours", "En revue", "Terminé". The web app sends the page's language as the
  insert's `Accept-Language`, which the setup trigger reads; any other caller gets the English
  names, and no column stores the language. Neither set marks a ready or done column, so
  `next_card` behaves as before.
- **Dates are formatted by date-fns** (the owner: "don't forget date formats too. use date-fns if
  it isn't already the case"), with its `enGB` and `fr` locales passed in explicitly and
  `@date-fns/tz` for a named time zone, the viewer's by default. The app's own month tables and
  `Intl.RelativeTimeFormat` go. Why: date-fns builds its own strings, so the words don't move
  with the browser's ICU data, and it has the French ones.

## 2026-12-24 · Test layers

Four layers, as the owner ruled ("Tests: UI, e2e, axe, DB guards"):

- **Unit tests** (`tests/*.test.ts`, `bun test`) for pure code.
- **Component tests** (`tests/ui/`, `bun run test:ui`, part of `bun run check`): Testing Library
  (react, user-event, jest-dom) on bun with happy-dom, queried by role and name. They run apart
  from the unit tests, with `--isolate` and the DOM registered by a preload, so a module fake
  never leaks into another file and the unit tests keep a plain global. The fakes replace the
  Supabase client and the board queries; i18n is the real one, fed the catalogues from
  `tests/i18n-fixture.ts` through `src/i18n/catalogues.ts`. Why happy-dom: it is the DOM bun
  documents for its test runner.
- **Database tests** (`tests/integration/`, `bun run test:db`) hold catalogue guards over the
  whole schema: RLS on every public table, views as `security_invoker`, `search_path=""` on every
  security definer function, the exact list of functions anon may execute, no write policy for
  anon, and an anon insert refused on every table. Refusals assert their reason, not only that
  they failed. `/mcp` refuses a forged, unsigned, expired, foreign-key, web-session and revoked
  token, each with the same body and no user data.
- **End-to-end tests** (`tests/e2e/`, `bun run test:e2e`): Playwright on Chromium, Firefox and
  WebKit against the dev server and local Supabase, with sign-in through Mailpit. Every page a flow visits is scanned by
  axe for WCAG 2.2 AA in light and dark, and the landing page and the board are checked at 320 px
  for sideways scroll. A violation fails the run, with no allowlist; one that has to stay is
  reported to the owner with its reason first. The one that stays: axe skips Base UI's focus
  guards (`[data-base-ui-focus-guard]`), which take `role="button"` with no name in WebKit on
  Apple platforms (the owner: "Exclude it, report upstream"); the reason and the source link sit
  beside the exclusion in `tests/e2e/fixtures.ts`. `tests/e2e/focus.e2e.ts` checks that Cancel and
  Escape return focus to the opener of the delete card, milestone conversion, delete label and
  delete workspace dialogs, and `tests/e2e/click-focus.e2e.ts` records whether each engine
  focuses a clicked button (WebKit on macOS does not). The run deletes its `@e2e.test` users, their
  workspaces, its `E2E ` OAuth clients and the mail sent to them when it ends.
- **CI** runs the component tests in the check job and, in the database job, `test:db` and the
  end-to-end tests in all three engines against a fresh local stack (the owner: "All three"),
  with Playwright's browsers cached by version and the report uploaded when the run fails. Why:
  Actions minutes cost nothing on a public repository, and Safari's focus rules differ. Every action is pinned by SHA.

## 2026-12-25 · Docs pages

- **Two public docs pages, from Markdown in the repository** (the owner, 2026-12-25: "or we could
  make pages for the setup instead of linking to markdown"): `/docs/setup` and
  `/docs/permissions`, with their French under `/fr/docs/`. Their source is
  `src/features/docs/<slug>.<locale>.md`. The landing page, the footer and the README link to
  them, and the README no longer repeats the setup. Why: a visitor who reads the landing page in
  French gets the details in French, on the site, not on GitHub.
- **Rendered at build time by Bun's own Markdown parser** (`build/docs.ts`, `Bun.markdown.html`).
  A `.md` import becomes the page's title, description and HTML, so no Markdown library joins
  the dependencies and none runs in the browser. Why: Bun ships a parser that handles tables and
  fenced code, and the build already runs on Bun.
- **Styled with shadcn's Typeset** (the owner's pointer: "You can even use the current mardown via
  the Typeset feature of shadcn"). Typeset is one CSS file, with no package and no Markdown
  renderer, so it is vendored unchanged as `src/features/docs/typeset.css` with its MIT credit.
  It reads the theme's tokens, so both themes follow the app. It loads with the app's chunk and
  never with the landing page's.
- **Routed with the legal pages**: public, inside the app, indexed, with canonical and `hreflang`
  `Link` headers in `vercel.json`. Each page gets its own built HTML (`docs-<slug>.html`) with its
  title and description, so a search result or a shared link reads right before any script runs.
  A code block takes focus (`tabindex="0"`), so the keyboard can scroll a long command at 320 px.
- **A signed-out reader gets the landing page's header, and a switch between the pages** (the
  owner, 2026-12-25: "Commit, add page nav"). Sign in and both languages sit beside the theme, so
  the logo is not the only way out, and a two-link switch above each page marks the current one
  with `aria-current`. Signed in, the pages sit in the app's shell, with its sidebar.

## 2026-12-25 · Live updates' status

When a Realtime channel loses its connection, a strip under the app header says "Live updates
paused. Reconnecting…" (« Mises à jour en direct suspendues. Reconnexion… ») in a polite
`role="status"` region, on every signed-in page; nothing shows while live updates flow. Once the
channel is back, the strip goes, the polite announcer says "Live updates are back." (« Les mises à
jour en direct sont rétablies. ») with nothing on screen, and what the channel feeds refetches,
since rows sent meanwhile are never replayed (`src/query/realtime.ts`). Why a strip under the
header and not the board's header row: the notifications channel runs on every page, not only on
a board, and at 320 px the header has no room, where the strip lets the line wrap. The owner
approved it from screenshots in both languages and themes and at 320 px.

## 2026-12-25 · Whole-page states: not found, failed, reconnecting

A page with nothing to show uses one centred part (`src/components/page-state.tsx`, built on
shadcn's Empty): an icon tile, a real h1 that also names the tab, one line, one action. The owner
approved its look from screenshots in both languages and themes and at 320 px.

- **Not found** — "Page not found" / « Page introuvable », "The address may be wrong, or the page
  is not shared with you." and a way back: your workspaces when signed in, the home page when not.
  The heading matches the tab title because "does not exist" would contradict "not shared with
  you" (the owner's correction). A signed-out visit to an unknown address shows it, while a link
  to a board or its settings still leads to sign-in (the owner's ruling). A workspace that is not
  there or not the person's reads as not found on its first load, so a link never reveals whether
  a board exists; one that goes while its page is open still toasts and leaves for `/`. Consent
  reads an authorization unknown, someone else's (404 `oauth_authorization_not_found`) or already
  decided (400 `validation_failed`) as not found, and anything else as a failed load.
- **Failed** — "This page did not load", "Check your connection, then try again." as an alert,
  and Try again, which refetches in place: it says "Trying again…" and keeps focus, a failure
  again is said again, and a page that comes back puts focus at its start. A failure no retry will
  change says its own message with no button. A failed save stays where it shows today. The home
  page keeps its own heading ("Your workspaces did not load").
- **Reconnecting** — when a stored session's refresh gets no answer, auth-js keeps the session and
  retries on its own tick, so the page waits instead of asking to sign in: "Reconnecting to
  Punaise", "The page will come back as soon as the connection does." (« La page reviendra dès que
  la connexion sera rétablie. »), a polite status, the loading spinner (a still icon under reduced
  motion) and a Sign in link for anyone who would rather not wait. The page the person was on
  comes back in place once the session does. A refused refresh token, or no session, shows the
  sign-in page. A hidden tab stops auth-js's tick and tries again when shown (probed in
  `tests/e2e/session.e2e.ts`). The owner chose this over asking to sign in. Not verified: whether
  VoiceOver with Safari reads the status line; the probe is the silent-refresh e2e set-up with
  VoiceOver on.

The owner ruled the not-found and failed states, their strings and the signed-out not-found, and
the reconnecting state and its text. The first-load not-found for a missing workspace, the consent
mapping, the home heading and the no-retry final failure follow from the owner's brief.

## 2026-12-25 · Data layer on TanStack Query

The web app's server state runs on TanStack Query (`@tanstack/react-query` 5.108.9), through hooks
in `src/query/`; `src/db/` stays the one query layer, shared with the MCP server, and is called
with the person's own client. The design is `docs/plans/data-layer.md`, which the owner approved.

- Only card and column moves are optimistic, each rolled back on its own when refused; a checklist
  tick waits for the database (the owner's ruling): a tick said before it is saved could be wrong.
- Moves of one board reach the database one at a time, in the order they were made, and a board
  refresh asked for while a move is pending waits for the last one, including a move that starts
  while the refresh waits for a fetch already running: a refetch between two moves draws the tile
  back, then forward, and drops its focus.
- The board, the open card and the notifications are kept fresh by Realtime, so they never go
  stale on a timer; a reconnect of the browser or of the channel refetches them, and only the
  notifications also refetch on focus.
- A request that gets no answer fails after 30 seconds, so a hung fetch never holds the queries
  that join it.

## 2026-12-25 · Retry-safe additions

A save whose answer is lost can be tried again without adding a second row (the owner's ruling,
"everything"). Each addition sends its new row's id, minted at the first submit and kept until the
addition is confirmed made or its field is emptied (a row on the board is no confirmation: the
board shows a row whose answer was lost); the database returns the caller's own row for an id
already used, with nothing written (`supabase/migrations/20261225010000_retry_safe_additions.sql`, `src/lib/attempt.ts`).

- **Edited before the retry** — when the retry returns the row the first try made and the draft
  has changed since in any field, that row stays as it is: the draft stays in its field, with
  focus, under a new id, and "Your earlier version was added. This one is still in the field." is
  said politely, for the person to add it as a row of its own or not. It holds for cards, columns,
  checklist items, comments, labels, milestones and workspaces; a draft unchanged since the first
  try is a plain success, whoever edited the row meanwhile (the owner's ruling, "never rename,
  tell them"). A label whose colour alone, or a milestone whose date alone, changed meets the
  first try's name on the next submit and is refused there, names being unique in a workspace;
  the message has said the first exists.
- **The palette** — it keeps no draft, so a pin not known to be made, still out or failed, keeps
  its attempt for the palette's next opening only: a pin of the same title chosen then is the
  retry; any other command, or an opening closed with none, ends it, and a later pin of that title
  is a card of its own. Its pins share one attempt per board.
- **Links and dependencies** — on the web's retry, one already there counts as made, whoever added
  it (the owner's ruling); agents keep the refusal that tells them it was there.
- **Claims** — the web's own live claim (the same person, no OAuth client) counts as the claim
  asked for; any other stays a refusal. A label-to-milestone conversion stays a refusal (the
  owner's ruling).
- **An id taken by another row** — one refusal, "that id is already in use", whatever the row
  and whether the caller may read it. A collision cannot help but tell a taken id from a free one;
  ids are random UUIDs, and it reveals nothing else.
- **Column authors** — columns record who made them, as every other authored row does: set to
  null when the account goes, in the export and the privacy notice; columns made before have none
  (the owner's design check). An update may not change the author, only the set null that follows
  the account's deletion, as for labels (`20261225020000_column_author_guard.sql`). Recording the
  OAuth client on cards and columns is out of scope (the owner's ruling).
- **A retry and write rights** — a retry returns the caller's own row without checking that they
  may still write there (a member made a viewer, a client whose grant lost the write, an agent
  retrying `create_workspace` for a workspace made on the web): nothing is written and nothing
  unreadable is shown, so success is the answer (the dispatch's ruling).

## 2026-12-25 · Hand a card to an agent

- **"Hand to agent"** in the card sheet's header, before Archive, opens a menu: copy
  `/punaise:pickup <card link>` for Claude Code or open a terminal session with it, copy a one-line
  prompt for Codex or open its app with it, or read how to connect an agent. The command palette
  has the two copies. Why the header: it acts on the whole card, as Archive and Delete do. Below
  `lg` it is an icon button, so the title keeps the width.
- **Codex's prompt asks for what the pickup skill does**: read the card, say what done means, where
  it stands and where to start, say who holds it or offer to claim it, and change nothing before
  the person agrees. Why in words: the skill is a Claude Code plugin's.
- **The text carries the card's link, never its title or description**: other people write
  those, and this text becomes an agent's prompt. It stays English, as all the text agents read.
- **The Open links type the text in and never send it**: `claude-cli://open?q=…` and
  `codex://new?prompt=…`, both documented by their vendors. The owner checked each by running
  `open "claude-cli://open?q=Link%20test"` and `open "codex://new?prompt=Link%20test"`: the text
  waited in the box. **Copy comes first** because a page can't tell whether an agent's app is
  installed.
- **The links name the workspace's repository**, when it has one, to start the session in its
  folder. Claude Code (`repo`) opens the clone it knows, which is one its terminal version has run
  in; for one it doesn't know, it opens in the home folder. Codex (`originUrl`) finds the repository
  among its app's projects; for one it doesn't have, it opens on another project with no warning, so
  the setup page says to add the folder first and to check the project before sending. Verified on
  2026-12-25 by the owner opening each link, with the text left unsent.
- **The Claude desktop app has no link**: `claude://code/new` is documented only for SSH sessions,
  so it could change without notice.
- **When the browser refuses the clipboard**, the app tries `document.execCommand('copy')`, which is
  deprecated but allowed in some places where the clipboard API isn't. Refused again, a dialog
  shows the text selected, with a copy button that tries both once more.
- **A claim says "Claude Code"**, without the "(plugin:…)" its plugin registers with; any other
  client's name stays whole. The stored name and what MCP returns don't change. The full name, which
  tells two clients apart, shows on Connections and the consent page, and in the activity,
  comments and notifications.
- **A claimed card** keeps the menu, with the claim's line on top: the pickup itself says who holds
  the card and asks before going on. **An archived card** has no button: it can't be claimed.

## 2026-12-25 · Show when an agent is working on a card

- **An agent's claim shows as "Claude Code is working"** on the card's tile and in its sheet, with a
  dot, while its client was active on the card in the last 60 minutes; then as "Claude Code, quiet",
  in grey; and not at all once the claim ends. The sheet adds when it was last active. A claim made
  on the web reads as before: a person needs no sign.
- **Sixty minutes**, from 111 gaps between writes under real claims: agents write in bursts, then go
  silent while they work. 55 gaps are under two minutes, and the 56 longer ones have a median of 53
  minutes. At 60 minutes the sign is on for 77% of the claimed time (gaps of up to four hours
  counted), where 15 minutes would give 27%. The cost: a session that died shows as working for up
  to an hour.
- **No heartbeat, and nothing new stored.** Claiming, renewing and writing on the card each restart
  the claim's lease, so `expires_at - lease` is the last activity. That is why the words say
  "active" and not "wrote". A write restarts the lease only once it has run five minutes, so the
  time can be up to five minutes behind. Each claim carries its own lease, so claims of different
  lengths compare the same way, and a takeover on the web makes the claim a person's.
- **The tile and the sheet show the same read of a claim through the same function**
  (`agent-work.ts`): the later one, when the board and the open card read it at different times.
  Members already read the claims, so no one sees more than before.
- **It goes quiet by itself**: the board checks once a minute, and when the page shows again, since
  a sleeping computer's timers run late. It also reads the claims again at that moment, because a
  renewal with no write sends no event. A quiet agent that renews without writing stays shown as
  quiet until the board or its card is next read; the handoff skill renews beside a write,
  which does send one.
- **Never by colour or movement alone**: the state is written out, and a change of state isn't
  announced, so a busy board doesn't talk over a screen reader. The dot's ring pulses three times as
  it appears, three seconds in all, then rests: WCAG 2.2.2 wants a way to stop anything that moves by
  itself for more than five, which reduced motion alone isn't. Under reduced motion it never moves.

## 2026-12-25 · A tile's button holds its title and nothing else

- **The title alone is the button**, stretched over the whole tile; the details sit beside it. The
  button's visible text and its accessible name are then the same, which WCAG 2.5.3 (level A), and EN
  301 549 with it, asks for: with the details inside the button, someone who speaks what they see
  to a voice control may name words the button doesn't answer to. Putting the details in the name
  instead would make a screen reader say all of them before the next tile.
- **The details stay its description**, as one plain sentence. The glyphs and short forms on screen
  are hidden from screen readers, so nothing is read twice.
- **The whole tile still opens and drags the card.** The claim sits above the button, so its tooltip
  shows; a press or a drag on it reaches the tile.
