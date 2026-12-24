# GitHub App sync

The owner's brief of 2026-12-23, turned into a build plan; the rulings are in `docs/decisions.md`.
A read-only GitHub App, installed by the owner on chosen repositories,
shows each pull request link's live state and checks on its card, and can move a card when its pull
request opens or merges. Punaise never writes to GitHub. Four probes, then five slices, built and
committed apart, shipped in two deploys (below). Committed migrations are never edited; each migration that replaces
a function copies its latest body.

## What the batch does

1. **Live status on links.** Each pull request link on a card shows the pull request's state (open,
   draft, merged, closed) and its checks (passing, failing, running, none), from a status cache the
   App alone writes, keyed by the pull request (GitHub's repository id and its number), never by the
   link (`docs/decisions.md`, "Pull
   request links on cards"). `card_links` rows are never written by the App.
2. **An installation linked to a workspace.** A workspace owner links one or more of the App's
   installations to the workspace, on the web, after GitHub proves which of its repositories they
   can reach; only those repositories are linked. A link's status shows only when its repository is
   one the workspace has linked.
3. **Card moves.** Per workspace, off by default: a pull request that opens can move its cards to a
   column the owner names, and one that merges can move them to the done column. A merge never takes
   a card past an unmet acceptance criterion: the card stays, a "held" row is logged and notifies,
   and the tile says why.
4. **Attribution.** Every write the App causes is stamped with the source `github`, not a person
   and not an OAuth client, and leaves an activity row where it changes a card.
5. **MCP.** `read_card` returns each link's status.
6. **Privacy.** The cache keeps the least GitHub data that draws the badge: no titles, no logins, no
   bodies. It goes when no link or installation needs it.

## Threat model

| Asset | Threat | Defence |
| --- | --- | --- |
| The board's rules | A webhook has no user token, so its writes could bypass RLS | Webhook writes go through a few `security definer` functions that check an ingest secret, write only the status cache and card moves, and each move passes the card guard (below) |
| The App's private key | Leak gives read access to every installed repository's pull requests and checks | Vercel env only (production), never in the repository, `.env.example` lists the name; installation tokens minted per call, scoped to one repository and `pull_requests: read, checks: read`, never stored, never logged |
| The webhook secret | Forged deliveries move cards or fake statuses | HMAC-SHA256 over the raw body, compared in constant time, before any parse or database call |
| The ingest secret | A caller of the ingest functions forges statuses or moves | 32 random bytes in Vercel env; the database keeps only its SHA-256 and compares hashes; every ingest function also re-checks that an installation covers the repository |
| Private repositories | A workspace owner links someone else's installation, or an organization member with access to one repository links the whole installation, and reads pull request states they cannot see on GitHub | Linking reads, with the person's own GitHub user token, `GET /user/installations` and then `GET /user/installations/{id}/repositories`, and the workspace links only those repository ids; the setup URL's `installation_id` is never trusted (GitHub warns it can be spoofed) |
| Renamed accounts | A repository's name is reused by someone else after a rename, and a stale name matches it | Coverage and the cache match by GitHub's repository id; names are display and lookup only, refreshed from every payload |
| Linking CSRF | An attacker sends the owner a link that ties the owner's installation to the attacker's workspace | The flow starts from the owner's own session, which sets an `HttpOnly`, `SameSite=Lax`, `__Host-` cookie holding a nonce; the callback needs the cookie to match `state`; GitHub's install page drops `state`, so a code from it is never used: the person goes once through the authorize page, which carries it; the nonce is single use, 10 minutes |
| Replays | A captured delivery is sent again | `X-GitHub-Delivery` recorded once processed, a repeat ignored; the HMAC binds the body; every write is idempotent |
| Out-of-order deliveries | An older event overwrites a newer state | A status row keeps GitHub's `updated_at`; an older write is ignored, an equal one applied (GitHub's timestamps have one-second resolution); checks keep the head sha and the time the snapshot was read |
| Floods | Junk at the webhook or refresh route costs function time and database calls | Vercel firewall rules; the signature check refuses before any database call; refresh dedupes per pull request for 60 s. The firewall does not sit in front of PostgREST, so anyone can call `/rest/v1/rpc/github_*` directly: each call fails the secret check first, and a 256-bit secret is not guessable |
| Card moves | A move loops, goes backwards, races another delivery or skips the criteria | Moves only to a column after the card's own, never out of the done column or an archived card, never with unmet criteria (database-enforced); the event is derived in the database from the stored state's change, never taken from the caller; one pull request's deliveries take turns on a lock; logged with the pull request and event |
| Membership | A linker leaves, and their proof goes with them | The installation's link and its repositories are removed when its linker leaves the workspace or deletes their account |
| GitHub's data | Kept longer than needed | Status rows go when no link or installation needs them; deliveries after 7 days; nothing about people |

Out of scope: GitHub itself, Vercel's and Supabase's platforms, and a compromise of Vercel's
production environment, which holds the private key: the defence there is the token scope (read
only) and rotating the key, the webhook secret and the ingest secret together (owner's steps).

## How the webhook writes: the options

A webhook carries GitHub's signature and no Punaise token, so `private.can` has no user to check.
The rule in force: no service-role key at runtime, and every write through Postgres rules.

| | (a) `security definer` functions and an ingest secret | (b) a dedicated login role | (c) the signature checked in Postgres |
| --- | --- | --- | --- |
| How the function reaches Postgres | PostgREST, the publishable key (role `anon`), as today | a direct connection through Supavisor, as `github_ingest` with a password | PostgREST, `anon`, with the raw body and signature |
| What proves the caller | the ingest secret, compared by SHA-256 with a stored hash | the role's password; the role can execute only the ingest functions | GitHub's HMAC, checked in SQL with the webhook secret in Vault |
| What a Vercel env leak gives | forged statuses and moves in linked workspaces (the private key leaks too, which is worse) | the same | the same, for webhooks; the refresh path still needs (a) or (b) |
| Covers the refresh and backfill | yes | yes | no: those writes are not GitHub deliveries |
| New moving parts | none | a Postgres driver, pooler settings, a role password set by hand in production | Vault, the secret in two places |
| Least privilege | the functions are the whole surface; `anon` executes only them | real Postgres role boundary | the functions |

PostgREST cannot switch to a custom role here: it takes the role from the JWT, and Supabase's
asymmetric signing keys mean Punaise cannot mint one without the legacy JWT secret, which is as
strong as the service role. So (b) needs a direct connection.

**The plan builds (a).** It keeps one way into the database, covers both webhook and refresh writes
with one check, and gives nothing (b) does not: both trust whatever holds Vercel's production
environment, which already holds the private key. The database keeps only the secret's hash, so a
database dump does not reveal it.

Supabase does not log a failed RPC's parameters on the local stack: PostgREST sends them as
statement parameters, and the error log shows `$1` (`log_parameter_max_length_on_error` is 0).
Production's setting is not verified; the probe is `show log_parameter_max_length_on_error;` in
its SQL editor, the owner's. If it is not 0, the secret moves to a request header the functions
read through `request.headers`.

### The ingest functions

All in `public` (PostgREST exposes no other schema), `security definer`, `set search_path = ''`,
revoked from `public` and `authenticated`, granted to `anon` only, so a signed-in user or an MCP
client cannot call them even with the secret. Each one:

1. compares `extensions.digest(secret, 'sha256')` with `private.github_settings.ingest_secret_hash`
   (equality of two hashes leaks nothing useful through timing) and raises a fixed "not allowed"
   otherwise;
2. sets the transaction-local `punaise.source = 'github'` (as `punaise.force_done` is set: a client
   can set only `request.*` settings through PostgREST, and `set_config` is in no exposed schema);
3. checks that the installation is known and not suspended, and that the repository id is one of
   its repositories, before any write;
4. bounds every input (lengths, enums, counts), as the MCP tools do.

Pull request numbers are `bigint` throughout: a link's `ref` admits ten digits, past 32 bits.

One function runs as the caller instead: `github_links_to_refresh(card, ws)`, `security invoker`,
granted to `authenticated`, lists the covered pull requests a card or workspace links, never read
or read over a minute ago first, 50 at most, less those GitHub answered 404 for in the last ten
minutes (`private.github_pr_missing`, `20261224005000_github_missing.sql`) and not read since. RLS
on `card_links` decides what the caller's token reaches; it writes nothing.

| Function | Called from | Writes |
| --- | --- | --- |
| `github_seen(secret, delivery uuid)` | the webhook, before processing | nothing; true when the delivery is already recorded, and the route answers 200 and stops |
| `github_installation(secret, installation bigint, action text, account text, account_type text, repos jsonb)` | `installation`, `installation_repositories` | `github_installations`, `github_installation_repos`; on `deleted`, `suspend` or repositories removed, purges (below) |
| `github_pr_status(secret, installation bigint, repo_id bigint, owner text, repo text, number bigint, state pr_state, head_sha text, pr_updated_at timestamptz)` | `pull_request`, refresh | `github_pr_status` (older ignored; equal or newer applied and always moving the stored time); returns whether the state or head changed. The server folds `draft` and `merged` into `state`. Slice 5 drops it and creates it again with the delivery's `action` and the moves |
| `github_wants_checks(secret, installation bigint, repo_id bigint, head_sha text)` | `check_suite`, `check_run` | nothing; whether a stored pull request has that head, so commits nobody links cost no GitHub call |
| `github_checks(secret, installation bigint, repo_id bigint, head_sha text, observed_at timestamptz, passed int, failed int, running int)` | after a head change, `check_*`, refresh | the checks columns of every status row of that repository with that head sha, unless a later snapshot is already stored |
| `github_pr_gone(secret, installation bigint, repo_id bigint, number bigint)` | a refresh that reads a 404 | deletes that status row and notes the miss for ten minutes |
| `github_done(secret, delivery uuid, event text)` | the webhook, after processing succeeded | `github_deliveries`, and prunes rows past 7 days, 100 at a time |
| `github_verified(secret, nonce uuid, installations jsonb)` | the linking callback | upserts each installation and its repositories from GitHub's answer (the callback can arrive before the `installation` webhook), and records on the request the repository ids the person can reach in each |

The delivery is recorded only once its processing succeeded, so a manual redelivery after a 500 is
processed rather than dropped as a repeat (whether a redelivery keeps its GUID is not verified;
either way every write is idempotent). The event that moves cards is derived by
`github_pr_status` from the stored state's change, and moves happen only when the webhook's
`action` agrees with it (below); a refresh passes no action and never moves a card.

Setting the secret: the owner runs `select private.set_github_ingest_secret('<value>')` once in the
SQL editor (the `postgres` role only; the function stores the hash). Tests set their own.

## Schema

Migrations: `20261224000000_github_cache.sql` (slice 1), `20261224010000_github_linking.sql`
(slice 3), `20261224020000_github_moves.sql` (slice 5).

### `activity.source` and the stamp

- `create type public.activity_source as enum ('github')`; `activity.source` null for people and
  clients. `private.log_with` writes `private.request_source()`, which reads `punaise.source` and
  is honoured only while `auth.uid()` is null, so no signed-in request is ever stamped GitHub;
  `private.log_as` (the claims' log on another's behalf) is left as it is.
- `check (source is null or (actor_id is null and client_id is null))` on `activity`.
- A row with a source has no actor and no client. The trace and notifications read it as "GitHub"
  with lucide's generic `git-pull-request` glyph (no GitHub mark, the brand ruling), never as "a
  deleted user".
- The notification indexes need no change for the source: `actor_id is distinct from card_creator`
  is true when the actor is null, so a GitHub move notifies the card's author and assignee. They
  change only for the new kind (below).

### `github_installations`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | `bigint` primary key | GitHub's installation id |
| `account_login` | `text` not null | GitHub's account rules, 39 at most |
| `account_type` | `text` not null | `User` or `Organization` |
| `suspended_at` | `timestamptz` null | |
| `created_at`, `updated_at` | `timestamptz` | |

Read by members of a workspace it is linked to, for its account login in Settings; no write
policy.

### `github_installation_repos`

`(installation_id references github_installations on delete cascade, repo_id bigint, owner text,
repo text)`, primary key `(installation_id, repo_id)`, index on `(lower(owner), lower(repo))`. The
names are GitHub's current ones; `installation_repositories` and a rename seen in any payload update
them. At most 1,000 rows per installation. No read policy: the board reads coverage only through
`card_link_status`.

An installation set to "All repositories" may send no `installation_repositories` event when a
repository is created (not verified). Coverage does not depend on it: a workspace covers only the
repositories an owner linked, and "Update repositories" reads them again.

### `workspace_github_installations`

| Column | Type | Rules |
| --- | --- | --- |
| `workspace_id` | `uuid` references workspaces on delete cascade | |
| `installation_id` | `bigint` references github_installations on delete cascade | |
| `linked_by` | `uuid` references profiles on delete cascade | stamped from the token |
| `created_at` | `timestamptz` | |

Primary key `(workspace_id, installation_id)`. Read by members (`private.can(ws, 'read')`); insert
only through `link_github_repositories` (below); delete by a workspace owner on the web. A trigger
on `memberships` delete removes the links whose `linked_by` left; account deletion cascades. A
save that changes coverage logs `github.installation_linked` (with the count), one that leaves
nothing logs `_unlinked`, on the workspace (no card); a save that changes nothing logs nothing.

### `workspace_github_repos`

`(workspace_id, installation_id, repo_id)`, primary key all three, foreign key `(workspace_id,
installation_id)` to the link on delete cascade. The repositories the linker picked among those
they proved they can reach on GitHub, written with the link. **Coverage is this table:** a link's
status shows, and a pull request moves cards, only where the workspace holds its repository id. A
repository added to the installation later is covered once an owner picks it ("Update
repositories"). A statement trigger unlinks an installation left with no row here.

### `github_link_requests`

`(nonce uuid primary key, workspace_id, user_id, verified jsonb null, expires_at)`, `verified`
holding each installation id with the repository ids the person can reach. Created by
`start_github_link(ws)` (web, workspace owner), which first deletes the person's
earlier requests still waiting on GitHub (the cookie holds only the newest nonce, so none of them
can come back, and an abandoned attempt never blocks the next; the firewall limits starts), filled by `github_verified`, deleted by
`link_github_repositories` once its last installation is saved, or by `cancel_github_link`. Rows past `expires_at` are deleted by the next call to any of the three.
Nobody reads the table directly: no select policy.

### `github_pr_status`

| Column | Type | Rules |
| --- | --- | --- |
| `repo_id` | `bigint` | GitHub's repository id, which survives renames |
| `number` | `integer` | 1 or more |
| `state` | `public.pr_state` | enum `('open', 'draft', 'merged', 'closed')` |
| `head_sha` | `text` | 40 or 64 hex digits |
| `checks` | `public.checks_state` null | enum `('passing', 'failing', 'running', 'none')`; null until known |
| `checks_passed`, `checks_failed`, `checks_running` | `smallint` | counts of check runs on `checks_sha` |
| `checks_sha` | `text` null | the head sha the counts describe; a new head clears them |
| `checks_observed_at` | `timestamptz` null | when the snapshot was read; an earlier snapshot never replaces a later one |
| `pr_updated_at` | `timestamptz` | GitHub's `updated_at`; an older write is ignored, an equal one applied |
| `fetched_at` | `timestamptz` | |

Primary key `(repo_id, number)`, a real one, so the table has a replica identity. Index on
`(repo_id, head_sha)` for checks. The names live in `github_installation_repos` only, so a
rename touches one row.

- **Matching links:** a pull request link matches a repository its workspace covers by
  `card_links.repo_id` first, then by the covered repositories' current names
  (`private.covered_repo`), through the indexes `card_links_repo (repo_id, ref)` and
  `card_links_target (lower(owner), lower(repo), ref) where kind = 'pr'`. `repo_id` is filled from
  a name match only: when the link is added (any id sent is replaced), when its workspace comes to
  cover the repository, and just before the App records a rename, for the links still using the
  old name. Nobody writes it otherwise, since links have no update policy. A renamed or
  transferred repository keeps its links' status that way; a name reused by someone else later
  never matches a link that already has an id.
- **Moved before it was covered:** a link whose name matches nothing covered is resolved once by
  a refresh. `github_names_to_resolve` (the caller's token) lists such names, three per refresh,
  not asked in the last hour, none once the workspace missed twenty times in the hour (an
  installation's rate limit is shared by every workspace linking it), each with every installation
  the workspace links and the repository ids it covers there. The refresh asks
  `GET /repos/{owner}/{name}` with `redirect: 'manual'` through each installation and takes the id
  from GitHub's 301 `Location`, read strictly as `{api}/repositories/{id}` and never followed, or
  from a 200's body, only when that id is one the token reaches. `github_name_resolved` (the ingest
  secret) pins the links when the workspace covers that id; any other answer, a 404 included, is
  the same miss, kept an hour (`private.github_name_misses`) and cleared when the workspace's
  coverage changes. Not verified: that GitHub answers the old name with a 301 for a token scoped
  to the new repository (probe: rename a repository, mint a token for its id with
  `{metadata: 'read'}`, `GET /repos/{old}/{name}`; then the same with a token for another
  repository, which should answer 404).
- **Read policy:** a row is visible when the caller can read a card in a workspace that covers its
  repository id and links to it, through a `security definer` helper `private.can_see_pr(repo_id,
  number)` (`stable`), so the joins stay out of the caller's RLS on each table. No write policy at
  all.
- A view `card_link_status` (`security_invoker = true`) joins `card_links` to its status through
  coverage, so the board and `read_card` read one shape.
- **Not in the Realtime publication.** Realtime sends deletes without applying RLS, so a published
  cache would tell every subscriber which pull requests left. The ingest instead inserts one row
  per touched card into `github_card_signals (workspace_id, card_id, created_at)`, insert only, read
  by `private.can(workspace_id, 'read')`, which is in the publication; the board listens to it,
  filtered by workspace, as it listens to `activity`, and reloads through `coalesce`. Rows older
  than an hour are pruned by the ingest, 100 at a time.
- **Purge:** a status row goes when no covered `card_links` row anywhere points at it (a trigger
  after a link's delete), when its repository leaves every workspace's coverage, or when its
  installation is deleted or suspended.

### `github_deliveries`

`(delivery uuid primary key, event text, received_at)`. Rows older than 7 days are deleted by
`github_done` itself, 100 at a time, so no cron is needed. Not readable by
anyone through the API.

### `workspace_github_rules`

`(workspace_id primary key, on_open uuid null references columns on delete set null, on_merge
boolean not null default false)`. `on_open` is the column a pull request's opening moves cards to;
`on_merge` moves them to the workspace's done column, whichever it is at the time. No row, or both
off, means no moves. Edited by a workspace owner on the web (`set_github_rules`), logged as
`github.rules_changed` with from and to. Not under MCP: it is workspace configuration, like the
repository.

## The webhook route

`api/github.ts`, Vercel's entry, as `api/mcp.ts` is for `server/mcp.ts`; the logic in
`server/github.ts`. `vercel.json` rewrites `/github/:path*` to it, before the SPA's catch-all.
One function for the three paths, so they share the minted-token code and the firewall rule.

| Path | Method | For |
| --- | --- | --- |
| `/github/webhook` | POST | GitHub's deliveries |
| `/github/start` | POST | the owner starts linking (Bearer: the web session) |
| `/github/callback` | GET | GitHub's redirect after installing or authorizing |
| `/github/refresh` | POST | backfill one card's links (Bearer: the web session or an MCP token) |

The webhook, in order:

1. Refuse anything but `POST` with `Content-Type: application/json`, a body over 1 MiB (GitHub
   caps at 25 MB; `pull_request` payloads are tens of KB), or missing `X-GitHub-Delivery`,
   `X-GitHub-Event`, `X-Hub-Signature-256`.
2. Read the raw body as bytes, compute HMAC-SHA256 with `GITHUB_WEBHOOK_SECRET` (Web Crypto), and
   compare with the header's hex using `crypto.timingSafeEqual` on equal-length buffers. A mismatch
   answers 401 with no body and logs the delivery id only.
3. Parse JSON. Ignore (204) any event other than `pull_request`, `check_suite`, `check_run`,
   `installation`, `installation_repositories`, and any `pull_request` action other than `opened`,
   `reopened`, `closed`, `ready_for_review`, `converted_to_draft`, `synchronize`.
4. `github_seen`: a delivery already processed answers 200 and stops.
5. Call the ingest function the event needs; for checks, mint an installation token scoped to that
   repository and `checks: read`, read `GET /repos/{o}/{r}/commits/{sha}/check-runs` (first 100,
   `filter=latest`), summarize, ingest. A `pull_request` `synchronize` (a new head) clears the
   counts and reads them the same way, so the badge never shows the previous commit's checks.
6. `github_done`, then 200, all within one 8 s deadline for every GitHub and database call
   (GitHub gives 10 s). A failure answers 500 and records nothing, so it shows as failed in the
   App's delivery log and a manual redelivery is processed; GitHub does not retry by itself, so the
   refresh (below) is what heals a missed one.

Not verified: that an App with Checks: read receives `check_suite` and `check_run` `completed` for
runs other apps create (GitHub Actions); GitHub's events page does not say. Probe 2 settles it. If
not, checks come from `synchronize` plus the sheet's refresh, and the `check_*` subscriptions go.

Logs: one `[github]` line per delivery, with the event, action, delivery id, repository and pull
request number, and timing; never a token, a body or a signature.

**Rate limits:** two firewall rules beside the MCP one: "GitHub webhook rate limit", 300 requests
per 60 s per IP on `/github/webhook` (deliveries come from GitHub's few hook addresses in bursts),
and "GitHub routes rate limit", 30 per 60 s per IP on `/github/refresh`, `/github/start`,
`/github/callback` and paths starting `/api/github`. Restricting the webhook to GitHub's `hooks` addresses from `GET /meta` is possible
but those change; not proposed.

## Installation tokens

- The App JWT: RS256 with `GITHUB_APP_PRIVATE_KEY` (PKCS#8 PEM), `iss` the client ID,
  `iat` 60 s in the past, `exp` 9 minutes ahead; signed with Web Crypto, no new dependency.
- An installation token: `POST /app/installations/{id}/access_tokens` with `repository_ids: [one]`
  and `permissions: {pull_requests: 'read', checks: 'read'}` (or `checks` alone for checks reads).
  The resolve of a moved repository's old name alone takes `repository_ids` = the repositories
  the workspace covers in that installation (500 at most) and `permissions: {metadata: 'read'}`:
  it reaches nothing the workspace has not proved, so GitHub itself can only resolve a name to a
  covered repository; never an installation-wide token.
  It lasts an hour; Punaise keeps it for the request only, in memory, never in the database or a
  log. Code never assumes a token's length (GitHub's stateless format).
- Every GitHub call shares the request's deadline, sends `X-GitHub-Api-Version`, and treats a 404 as "gone"
  (the status row is purged) and a 403 or 429 as "try later" with no write.

## Matching installations to workspaces

Who may link: a **workspace owner, on the web**, as for the repository. How it is proven: GitHub
says which of the installation's repositories the person's GitHub account can reach, and only
those are linked. An organization member who sees one repository of an installation links that
one, never the rest.

1. **Start.** Settings, "GitHub App": the owner presses "Connect GitHub". The web calls
   `POST /github/start` with its session token. The function calls `start_github_link(ws)` under
   that token (owner and web checked in SQL), gets a nonce, sets the cookie
   `__Host-punaise-github=<nonce>` (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`), and
   answers with GitHub's authorize page for the App,
   `https://github.com/login/oauth/authorize?client_id=…&state=<nonce>`, which comes straight back
   (silently once the person has authorized the App) with every installation they reach. "Install
   on GitHub" starts the same way but answers with the install page,
   `https://github.com/apps/<slug>/installations/new?state=<nonce>`. Connect never starts there:
   for an account that has the App already, GitHub's install page opens that installation's
   settings, and saving them sends nobody back (the App can have no Setup URL while it asks for
   authorization during installation, so "Redirect on update" has nowhere to go).
2. **On GitHub.** On the install page the owner installs the App on the repositories they pick. The App has "Request user authorization (OAuth) during installation"
   on, so GitHub sends them back to `/github/callback` with `code`, `installation_id` and
   `setup_action`, but no `state` (probe 1). Nothing ties that code to this browser, so it is never
   exchanged: the callback, finding the linking cookie and `setup_action` with no `state`, answers
   303 to GitHub's authorize page with `state=<nonce>`, and marks the cookie
   (`<nonce>.b`) so it bounces once. The person has just authorized the App, so
   GitHub sends them straight back with a code and `state`. Repositories are added to or removed
   from an installation on GitHub ("Change on GitHub" beside each linked installation opens the
   App's page there, which takes an organization's admin to the installation's settings).
   "Update repositories" goes through the authorize page and reopens the choice of step 4, so the
   owner adds or drops repositories the workspace reads. Not verified: what
   that page shows an organization member who is not an admin (probe: open it as one).
3. **Callback.** The function checks the cookie's nonce equals `state` and clears it; exchanges `code` for a
   user access token (`GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`); reads
   `GET /user/installations` (this App's installations the person can reach) and, for each,
   `GET /user/installations/{id}/repositories` (the repositories the person can reach in it, up to
   1,000); revokes the token at once (`DELETE /applications/{client_id}/token`); calls
   `github_verified` with each installation's id, account and those repositories, which answers the
   linking's workspace; then redirects to that workspace's settings with `?github=<nonce>`. A refused
   state, a missing code or a used linking answers a plain page that says to start again (400), as
   does GitHub or the database failing (502); each clears the cookie.
4. **Choose.** A workspace links repositories, not whole installations. Settings shows "Choose
   what to link" in place of the section's other controls, with focus on its heading: one
   multi-select of the repositories GitHub showed, grouped by installation, picked as chips. What
   the workspace covers starts picked, and the workspace's own GitHub repository too in an
   installation not linked yet; nothing else, since linking shows a repository's status to every
   member. Cancel drops the linking
   (`cancel_github_link`). "Link selected" calls, for each installation with something picked or
   already linked, `link_github_repositories(nonce, installation, repos)` under the owner's own
   token: the nonce is theirs, unexpired, for this workspace, and lists that installation. Of the
   repositories GitHub showed this owner there and the installation still holds, the workspace
   covers exactly the picked ones, as this owner's proof: the link row is written with them as
   `linked_by`, so leaving takes it with them. A repository another owner linked that GitHub does
   not show this one is dropped by a save of that installation, and the choice says so first; the
   web sends only installations whose picks changed, so one left as it was keeps it. That
   installation leaves the request; the panel then closes and the linking goes, so an
   installation nothing was picked in stays unlinked. Then the web asks `/github/refresh` to
   backfill the workspace's links.
5. **Coverage.** A workspace covers exactly the repositories linked: webhooks, the refresh and
   `link_repo` match only those. An installation stays linked while it covers at least one: when
   its last repository goes (dropped in the choice, or removed from the installation on GitHub,
   which takes it out of every workspace), the installation is unlinked, logged
   `github.installation_removed` with the reason `no repository` when GitHub removed it.

Unlinking: Settings, "Disconnect" per installation (owner, web), which removes the link, not the
installation. Uninstalling on GitHub removes everything (below).

Probe 1: the install page's redirect carries `code`, `installation_id` and `setup_action`, not
`state`; hence the bounce in step 2. The authorize page, opened just after an install in the same
browser, sends the person straight back with no prompt, carrying `code`, `state` and
`iss=https://github.com/login/oauth` (RFC 9207's issuer); the callback refuses any other issuer.
Not verified: that `/user/installations/{id}/repositories` lists only the repositories the person can reach in an
organization's installation (probe 3; no second account to run it with yet).

## Status refresh and backfill

`POST /github/refresh` with `{ card }` or `{ workspace }`, Bearer the caller's own token:

1. reads the card's or workspace's links under that token (RLS decides; an MCP token needs `read`);
2. for each link whose repository the workspace covers, and whose status
   is missing or older than 60 s, mints a scoped token and reads `GET /repos/{o}/{r}/pulls/{n}`
   and its check runs;
3. writes through `github_pr_status` and `github_checks` with the ingest secret.

The caller's token only chooses what to fetch; it never writes status. At most 50 links per call.

When it runs: after an installation is linked (the workspace); after a link is added (the card,
from the web's add and from `link_card`, by the MCP server, best effort); when a card's sheet opens
and one of its open pull requests' status is older than 10 minutes (heals a missed delivery). The
sheet shows "Refreshing" in its live region only if it takes over a second.

## Column moves

Moves happen inside `github_pr_status`, in the transaction that stores the new state, so a state
and the moves it causes commit together or not at all. The event is derived from the change of
the stored row, never passed in:

| Stored change | Event | Moves to | When |
| --- | --- | --- | --- |
| none or `closed` to `open`, or `draft` to `open` | opened, reopened, ready | `on_open` | `on_open` is set |
| any to `merged` | merged | the done column | `on_merge` is on and the workspace has a done column |
| any to `closed` | closed | the done column | as for merged, when another linked pull request of the card merged earlier (the several-pull-requests rule) |

A move needs both: the stored change above, and the delivery's `action` naming it (`opened`,
`reopened` or `ready_for_review` for the first row, `closed` for the others). So a draft opening,
a write that changes nothing, a repeated or reordered delivery, the first `synchronize` seen for a
pull request opened before the App was installed, and a refresh that finds a merge a lost
delivery missed all move nothing.

**Locks, in this order** (written in the function's comment, as the done check's lock rule is):

1. `pg_advisory_xact_lock(hashtextextended('punaise.github_pr:' || repo_id || ':' || number, 0))`:
   one pull request's deliveries take turns. No other code takes this lock.
2. Every candidate card's row, `for no key update`, in one statement ordered by card id: the cards
   linking to the pull request in workspaces that cover its repository and have the rule on.
3. The target columns' live cards, as `move_card_between` locks them, in column id order.
4. Each candidate's `punaise.checklist:<card>` lock, in card id order, then the criteria count.

The checklist lock is never taken before the card row, so the existing rule ("code holding
`punaise.checklist:<card>` takes nothing stronger than `key share` on that card") holds, and two
merges whose cards overlap lock them in the same order.

For each candidate:

- **skipped** when it is archived, in the done column, or already in or past the target column by
  position (a move only goes forward, so a reopened pull request leaves a done card alone and an
  opening never pulls a card back from Review);
- **for a merge or a close, skipped** while another pull request linked to the card is open or
  draft: the card is done when its last linked pull request is merged or closed and at least one
  merged;
- **held** when the target is the done column and any criterion is unmet: no move, one
  `github.merge_held` row on the card (`{pr, unmet, total}`), which notifies the author and the
  assignee ("GitHub merged owner/repo#12; 2 of 5 criteria unmet, so the card stays in Review");
- otherwise **moved**, last in the column (an end-of-column move never renumbers, which matters:
  `renumber_column` checks `private.can`, which a GitHub request always fails). `private.log_card`
  writes `card.moved` with `source = 'github'` and `data` adding `{pr: 'owner/repo#12', event:
  'merged'}`. Moving into Done releases a claim, as any move does.

**The done check covers GitHub in the database.** `private.guard_card_update` treats
`private.request_source() = 'github'` as it treats an MCP client, with no force: a move into Done
with an unmet criterion raises. Since the count is taken under the checklist lock in the same
transaction, the raise is the backstop, never the path. GitHub never forces.

**Held, and then.** The tile and the sheet derive "Merged, criteria unmet" at read time: a card not
in Done with a merged link and unmet criteria. No flag is stored, so ticking the last criterion
clears it with nothing to reset, and the person moves the card. Meeting every criterion does not
move the card by itself: that would be a move nobody asked for at that moment.

Not moved: a link added to an already open or merged pull request (an event moves, a link does
not), a draft opening, a pull request closed without merging and with no merged sibling, pushes.

## Activity and notifications

| Kind | On | Data | Notifies |
| --- | --- | --- | --- |
| `card.moved` with `source = 'github'` | card | `pr`, `event`, as every move | as every `card.moved` |
| `github.merge_held` (new) | card | `pr`, `unmet`, `total` | the author and the assignee |
| `github.installation_linked`, `_unlinked`, `_removed` | workspace | `account`, `installation_id`; `_linked` with `updated` and `repositories`; `_removed` when GitHub uninstalls, suspends, removes the last covered repository (`no repository`), or the linker leaves | no one |
| `github.rules_changed` | workspace | `from`, `to` | no one |

- Status changes write no activity: they are GitHub's history, and a pushed commit would flood the
  trace. The badge is the status.
- `github.merge_held` joins both notification indexes' kind lists, word for word in the indexes and
  `private.notifications` (the partial-index rule of the notifications batch).
- Words: "GitHub moved the card to Review: owner/repo#12 opened", "GitHub moved the card to Done:
  owner/repo#12 merged", "GitHub merged owner/repo#12, but 2 of 5 criteria are unmet".
  `activity-words.ts`, `notification-words.ts` and the trace's run folding read `source` (GitHub
  rows never fold into a client's run).

## UI

Every control is a `src/components/ui/` part.

### Settings, "GitHub App"

Under "GitHub repository", owners only:

- the linked installations, each with its account, its linked repository count, "Update
  repositories", "Change on GitHub" (a link to the App's page on GitHub, in a new tab) and
  "Disconnect"; "Connect GitHub" and "Install on GitHub" as buttons;
- after the callback, "Choose what to link" in place of the list and the buttons: the
  repositories GitHub showed in one multi-select (chips, each removed by a named button, the
  count announced), grouped by installation, then "Link selected" and "Cancel";
- **Card moves:** "When a pull request opens, move its cards to" with a `Select` of the columns and
  "Don't move"; a `Switch` "When a pull request merges, move its cards to Done", disabled with "Mark
  a done column first" when there is none; the hint "A card with unmet acceptance criteria stays
  where it is." Saved on change, announced politely ("Card moves saved.").
- With no App configured (no `VITE_GITHUB_APP_SLUG`), the section says "The GitHub App is not set
  up on this server." and nothing else.

### The card

Each link reads `owner/repo#12 · PR`, then a state badge (`Badge`) with a glyph and a word: Open,
Draft, Merged, Closed; then checks: "Checks passing", "Checks failing (2)", "Checks running (1 of
4)", or nothing when none ran, the failing one in the destructive badge. No status yet: no badge.
Repository not covered: the plain words "No live status" (no tooltip: a label that takes no focus
cannot show one to a keyboard). Opening a card asks `/github/refresh` for it when a covered link
was never read or its status is older than 10 minutes; adding a link asks too.

- The tile's glyph is the state of its most urgent pull request (failing checks on an open one,
  then open, draft, merged, closed), with a failing-checks glyph beside it, and the same words in
  its screen-reader text ("3 links, open, checks failing"). "Merged, criteria unmet" (ship 2)
  shows as a small warning glyph with its words in the screen-reader text.
- The sheet's live region says a status change on the open card, a first status included:
  "owner/repo#12 merged.", once per change, never on load nor for a link just added.

## Accessibility

- **Words, not colour:** every state and checks badge has its word; glyphs are `aria-hidden`.
- **Contrast:** each badge's text and glyph against the card and the sheet, light and dark, pinned
  in `tests/contrast.test.ts` (4.5:1 text, 3:1 glyphs).
- **Keyboard:** the settings flow is buttons, a link to GitHub, a select, a switch and
  checkboxes in order; returning
  from GitHub focuses the verified list's heading.
- **Announcements:** polite for saves and status changes, assertive for refusals ("That
  installation could not be verified. Try Connect GitHub again.").
- **Target size:** 24 px at least (2.5.8).
- **375 px:** a link's badges wrap under its label.

## MCP

| Tool | Grant | Change |
| --- | --- | --- |
| `read_card` | read | each link adds `status: {state, checks: {state, passed, failed, running}, updated_at} \| null`; ship 2's card moves add the card's `merged_with_unmet_criteria: boolean` |
| `list_cards`, `search_cards` | read | unchanged |
| `link_card` | comment | after adding a covered link, asks `/github/refresh` for the card with the client's own token and waits up to 2 s, best effort; the link is returned whatever happens, with its status when it came |

`link_card`'s refresh goes through the public `/github/refresh`, so it shares the "GitHub routes rate
limit" budget of the function's egress addresses: past it the refresh is refused and the link
comes back with `status: null`, its status arriving on the webhook or the next read. Not verified on
Vercel: whether those calls share one address (probe: 31 `link_card` calls in a minute on a
covered repository, then the firewall log).

No tool reads or changes installations or card-move rules. Tool count unchanged.

## Export and deletion

- `export_my_data` adds `github_installations_linked`: each installation the person linked, with
  the workspace, account, the repositories linked and when.
- Account deletion and leaving a workspace remove the installation links the person made, with a
  `github.installation_removed` row; cards keep their links, which lose their live status until
  another owner links again.
- The status cache holds no personal data: no title, author, reviewer or committer, so it is not
  exported. A personal account's installation keeps that account's login, which is the installer's
  own.
- Uninstalling the App on GitHub (`installation.deleted`) deletes the installation, its
  repositories, its workspace links and every status row no other installation covers, at once.
  `installation.suspend` purges the same status rows and keeps the installation marked suspended;
  `unsuspend` triggers a backfill.

**`docs/privacy.md` and the notice gain:**

| Data | Where | Why (GDPR basis) | How long |
| --- | --- | --- | --- |
| The GitHub App's installations: id, account login and type, repositories (id and name); which workspace owner linked each, when | `github_installations`, `github_installation_repos`, `workspace_github_installations`, `workspace_github_repos` | show live status where the owner chose (contract) | until uninstalled, unlinked, or the linker leaves or deletes their account |
| Pull request state and checks counts (no title, no people) for linked pull requests | `github_pr_status` | the live badge (contract) | until no link or installation needs it |
| Webhook delivery ids and event names | `github_deliveries` | refuse replays (legitimate interest) | 7 days |
| Which card's status changed, for the live reload | `github_card_signals` | keep open boards current (contract) | 1 hour |
| Webhook log lines (event, repository, number, delivery id) | Vercel's function logs | security, debugging (legitimate interest) | 1 day on Pro |

GitHub joins the processors' table in a second role: the source of repository data the installer
grants through the App, read with tokens that never leave the function. GitHub is not Punaise's
processor for it (Punaise reads data the installer controls on GitHub); the notice says Punaise
reads pull request state and checks from the repositories the installer chose, through GitHub's
API, and stores what the table says. The linking step's user token is used once and revoked.

## Tests

No real GitHub call in CI: GitHub is a `fetch` the tests replace.

- `tests/github-signature.test.ts`: a fixture body and its signature computed with a test secret;
  a flipped byte, a wrong length, a missing `sha256=` prefix, an empty header, and a body re-encoded
  by a JSON round trip all refused.
- `tests/github-jwt.test.ts`: a key pair generated in the test; the JWT's header, `iss`, `iat`,
  `exp`, and its signature verified with the public key.
- `tests/github-events.test.ts`: fixture payloads (trimmed from GitHub's documented examples, in
  `tests/fixtures/github/`) mapped to ingest calls: each `pull_request` action, a draft opening, a
  closed unmerged, `check_suite` with an empty `pull_requests` array (matched by head sha), the
  installation events.
- `tests/github-route.test.ts`: the handler with a fake `fetch` and a fake database: method, size,
  missing headers, a bad signature never reaching the database, a repeat delivery, an ignored
  event, the 8 s deadline answering 500 with nothing recorded, the callback refusing a missing or
  mismatched cookie and linking only the repositories GitHub listed.
- `tests/integration/github.test.ts` (local Supabase): the ingest functions refuse a wrong secret,
  `authenticated` and an MCP token even with the right one; a status write for a repository no
  installation covers is refused; older `pr_updated_at` ignored and an equal one applied; a later
  checks snapshot not replaced by an earlier one; a new head clearing the counts; the read policy
  (a member of a covering workspace sees it, a member of a workspace that links the installation
  but not that repository does not, nor a non-member, nor an MCP client without `read`); a
  repository renamed keeping its links' status, and its old name registered elsewhere matching
  nothing; a link's id never taken from the caller; an old name resolved once, any other answer
  an hour's miss; linking (owner only,
  web only, nonce deleted once used, expired, another person's nonce, an unverified installation or
  repository refused, the callback before the `installation` webhook); a linker leaving removes the
  link and its repositories; `punaise.source` ignored on a signed-in request; the `activity` check;
  a delivery recorded only after success, so a redelivery after a failure is processed; moves
  (rule off, opened, draft skipped, a repeated delivery moving nothing, reopened from Done skipped,
  an opening never moving a card backwards, archived skipped, merge with another open link
  skipped, the last open link closing unmerged after a sibling merged, merge held with unmet
  criteria and its notification, a direct update with `punaise.source = 'github'` and unmet
  criteria raising, a claim released on Done); activity rows carry `source` and no actor; signals
  written for each touched card and readable only by its workspace; purges on uninstall, suspend,
  repositories removed and the last link's delete; deliveries past 7 days and signals past an hour
  pruned; `export_my_data` lists the links; no deadlock, each run 50 times, between a GitHub move
  and a criterion's tick, and between two merges whose cards overlap.
- `tests/integration/notifications.test.ts`: `github.merge_held` notifies; GitHub moves notify as
  moves.
- `mcp.test.ts`: `read_card` returns a seeded status; a link to a repository with no installation
  returns `status: null`.
- `tests/security-headers.test.ts`: the `/github` rewrite precedes the SPA's.

## The owner's setup

Nothing below is done by a session; each step is the owner's.

1. **The App** is `punaise-app` (`https://github.com/apps/punaise-app`), owned by the `jellycat-io`
   organization (Settings → Developer settings → GitHub Apps), with these settings:
   - **Homepage URL:** `https://punaise.jellycat.fr`.
   - **Callback URL:** `https://punaise.jellycat.fr/github/callback` alone (a local callback added
     for a probe is removed); **Expire user authorization
     tokens:** on; **Request user authorization (OAuth) during installation:** on; **Enable Device
     Flow:** off.
   - **Setup URL:** none can be set while the App asks for authorization during installation
     (GitHub's "Registering a GitHub App"), so **Redirect on update** has no effect either way.
   - **Webhook:** active; **URL** `https://punaise.jellycat.fr/github/webhook`; **Secret:** 32
     random bytes, hex (`openssl rand -hex 32`); SSL verification on.
   - **Repository permissions:** Pull requests: Read-only; Checks: Read-only; Metadata: Read-only
     (GitHub adds it). Nothing else; no organization or account permissions.
   - **Subscribe to events:** Pull request, Check suite, Check run. (Installation events arrive
     without subscribing.)
   - **Where can this GitHub App be installed?** "Any account", so it installs on `salty-max` too,
     where Marrow lives (`salty-max/marrow`). Linking's per-repository proof keeps an installation
     on anyone else's account out of every workspace they cannot prove access for.
2. **Keys:** generate a private key (a `.pem` download) and a client secret. Keep the `.pem` out of
   the repository folder; delete the download once it is in Vercel.
3. **Vercel**, production only (preview gets none, so previews show "not set up"):
   `GITHUB_APP_CLIENT_ID` (the Client ID, which starts with `Iv`, not the numeric App ID), `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`
   (the PEM, converted to PKCS#8: `openssl pkcs8 -topk8 -nocrypt -in key.pem`),
   `GITHUB_WEBHOOK_SECRET`, `GITHUB_INGEST_SECRET` (`openssl rand -hex 32`), and
   `VITE_GITHUB_APP_SLUG=punaise-app` (not secret: the App's URL name). Until these are deployed,
   every webhook delivery fails with 500 or 503 and GitHub does not resend it, so an installation
   made before then leaves no row: it is linked again from Punaise (Update repositories) once the
   deployment is live.
4. **Supabase:** after the migration, in the SQL editor:
   `select private.set_github_ingest_secret('<the GITHUB_INGEST_SECRET value>');`
5. **Firewall:** the "GitHub webhook rate limit" and "GitHub routes rate limit" rules (above), in
   the Vercel project's settings.
6. **Deploy** (the dispatch's go), then in Punaise: workspace Settings → Connect GitHub (or Install on
   GitHub, where the App is not installed yet) → link the installation. Check: a pull request's badge, then open and merge a test pull
   request with card moves on.
7. **Rotation:** a new webhook secret goes in GitHub and Vercel together; a new ingest secret in
   Vercel and step 4 together; a new private key is added on GitHub, put in Vercel, deployed, and
   the old one deleted on GitHub.

`.env.example` lists every name above with no value; local development uses a separate test App
pointed at a tunnel only when the owner wants an end-to-end run, never in CI.

## Slices

Each slice: its tests, its migration where it has one, the README, `docs/auth.md` §3,
`docs/privacy.md`, the decisions entry.

0. **Probes**, on a throwaway App on a test account, before any code (the owner creates it, or
   allows a session to drive the browser for it): (1) `state` comes back on the callback after
   `installations/new` with OAuth during install; (2) the App receives `check_suite` and
   `check_run` `completed` for a GitHub Actions run; (3) `/user/installations/{id}/repositories`
   lists only what an organization member can reach; (4) a failed RPC leaves no parameter in the
   Postgres logs (local: none; production: the owner's `show` above). Each answer goes into this plan, and the plan changes
   where an answer says no. (1): no, `state` does not come back, hence the bounce through the
   authorize page (Linking, step 2). (2): yes: after a push to `jellycat-io/punaise`, the
   App's Recent Deliveries show `check_run.created`, `check_run.completed` and
   `check_suite.completed` from GitHub Actions. (3): not verified, with no second GitHub account to run it;
   GitHub documents the endpoint as listing the repositories the user's token has explicit
   access to in the installation ("List repositories accessible to the user access token",
   docs.github.com/en/rest/apps/installations). (4): local, none.
1. **The cache and the ingest** (`20261224000000_github_cache.sql`). The tables (coverage's
   included, written by slice 3's linking), enums,
   `activity.source` and its check, `private.log_with`, the ingest functions with the secret's
   hash, the read policy and view, the signals, the purges, pruning, `export_my_data`, the
   `card_links_target` index. `bun run db:types`, `board.ts` (`CardLink` with its status).
   Integration tests for all of it.
2. **The server.** `server/github.ts` and `api/github.ts`: signature, JWT, installation tokens,
   the webhook, refresh; the rewrite; `.env.example`. Unit tests with fixtures and a fake `fetch`.
3. **Linking** (`20261224010000_github_linking.sql`). `start_github_link`, `github_verified`,
   `link_github_repositories`, `workspace_github_repos`, the membership trigger, the callback and
   the cookie, the settings section. Integration tests and a browser check on a throwaway
   workspace with a seeded verified request.
4. **The card and MCP.** Badges, the tile, the live reload on signals, `read_card`, `link_card`'s
   refresh, `activity-words.ts`. Browser check: keyboard, light, dark, 375 px; contrast tests.
5. **Card moves** (`20261224020000_github_moves.sql`). `workspace_github_rules`, the moves inside
   `github_pr_status` with their lock order, the guard's GitHub branch, `github.merge_held` in the
   indexes and notifications, the settings' card moves, the derived held state. Integration tests.

**Shipped in two.** Ship 1 is slices 1 to 4 (status only, no card ever moves): the migrations in
production from a clean clone, the owner's setup above, the deploy, then the end-to-end check on
Marrow (a badge, a push turning checks to running then passing), recorded in `docs/deploy.md`,
"State". Ship 2 is slice 5, once status has run for a while, since moves are the part that changes
the board unasked; its check opens and merges a test pull request with card moves on, once with a
criterion unmet.

## Still open

Nothing.
