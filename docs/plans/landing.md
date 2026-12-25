# The landing page

A public page at `/` that tells a visitor what Punaise is before it asks them to sign in. The
direction is "pins and board": a field of pin holes behind the hero, lit by a violet light that
follows the pointer, and below the hero a small board that plays the handoff loop on its own.
Anyone signed in still gets their workspaces at `/`. The rulings are in `docs/decisions.md`.

## The story

One card tells the whole page: "Check GDO codes before the iris opens", on the Stargate Command
board. Claude Code takes it with `next_card`, works it, links the pull request, is refused Done
while one criterion is unmet, and hands off. Codex reads the handoff, meets the last criterion and
moves the card to Done. The demo plays that loop, the screenshots show the card at the handoff, and
the transcript shows the calls behind both sessions. Codex is a verified client (V1's acceptance
test), so the handoff between the two clients is one that works.

## Sections and copy

English, plain and a bit dry: how a developer explains their own tool. Concrete nouns from the
product, no claim it doesn't back up, no exclamation marks, no tricolon but the owner's subline,
no line that narrates what an image already shows. Product names are written out, never drawn as
logos. No eyebrow pill above the heading, no social proof, no pricing.

### The heading

"A shared board for your coding agents." Its subline: "Claude Code and Codex pick up tasks, work
against acceptance criteria, and hand off to the next session. No need to paste the previous
conversation." The French: « Un tableau partagé pour vos agents de code. » and « Claude Code et
Codex prennent en charge des tâches, travaillent d’après des critères d’acceptation et passent la
main à la session suivante. Inutile de recoller la conversation précédente. »

### The page, in order

1. **Header.** The wordmark (a link to `/` named "Punaise"), a "Sign in" link, the language and
   theme controls.
2. **Hero**, over the pin field: the heading (`h1`) and its subline, then two actions a step
   larger than the header's (44 px). While sign-ups are closed they are "Watch the workflow ↓"
   (primary, to `#demo`, with a faint violet glow that brightens a little on hover and focus) and
   "Connect an agent ↓" (outline, to `#connect`). `LEAD` in `landing.tsx` is `'watch'`; set to
   `'start'`, the hero leads with "Get started →" to `/sign-in` and the demo link becomes the
   outline one, and the closing's Sign in becomes Get started. Each arrow moves 3 px on hover or
   focus, a transform only and only without reduced motion. Under them, "Works with" and the two
   clients' badges, Claude Code and Codex, in their colours.
3. **The live board**, a `figure` right under the hero, `max-w-4xl` (below).
4. **Pick up exactly where you left off** (`h2`), tagged "Demo scenario": the real app on the
   Stargate Command workspace. The board sits in a window frame, and from `lg` up the claimed
   card's sheet lies over its lower right corner. Below, five rows set a crop at its natural width
   beside its text from `lg` up, and under it below:
   - "Two agents won’t pick up the same task": a claim lasts four hours, every write renews it, a
     crashed session's claim runs out or is taken over from the web.
   - "Know exactly who did what": the database attributes each action to the authenticated user
     and client from the OAuth token.
   - "Track pull requests without giving agents repository access": pasting a link gives no access;
     the status comes from the separately installed, read-only GitHub App.
   - "The next session starts from the handoff": `read_card` points the next session at the latest
     handoff, whichever client wrote it.
   - "Grant each agent only what it needs": per workspace and per action, revoked on Connections at
     the client's next request; the crop is the Connections page with both clients, their raw
     client ids hidden.
   Every image is WebP under `public/landing/` with its size set, lazy, one per theme with the
   other hidden by the `.dark` class, and full alt text in the page's language: the board at 720,
   1280 and 2048 px, the crops at 1× and 2×. The board keeps its captured ratio at every width, so
   the sheet over it never moves. Below `md` each crop comes from a 375 px window through
   `<picture>`, so its text wraps like a phone's. `bun run landing:shots` regenerates every file:
   it seeds the local stack (`scripts/landing-shots/`), captures with Playwright, encodes with
   Chromium's canvas, writes the sizes to `src/features/landing/shots.json`, renders the link
   previews and removes what it seeded.
5. **The MCP calls, from claim to Done** (`h2`, `id="how"`). An intro line, then one panel in two
   sessions, each under an `h3` with its client's badge, drawn with the stock Trace part. Calls,
   arguments and replies share one monospace face. Six main calls show: `next_card`, the refused
   `move_card Done` (tinted in the destructive colour, the unmet criterion in bold), the handoff,
   Codex's `read_card`, its last criterion and the `move_card Done` that goes through. "View all 12
   MCP calls", a button with `aria-expanded`, opens the other six in place (the work between,
   `release_card`, `claim_card`). Five turns carry a note, beside them from `md` up and under them
   below. The refusal's note says overrides are asked for and recorded; the server's own message
   names `force: true`.
6. **Connect your agent** (`h2`, `id="connect"`): three numbered steps (create a board, connect
   Claude Code or Codex and tick its grants on the consent page, give it a card link or ask for the
   next card), the plugin's lines and Codex's config in copyable blocks, one line naming Claude
   Code and Codex as the verified clients and saying Punaise runs no model, so the agents keep the
   Claude or ChatGPT subscription the person has, and links to the site's two docs pages, the
   setup in detail (`/docs/setup`) and how permissions work (`/docs/permissions`), in the page's
   language.
7. **Closing** (`h2`): "Put your next task on a card", Sign in and "Source on GitHub", the
   sign-ups-closed sentence while they are closed, and "Built and used by Jellycat Studio", linking
   to jellycat.fr.
8. **Footer**: the app's `Footer`, unchanged.

Tab title: "A shared board for your coding agents · Punaise", as `useTitle` builds every title.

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

Nine steps on the GDO card, 2.4 s each, 3 s on the refusal and 3.6 s on the last before it loops:

1. Ready, 3 criteria.
2. Claude Code calls `next_card` and claims the card for 4 hours. A claim moves nothing.
3. It moves the card to In progress and meets the first criterion, with the commit as evidence.
4. It links PR #214, the evidence for the test criterion. Checks running.
5. `move_card` to Done is refused: one criterion is unmet. The card's ring turns destructive.
6. Claude Code posts a handoff that names that criterion as the next step, and releases the card.
7. Codex opens the card, reads the handoff first and claims it.
8. Codex meets the last criterion. Checks passing.
9. All 3 met, so `move_card` to Done goes through, which releases the claim.

Above the board, a strip names the acting client in its colour and its call in monospace, with
"Refused" on step 5, large enough to follow without the caption. Under the board:

- **Nine segments**, one per step: done steps full in violet, the current one filling over its
  step's time, the rest an empty track. The filling segment's animation ends the step, so a pause
  freezes the bar and the demo together. Decoration (`aria-hidden`).
- **Restart** and **Pause**, ghost icon buttons; Pause is an `aria-pressed` toggle that shows the
  Play glyph while paused, and a mouse over the board holds the loop too (2.2.2). Restart goes back
  to step 1 and plays.
- **The caption**, the figure's last child, with room for three lines below `md` and two above,
  its sr-only prefix "Step 2 of 9:". It is not a live region while the demo plays, so a screen
  reader is not interrupted.

The strip and the board are `aria-hidden`; the caption is the text alternative. **With reduced
motion** nothing plays: the board shows step 1 and Previous and Next walk the steps, the cards
moving without a slide, and the caption is a polite live region, since each change follows a
press. At either end the button stays focusable with `aria-disabled`, so focus never drops.

- **From `md` up**: three columns (Ready, In progress, Done), each stacking its cards from the
  top: the demo card above "Dial from the DHD when the computer is down" in Ready, "Import the gate
  address database" in Done with the demo card arriving under it. Cards slide by a transform
  (FLIP) inside a board of fixed height, so a step is not a layout shift.
- **Below `md`**: a rail of the three column names with a highlight on the card's column, above
  the one full-width card. Fixed height, so a step never shifts the page.

## The call to action

Sign-ups are closed (`docs/decisions.md`, "Launch closed"), so the page leads with the demo and
offers "Sign in" in the header and the closing. No waitlist or beta form: one would collect emails
and needs a GDPR basis and a privacy notice line first. The landing page sets no cookie and stores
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
- `tests/landing-demo.test.ts`: the nine steps in order, criteria only ever added, one refused
  move that leaves the card in place, the claim held by the acting client and let go by the
  handoff, Claude Code first and Codex from `read_card` on, the PR running then passing, Done only
  once all three are met.
- `tests/social.test.ts`: the title and preview tags per language, and the English page turned
  into the French one in place.
- `tests/ui/demo-board.test.tsx` and `tests/ui/session-transcript.test.tsx`: the steps, the strip,
  restart, pause, the reduced-motion stepper; the two sessions and the disclosure.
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
  apart, which must be identical; it checks nothing advances on its own; then the same with the preference off, where the captures must
  differ. Its output and screenshots go in the session's notes.
- **Touch**: at 375 px (the pane's mobile preset, which reports no hover), the light stays still
  until a scroll, then follows it; the board uses the rail layout; no sideways scroll at 375 and
  320 px.
- **Both themes** at 1440, 1024, 768 and 375 px, with screenshots; `tests/e2e/landing.e2e.ts`
  checks no sideways scroll at those widths with every MCP call open.
- **Lighthouse**, desktop and mobile, on `vite preview` of the build, from a copy outside the
  repository (no dependency): accessibility, best practices and SEO at 100, desktop performance
  99 to 100 with CLS 0; mobile performance near 90, its LCP the hero's text, which waits for the
  script, since the page renders client-side.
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

## Search engines and link previews

`/`, `/privacy` and `/legal` and their French twins under `/fr` are indexed; nothing else is.
`index.html` has no `<meta name="robots">`, since one file serves every path, and `vercel.json`
sends `X-Robots-Tag: noindex, nofollow` on every path but those six: `/sign-in`, `/oauth/consent`,
boards, cards, account pages, `/mcp` and `/github/` stay out. The six send a `Link` header with
their canonical address and their English, French and default twins. `public/robots.txt` allows
everything, so crawlers read the headers. `tests/security-headers.test.ts` pins them.

Link previews read the HTML, not the script, so the build writes the title, the description and
the Open Graph and Twitter tags into `index.html` from the landing catalogues (`build/social.ts`)
and emits `fr.html` with the French, which `vercel.json` serves at `/fr`. Every other path gets a
plain page, the name as its title and no preview, in its language: `app.html`, and `app-fr.html`
under `/fr/`, so a shared `/privacy` never shows the landing's card. The preview's alt text
describes the image, and its client colours come from the theme's `--client-*` tokens. Each language has its
1200 × 630 image, `public/social/og-<locale>.png`, rendered by `bun run landing:shots`: the
wordmark, the heading, the two clients and the light board. Not verified on LinkedIn's Post
Inspector or a Discord unfurl: both need the deployed site; the probe is pasting
`https://punaise.jellycat.fr/` and `/fr` into each once deployed.

## Still open

- A waitlist or beta form, if the owner wants one: its GDPR basis, retention and the privacy
  notice's line come first.
