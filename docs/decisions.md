# Decisions

The rulings in force, by topic, each with its reason and the date it was made. How a part works is
in its design doc (`docs/board.md`, `docs/github-app.md`, `docs/web.md`, `docs/auth.md`); a ruling
that no longer holds is in git, not here.

## Product

- **Punaise, French for pushpin, is a working name.** It stays out of identifiers where a rename
  would hurt: nothing in the schema starts with `punaise_`. (2026-12-20)
- **The repository is public**, `jellycat-io/punaise`, as a portfolio piece. Nothing secret is
  committed: the local Supabase keys are the CLI's public defaults, real ones live in gitignored
  files and in Vercel. (2026-12-20)
- **No licence: all rights reserved.** The README says so, and the site says "Source on GitHub",
  never "open source". Why: it keeps selling Punaise possible. (2026-12-20)
- **The agency bar.** WCAG 2.2 AA, security by default, GDPR and the French legal notice, and code a
  client could read. Why: the code is public and part of the pitch, so a gap in any of them shows.
  (2026-12-20)
- **Features are decided one by one**, when they come up. There is no standing list, because one
  would read as a roadmap nobody decided. (2026-12-20)

## Stack

- **React 19, strict TypeScript, Vite, Bun, Tailwind CSS 4, shadcn/ui, Geist and Prettier**, with
  Supabase for Postgres and Auth and Vercel for hosting. (2026-12-20)
- **oxlint, not ESLint.** It lets TypeScript stay on 7, which typescript-eslint did not support.
  (2026-12-20)
- **No router library.** The routes are matched in `src/app/routes.ts`. (2026-12-20)
- **The dev server listens on 5199.** 5173 is a common default and was taken on the development
  machine; Supabase's site URL and redirect list match 5199. (2026-12-20)
- **TanStack Query holds the web app's server state**, through hooks in `src/query/`. `src/db/` stays
  the one query layer, shared with the MCP server and called with the person's own client.
  (2026-12-25)
- **date-fns formats every date**, with its `enGB` and `fr` locales passed in. Why: it builds its own
  strings, so the words don't move with the browser's locale data. (2026-12-24)
- **i18next with react-i18next** for the app's text. (2026-12-24)

## Access and grants

- **Supabase's OAuth 2.1 server is the MCP authorization server**, with dynamic registration and PKCE;
  the consent page is Punaise's own. Why: its tokens carry `client_id`, so row-level security tells
  the web app from each client, and the MCP server holds no secret and no token store. Known limit:
  Supabase does not bind a token to the MCP resource, so an MCP token also works against PostgREST,
  where the same rules apply to it. (2026-12-20)
- **One set of access rules, in Postgres.** Reads go through `private.can(workspace, action)`, writes
  through the same plus triggers that stamp the author and client and write the activity log. The web
  app and the MCP server call the same `src/db/board.ts` functions with the caller's own token, and
  no server holds a service-role key, which could skip every grant. (2026-12-20)
- **Membership is apart from the sign-in provider.** It is keyed by the Supabase user id, so company
  SSO can later map onto the same permissions. GitHub sign-in asks for no repository scope.
  (2026-12-20)
- **No account holds a password.** A trigger on `auth.users` drops every password hash before it is
  stored. Why: an MCP token could have been enough to set a password and sign in with it as a web
  session, past every grant. A password never stored opens nothing, on any Supabase plan. The
  password-verification hook and Supabase Auth's own refusal of client tokens at `/auth/v1/user` are
  further layers. (2026-12-20)
- **A provider linked later fills the profile's gaps**: the avatar when there is none, the name while
  it is still the fallback given at sign-up. Only data new to the account counts, so a later sign-in
  never puts back what the person cleared. (2026-12-20)
- **Two management grants.** `manage_cards` covers moving, archiving and editing cards, with their
  fields, labels and checklist items. `manage_board` covers columns, the label palette and
  milestones, and is unticked by default. Why: a client trusted to work cards is not thereby trusted
  to reshape the board they sit in. (2026-12-23)
- **A card's fields follow `create` when it is made and `manage_cards` afterwards**, title and
  description included. (2026-12-23)
- **`comment` covers pull request links.** A comment can hold the same URL, and a handoff's links
  already did. A client removes only the links it added itself, for the same person. (2026-12-20)
- **Claiming is its own grant, `claim`**, ticked by default, since a claim changes nothing on the
  card. A grant given before it existed gains it only through Change access. (2026-12-23)
- **On the web, any member manages cards, columns, labels and milestones.** An owner's own powers are
  the workspace's name, repository, GitHub App and deletion. (2026-12-23)
- **A client's grants are edited in place on Connections**, by the person, on the web. A workspace
  with nothing ticked is removed; dropping every one is Revoke's job, since only Revoke also ends
  Supabase's consent. (2026-12-23)
- **Grant history is private to its person** (`grant_audit`), read on the web only. Why: in the
  workspace's activity, co-members and their clients would learn which tools someone connected.
  (2026-12-23)
- **Connections shows when each client was connected and last used**, last used first, so stale
  duplicates sink to where they can be revoked. The stamp is private like the grant history, and
  written at most once every five minutes. "Claude.ai or Desktop" shows only when every redirect URI
  is Anthropic's documented callback, since any local program can register under any name.
  (2026-12-23)

## Security

- **Security headers and a strict page policy.** `vercel.json` sends HSTS (two years, with
  `includeSubDomains`), nosniff, frame denial, a referrer policy, COOP and a Permissions-Policy. The
  Content-Security-Policy is written into the HTML by the build, which alone knows the Supabase
  origin. The theme's first-paint script is a file, so `script-src` stays `'self'`. (2026-12-20)
- **Inline styles are allowed, inline scripts are not.** Base UI's select injects a `<style>` element.
  A hash of it would break whenever the library changes the rule, and an injected style is far less
  dangerous than an injected script. (2026-12-20)
- **The MCP endpoint answers native clients only.** A request with a foreign `Origin` comes from a web
  page and is refused before authentication, against DNS rebinding. Every tool input is bounded, the
  body is capped at 256 KiB, and caller text echoed in errors and logs is cut to 80 characters.
  (2026-12-20)
- **Rate limits live in Vercel's firewall**, not in code: 60 requests a minute per IP on the MCP
  paths, and two rules for the GitHub routes (`docs/github-app.md`). Why: the functions are
  stateless, so a limit in memory counts per instance, and a shared one needs a store. Counters are
  per region. (2026-12-20)
- **Vulnerabilities are reported through GitHub's private reporting.** Why: no mailbox to run, and a
  report arrives as a private advisory beside the code. (2026-12-20)

## Personal data and legal

- **Export and account deletion are on `/account`**, and both refuse an MCP client's token. Deletion
  removes the workspaces the person alone belongs to. In a shared one their cards and comments stay,
  by "a deleted user", and the longest-standing other member becomes owner. Why keep the words: a
  handoff history is the other members' record too. (2026-12-20)
- **The publisher's identity comes from the build environment**, so it stays out of the public
  repository. A local build shows visible blanks; a production build fails without every value. A
  `--prebuilt` deploy skips that check, so each deploy also looks at its log and at `/legal`. The phone is required because the LCEN (article 6 III-1) asks it of a natural person. (2026-12-20)
- **The app is closed to new accounts** (`disable_signup` on the hosted project). Why: Supabase's
  terms leave the free tier outside its data processing addendum, so Punaise processes no one
  else's data until that is settled. Sign-ups reopen once Supabase confirms in writing that the
  addendum covers the free plan, or the project moves to a paid one. The sign-in page reads the
  setting from Supabase, so reopening is one change. Existing accounts and their clients are not
  affected. (2026-12-20)
- **No waitlist or beta form.** Collecting emails needs a GDPR basis, a retention period and a line
  in the privacy notice first. (2026-12-25)
- **Token counts start with the owner's own workspaces.** Before a team gets them, a lawyer answers on
  employee monitoring (`docs/privacy.md`, "Still open"). (2026-12-25)

## Workspaces

- **A client opens, renames or points a workspace at a repository only with a permission its person
  ticked.** "Create workspaces" is given for the account, "Manage the workspace" per workspace and only
  where the person is an owner; both are off by default, and clients already connected gain neither. In
  a workspace it opened, a client gets every grant but `report_usage`. Why: an agent that starts a
  project needs its board, and having chosen the name and the repository it can correct them; token
  counts are about the person's own usage, so they stay a choice made per workspace. This holds for
  every workspace a client opens from then on, whenever it was allowed to, and a workspace already
  opened keeps the grants it has. (2027-01-01)
- **No client deletes a workspace, links the GitHub App or touches members.** Why: an agent reads text
  other people wrote, and a deletion can't be undone. (2027-01-01)
- **A client may have opened 20 workspaces that still exist**, per person. Deleting one frees a place.
  Why: a looping agent stops, and the person keeps the way out. (2027-01-01)
- **A client can't reuse the name of a workspace the person already has; the website can.** Why: a copy
  would let it pass off its own board as one it has no access to. (2027-01-01)
- **A workspace's settings show its history** to every member: created, renamed, repository changed, by
  whom and through which client. (2027-01-01)
- **Deleting is permanent and takes everything in the workspace**, other members' words included. The
  dialog asks for the workspace's name to be typed. (2026-12-20)
- **Settings are a page, `/w/<id>/settings`**, not a dialog: a page has an address and does not stack
  a confirmation on another dialog. (2026-12-20)
- **A workspace may name one GitHub repository**, set by an owner or a client allowed to. It is a
  pointer: the board links to it, and Punaise asks GitHub nothing about it. (2026-12-23)
- **A workspace that is gone says so and leaves for `/`**, after reloading the list, so `/` never
  opens the one just lost. (2026-12-24)
- **A workspace's deletion sends nothing over Realtime**, because a delete event is not filtered by the
  policies and would tell every subscriber. (2026-12-20)
- **There is no workspaces page.** A signed-in `/` opens the workspace last opened in that browser,
  else the first, and the logo leads there. Why: the page was a list the sidebar already shows. The
  choice is per browser, since following a person across devices needs a column for little gain.
  (2026-12-24)

## Board and columns

- **The column is the status.** There is no status field. (2026-12-23)
- **Any member, and a client with `manage_board`, creates, renames, reorders and deletes columns.** A
  workspace keeps at least one and holds at most 20. (2026-12-23)
- **Only an empty column is deleted, and empty means no live card.** Its archived cards lose their
  column and are restored to one the person picks. Why: clients archive but never restore or delete,
  so archived cards that blocked the delete would leave a client unable to finish. (2026-12-23)
- **One column may be marked done.** Cards in it are never overdue. Why: only the board can say which
  column means finished. (2026-12-23)
- **Every drag has a keyboard and a single-pointer equivalent** (WCAG 2.1.1 and 2.5.7). On a tile,
  Alt with the arrows moves the card; the card sheet has a Column field and Move up and Move down.
  Focus stays on the moved card, and the move is said aloud with its new place. (2026-12-21)
- **Drag uses the browser's own events, with no library.** dnd-kit's stable packages had not shipped
  since 2024, and Pragmatic drag and drop would keep the browser's translucent image. (2026-12-21)
- **A reorder shows no toast**; a move across columns does. (2026-12-21)
- **Positions are fractional.** A drop takes the midpoint of its neighbours, and when no room is left
  the column is renumbered quietly: no activity row and no new edit time, since nobody did it.
  (2026-12-21)
- **Filter and sort live in the URL**, so a view can be shared and Back undoes a change. Outside
  Manual sort, reordering is off and says why; moving to another column still works. MCP takes the
  same filters through the same code. (2026-12-23)
- **The Filter menu is six rows, each opening a submenu:** Labels, Milestones, Priority, Assignee, Due,
  Blocked. A row says what is on, and picking closes nothing. Why: every option in one long menu was hard
  to read, and picking labels left the menu. Where a submenu has no room beside the menu, it covers it,
  with a way back. (2027-01-01)
- **Milestones filter as labels do:** several at once, searchable, a card in any of them shows, and "No
  milestone" combines with the rest. Each picked one has its chip and its progress line. MCP's `milestone`
  still names one. Why: one way to pick both, and work often spans two milestones. (2027-01-01)
- **A tile's button holds its title and nothing else**, stretched over the whole tile, with the
  details as its description. Why: the visible text and the accessible name are then the same, which
  WCAG 2.5.3 asks for. (2026-12-25)
- **Blocked shows as a red word with a plain X.** (2026-12-24)

## Cards

- **Text a person reads is never blank**, in every layer: card titles, comments, workspace and column
  names. (2026-12-20)
- **Card fields** are blocked with an optional reason, a priority, a due date, an assignee who is a
  member, labels, a milestone, a checklist and acceptance criteria. An agent acts under the person
  who authorized it, so there is no agent assignee. (2026-12-23)
- **An assignee is named over MCP by `me`, an id or a name.** A name two members share is refused with
  their ids. A blocked reason given alone blocks the card. (2026-12-23)
- **A label that doesn't exist is refused over MCP, never created.** The palette is the board's, and a
  misspelt name would grow it. (2026-12-23)
- **Caps are abuse bounds:** 50 labels and 50 milestones per workspace; 10 labels, 100 checklist
  items, 20 acceptance criteria and 20 blockers per card. (2026-12-23)
- **Archiving is reversible, deleting is not.** Any member archives and restores; a client with
  `manage_cards` archives. Archiving offers an Undo for ten seconds. Only the web deletes, by the card's author or a workspace owner, so a
  member cannot erase someone else's work. (2026-12-20)
- **A deleted card's comments, links and history go with it.** The workspace keeps one row naming the
  card and who deleted it. (2026-12-20)
- **Acceptance criteria are checklist items of their own kind**, so they reuse the checklist's rules,
  order and part of the sheet. (2026-12-23)
- **Evidence is a note, an `https` link or both, on a met criterion only.** Unticking clears it, since
  evidence of an unmet criterion no longer holds; the activity keeps it. (2026-12-23)
- **Moving a card into the done column with a criterion unmet asks first on the web, and is refused
  over MCP unless the call says `force: true`.** Either way the card records how many were unmet. The
  database makes the check, so a client calling PostgREST directly meets it too. (2026-12-23)
- **The tile shows the criteria count beside the checklist count.** The work's steps and the
  definition of done say different things. (2026-12-23)

## Claims, milestones and dependencies

- **A claim lasts four hours**; an MCP caller picks 15 minutes to 12 hours. The holder's own writes on
  the card renew it. Why: an agent codes for an hour without touching the board, and a dead session
  costs at most the lease. (2026-12-23)
- **A claim is advisory.** It stops no one from editing the card; `next_card` and `claim_card` respect
  it. Taking over another holder's claim is done on the web only. (2026-12-23)
- **Reaching the done column or the archive releases the claim**, and so does the holder leaving the
  workspace, where the claim would otherwise keep `next_card` off the card with no one to name.
  (2026-12-23)
- **`next_card` takes the column named in the call, else the marked ready column, else one named
  "Ready", else it refuses** and says how to fix it. It orders by priority, due date and place, and
  skips cards that are blocked, claimed (the caller's own included), waiting on another card or
  assigned to someone else. (2026-12-23)
- **Claims notify no one.** For a person working with their own agents, every pickup would ping them.
  (2026-12-23)
- **A milestone's progress counts the cards in the done column, live or archived**, out of the live
  cards plus those. Work archived elsewhere drops out. (2026-12-23)
- **Milestones live in a sheet from the board's header.** Any member deletes one on the web; over MCP
  a milestone is closed, never deleted. A closed one takes no new card. (2026-12-23)
- **Two or more labels named like milestones are offered for conversion** while a workspace has no
  milestone. A
  card with several takes the lowest number. (2026-12-23)
- **A card can wait on other cards of its workspace**, never on itself and never in a loop. The
  blocked flag stays a separate, manual mark. (2026-12-23)
- **A blocker counts until it is done or archived.** An archived card is off the board, so it no
  longer stands in the way. Restoring it, or moving it out of Done, makes the card wait again.
  (2026-12-23)
- **When the last open blocker closes, the card says "Ready"** and tells its assignee and its creator.
  Adding and removing a link notifies no one. (2026-12-23)

## Card costs

- **A cost reads "At least", in dollars, "Estimated at API list prices. Not a bill."** Why: the last
  replies can be missing, and someone on a subscription doesn't pay these amounts. (2026-12-25)
- **Prices are those of the day the work was done**, so a finished card's figure doesn't move when a price
  changes. (2026-12-25)
- **Counting is per person, client and workspace, and unticked by default.** Why: the card's activity
  shows who claimed it, so a count can give away one person's usage. (2026-12-25)
- **Each milestone and the whole board have a total**, in the Milestones sheet. (2026-12-25)
- **"Delete my counts" is on the Account page**, so taking part can be undone. (2026-12-25)
- **No cost shows where nothing in the workspace has been measured.** "Not measured" appears once one card
  is, so people who never turn it on never see it. (2026-12-25)
- **Costs that have never been read say so: "Costs, if any, could not load."**, with a way to try again, in
  the open card and the Milestones sheet. Why: a failure that hides them looks like nothing measured. It is
  the one case where a workspace that never measured anything sees a word about costs, since nobody can
  tell yet. A later read that fails keeps the last costs. (2026-12-26)

## Card sheet

- **The card is a modal sheet at every width.** Escape, a click outside and the close button close it,
  and focus returns to the tile. Why no side panel: with the board live beside it, the keyboard has
  two places to be. (2026-12-20)
- **An unsent comment is kept, not asked about.** The draft stays in the tab's memory and a reload
  drops it. (2026-12-20)
- **Two columns from `lg`:** the content on the left, the card's properties in a rail on the right.
  One column was 3,400 px tall for a busy card. (2026-12-24)
- **The properties come first in focus and reading order at every width.** (2026-12-24)
- **Blocked sits with the dependencies**, first under their heading. (2026-12-24)
- **Archive and Delete are buttons with their words in the header.** Below `sm` they go in a "Card
  actions" menu, and the title wraps instead of being cut. (2026-12-24)
- **Every section has the same heading and gap**, drawn by one part. (2026-12-24)
- **Activity reads as a trace.** Consecutive steps by one client for one person fold into a run,
  closed by default. Comments and handoffs keep their own section, where they are read in full.
  (2026-12-23)
- **A checklist item's grip is for the pointer only**, hidden from screen readers and out of the tab
  order. A button that does nothing on Enter would be a dead stop, and the keyboard has the shortcut
  and the menu. (2026-12-23)
- **Ticking an item waits for the database.** A tick said before it is saved could be wrong.
  (2026-12-25)

## Agents

- **The MCP server is stateless:** one Streamable HTTP endpoint, `/mcp`, with a server and a transport
  per request. (2026-12-20)
- **What agents read stays English:** the tools, their messages and the copied prompts. (2026-12-24)
- **A handoff is a structured comment**, with what changed, what was decided, links and the next step.
  One write path and one tool, with no separate table. (2026-12-20)
- **A handoff needs a summary.** It is what the card shows first and what the next session reads
  first. (2026-12-20)
- **The Claude Code plugin holds the server and two skills, `pickup` and `handoff`**, and no commands,
  since Claude Code merged those into skills. The repository is its own marketplace. (2026-12-23)
- **The skills ask before they write.** They pre-allow read tools only; every write goes through
  Claude Code's prompt and the person's yes. Pickup leads with the acceptance criteria; handoff ticks
  one only with evidence and never forces a card into Done without that yes. (2026-12-23)
- **This repository's own server is named `punaise-local`**, so it never clashes with production's
  `punaise`. (2026-12-23)
- **"Hand to agent" is in the card's header.** It copies a pickup prompt for Claude Code or Codex, or
  opens either with it. Copy comes first, because a page can't tell whether an app is installed. An
  archived card has no button, since it can't be claimed. (2026-12-25)
- **The prompt carries the card's link, never its title or description.** Other people write those,
  and this text becomes an agent's prompt. (2026-12-25)
- **The open links type the text in and never send it**, and name the workspace's repository so the
  session starts in its folder. Claude Code opens the home folder for a clone it doesn't know; Codex
  opens another project with no warning, which the setup page says. The Claude desktop app has no
  link, because its address is documented for SSH sessions only. (2026-12-25)
- **An agent's claim says "Claude Code is working" for 60 minutes after its last activity, then
  "quiet".** Agents write in bursts and then go silent while they work: over 111 measured gaps, 60
  minutes keeps the sign on for 77% of the claimed time, where 15 would give 27%. A dead session can
  show as working for up to an hour. (2026-12-25)
- **No heartbeat and nothing new stored.** The last activity is read from the claim's lease, so it can
  be five minutes behind. (2026-12-25)
- **The working sign is written out, and a change of state is not announced.** (2026-12-25)
- **A working agent's tile has a thick left edge in the agent colour, and a tint that fades once when the
  agent writes.** A small dot was too easy to miss on a full board. The edge leaves the border to hover,
  focus and the open card, and the tint is the tile's only movement, so its dot rests. It lasts 2.4
  seconds, inside the five WCAG 2.2.2 allows, comes at most once per card in 30 seconds and never for a
  person's own edit. Under reduced motion only the edge shows. (2026-12-26)
- **A claim says "Claude Code" without the plugin's name after it.** The full name, which tells two
  clients apart, shows on Connections, the consent page and in the activity. (2026-12-25)
- **The plugin counts tokens and sends them by itself.** That one call skips permission prompts,
  permission rules and auto mode's check. It carries only the claim's id, model names and token counts,
  and only with the box ticked. Why: the other way, a total that Claude copies into its own calls, was
  measured too. It was right 28 times out of 28 and asked no prompt in auto mode, but it cost about 3%
  more tokens, read an undocumented file and missed the work after Claude's last call. The exception
  covers this call and nothing else. (2026-12-25)
- **The rule for the counting tool is that Claude can't use it**, not that Claude never sees its name:
  after a compaction, Claude Code's own summary can name it. (2026-12-25)
- **A report, or deleting one's counts, writes no activity row**, the one exception to "every write
  leaves one". Why: a report a minute would bury the card's history. (2026-12-25)

## GitHub

- **Only pull requests are links, by their full URL.** GitHub numbers issues and pull requests in one
  sequence, so `owner/repo#12` can't say which it is. A pasted URL is parsed and rebuilt, never
  stored as it came. (2026-12-20)
- **The GitHub App is read-only and installable on any account**, and Punaise never writes to GitHub.
  It asks for pull requests, checks and metadata. It is safe on any account because a workspace links
  only repositories its owner's own GitHub account can reach. (2026-12-24)
- **Checks only, no commit statuses.** GitHub Actions reports checks. (2026-12-24)
- **The webhook writes through database functions that ask for an ingest secret.** Why: one way in for
  the webhook and the refresh, with no service-role key; the database keeps only the secret's hash.
  (2026-12-24)
- **The webhook's own secret lives only in Vercel**, and the signature is checked before anything is
  parsed. (2026-12-24)
- **Linking never exchanges a code it cannot tie to the browser.** GitHub's install page drops the
  `state`, so the person passes once more through the authorize page. A code without it could be an
  attacker's. (2026-12-24)
- **A workspace links chosen repositories, not whole installations.** One installation often holds
  several projects, and linking it whole showed every one's pull requests to every member.
  (2026-12-24)
- **A link follows its repository by GitHub's id, then by name**, so a rename or a transfer keeps its
  status. (2026-12-24)
- **Card moves come after the status has run for a while**, as a second release, since they change
  the board unasked (see "Still open"). (2026-12-24)

## Notifications

- **In the app only:** no email and no push, and none over MCP. (2026-12-23)
- **They are read from the activity log**, with no rows written per person. Each row carries the
  card's creator and assignee at that moment, so a later assignment doesn't bring up the past.
  (2026-12-23)
- **A person hears about the cards they created or are assigned, from anyone but themselves on the
  web.** Their own agents count as someone else, since an agent's handoff is the main use.
  (2026-12-23)
- **What notifies:** comments and handoffs, moves, blocking and unblocking, due date and priority
  changes, archiving, deletion, a finished list, and a card that becomes ready. The assignee also
  hears about being assigned. Edits, labels, links, reorders and restores notify no one, because the
  bell would drown in them. (2026-12-23)
- **A finished list is the news, not a tick.** Only the change that completes a checklist or a card's
  criteria notifies. (2026-12-23)
- **One read marker per person**, not per workspace, because the panel spans them all. (2026-12-23)

## App shell

- **A collapsible sidebar holds the workspaces and the account menu**, on every signed-in page but the
  consent screen, which is one decision a client is waiting on. It is an icon rail from `md` and a
  sheet below, and starts open only where four columns fit beside it. (2026-12-20)
- **Its state is kept in local storage, not a cookie**, since no server reads it. (2026-12-20)
- **The theme control stays in the header**, because signed-out pages need it too. (2026-12-20)
- **An avatar loads only from GitHub's avatar host**, with initials otherwise. (2026-12-20)
- **One slim footer on every page:** a muted line with the docs, the notices and the source, then the
  publisher and the version. It wraps only where the links don't fit. (2026-12-23, without the language
  2027-01-01)
- **Toasts sit at the bottom right from `md`, above the footer**, and at the top below it. A success
  lasts six seconds, or ten with an action such as Undo; an error stays until closed, and the page makes room so it never covers a
  control. A failure already shown beside its form gets no toast, and each message is said once.
  (2026-12-21)
- **⌘K opens the command palette and `?` the shortcuts.** `?` is the only single key, and it can be
  turned off (WCAG 2.1.4). Creating a card comes last in the results, so Enter never pins one by
  accident. (2026-12-23)
- **A page with nothing to show uses one part:** an icon, a heading, a line and an action. The heading
  is "Page not found", never "does not exist", so a link never reveals whether a board is there.
  (2026-12-25)
- **A session whose refresh gets no answer waits and reconnects** instead of asking the person to sign
  in again. (2026-12-25)

## Live data and retries

- **Only card and column moves are optimistic**, each rolled back on its own when refused.
  (2026-12-25)
- **One board's moves are saved one at a time, and its refresh waits for the last.** A refresh between
  two moves draws the tile back, then forward, and drops its focus. (2026-12-25)
- **Realtime keeps the board, the open card and the notifications fresh.** A reconnection fetches them
  again, since missed events are never replayed. (2026-12-25)
- **A lost connection says so in a strip under the header**, on every signed-in page. (2026-12-25)
- **A request with no answer fails after 30 seconds**, so it never holds the ones that join it.
  (2026-12-25)
- **Retrying an addition never adds it twice.** The new row's id is made at the first try, and the
  database returns the caller's own row for an id already used, without checking that they may still
  write there, since nothing is written. (2026-12-25)
- **A draft edited before the retry stays in its field.** The first version was added and is never
  renamed; the person is told. (2026-12-25)
- **On the web, a link, a dependency or the person's own claim already there counts as made.** Agents
  keep the refusal that tells them. (2026-12-25)
- **An id taken by another row gets one refusal**, whatever the row is. (2026-12-25)
- **Columns record who made them**, but not through which client. (2026-12-25)

## Look

- **The brand is the owner's logo kit v3**, in `public/assets/`. (2026-12-20)
- **One violet, #7c4dff, in both themes, with white text.** Of the three candidates measured, it is
  the only one that holds every graphic pair at 3:1 on dark. In dark it is never a text colour.
  (2026-12-23)
- **Neutral greys everywhere else**, shadcn's own. The brand shows in the logo, primary buttons, focus
  rings and checked boxes, not in the page. (2026-12-20)
- **shadcn's parts on Base UI, as the registry ships them, changed only where a stock value fails WCAG
  2.2 AA.** The app should look like stock shadcn, and AA is part of done. `docs/web.md` lists each
  part's differences. (2026-12-24)
- **Every colour pair is measured** by `tests/contrast.test.ts`, in both themes: 4.5:1 for text, 3:1
  for edges, focus rings and graphics. Disabled controls are exempt, as in WCAG. (2026-12-20)
- **An agent's work is teal**, at least 60° of hue away from the violet, so it never reads as the
  person's own. (2026-12-20)
- **Claude Code and Codex get a colour of their own only after consent.** A client's name is
  self-declared, so a colour on the consent page would lend a fake the real one's trust. Known limit:
  once someone lets a fake in, it gets the colour too, and co-members see it. The colour says what a
  client calls itself. (2026-12-20)
- **No Anthropic or OpenAI marks, and no GitHub mark.** The first two do not allow a small attribution
  icon, and GitHub's page leaves this use unclear without asking. Names are written out, beside generic
  glyphs. (2026-12-20, GitHub's 2026-12-23)
- **Several of a set are picked in a multi-select with chips, not a list of checkboxes.** Grant actions
  stay checkboxes, since each carries a hint. A chip has an edge of its own. (2026-12-24)

## Landing page, docs pages and languages

- **Visitors at `/` get a landing page; a signed-in person never does.** (2026-12-24)
- **Sign-in has its own page**, so the landing page downloads no Supabase client. The landing page has
  no size budget: its size is reported, not limited. (2026-12-24)
- **While sign-ups are closed, the page leads with the demo.** One constant, `LEAD` in `landing.tsx`,
  switches it to "Get started". (2026-12-25)
- **One story on one card.** The demo, the screenshots and the transcript follow the same task from
  Claude Code to Codex, because the handoff between two clients is the product's point. (2026-12-25)
- **The pictures are the real app on made-up data**, a Stargate Command board, regenerated by a
  script, with no real person and a "Demo scenario" tag. (2026-12-24)
- **The heading and its subline are the owner's words**, and so is naming Claude Code and Codex as the
  verified clients, since they are the two that were tested. (2026-12-25)
- **No user counts, logos or testimonials.** "Built and used by Jellycat Studio" is the whole claim.
  (2026-12-25)
- **A caption names something the eye would miss, or there is none.** (2026-12-24)
- **No colour wash and no dotted wallpaper behind the hero.** Pin holes show only around the light that
  follows the pointer. (2026-12-24)
- **The transcript shows six calls and folds the other six**, so the refusal and the handoff carry the
  story. (2026-12-25)
- **The text says an action is "attributed", not "signed"**, since nothing is signed
  cryptographically. (2026-12-25)
- **The setup and permissions docs are pages of the site**, in both languages, from Markdown in the
  repository rendered at build time by Bun. A visitor reading in French gets the details in French,
  and no Markdown library runs in the browser. (2026-12-25)
- **They are styled with shadcn's Typeset**, one CSS file kept unchanged. (2026-12-25)
- **Only the landing page, the notices and the docs pages are indexed.** The rest is behind a sign-in
  or leads nowhere from a search result. (2026-12-25)
- **The app speaks English and French.** Only public pages have a French address, under `/fr`, because
  crawlers send no language and only public pages are indexed. (2026-12-24)
- **App pages follow the reader's stored choice, else the browser**, with no language in the address,
  which would be noise in a shared link. An app page opened from a French public page stays French, so
  signing in from `/fr/sign-in` lands in French. A French browser is moved to the French public page, and
  whoever chose English never is. (2026-12-24)
- **The language is chosen in the account menu, or in the header beside the theme on a page without
  one, and kept per browser**, as the theme is. Why not the footer: it is a setting, so it sits with the
  other one, once per page. (2026-12-24, the header on every such page 2027-01-01)
- **Database refusals are shown in the reader's language.** Each has a code; agents read its English.
  (2026-12-24)
- **French uses "vous", infinitive buttons, "12:50" and French typography.** (2026-12-24)
- **A workspace created in French gets French default columns.** (2026-12-24)

## Tests and releases

- **Four layers:** unit tests, component tests with Testing Library, database tests against local
  Supabase, and Playwright flows with axe. Each has its folder. (2026-12-24)
- **An axe violation fails the run, except what Base UI does on purpose for VoiceOver.** Its focus
  guards, which have a role and no name in WebKit on Apple platforms, are left out of the scan. Two
  more are allowed in WebKit alone: those guards inside the parent of an open submenu, and
  `aria-selected` on the highlighted item while a submenu's search field has the focus. Why:
  removing them would satisfy the checker at the expense of VoiceOver's readers. These two are
  matched by rule and element, so a second fault there still fails, and the reasons sit in
  `tests/e2e/fixtures.ts`. Any other that has to stay goes to the owner first, with its reason.
  VoiceOver itself is not verified: a pass through the Filter menu with it would settle that.
  (2026-12-24, the two in menus 2027-01-01)
- **CI runs the end-to-end tests in Chromium, Firefox and WebKit.** Linux WebKit gives a clicked button
  the focus, as the other two do, so CI does not cover Safari's behaviour, where a click gives none.
  Only a run on a Mac does. (2026-12-24, the finding 2026-12-25)
- **Every GitHub Action is pinned by commit**, so a moved tag runs nothing new; Dependabot proposes the
  updates. (2026-12-24)
- **Tests against the local stack remove what they created**, because it is the same one the app is
  developed on. (2026-12-20)
- **Semantic versioning, from 0.1.0.** While the major is 0, a minor marks a new capability or a
  change that breaks an MCP tool, and a patch anything else. 1.0.0 waits for outside users whose
  clients depend on the tools. Tags and releases are the owner's go. (2026-12-20)
- **The MCP server gives the app's version**, from `package.json`, because they ship together. The Claude
  Code plugin keeps its own, because it changes on its own schedule. (2026-12-25)
- **The footer shows the version and the commit**, with `-dev` for uncommitted changes. (2026-12-20)
- **Production migrations run from a clean clone of the commit being shipped.** `supabase db push`
  reads the folder, not git, so a migration still being written would run too, and one that has run
  is frozen. (2026-12-23)
- **`main` refuses force pushes and deletion.** Direct pushes are allowed, with no required checks.
  Secret scanning, push protection and Dependabot's security updates are on. (2026-12-25)

## Still open

- **GitHub App card moves:** approved on 2026-12-24 and not built. `docs/github-app.md` has the design.
- **Data processing agreements:** whether they are in force with each processor, and whether
  Supabase's covers the free plan. Sign-ups stay closed until then.
- **Sign-in emails** go through Supabase's built-in mailer, which is limited and meant for testing. An
  EU provider is needed before anyone but the owner is invited (`docs/deploy.md`).
- **Checks nobody has done:** VoiceOver with Safari, and dragging a card by touch.
- **HSTS preload:** it binds the domain for good, so it waits for the final domain.
- **Issues, branches and commits as links:** refused for now. `docs/board.md` says what adding one
  takes.
