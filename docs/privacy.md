# Personal data

What Punaise keeps about a person, where, why and for how long. The public version is the privacy
notice at `/privacy` (`src/features/legal/`), in both languages: a change here changes the notice too.
The publisher's identity, there and on `/legal`, comes from the build environment.

## What is kept

| Data | Where | Why (GDPR basis) | How long |
| --- | --- | --- | --- |
| Email, sign-in providers, sign-in times, the IP address and browser of each open session | Supabase Auth (`auth.users`, `auth.identities`, `auth.sessions`) | sign-in (contract) | until the account is deleted; a session's IP address and browser until that session ends |
| Display name, avatar URL (from GitHub, or the email's local part) | `profiles` | show who wrote what (contract) | until the account is deleted |
| Workspaces (and the MCP client that opened one), memberships, columns, labels and milestones (who made each), cards (with their priority, due date, block reason and assignee), comments, handoffs, GitHub links, dependencies between cards (who linked them, through which client, when), checklist items and acceptance criteria (a met criterion's evidence: a note and a link) | `workspaces`, `memberships`, `columns`, `labels`, `card_labels`, `milestones`, `cards`, `comments`, `card_links`, `card_dependencies`, `checklist_items` | the service (contract) | until deleted; see deletion below |
| Card claims: who holds a card, through which client, since when and until when | `card_claims` | keep two sessions off the same card, and show the workspace's members when the client holding it was last active (contract) | until released or taken over, or the person leaves its workspace; an expired one, already shown to no one, until the next `next_card` in its workspace, a new claim on the card, or the card's archive or move to the done column; and with the card or the account |
| Token counts per claim and model, only with the `report_usage` grant. Members read them by card, never by person; the claim activity can still identify one. A claim made with the grant that never reports leaves its start and end, until the person's next such claim | `claim_usage`, `claim_usage_models` | show what a card cost at least, where the person turned it on (contract) | as long as the card, or until the person deletes them; after the account is deleted, with no person or client |
| Activity: who changed what, through which client | `activity` | attribution, a rule of the project (contract) | as long as its workspace |
| Notifications: the activity rows about cards the person created or is assigned (each row names the card's author and assignee at the time), and which they have read | `activity`, `notification_marks`, `notification_reads` | show what others and the person's own MCP clients did to their cards (contract) | the rows as long as their workspace; the read state until the account is deleted |
| MCP client grants and client names, on a workspace and on the account | `mcp_grants`, `mcp_account_grants`, Supabase's `auth.oauth_*` | enforce what each client may do (contract) | until revoked or the account is deleted |
| When each MCP client was last used (to within five minutes), readable by its person only, on the web | `client_use` | tell the person's clients apart on Connections (contract) | until the client is revoked or the account is deleted |
| Grant history: each grant given, changed or removed, on a workspace or on the account, those a client got in a workspace it opened included, with the client's and workspace's names | `grant_audit`, readable by its person only, on the web | the person's record of what they allowed (contract) | until the account is deleted |
| Auth audit rows (actions, email) | `auth.audit_log_entries` | security (legitimate interest) | until the account is deleted |
| Auth logs with IP addresses | Supabase's platform logs | security (legitimate interest) | 1 day on the free plan (API, database and auth audit logs, supabase.com/pricing) |
| MCP request log: user id, client id, tool, timing, and a refused call's error message, which can quote what the caller sent, and name members, columns, labels, milestones, card titles or criteria | Vercel's function logs (`server/mcp.ts` writes one line per request and tool call) | security, debugging (legitimate interest) | 1 day on Pro (vercel.com/docs/logs/runtime) |
| The GitHub App's installations: id, account login and type, repositories (id and name); which workspace owner linked each, which of its repositories each workspace reads, when | `github_installations`, `github_installation_repos`, `workspace_github_installations`, `workspace_github_repos` | show live pull request status where an owner chose (contract) | the installation, its account and repositories until it is uninstalled on GitHub (also kept for installations a linking person reached but did not link); which workspace reads which repository, until the owner drops it, the repository leaves the installation, the installation is unlinked, or the person who linked it leaves the workspace or deletes their account |
| A repository name a workspace's links use that GitHub did not lead to a repository it reads (no person) | `github_name_misses` | not asking GitHub about it again within the hour (legitimate interest: the App's shared rate limit) | an hour's use; the row until the workspace reads a new repository or is deleted |
| Pull request state and check counts (no title, no people) for linked pull requests; a pull request GitHub could not find, for ten minutes | `github_pr_status`, `github_pr_missing` | the live status on cards (contract) | until no link or installation needs it; a miss for a day |
| A linking in progress: its workspace, the owner, and what GitHub showed them | `github_link_requests` | let the owner pick what to link (contract) | until linked, cancelled or replaced by the owner's next linking before GitHub answered; one left past its 10 minutes goes at the next linking on Punaise |
| Webhook delivery ids and event names | `github_deliveries` | refuse replays (legitimate interest) | 7 days, then until a later delivery prunes them |
| Which card's status changed, for the live reload | `github_card_signals` | keep open boards current (contract) | 1 hour, then until a later one prunes them |
| GitHub App log lines: route, event, installation, repository and pull request numbers, delivery id, workspace or card id | Vercel's function logs (`server/github.ts`) | security, debugging (legitimate interest) | 1 day on Pro |
| Session, the one-time code of a sign-in in progress, theme, language (`punaise.lang`, once picked), whether the sidebar is open (`punaise.sidebar`), whether single-key shortcuts are on (`punaise.single-key-shortcuts`), and the workspace last opened, per user id (`punaise.lastWorkspace.<user id>`), which `/` opens, and whether the offer to convert labels into milestones was closed (`punaise.milestone-offer.<workspace id>`); that a new version reloaded the page (`punaise.chunk-reload`) | the browser's local storage, and the tab's session storage for the last; the session's tokens go to Supabase with each request, the rest is never sent | needed for the app to work as the person set it (no consent needed: CNIL's exemption for strictly necessary storage) | the session until sign-out; the last workspace until the account is deleted in this browser, or cleared; the sign-in code until the sign-in ends or sign-out; the reload mark until the page renders or the tab closes; the rest until cleared |
| A linking's id, while an owner links the GitHub App | the cookie `__Host-punaise-github` (`HttpOnly`), sent only to Punaise | tie GitHub's answer to the browser that asked (strictly necessary, no consent needed) | 10 minutes, cleared by the callback |
| Supabase's security cookie, `__cf_bm`, set by Cloudflare in front of it | a cookie on `supabase.co`, not on Punaise's domain | Supabase's protection against robots | 30 minutes |

No analytics, no advertising, no third-party scripts (the Content-Security-Policy allows only the
site and Supabase, and images from GitHub's avatar host).

## Export and deletion

The account page (`/account`) exports what the database holds about the person, as one
JSON file (`export_my_data()`): the account with its sign-in metadata, identities (the GitHub
profile included) and sessions (IP address and browser), the profile, memberships, and every column, card,
comment, GitHub link, label, label put on a card, milestone, dependency, checklist item, activity row and grant they wrote, the cards assigned to them (id, title
and workspace), the activity rows that name them: an assignment someone else made, an
ownership handed to them, and every notification in the workspaces they still belong to, with their read marker and the items they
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

The export holds the caller's own token counts. `delete_my_usage()` removes them, in every workspace,
and closes their claims to further reports; the account page offers it. Account deletion clears
`user_id` and `client_id` and keeps the tokens with the card.

A workspace owner can also delete one workspace from its settings page: its columns, cards,
comments, links, activity, memberships and MCP grants go at once, for every member, with no copy
kept.

Not covered by the export: provider logs (Supabase, Vercel), Supabase Auth's audit rows, its record of
OAuth consents, and a GitHub linking in progress. The person can ask the publisher for them. The free plan makes no backups (supabase.com/pricing), so a deletion is final; a paid plan would add
backups that keep deleted data until they expire (7 days on Pro), and this file and the notice would
change with it.

## Processors

| Processor | Role | Where, and what is left |
| --- | --- | --- |
| Supabase Pte. Ltd. (Singapore; its terms name it as the contracting entity) | database, authentication, OAuth server, sign-in emails | eu-west-3 (Paris). Its processing agreement leaves out the free plan (below). Sign-in emails use its built-in mailer; an EU provider replaces it before sign-ups open, and joins this table |
| Vercel Inc. | hosting of the site and of the MCP function | functions in `cdg1` (Paris). Its processing agreement is part of its terms |
| GitHub, Inc. | identity provider, only for people who sign in with GitHub | no repository scope; GitHub is the person's own provider, not a processor of Punaise's data beyond the sign-in |
| GitHub, Inc. (the GitHub App) | the source of the pull request state and checks an installer grants through the App, read with tokens that never leave the function; linking reads which installations and repositories the owner reaches, with a token used once and revoked | not a processor: Punaise reads data the installer controls on GitHub, and stores only what the table above says |

Wherever a member with a GitHub picture is shown, it comes straight from
`avatars.githubusercontent.com`, so the page sends the visitor's IP address and browser details to GitHub (with no referrer:
`referrerpolicy="no-referrer"`); a member who signed in by email shows as initials, which send nothing.

Vercel and GitHub are US companies and Supabase a Singapore one: transfers to Vercel rely on the
standard contractual clauses in its processing agreement (DPA). Supabase's terms leave the free tier
outside its own, so sign-ups stay closed until Supabase confirms coverage or the project moves to a
paid plan (`docs/decisions.md`, "Personal data and legal"). EU regions keep the data at rest in the
EU but do not remove the transfer question for support access.

## Still open

- Whether a processing agreement is in force with each processor (`docs/decisions.md`, "Still open").
- Retention follows the plans: Supabase free and Vercel Pro, as checked on 2026-12-20.
- Token counts, before anyone but the owner is offered them, are for a lawyer: whether the contract is
  enough or they need consent; whether an employer asking staff to tick the box is employee monitoring,
  with prior information and, in France, the works council; and whether tokens left on a card after an
  account is deleted are anonymous when one person claimed it and the activity remains, since
  `claim_usage.claim_id` still matches that activity row, whose person is gone.
- A record of processing activities (GDPR article 30) is expected of the publisher. This file is a
  start, not that record.
