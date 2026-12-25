# The GitHub App

A read-only GitHub App shows the live state and checks of each pull request linked to a card. A
workspace owner installs it on GitHub, then picks the repositories the workspace reads. Punaise never
writes to GitHub.

The code is `server/github.ts` and its neighbours, served by `api/github.ts`. The tables and
functions are in the `20261224…_github_*` migrations.

## Routes

| Path | Method | For |
| --- | --- | --- |
| `/github/webhook` | POST | GitHub's deliveries |
| `/github/start` | POST | an owner starts linking, with their web session |
| `/github/callback` | GET | GitHub sends the owner back |
| `/github/refresh` | POST | reads the state of a card's or a workspace's links, with the caller's own token |

Every request to GitHub and to the database shares one 8-second deadline, inside GitHub's own ten.

## What protects what

| Risk | Defence |
| --- | --- |
| Forged deliveries | HMAC-SHA256 over the raw body, compared in constant time before anything is parsed or stored |
| A webhook has no user, so it could bypass the policies | it writes only through `security definer` functions that ask for an ingest secret; those that store a status also check that the installation covers the repository |
| The App's private key leaks | it lives in Vercel's production environment only; each token it mints is read-only, for one repository, or for the metadata alone of those a workspace covers, and never stored or logged |
| Someone links a repository they can't see | GitHub itself lists the repositories their account reaches, and only those can be linked; the `installation_id` in the address is never trusted |
| An attacker makes an owner link the attacker's installation | the flow starts from the owner's session and sets a `__Host-` cookie; a code is exchanged only when `state` matches it |
| A repository's old name is taken by someone else | links and coverage match by GitHub's repository id |
| Late or repeated deliveries | an older `updated_at` never replaces a newer one, and a processed delivery id is ignored |
| Floods | two firewall rules (`docs/deploy.md`), and one read per pull request per minute |
| The person who linked leaves | their links to installations go with them |

What stays exposed is Vercel's production environment, which holds the private key. The answer there
is the key's read-only scope, and rotation.

## Writing without a user

The webhook has no Punaise token, so row-level security has nobody to check. It calls a few functions
in `public`, granted to `anon` alone. Each one:

1. compares the SHA-256 of the secret it is given with the hash in `private.github_settings`;
2. sets the transaction-local `punaise.source`, which marks the activity as GitHub's and is ignored
   on any signed-in request;
3. bounds every input.

The ones that store a pull request or its checks also require an installation that is known, not
suspended and covers the repository.

A login role with its own password would add a Postgres driver and a pooler to protect the same
environment, so it was not worth it. Checking GitHub's signature in SQL would not cover the refresh,
which is not a delivery.

`github_links_to_refresh` is different: it runs as the caller, so the policies choose which links a
refresh may ask for. The caller's token never writes a status.

## The webhook

1. Refuse anything but a JSON `POST` of at most 1 MiB with GitHub's three headers.
2. Check the signature.
3. Ignore every event but `pull_request`, `check_suite`, `check_run`, `installation` and
   `installation_repositories`.
4. Stop if this delivery was already processed.
5. Store the pull request's state. For checks, read them from GitHub for that commit and store the
   counts; a new head commit clears the old ones first.
6. Record the delivery, then answer 200.

A failure answers 500, or 503 when GitHub's rate limit is reached, and records nothing, so a redelivery by hand is processed. GitHub doesn't retry
by itself: the refresh is what repairs a missed delivery. It runs when a link is added, when
repositories are linked, and when a card opens whose status was never read or is over ten minutes old.

Each delivery logs one line with the event, the delivery id, the repository, the number and the timing, never a
token or a body.

## Tables

| Table | What it holds |
| --- | --- |
| `github_installations`, `github_installation_repos` | the App's installations and the repositories in each |
| `workspace_github_installations`, `workspace_github_repos` | what each workspace links, and who linked it. A status shows only for a repository listed here |
| `github_pr_status` | one row per pull request: state, head commit, check counts. No title and no names |
| `github_card_signals` | which card's status changed, so open boards refresh. Pruned after an hour |
| `github_deliveries` | processed delivery ids, pruned after seven days |
| `private.github_pr_missing` | pull requests GitHub didn't find, not asked again for ten minutes |
| `private.github_name_misses` | names that led nowhere, not asked again for an hour |
| `private.github_settings` | the hash of the ingest secret |
| `private.github_link_requests` | a linking in progress, for ten minutes |

`github_pr_status` is not published to Realtime, because Realtime sends deletions to everyone without
applying the policies. The signals are: the app listens only to inserts.

A status row goes when no link points at it, when its repository leaves every workspace, or when the
App is uninstalled or suspended. Old signals and deliveries are pruned by later writes, so no
scheduled job is needed, and a quiet week leaves them a little longer.

**Renamed repositories.** A link keeps GitHub's repository id once its workspace covers it, so a rename
or a transfer changes nothing. For a link whose repository isn't covered, Punaise asks GitHub where
that name leads, at most once an hour, with a token limited to repositories the workspace already covers. The redirect is
read, never followed.

## Linking

1. In the workspace's settings, an owner presses "Connect GitHub". `/github/start` creates a
   single-use nonce, sets it in an `HttpOnly`, `SameSite=Lax` cookie for ten minutes, and sends them
   to GitHub's authorize page with the nonce as `state`.
2. "Install on GitHub" goes to the App's install page instead. GitHub sends the person back from there
   with a code but no `state`. That code is never used: the callback sends them once through the
   authorize page, which returns at once with a code that carries `state`.
3. The callback checks the cookie, exchanges the code, reads which installations and repositories the
   person reaches, revokes the token, and stores the list on the request.
4. The settings page offers those repositories. The workspace covers exactly the ones picked, and the
   link row names the owner who picked them.

A repository another owner linked, that GitHub doesn't show to this one, is dropped when this one saves
that installation. The page says so first.

## Set-up

These steps are the owner's. A session does none of them.

1. **The App** is [`punaise-app`](https://github.com/apps/punaise-app), owned by the `jellycat-io`
   organization:

   | Setting | Value |
   | --- | --- |
   | Homepage | `https://punaise.jellycat.fr` |
   | Callback URL | `https://punaise.jellycat.fr/github/callback`, alone |
   | Expire user authorization tokens | on |
   | Request user authorization during installation | on, so GitHub allows no Setup URL |
   | Device flow | off |
   | Webhook | active, `https://punaise.jellycat.fr/github/webhook`, with a secret and SSL verification |
   | Repository permissions | Pull requests, Checks and Metadata, all read-only; nothing else |
   | Events | Pull request, Check suite, Check run |
   | Installable on | any account |

2. **Keys.** Generate a private key and a client secret on GitHub. Keep the `.pem` out of the
   repository folder and delete it once it is in Vercel. Convert it first:
   `openssl pkcs8 -topk8 -nocrypt -in key.pem`.
3. **Vercel**, production only, so previews say the App is not set up: `GITHUB_APP_CLIENT_ID` (the one
   that starts with `Iv`), `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`,
   `GITHUB_WEBHOOK_SECRET`, `GITHUB_INGEST_SECRET` (`openssl rand -hex 32` for each secret), and
   `VITE_GITHUB_APP_SLUG=punaise-app`, which is not secret.
4. **Supabase**, in the SQL editor:
   `select private.set_github_ingest_secret('<the GITHUB_INGEST_SECRET value>');`
5. **Firewall:** the two GitHub rules in `docs/deploy.md`.

An installation made before the variables are deployed leaves no row, since its delivery fails. Link it
again with "Update repositories".

**Rotation.** A new webhook secret goes into GitHub and Vercel together. A new ingest secret goes into
Vercel and step 4 together. For the private key: add the new one on GitHub, put it in Vercel, deploy,
then delete the old one.

## Not verified

- That GitHub lists only the repositories a member can reach in an organization's installation. GitHub
  documents it so. The probe needs a second GitHub account, a member of the organization with access to
  one repository.
- That an old repository name answers with a redirect for a token limited to the new one. The probe:
  rename a repository, mint a token for its id, and request the old name.
- That production's Postgres log leaves out a failed call's parameters, as the local one does. The
  probe: `show log_parameter_max_length_on_error;` in the SQL editor. If it isn't 0, the ingest secret
  has to move from a parameter to a header.

## Card moves: approved, not built

**None of this exists in the code or the database.** It is what someone needs to build it.

A workspace owner may turn on two moves, both off by default: a pull request that opens moves its cards
to a chosen column, and one that merges moves them to the done column. The rules would live in a table
of their own, one row per workspace, edited on the web and not over MCP.

- **What triggers a move** is the change of the stored state, confirmed by the delivery's own `action`.
  A refresh or a repeated delivery moves nothing. A draft moves nothing until it is marked ready for
  review, which then counts as opening.
- **Forward only.** An archived card, one in the done column, or one already at or past the target stays
  where it is.
- **Several pull requests.** A card is done when its last linked pull request closes and at least one
  merged.
- **Criteria hold.** A merge never takes a card past an unmet criterion. The card stays, a
  `github.merge_held` row notifies its creator and assignee, and the tile says "Merged, criteria
  unmet", worked out when it is read, never stored. `private.guard_card_update` has to refuse GitHub's
  moves as it refuses an MCP client's, with no way to force.
- **Locks, in this order:** one per pull request; the cards, by id; the target columns' cards, as
  `move_card_between` takes them; each card's checklist lock.
- **A move goes last in its column**, because renumbering checks `private.can`, which a GitHub request
  always fails.
