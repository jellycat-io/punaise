# The web app

How the browser side works: which code a page loads, where its data comes from, how languages and
addresses fit together, and how the screens are built. The database side is in `docs/board.md`.

## Pages and entries

`src/main.tsx` is a small entry that loads one of two bundles, decided before anything renders
(`src/app/entry.ts`):

- **the landing page**, for `/` with no stored session and no sign-in coming back;
- **the app**, for everything else.

So a visitor never downloads the Supabase client, and a signed-in person never sees the landing page
flash. The stored session is only a hint: the app still asks Supabase, and shows the landing page
itself if the session is dead. `tests/landing-bundle.test.ts` fails if the landing bundle pulls in the
Supabase client or the board.

`src/app/routes.ts` matches every address:

| Address | Page | In French |
| --- | --- | --- |
| `/` | the landing page, or the last board when signed in | `/fr` |
| `/sign-in` | sign-in | `/fr/sign-in` |
| `/docs/setup`, `/docs/permissions` | the docs pages | `/fr/docs/…` |
| `/legal`, `/privacy` | the notices | `/fr/legal`, `/fr/privacy` |
| `/w/<id>`, `/w/<id>/c/<card>` | a board, and a card open on it | same address |
| `/w/<id>/settings` | a workspace's settings | same address |
| `/account`, `/connections` | the person's account and MCP clients | same address |
| `/oauth/consent` | a client asking for access | same address |

Anything else is "Page not found". A signed-out person on an app address gets the sign-in page there,
and lands where they were going.

## Data

TanStack Query holds what comes from the server. `src/query/` has the keys, queries and mutations, and
never queries Supabase itself: every read and write goes through `src/db/`.

- **Keys** start with `me` and a person's id, or `workspace` and its id, so one prefix refreshes all a
  change can touch. A few stand alone, such as the consent page's. Signing out clears the cache.
- **The board is one query**, so it never shows cards of a column that hasn't loaded. The open card is
  a second one.
- **A refusal is never retried.** Another failure is, once.
- **Offline writes fail at once** and say so, instead of waiting unseen.

### Writes

- **Moves** are drawn at once, then saved one at a time in a mutation scope per board. A refused move
  puts that one card back, unless a later move already moved it.
- **Every other write** waits for the database. Writes to one card, from its sheet or the palette, run
  in order in a scope per card.
- **`refreshBoard` is the only way to refresh a board.** While a move is pending it waits, so a refresh
  never draws a tile back between two moves.
- **Additions can be retried safely.** `useAttempt` keeps the id made at the first try, and the database
  returns the caller's own row when it sees that id again.

### Live updates

`src/query/realtime.ts` opens the channels. The board listens to new rows in `activity` and
`github_card_signals`; notifications listen to `activity`. A row is only a signal: the page fetches
again through `src/db/`, so there is one way to read. A burst of rows costs two fetches, one running and
one waiting (`src/lib/coalesce.ts`).

When a channel drops, a strip under the header says so. When it returns, everything it feeds is fetched
again, because missed rows are never replayed. Supabase reopens most channels by itself; one the server
closed is replaced here.

## Languages

English and French, in `src/i18n/`. English is the reference, and French is typed against it, so a
missing key fails the type check.

- **A public page's language is in its address.** An app page's is the reader's stored choice, else that
  of the public page they came from, else the browser's, else English.
- **The first load may move**: a public page to its French twin for a reader who wants French, before
  anything renders. It happens in the browser, not on the server, so crawlers always get the page they
  asked for. Whoever chose English is never moved.
- **Switching** stores the choice in that browser. An app page changes in place; a public page goes to
  its twin.
- **Links are written without a prefix.** `AppLink` and `navigate()` add `/fr` where it belongs.
- **Database refusals** have a code (`src/db/refusal.ts`) and a sentence in each language. Agents read
  the English. `tests/refusals.test.ts` checks that every `raise` in the migrations has a code or is
  listed as one no page can cause.
- **The notices** are one component per language, since legal prose doesn't translate sentence by
  sentence. A test checks that both state the same facts.
- **English inside a French page** carries `lang="en"`, such as the tool calls on the landing page.
- **`tests/i18n.test.ts`** checks that both languages have the same keys, and French spacing and
  apostrophes.

The French says "vous", uses the infinitive on buttons, and never genders the reader. Its words for the
product: carte, colonne, tableau, espace de travail, critères d'acceptation, jalon, étiquette, prise en
charge (a claim), passation (a handoff).

## Search engines and previews

Only the public pages are indexed, sign-in aside. `vercel.json` sends `noindex` on every other path and
a `Link` header with each public page's canonical address and twins. Link previews read the HTML, so the
build writes the titles and tags into it, one file per page and language (`build/social.ts`).

## The card sheet

- **Width:** the full screen below `sm`, 576 px from `sm`, 896 px from `lg`.
- **Header:** the title, Hand to agent, Archive or Restore, Delete, Close.
- **Content:** description, acceptance criteria, checklist, links, then Comments and Activity as tabs.
- **Rail:** column, claim, priority, assignee, milestone, due date, labels, then the blocked mark and
  the dependencies, then the cost once a card of the workspace is measured, or while costs have
  never been read because the read fails.

The rail comes first in the document. Below `lg` it sits above the content; from `lg` it is on the
right, and focus still reaches it first.

## The landing page

The demo board, the screenshots and the transcript tell one story, on made-up data. While sign-ups are
closed the page leads with the demo; `LEAD` in `landing.tsx` changes that.

- **The demo** has nine steps (`src/domain/landing-demo.ts`). It can be paused and restarted. With
  reduced motion it doesn't play: Previous and Next walk through it. The board is hidden from screen
  readers, and its caption carries the meaning.
- **The pins** behind the hero are a canvas. They follow the pointer, or the scroll on a touch screen,
  and stay still with reduced motion. None is drawn under the text.
- **The pictures** come from `bun run landing:shots`, which seeds the local stack, captures both themes
  and both languages, writes the sizes to `shots.json`, renders the link previews and removes what it
  seeded.

## Parts

`src/components/ui/` holds shadcn's `base-nova` parts on Base UI. They keep the registry's classes and
change only for WCAG 2.2 AA or for something the app needs. Before replacing one with a newer version,
keep these:

| Part | What differs |
| --- | --- |
| all | focus rings at full colour; no red halo that would hide the ring on an invalid field; a ring inside highlighted menu items; `cn` from `src/lib/utils.ts` |
| button | looks disabled when `aria-disabled` |
| combobox | chips with an edge, and a named remove button |
| command | the highlighted option is announced from the start; `finalFocus` passes through; the title sits inside the popup |
| dropdown-menu | a link item |
| empty | the title is a real heading, at the level given |
| popover | takes an `anchor` |
| sidebar | no cookie; Cmd+B on a Mac and Ctrl+B elsewhere; a named trigger and mobile sheet |
| sonner | Punaise's own live regions and keyboard focus |
| trace | full-contrast times and focus rings; its collapsible part is a file of its own, so the landing page doesn't load it |

The colours that differ from shadcn's are in `src/styles.css`: field edges, the destructive red, the
hovered primary. `tests/contrast.test.ts` measures every pair in both themes and refuses a part that
goes back to a translucent ring.
