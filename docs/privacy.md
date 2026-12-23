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
| Workspaces, memberships, cards (with their priority, due date, block reason and assignee), comments, handoffs, GitHub links, dependencies between cards (who linked them, through which client, when), checklist items and acceptance criteria (a met criterion's evidence: a note and a link) | `workspaces`, `memberships`, `cards`, `comments`, `card_links`, `card_dependencies`, `checklist_items` | the service (contract) | until deleted; see deletion below |
| Card claims: who holds a card, through which client, since when and until when | `card_claims` | keep two sessions off the same card (contract) | until released or taken over, or the person leaves its workspace; an expired one, already shown to no one, until the next `next_card` in its workspace, a new claim on the card, or the card's archive or move to the done column; and with the card or the account |
| Activity: who changed what, through which client | `activity` | attribution, a rule of the project (contract) | as long as its workspace |
| Notifications: the activity rows about cards the person created or is assigned (each row names the card's author and assignee at the time), and which they have read | `activity`, `notification_marks`, `notification_reads` | show what others and the person's own MCP clients did to their cards (contract) | the rows as long as their workspace; the read state until the account is deleted |
| MCP client grants and client names | `mcp_grants`, Supabase's `auth.oauth_*` | enforce what each client may do (contract) | until revoked or the account is deleted |
| When each MCP client was last used (to within five minutes), readable by its person only, on the web | `client_use` | tell the person's clients apart on Connections (contract) | until the client is revoked or the account is deleted |
| Grant history: each grant given, changed or removed, with the client's and workspace's names | `grant_audit`, readable by its person only, on the web | the person's record of what they allowed (contract) | until the account is deleted |
| Auth audit rows (actions, email) | `auth.audit_log_entries` | security (legitimate interest) | until the account is deleted |
| Auth logs with IP addresses | Supabase's platform logs | security (legitimate interest) | 1 day on the free plan (API, database and auth audit logs, supabase.com/pricing) |
| MCP request log: user id, client id, tool, timing | Vercel's function logs (`server/mcp.ts` writes one line per request and tool call) | security, debugging (legitimate interest) | 1 day on Pro (vercel.com/docs/logs/runtime) |
| Session, theme, and whether the sidebar is open (`punaise.sidebar`) | the browser's local storage; the session's tokens go to Supabase with each request, the theme and the sidebar state are never sent | needed for the app to work as the person set it (no consent needed: CNIL's exemption for strictly necessary storage) | the session until sign-out; the theme and the sidebar until cleared |

No analytics, no advertising, no third-party scripts (the Content-Security-Policy allows only the
site and Supabase).

## Export and deletion

The account page (`/account`) exports everything the database holds about the person, as one
JSON file (`export_my_data()`): the account with its sign-in metadata, identities (the GitHub
profile included) and sessions (IP address and browser), the profile, memberships, and every card,
comment, GitHub link, label, label put on a card, milestone, dependency, checklist item, activity row and grant they wrote, the cards assigned to them (id, title
and workspace), the activity rows that name them: an assignment someone else made, an
ownership handed to them, and every notification, with their read marker and the items they
opened, their grant history, when each of their clients was last used, and their claims. It deletes the account (`delete_my_account()`). Both
refuse an MCP client's token. Deleting:

- removes every workspace the person alone belongs to, with its cards, comments, links and activity;
- in a workspace shared with others, keeps their cards, comments, links, labels, milestones, dependencies and checklist items with no author ("a deleted
  user"), makes the longest-standing other member the owner if the person owned it, and logs both
  in the workspace's activity;
- unassigns the person from every card left, quietly (no activity row, the card's last change
  unchanged), and removes their id from the activity's assignment and ownership rows;
- deletes Supabase Auth's audit rows about the person (they carry the email and have no foreign
  key to cascade through);
- deletes the auth user, which ends every session and removes the profile, memberships, grants,
  clients' last use, claims and notification read state; activity rows that named the person as a card's author or assignee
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
