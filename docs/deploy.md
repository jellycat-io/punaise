# Deploying Punaise

How production is set up, and how to check each piece. Supabase holds the data and the accounts
(project `punaise`, free plan, eu-west-3 Paris). Vercel serves the site, `api/mcp.ts` and
`api/github.ts` (project `punaise`, functions in `cdg1` Paris) at `https://punaise.jellycat.fr`. A
deploy, a Supabase project change or a production migration is always the owner's go.

Secrets never leave gitignored files: the database password and the GitHub OAuth App's id and
secret live in `supabase/.env`. Vercel gets the Supabase URL, the publishable key, the publisher's
details and the GitHub App's own secrets. Supabase's secret and service-role keys are never set
anywhere at runtime.

## Set-up, in order

1. **Supabase project**, in region `eu-west-3`, with a generated database
   password kept in `supabase/.env` as `SUPABASE_DB_PASSWORD`. The free plan allows two active
   projects. Verify: `supabase projects list` shows `punaise` as `ACTIVE_HEALTHY` in `eu-west-3`.
2. **Link and migrate.** `supabase link --project-ref <ref>`, then `supabase db push --dry-run` to
   read the list of migrations, then `supabase db push`. Verify: `supabase migration list` shows
   every local migration as applied on the remote. Production migrations run only from a clean
   clone of the commit being shipped, never from the working folder: `db push` reads the
   migrations folder, not git, so an uncommitted file there would run too. A migration that has run
   is never edited, comments included, so its comments may name a file that is now only in git
   history.
3. **Auth settings**, through the Management API (`PATCH /v1/projects/<ref>/config/auth`), because
   `supabase config push` would push `config.toml`'s dev values (site URL `127.0.0.1:5199`):
   | Setting | Value |
   | --- | --- |
   | `site_url` | `https://punaise.jellycat.fr` |
   | `uri_allow_list` | `https://punaise.jellycat.fr/**`, plus a preview URL while it is tested |
   | `oauth_server_enabled` | `true` |
   | `oauth_server_allow_dynamic_registration` | `true` |
   | `oauth_server_authorization_path` | `/oauth/consent` |
   | `hook_password_verification_attempt_*` | refused on the free plan (Team plan and up): see below |
   | `security_update_password_require_reauthentication` | `true` (`secure_password_change`) |
   | `mailer_secure_email_change_enabled` | `true` (`double_confirm_changes`) |
   | `mailer_autoconfirm` | `false` (email confirmations on) |
   | `external_email_enabled` | `true` (the magic link) |
   | `external_anonymous_users_enabled` | `false` |
   | `disable_signup` | `true`, once the owner's account exists (step 10) |

   Verify, against `https://<ref>.supabase.co`:
   - a password sign-in (`POST /auth/v1/token?grant_type=password`) is refused;
   - `GET /.well-known/oauth-authorization-server/auth/v1` and
     `GET /auth/v1/.well-known/openid-configuration` answer 200 with a `registration_endpoint`;
   - `POST /auth/v1/oauth/clients/register` with a public client's metadata answers 201 with a
     `client_id` (the test client is deleted afterwards from the dashboard or by SQL).
4. **GitHub sign-in.** The owner creates a GitHub OAuth App for production:
   - Application name: `Punaise`
   - Homepage URL: `https://punaise.jellycat.fr`
   - Authorization callback URL: `https://<ref>.supabase.co/auth/v1/callback`
   - no device flow, no extra scopes (Supabase asks for the default profile and email only)

   Its id and secret go in `supabase/.env`, then to the project as
   `external_github_enabled`, `external_github_client_id` and `external_github_secret`. Verify:
   "Continue with GitHub" on the site reaches GitHub's consent page, and back.
5. **Email** goes through Supabase's built-in mailer, which is rate-limited and meant for testing.
   **An EU SMTP provider is needed before anyone but the owner is invited**, and it becomes a
   processor in `docs/privacy.md`. The free plan refuses the password hook; the migration
   `20261220040000_no_passwords.sql` stands in for it, so no password hash is ever stored
   (`docs/decisions.md`, "Access and grants").
6. **Vercel project.** `vercel link --scope jellycat --project punaise`. `vercel.json` sets the
   function region to `cdg1`. Environment variables, for production and preview:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (read by the build), `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY` and `APP_URL` (read by `api/mcp.ts`). Verify: `vercel env ls`.
7. **Rate limit**: the Vercel firewall rule "MCP rate limit", 60 requests per 60 s per IP on `/mcp`,
   paths starting `/api/mcp` and the protected-resource metadata. It lives
   in the project's settings: `vercel firewall rules inspect "MCP rate limit"`. Verify: a burst of
   80 to each path answers 60 times from the function, then 429.
8. **Preview deploy** (`vercel`), then the smoke test below on its URL. **A project's first
   deployment always goes to production**, whatever the flag, and gets a public `*.vercel.app`
   alias. Previews sit behind Vercel's login (Standard Protection), which the MCP
   client cannot pass, and Supabase sends OAuth consent to the site URL, so the MCP flow on a
   preview needs the site URL and a protection bypass pointed at it for the test.
   Deploy from a committed tree: the build reads the commit from the CLI's git metadata
   (`VERCEL_GIT_COMMIT_SHA`), which ignores uncommitted changes, so the footer would name a commit
   the deployment does not match. To deploy a commit other than the checkout's, use a clone, not a
   `git worktree`: the CLI reads no git metadata from a worktree, and the footer loses its sha.
   Clone from GitHub, not from the local folder: a clone of the folder loses the sha too.
9. **Legal details**: `VITE_PUBLISHER_NAME`, `_STATUS`, `_ADDRESS`, `_EMAIL`, `_PHONE` and
   `VITE_PUBLICATION_DIRECTOR`, set in Vercel's **production** environment only, never in the
   repository. A production build fails naming any that is missing (`build/publisher.ts`).
10. **Accounts.** The owner signs in once, then `disable_signup` is set to `true`. Verify:
    `/auth/v1/settings` answers `"disable_signup": true`, and the sign-in page says so. Why it
    stays closed: `docs/decisions.md`, "Personal data and legal".
11. **Domain.** `punaise.jellycat.fr` is attached to the Vercel project; its DNS holds one `CNAME`
    to the target Vercel gives. A custom domain is public and serves the current production
    deployment, so on a new project the record goes in last. Verify:
    `vercel domains verify punaise.jellycat.fr`.
12. **Production**, on the owner's go: the release's migrations first (step 2), then
    `vercel deploy --prod`, the build log read for the publisher check, and the smoke test on
    `https://punaise.jellycat.fr`.
13. **The GitHub App.** Its settings, keys and rotation are in `docs/github-app.md`, "Set-up". In
    order: the migrations; the ingest secret in the SQL editor; Vercel's variables; two firewall
    rules, "GitHub webhook rate limit" (300 per 60 s per IP on `/github/webhook`) and "GitHub
    routes rate limit" (30 per 60 s per IP on `/github/refresh`, `/github/start`,
    `/github/callback` and paths starting `/api/github`); the deploy; and only then installations
    linked from a workspace's settings. Verify: `POST /github/refresh` with no token answers 401 (a
    404 means the `/github` rewrite is wrong), and a delivery in the App's Recent Deliveries
    answers 2xx.

## State

Production runs `72208ab` (0.5.0), deployed on 2027-01-01, on the schema through the migration
`creator_manages_workspace`. New accounts are closed.

Checked on that deployment: the commit in the bundle, the security headers, `/mcp` answering 401, an
unauthenticated `POST /github/refresh` answering 401, an unsigned `POST /github/webhook`
answering 400, and a signed-in MCP client listing its workspaces.

Checked on an earlier one, and not since: MCP from end to end with the debug client (discovery,
registration, consent, reading a card and commenting on it), and the firewall answering 429 past 60
requests a minute.

## Going back to an earlier web version

Versions before 0.4.0 run on the current schema, but their Connections page shows no permission to create
workspaces and their Revoke leaves it. Going back to one of them means emptying `mcp_account_grants` too.

## Before opening sign-ups

Each of these is settled before `disable_signup` goes back to `false`.

- Supabase confirms its DPA covers the free plan, or the project moves to a paid plan with the DPA
  in force (`docs/decisions.md`, "Personal data and legal").
- The privacy notice's transfers line is revisited to match that answer.
- An EU SMTP provider replaces Supabase's built-in mailer, and joins the processors in
  `docs/privacy.md`.
- Deleting a shared workspace removes the other members' cards and comments without telling them
  or offering them an export first. Before others join, decide whether they are warned, can export the workspace, or keep a grace period.
- A proper domain, if the owner wants one: the site URL, redirects, `APP_URL`, the GitHub OAuth
  App's homepage and HSTS `preload` follow it.

## Smoke test

Run it on every new deployment URL (`$URL`).

- **Headers:** `curl -sI $URL` shows HSTS, nosniff, `X-Frame-Options: DENY`, the Referrer, COOP
  and Permissions policies, and `frame-ancestors 'none'`. The page's `<meta>` policy names
  `https://<ref>.supabase.co` and `wss://<ref>.supabase.co` in `connect-src`.
- **Legal:** `/legal` and `/privacy` hold no `[to fill` once live.
- **Revision:** the footer shows `v<version> · <sha>` with the deployed commit's short sha.
- **Sign-in:** a magic link to the owner's address arrives and signs in (one email; ask first).
- **Board:** create a workspace and a card; the card survives a reload; a second tab sees it
  move (Realtime through the policy).
- **MCP:** with `MCP_URL=$URL/mcp MCP_CLIENT_NAME="Punaise deploy check"`,
  `bun scripts/mcp-client.ts tools` discovers the metadata from the 401, registers, opens consent,
  and lists the tools; then `call read_card` and `call comment_on_card` on the test card. The
  comment shows on the board with the client's name. Revoke the client in Connections afterwards.
  One run at a time per `MCP_STORE`, and only the latest authorization URL: the run keeps its PKCE
  verifier in that file and takes only the callback that carries its own `state`.
- **Logs:** `vercel logs $URL` shows one `[mcp]` line per request, with no token in it.

## Not verified

- A signed delivery to the GitHub App's webhook answering 2xx. The probe: redeliver a
  `check_suite.completed` from the App's Recent Deliveries once an installation is linked.
- The App's other probes are in `docs/github-app.md`, "Not verified".
- Vercel's build log prints `TS2688` for the `bun` and `vite/client` types while it compiles
  `api/mcp.ts`. The build and the function work; the cause is not known.
