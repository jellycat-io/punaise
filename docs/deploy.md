# Deploying Punaise

The production setup and how to check each piece. Supabase holds the data and auth (project
`punaise`, Jellycat org, free plan, eu-west-3 Paris); Vercel serves the SPA and `api/mcp.ts`
(project `punaise`, Jellycat team, functions in `cdg1`), at `https://punaise.jellycat.fr` until a
proper domain (`punaise.vercel.app` was taken). A deploy, a Supabase project change or a
production migration is always the owner's go.

Secrets never leave gitignored files: the database password and the GitHub OAuth App's id and
secret live in `supabase/.env`. Vercel gets only the Supabase URL and the publishable key; the
secret and service-role keys are never set anywhere at runtime.

## Order

1. **Supabase project.** Created in the Jellycat org, region `eu-west-3`, with a generated database
   password kept in `supabase/.env` as `SUPABASE_DB_PASSWORD`. The free plan allows two active
   projects. Verify: `supabase projects list` shows `punaise` as `ACTIVE_HEALTHY` in `eu-west-3`.
2. **Link and migrate.** `supabase link --project-ref <ref>`, then `supabase db push --dry-run` to
   read the list of migrations, then `supabase db push`. Verify: `supabase migration list` shows
   every local migration as applied on the remote. Production migrations run only from a clean
   clone of the commit being shipped, never from the working folder: `db push` reads the
   migrations folder, not git, so an uncommitted file there would run too.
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
   | `disable_signup` | `false` |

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

   He puts its id and secret in `supabase/.env`; they go to the project as
   `external_github_enabled`, `external_github_client_id` and `external_github_secret`. Verify:
   "Continue with GitHub" on the site reaches GitHub's consent page, and back.
5. **Email.** Supabase's built-in mailer for now: it is rate-limited and meant for testing. **An EU
   SMTP provider is needed before anyone but the owner is invited**, and it becomes a processor in
   `docs/privacy.md`.
   **The password hook on the free plan** is refused ("auth hooks cannot be configured for this
   organization"). The migration `20261220040000_no_passwords.sql` stands in for it: no password
   hash is ever stored (`docs/decisions.md`, "No account holds a password").
6. **Vercel project.** `vercel link --scope jellycat --project punaise`. `vercel.json` sets the
   function region to `cdg1`. Environment variables, for production and preview:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (read by the build), `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY` and `APP_URL` (read by `api/mcp.ts`). Verify: `vercel env ls`.
7. **Rate limit**: the Vercel firewall rule "MCP rate limit", 60 requests per 60 s per IP on `/mcp`,
   paths starting `/api/mcp` and the protected-resource metadata (`docs/decisions.md`). It lives
   in the project's settings: `vercel firewall rules inspect "MCP rate limit"`. Verify: a burst of
   80 to each path answers 60 times from the function, then 429.
8. **Preview deploy** (`vercel`), then the smoke test below on its URL. **A project's first
   deployment always goes to production**, whatever the flag, and gets a public `*.vercel.app`
   alias: the first one ever made here did (`punaise-olive.vercel.app`, since `punaise.vercel.app`
   was already taken). Previews sit behind Vercel's login (Standard Protection), which the MCP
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
10. **Supabase DPA**: pending: Supabase to confirm DPA coverage on the free plan, or upgrade;
    sign-ups stay closed until then (`docs/decisions.md`, "Launch closed"). Before launch the
    owner signs in once (his production account), then `disable_signup` is set to true, and
    `/auth/v1/settings` must answer `"disable_signup": true`.
11. **Domain**: `punaise.jellycat.fr` is attached to the project and verified in the jellycat team.
    Its DNS is at Gandi, where the owner adds one record: `CNAME punaise
    b1eb3a6de85c0ce6.vercel-dns-016.com.` (no TXT record asked). The record goes in **at launch,
    not before**: a custom domain serves the current production deployment, Standard Protection
    leaves custom domains public, and until launch that deployment is the first build, with blank
    legal notices. Verify: `vercel domains verify punaise.jellycat.fr` reports it configured and the
    certificate issued.
12. **Production**, on the owner's go: `vercel deploy --prod`, read the build log for the publisher
    check, then the DNS record, then the smoke test on `https://punaise.jellycat.fr`.
13. **The GitHub App** (`punaise-app`, owned by `jellycat-io`), for live pull request status: its
    settings, keys and rotation are in `docs/plans/github-app.md`, "The owner's setup". In order:
    the migrations through `github_card_status` (step 2, from a clean clone); in the SQL editor,
    `select private.set_github_ingest_secret('<GITHUB_INGEST_SECRET>');` and
    `show log_parameter_max_length_on_error;` (0 keeps a failed call's secret out of the logs);
    Vercel's production environment gets `GITHUB_APP_CLIENT_ID` (the Client ID, which starts with
    `Iv`, not the numeric App ID), `GITHUB_APP_CLIENT_SECRET`,
    `GITHUB_APP_PRIVATE_KEY` (PKCS#8), `GITHUB_WEBHOOK_SECRET`, `GITHUB_INGEST_SECRET` and
    `VITE_GITHUB_APP_SLUG`; the firewall rules "GitHub webhook rate limit" (300 per 60 s per IP on `/github/webhook`) and
    "GitHub routes rate limit" (30 per 60 s per IP on `/github/refresh`, `/github/start`,
    `/github/callback` and paths starting `/api/github`);
    then the deploy, and only then installations linked from a workspace's settings. Verify:
    `POST /github/refresh` with no token answers 401 (a 404 means the `/github` rewrite is wrong),
    and a delivery in the App's Recent Deliveries answers 2xx.

## State

Live on `https://punaise.jellycat.fr` since 2026-12-20, with new accounts closed; production
runs `48f846f` since 2026-12-25, on the schema through the migration `column_author_guard`, run from a clean
clone of that commit. Checked on that deployment: the bundle's sha, `/mcp`'s 401 and the security headers;
`POST /github/refresh` with no token answers 401 (the `/github` rewrite reaches `api/github.ts`),
an unsigned `POST /github/webhook` answers 400, and the App receives `check_run` and
`check_suite` events from GitHub Actions (probe 2). Checked on `f6249f5`:
the Supabase `connect-src`, the one slim footer with its sha, `/mcp`'s `resource_metadata`, and no
console error on the sign-in page. Checked on the first deployment (`d18b0e2`): the security headers and the Supabase `connect-src`;
`/legal` and `/privacy` complete; the footer's sha; the sign-in page's closed notice; no console
error; `/mcp` answers 401 with `resource_metadata`, whose JSON names the hosted authorization
server; the function runs in cdg1; the firewall answers 429 past 60 requests a minute while
`/legal` stays 200. On the hosted project: the five migrations, the `drop_password` trigger, a
password refused end to end, GitHub's authorize asking `user:email` only, the site URL and the
redirect list on the domain. MCP end to end on the domain: the debug client discovered the
metadata from the 401, registered, got the owner's consent, listed the workspaces, read his card
and commented on it, the comment stamped "via Punaise deploy check"; the client was then deleted
and its session revoked.

The protected preview deployments stay as they are; no bypass token remains.

## Before opening sign-ups

Not launch blockers while the owner is the only user; each must be settled before `disable_signup`
goes back to false.

- Supabase confirms its DPA covers the free plan, or the project moves to a paid plan with the DPA
  in force (`docs/decisions.md`, "Launch closed").
- The privacy notice's transfers line is revisited to match that answer.
- An EU SMTP provider replaces Supabase's built-in mailer, and joins the processors in
  `docs/privacy.md`.
- Deleting a shared workspace removes the other members' cards and comments without telling them
  or offering them an export first; today every workspace has one member. Before others join,
  decide whether they are warned, can export the workspace, or keep a grace period.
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

## Not verified here

The GitHub App's webhook answering 2xx to a signed delivery (probe: redeliver one
`check_suite.completed` from the App's Recent Deliveries once an installation is linked). The per-repository narrowing of an
organization's installation (probe 3, `docs/plans/github-app.md`).

The DPAs (the owner signs Supabase's; Vercel's is part of its terms). Log retention is 1 day at
both on these plans and the free plan makes no backups (`docs/privacy.md`). The hosted database's locale is en_US.UTF-8, as local, so the not-blank checks behave alike. The Vercel build log prints `TS2688` for the `bun` and `vite/client` type definitions while compiling
`api/mcp.ts`; the build and the function work, and the cause is not looked into yet.
