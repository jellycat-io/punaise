# Personal data

What Punaise keeps about a person, where, why and for how long. The public version is the
privacy notice at `/privacy` (`src/features/legal/privacy-notice.tsx`); the publisher's identity
for it and for the legal notice at `/legal` comes from the build environment through
`src/features/legal/publisher.ts`. Keep the three in step.

## What is kept

| Data | Where | Why (GDPR basis) | How long |
| --- | --- | --- | --- |
| Email, sign-in providers, sign-in times | Supabase Auth (`auth.users`, `auth.identities`) | sign-in (contract) | until the account is deleted |
| Display name, avatar URL (from GitHub, or the email's local part) | `profiles` | show who wrote what (contract) | until the account is deleted |
| Workspaces, memberships, columns (who made each), cards (with their priority, due date, block reason and assignee), comments, handoffs, GitHub links, dependencies between cards (who linked them, through which client, when), checklist items and acceptance criteria (a met criterion's evidence: a note and a link) | `workspaces`, `memberships`, `columns`, `cards`, `comments`, `card_links`, `card_dependencies`, `checklist_items` | the service (contract) | until deleted; see deletion below |
| Card claims: who holds a card, through which client, since when and until when | `card_claims` | keep two sessions off the same card, and show the workspace's members when the client holding it was last active (contract) | until released or taken over, or the person leaves its workspace; an expired one, already shown to no one, until the next `next_card` in its workspace, a new claim on the card, or the card's archive or move to the done column; and with the card or the account |
| Activity: who changed what, through which client | `activity` | attribution, a rule of the project (contract) | as long as its workspace |
| Notifications: the activity rows about cards the person created or is assigned (each row names the card's author and assignee at the time), and which they have read | `activity`, `notification_marks`, `notification_reads` | show what others and the person's own MCP clients did to their cards (contract) | the rows as long as their workspace; the read state until the account is deleted |
| MCP client grants and client names | `mcp_grants`, Supabase's `auth.oauth_*` | enforce what each client may do (contract) | until revoked or the account is deleted |
| When each MCP client was last used (to within five minutes), readable by its person only, on the web | `client_use` | tell the person's clients apart on Connections (contract) | until the client is revoked or the account is deleted |
| Grant history: each grant given, changed or removed, with the client's and workspace's names | `grant_audit`, readable by its person only, on the web | the person's record of what they allowed (contract) | until the account is deleted |
| Auth audit rows (actions, email) | `auth.audit_log_entries` | security (legitimate interest) | until the account is deleted |
| Auth logs with IP addresses | Supabase's platform logs | security (legitimate interest) | 1 day on the free plan (API, database and auth audit logs, supabase.com/pricing) |
| MCP request log: user id, client id, tool, timing | Vercel's function logs (`server/mcp.ts` writes one line per request and tool call) | security, debugging (legitimate interest) | 1 day on Pro (vercel.com/docs/logs/runtime) |
| The GitHub App's installations: id, account login and type, repositories (id and name); which workspace owner linked each, which of its repositories each workspace reads, when | `github_installations`, `github_installation_repos`, `workspace_github_installations`, `workspace_github_repos` | show live pull request status where an owner chose (contract) | the installation, its account and repositories until it is uninstalled on GitHub (also kept for installations a linking person reached but did not link); which workspace reads which repository, until the owner drops it, the repository leaves the installation, the installation is unlinked, or the person who linked it leaves the workspace or deletes their account |
| A repository name a workspace's links use that GitHub did not lead to a repository it reads (no person) | `github_name_misses` | not asking GitHub about it again within the hour (legitimate interest: the App's shared rate limit) | an hour's use; the row until the workspace reads a new repository or is deleted |
| Pull request state and check counts (no title, no people) for linked pull requests; a pull request GitHub could not find, for ten minutes | `github_pr_status`, `github_pr_missing` | the live status on cards (contract) | until no link or installation needs it; a miss for a day |
| A linking in progress: its workspace, the owner, and what GitHub showed them | `github_link_requests` | let the owner pick what to link (contract) | until linked, cancelled or replaced by the owner's next linking before GitHub answered; one left past its 10 minutes goes at the next linking on Punaise |
| Webhook delivery ids and event names | `github_deliveries` | refuse replays (legitimate interest) | 7 days |
| Which card's status changed, for the live reload | `github_card_signals` | keep open boards current (contract) | 1 hour |
| GitHub App log lines: route, event, repository and pull request numbers, delivery id, workspace or card id | Vercel's function logs (`server/github.ts`) | security, debugging (legitimate interest) | 1 day on Pro |
| Session, theme, language (`punaise.lang`, once picked), whether the sidebar is open (`punaise.sidebar`), whether single-key shortcuts are on (`punaise.single-key-shortcuts`), and the workspace last opened, per user id (`punaise.lastWorkspace.<user id>`), which `/` opens | the browser's local storage; the session's tokens go to Supabase with each request, the rest is never sent | needed for the app to work as the person set it (no consent needed: CNIL's exemption for strictly necessary storage) | the session until sign-out; the last workspace until the account is deleted in this browser, or cleared; the rest until cleared |
| A linking's id, while an owner links the GitHub App | the cookie `__Host-punaise-github` (`HttpOnly`), sent only to Punaise | tie GitHub's answer to the browser that asked (strictly necessary, no consent needed) | 10 minutes, cleared by the callback |

No analytics, no advertising, no third-party scripts (the Content-Security-Policy allows only the
site and Supabase).

## Export and deletion

The account page (`/account`) exports everything the database holds about the person, as one
JSON file (`export_my_data()`): the account with its sign-in metadata, identities (the GitHub
profile included) and sessions (IP address and browser), the profile, memberships, and every column, card,
comment, GitHub link, label, label put on a card, milestone, dependency, checklist item, activity row and grant they wrote, the cards assigned to them (id, title
and workspace), the activity rows that name them: an assignment someone else made, an
ownership handed to them, and every notification, with their read marker and the items they
opened, their grant history, when each of their clients was last used, their claims, and the GitHub App installations they linked (workspace, account, repositories, when). It deletes the account (`delete_my_account()`). Both
refuse an MCP client's token. Deleting:

- removes every workspace the person alone belongs to, with its cards, comments, links and activity;
- in a workspace shared with others, keeps their columns, cards, comments, links, labels, milestones, dependencies and checklist items with no author ("a deleted
  user"), makes the longest-standing other member the owner if the person owned it, and logs both
  in the workspace's activity;
- unassigns the person from every card left, quietly (no activity row, the card's last change
  unchanged), and removes their id from the activity's assignment and ownership rows;
- deletes Supabase Auth's audit rows about the person (they carry the email and have no foreign
  key to cascade through);
- deletes the auth user, which ends every session and removes the profile, memberships, grants,
  clients' last use, claims, notification read state and the GitHub App installations they linked
  (leaving a workspace removes those too, with an activity row); activity rows that named the person as a card's author or assignee
  keep no id, nor do the rows of a claim of theirs released or taken over by someone else.

A workspace owner can also delete one workspace from its settings page: its columns, cards,
comments, links, activity, memberships and MCP grants go at once, for every member, with no copy
kept.

Not covered by the export: provider logs (Supabase, Vercel), which the person can ask the publisher
for. The free plan makes no backups (supabase.com/pricing), so a deletion is final; a paid plan would add
backups that keep deleted data until they expire (7 days on Pro), and this file and the notice would
change with it.

## Processors

| Processor | Role | To do before the first deploy |
| --- | --- | --- |
| Supabase Pte. Ltd. (Singapore; its terms name it as the contracting entity) | database, authentication, OAuth server, sign-in emails | project `punaise` in eu-west-3 (Paris), done; sign its DPA; set a custom SMTP sender before anyone but the owner is invited (the built-in one is for testing), which adds that email provider here |
| Vercel Inc. | hosting of the site and of the MCP function | function region `cdg1` (Paris), done; sign its DPA |
| GitHub, Inc. | identity provider, only for people who sign in with GitHub | no repository scope; GitHub is the person's own provider, not a processor of Punaise's data beyond the sign-in |
| GitHub, Inc. (the GitHub App) | the source of the pull request state and checks an installer grants through the App, read with tokens that never leave the function; linking reads which installations and repositories the owner reaches, with a token used once and revoked | not a processor: Punaise reads data the installer controls on GitHub, and stores only what the table above says |

The header shows a GitHub user's avatar straight from `avatars.githubusercontent.com`, so each
page load sends the visitor's IP address and browser details to GitHub (with no referrer:
`referrerpolicy="no-referrer"`); people who sign in by email get initials and send nothing.

Vercel and GitHub are US companies and Supabase a Singapore one: transfers to Vercel rely on the
standard contractual clauses in its DPA, which is part of its terms. Supabase's terms leave the free tier outside its DPA (`docs/decisions.md`, "Launch closed"), so
sign-ups stay closed, and only the owner's own account is processed, until Supabase confirms
coverage or the project moves to a paid plan. EU regions keep the data
at rest in the EU but do not remove the transfer question for support access.

## Open

- The publisher's identity and contact: Vercel's production environment, the owner's values.
- Retention changes with the plan: Supabase free and Vercel Pro today (checked 2026-12-20).
- A record of processing activities (GDPR article 30) is expected of the publisher; this file is a
  start, not that record.
