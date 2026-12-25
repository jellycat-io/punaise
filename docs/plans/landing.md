# The landing page

A public page at `/` that tells a visitor what Punaise is before it asks them to sign in. The
direction is "pins and board": a field of pin holes behind the hero, lit by a violet light that
follows the pointer, and below the hero a small board that plays the handoff loop on its own.
Anyone signed in still gets their workspaces at `/`. The rulings are in `docs/decisions.md`.

## The story

A card is a whole brief. A fresh Claude Code or Codex session, with no chat history, finds it over
MCP, claims it, reads what done means, does the work, links the pull request and hands the card
back with evidence. The next session starts from the card, not from a transcript. The page tells
that loop once, in the hero's board, then shows one session's tool calls, abridged, with the
refusal that keeps a card out of Done until its criteria are met.

## Sections and copy

English, plain and a bit dry: how a developer explains their own tool. Concrete nouns from the
product, no claim it doesn't back up, no exclamation marks. Product names are written out, never
drawn as logos. No eyebrow pill above the heading.

### The heading

"A kanban board your coding agent can read." Its subline states the problem: "Handing work to a
new session usually means pasting the old chat into it. With Punaise, the new session reads the
card instead." How the card gets to the session (`next_card`, the Ready column, the 4-hour claim)
is the intro line of "How the session got there", above the transcript that shows it.

### The page, in order

1. **Header.** The wordmark (a link to `/` named "Punaise"), a "Sign in" link, and the app's
   `ThemeControl`.
2. **Hero**, over the pin field: the heading (`h1`) and its subline, then two actions a step
   larger than the header's (44 px): "Sign in →" (primary, with a glow in the brand violet
   that brightens on hover and focus) and "Watch it run ↓" (outline, to the live board,
   `#demo`). Each arrow moves 3 px on hover or focus, a transform only and only without reduced
   motion; the glow is decoration behind the button. Under them, only while sign-ups are closed, the
   sign-in page's own sentence, `SIGN_UPS_CLOSED`, read from Supabase Auth's public settings by
   `signUpsClosed` (`src/features/auth/sign-ups.ts`), so reopening stays one setting.
3. **The live board**, a `figure` under the hero, on another card of the Stargate Command board
   below, so the page tells one story. The board's words are its own, English on both pages and
   marked `lang="en"`. Its caption, one line per step:
   1. "Ready: Import the gate address database, 3 criteria."
   2. "Claude Code calls next_card and gets it. Claimed for 4 hours." The card stays in Ready:
      a claim moves nothing.
   3. "move_card to In progress. Criterion 1 met, with a link to the commit."
   4. "PR #198 linked. Checks running."
   5. "Checks passing. Criteria 2 and 3 met."
   6. "All 3 met, so move_card to Done goes through."
4. **Where the last session left off** (`h2`): the real app on a Stargate Command workspace. The
   board sits in a window frame, and from `lg` up the claimed card's sheet lies over its lower right
   corner. Below, four rows set a crop of that sheet at its natural width beside its line from `lg` up, and under it below: the claim, the agent's
   activity, the pull request's status, the handoff. Each row's line names one thing the crop
   can't show (writes renew the claim, the token stamps every step, linking needs no GitHub
   permission, `read_card` starts from the latest handoff). Every image is WebP under
   `public/landing/` with its size set, lazy, one per theme with the other hidden by the `.dark`
   class, and full alt text in the page's language: the board at 720, 1280 and 2048 px, the crops
   at 1× and 2×. Below `md` each crop comes from a 375 px window through `<picture>`, so its text
   wraps like a phone's instead of shrinking. `bun run landing:shots` regenerates every file: it
   seeds the local stack (`scripts/landing-shots/`), captures with Playwright, encodes with
   Chromium's canvas, writes the sizes to `src/features/landing/shots.json` and removes what it
   seeded.
5. **How the session got there** (`h2`, `id="how"`): the session that left the card above. An
   intro line, "A session asks `next_card` for work and gets the top card in Ready, claimed for 4
   hours. This is the one that left the card above, shortened.", then one transcript panel, an
   ordered list of seven turns drawn with the stock Trace part (`src/components/ui/trace.tsx`):
   the call in monospace, its reply under it. The calls are real tool names; the replies are
   shortened; the refusal is the server's own message in full. Three turns carry a note, beside
   them from `md` up and under them below, behind a rule:
   1. `next_card`. "Check GDO codes before the iris opens. Urgent, 3 criteria, 0 met. Claimed for 4
      hours." Note: "Lock chevron 7 would come first, but it waits on the power fix, so it is skipped."
   2. `move_card In progress`. "Moved."
   3. `update_checklist_item` on "An unknown code keeps the iris shut", evidence commit `7f3a9c2`.
      "1 of 3 met."
   4. `update_checklist_item` on "A test covers a revoked code", evidence the pull request. "2 of 3
      met."
   5. `link_card github.com/sgc/dialing-computer/pull/214`. "#214 open, checks running."
   6. `move_card Done`, refused, the turning point: its row is tinted and ruled in the destructive
      colour. Note: "The database sends this to every client. Forcing the move is one argument
      away, and the card would keep the unmet count."
   7. `comment_on_card` with a handoff whose next step is the control room display. "Handoff
      posted." Note: "Its next step is the criterion the move was refused for."
   The turns match the card's activity in the section above, step for step, but for the refused
   move, which writes nothing.
6. **Connect your agent** (`h2`).
   - "Claude Code: install the plugin. It adds `/punaise:pickup` and `/punaise:handoff`." With the
     two `/plugin` lines in a copyable block.
   - "Codex: add the server to `~/.codex/config.toml`, then run `codex mcp login punaise`." With
     the three-line block.
   No other client is named: only these two are verified (README, "Connect your agent").
7. **Footer**: the app's `Footer`, unchanged: Privacy, Legal notice, Source, the publisher and the
   version.

Tab title: "A kanban board your coding agent can read · Punaise", as `useTitle` builds every
title. The `meta description` in `index.html` is the subline.

## The background and the board

### The pin field

A `canvas` behind the hero, `aria-hidden`. Pin holes on a 28 px grid show only around the light:
fully where the lifted pins end, fading to nothing 546 px away, so the hero reads as a patch of corkboard under a
lamp rather than a dotted wallpaper. Within 210 px of the light, pins lift into violet pin heads
with a shadow that falls away from the light. No colour wash is painted: the violet is the pins'
and the Sign in button's. Canvas 2D, no library.

- **Hover devices** (`(hover: hover) and (pointer: fine)`): the light eases toward the mouse while
  it is over the hero and parks at the upper right when it leaves.
- **Touch, no hover**: the light follows the scroll: its height tracks how far the hero has
  scrolled, its sideways position swings with it. It moves only when the person scrolls, so it is
  never motion that starts on its own (2.2.2). While nothing scrolls, it rests at the park spot.
- **Reduced motion**: one frame at the park spot, no animation loop, no listeners.
- **The copy stays readable**: the canvas reads the copy block's box (a ResizeObserver) and
  draws no pin inside it or within 12 px of it, past the farthest a lifted pin paints. The copy
  sits on the plain page colour. This holds at every width, since the box is measured, not guessed.
- **Cost**: the loop runs only while the hero is on screen (IntersectionObserver) and the tab is
  visible, stops once the light has settled on its target, and caps the device pixel ratio at 2.
- **Theme**: colours come from the theme's tokens, re-read when the `.dark` class changes.

### The mini board

Six steps, 1.7 s each, 2.6 s on the last before it loops. Under the board, a slim strip:

- **Six segments**, one per step: done steps full in violet, the current one filling over its
  step's time, the rest an empty track. The filling segment's animation ends the step, so a pause
  freezes the bar and the demo together. They are decoration (`aria-hidden`); the caption says
  which step it is.
- **A ghost icon button**, "Pause the demo", an `aria-pressed` toggle that shows the Play glyph
  while paused, for keyboard, touch and screen readers; a mouse over the board holds it too. Its
  glyph lines up with the segments' left edge and the caption's first line.
- **The caption**, the figure's last child, beside the button, with room for three lines below
  `md` and two above.

The board itself is `aria-hidden`; the caption is the text alternative and is not a live region,
so a screen reader is not interrupted every 1.7 s; its sr-only prefix says "Step 2 of 6". Under
reduced motion there are no segments and no button: the board shows the final state, and the
caption becomes the six steps as an ordered list.

- **From `md` up**: three columns (Ready, In progress, Done), each stacking its cards from the
  top: the demo card above "Dial from the DHD when the computer is down" in Ready, "Sound the
  alarm on an unscheduled off-world activation" in Done with the demo card arriving under it. When the demo card moves, every card slides from
  where it was to where it now is by a transform (FLIP), inside a board of fixed height, so a step
  is not a layout shift. Nothing around it moves.
- **Below `md` (the 375 px layout)**: the three columns do not fit. The board becomes a column
  rail and one card. The rail is the three column names as a row of pills with a highlight that
  slides to the card's column. Under it is one full-width card with its title, the three criteria
  with their text, the client badge and the PR badge. The still cards are not shown. The card
  never moves sideways, so nothing overlaps; only the highlight, the ticks and the badges change.
  The board's height is fixed per breakpoint, so a step never shifts the page.

## The call to action

Sign-ups are closed (`docs/decisions.md`, "Launch closed"), so the action is "Sign in" and
nothing else. No waitlist: one would collect emails and needs a GDPR basis and a privacy notice
line first, so it waits for the owner's ruling. The landing page sets no cookie and stores
nothing. Its one request is Supabase Auth's public settings, which the sign-in page already makes
and the privacy notice covers.

## Routing

| Path | Signed out | Signed in |
| --- | --- | --- |
| `/` | the landing page | the workspace last opened, else the first |
| `/sign-in` (new) | the sign-in page | replaced by `/` |
| `/oauth/consent?authorization_id=…` | the sign-in page with its reason, as now | consent, as now |
| a board or card link | the sign-in page in place, as now | the board |
| `/privacy`, `/legal` | the notice, as now | the notice |

- **Sign in** on the landing page links to `/sign-in`. GitHub's `redirectTo` and the magic link's
  `emailRedirectTo` stay `location.href`, so they come back to `/sign-in`, which replaces itself
  with `/` once the session is there. When the landing page's own "Sign in" pushed `/sign-in`
  in the same document, the sign-in goes back to that `/` entry instead of replacing, as
  `exitTo` does for a card, so Back never meets a second `/`. The hosted allow list is `https://punaise.jellycat.fr/**`
  and the local one `http://127.0.0.1:5199/**` (`docs/deploy.md`, `supabase/config.toml`), so
  `/sign-in` needs no settings change.
- **The MCP consent flow does not touch `/`.** Supabase sends the client to `/oauth/consent`,
  which signs in in place and returns to the same address, as today.
- **A sign-in callback at `/` still signs in.** When Supabase falls back to the site URL, the
  address carries `code`, `error` or an `access_token` fragment; the entry treats that as the app's
  and loads it, and the app reads the session from it.
- **Signing out** on any page leaves the person where they are, signed out; at `/` that is the
  landing page.
- **No flash for a signed-in person.** The entry decides before anything renders: a stored
  Supabase session key in local storage (`sb-<ref>-auth-token`) means "load the app". It is a
  hint only: the app still asks Supabase, and if the stored session is dead, the app renders the
  landing page itself at `/`.

## The bundle

Today the build is one script, 1,084 kB (325 kB gzip), with one 108 kB stylesheet (17.6 kB gzip).

- **`src/main.tsx` becomes a small entry** with React, the route match and the session hint, and
  two lazy imports: `src/app/app.tsx` and `src/features/landing/landing.tsx`. A visitor at `/`
  downloads the entry and the landing chunk; supabase-js, Base UI's menus and dialogs, the board
  and the palette stay in the app's chunk. `/` with a stored session, and every other path, load
  the app's chunk, which takes the landing chunk only to render `/` signed out.
- **The landing chunk** holds the page, the pin field, the mini board, `Footer`, `ThemeControl`,
  `Button`, `signUpsClosed` and a handful of lucide icons. It imports nothing from `src/db/`,
  `src/lib/supabase.ts` or `src/features/board/`; a unit test in `tests/landing-bundle.test.ts`
  builds the site in memory and fails if the visitor's chunks pull in supabase-js.
- **No size budget** (the owner: none was asked for). The test reports the visitor's script size
  and gates only what it imports.
- **Hover or focus on Sign in** fetches the app's chunk ahead of the click (`import()` warms the
  cache), so the sign-in page opens without a wait.
- **Fonts**: the page uses Geist regular and semibold, the two weights every page of the app
  sets text in. Both are preloaded from `index.html` (`<link rel="preload" as="font"
  crossorigin>`), so the swap from the fallback font does not move the heading.
- `index.html` keeps its policy, its theme script and one `#root`; the CSP needs no change: the
  canvas, the lazy chunks and the settings fetch are all `'self'` or the Supabase origin.

## Accessibility

- Landmarks: header, `main` with the skip link's target, footer. One `h1`, then `h2` per section.
- Every control works by keyboard, in reading order: Skip to content, the wordmark, Sign in, the
  theme group, the hero's two actions, the demo's pause, the code blocks' copy buttons, the
  footer links. Focus rings are the app's.
- Targets at least 24 px (2.5.8). Text reflows at 320 px with no sideways scroll (1.4.10).
- The canvas and the board are `aria-hidden`; the caption carries the board's meaning.
- Contrast is measured, not guessed: no pin and no wash is drawn under the copy, so the heading
  and the lead (`foreground`, `muted-foreground`) sit on the background, and the small caption
  text on the board's surface; `tests/contrast.test.ts` holds those pairs, light and dark, at 4.5:1
  or more. The pin heads outside the copy are decoration, outside 1.4.11.
- Windows High Contrast (forced colours): the canvas hides, the wordmark falls back to its name,
  as it does today.

## Test plan

Unit tests, filed by subject:

- `tests/routes.test.ts`: `/sign-in` matches `sign-in`; `/` stays `home`.
- `tests/landing-entry.test.ts`: the entry's choice, a pure function of the path, the search, the
  hash and the storage keys: `/` with no session key and no auth parameters is the landing page;
  `/` with `code=`, `error=`, `error_code=` or `#access_token=` is the app; any session key is
  the app; every other path is the app.
- `tests/pin-field.test.ts`: the motion mode, a pure function of reduced motion and hover
  (`still`, `pointer`, `scroll`); the light's position for a scroll offset; a pin inside the copy
  box never lifts.
- `tests/landing-demo.test.ts`: the six steps in order, criteria only ever ticking up, the PR going
  running then passed, Done only once all three are met.
- `tests/contrast.test.ts`: the new pairs above.
- `tests/landing-bundle.test.ts`: the landing chunk holds no supabase-js (reads `dist/` when a
  build is there, skipped otherwise, like the integration tests without Supabase).

In the browser, on the `web` dev server and then on `vite preview` of the production build:

- **Routing**: signed out at `/` shows the landing page; Sign in opens `/sign-in`; a magic link
  sign-in (Mailpit) lands on `/` with the workspaces; signed in at `/` never shows the landing
  page, measured with a reload; signing out at `/` shows it again; a board link signed out shows
  the sign-in page and returns to the board; the MCP consent flow with `scripts/mcp-client.ts`
  signs in on `/oauth/consent` and returns to it.
- **Reduced motion, verified, not assumed**: the browser pane cannot emulate the media query, so
  a script outside the repository drives Chrome over the DevTools protocol (headless Chrome,
  `Emulation.setEmulatedMedia` with `prefers-reduced-motion: reduce`, no new dependency): it
  loads `/`, moves the mouse over the hero, scrolls, and compares two canvas captures one second
  apart, which must be identical; it checks the board shows the final state and the caption is an
  ordered list of six steps; then the same with the preference off, where the captures must
  differ. Its output and screenshots go in the session's notes.
- **Touch**: at 375 px (the pane's mobile preset, which reports no hover), the light stays still
  until a scroll, then follows it; the board uses the rail layout; no sideways scroll at 375 and
  320 px.
- **Both themes** at 1280, 768 and 375 px, with screenshots.
- **No layout shift**: a `PerformanceObserver` for `layout-shift` over a load and a full demo
  loop reports 0.
- **Keyboard and screen reader**: the tab order above; the pause button's name and state; the
  caption read once per step when reached, never announced on its own; VoiceOver reads the page
  in order with no "image" or empty group from the canvas.
- **Bundle**: the network panel at `/` signed out shows no request for the app's chunk until Sign
  in is hovered or focused.
- **The check** passes in both locales: `bun harness/q.ts check -- bun run check`, then again with
  `TZ=UTC LANG=en_US.UTF-8`.

## Build order

Built and committed apart, each reviewed by the `reviewer` helper before its commit:

1. The `/sign-in` route, with no other visible change: the routing tests and the redirect checks
   above.
2. The entry split, the landing page's sections and copy with a still background, and the
   indexing headers: the entry and bundle tests.
3. The pin field.
4. The mini board, its phone layout and its pause.
5. Contrast pairs, the reduced-motion run, and the browser pass at every width.

## Search engines

`/`, `/privacy` and `/legal` and their French twins under `/fr` are indexed; nothing else is.
`index.html` has no `<meta name="robots">`, since one file serves every path, and `vercel.json`
sends `X-Robots-Tag: noindex, nofollow` on every path but those six: `/sign-in`, `/oauth/consent`,
boards, cards, account pages, `/mcp` and `/github/` stay out. `tests/security-headers.test.ts`
pins the header and the paths it skips. This ships with the landing page, not before, so `/` is
never indexed while it is still the sign-in page.

## Still open

- A waitlist, if the owner wants one: its GDPR basis, retention and the privacy notice's line
  come first.
