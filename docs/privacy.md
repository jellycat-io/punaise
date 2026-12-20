# Personal data

What Punaise keeps about a person, where, why and for how long. The public version is the
privacy notice at `/privacy` (`src/features/legal/privacy-notice.tsx`); the publisher's identity
for it and for the legal notice at `/legal` is filled in `src/features/legal/publisher.ts`. Keep
the three in step.

## What is kept

| Data | Where | Why (GDPR basis) | How long |
| --- | --- | --- | --- |
| Email, sign-in providers, sign-in times | Supabase Auth (`auth.users`, `auth.identities`) | sign-in (contract) | until the account is deleted |
| Display name, avatar URL (from GitHub, or the email's local part) | `profiles` | show who wrote what (contract) | until the account is deleted |
| Workspaces, memberships, cards, comments, handoffs, GitHub links | `workspaces`, `memberships`, `cards`, `comments`, `card_links` | the service (contract) | until deleted; see deletion below |
| Activity: who changed what, through which client | `activity` | attribution, a rule of the project (contract) | as long as its workspace |
| MCP client grants and client names | `mcp_grants`, Supabase's `auth.oauth_*` | enforce what each client may do (contract) | until revoked or the account is deleted |
| Auth audit rows (actions, email) | `auth.audit_log_entries` | security (legitimate interest) | until the account is deleted |
| Auth logs with IP addresses | Supabase's platform logs | security (legitimate interest) | Supabase's retention for the plan: not verified |
| MCP request log: user id, client id, tool, timing | Vercel's function logs (`server/mcp.ts` writes one line per request and tool call) | security, debugging (legitimate interest) | Vercel's retention for the plan: not verified |
| Session, theme, and whether the sidebar is open (`punaise.sidebar`) | the browser's local storage; the session's tokens go to Supabase with each request, the theme and the sidebar state are never sent | needed for the app to work as the person set it (no consent needed: CNIL's exemption for strictly necessary storage) | the session until sign-out; the theme and the sidebar until cleared |

No analytics, no advertising, no third-party scripts (the Content-Security-Policy allows only the
site and Supabase).

## Export and deletion

The account page (`/account`) exports everything the database holds about the person, as one
JSON file (`export_my_data()`): the account with its sign-in metadata, identities (the GitHub
profile included) and sessions (IP address and browser), the profile, memberships, and every card,
comment, GitHub link, activity row and grant they wrote. It deletes the account (`delete_my_account()`). Both
refuse an MCP client's token. Deleting:

- removes every workspace the person alone belongs to, with its cards, comments, links and activity;
- in a workspace shared with others, keeps their cards, comments and links with no author ("a deleted
  user"), makes the longest-standing other member the owner if the person owned it, and logs both
  in the workspace's activity;
- deletes Supabase Auth's audit rows about the person (they carry the email and have no foreign
  key to cascade through);
- deletes the auth user, which ends every session and removes the profile, memberships and grants.

Not covered by the export: provider logs (Supabase, Vercel), which the person can ask the publisher
for. Backups keep deleted data until they expire: Supabase's backup retention for the plan, not
verified.

## Processors

| Processor | Role | To do before the first deploy |
| --- | --- | --- |
| Supabase Inc. | database, authentication, OAuth server, sign-in emails | create the project in an EU region; sign its DPA; set a custom SMTP sender for production (the built-in one is for testing), which adds that email provider here |
| Vercel Inc. | hosting of the site and of the MCP function | set the function region to an EU one; sign its DPA |
| GitHub, Inc. | identity provider, only for people who sign in with GitHub | no repository scope; GitHub is the person's own provider, not a processor of Punaise's data beyond the sign-in |

The header shows a GitHub user's avatar straight from `avatars.githubusercontent.com`, so each
page load sends the visitor's IP address and browser details to GitHub (with no referrer:
`referrerpolicy="no-referrer"`); people who sign in by email get initials and send nothing.

All three are US companies: transfers rely on the EU–US Data Privacy Framework or the standard
contractual clauses in each DPA (to confirm per provider, not verified). EU regions keep the data
at rest in the EU but do not remove the transfer question for support access.

## Open

- The publisher's identity and contact (`publisher.ts`): the owner's to fill.
- Log and backup retention per provider and plan: read each provider's terms once the plans are chosen.
- A record of processing activities (GDPR article 30) is expected of the publisher; this file is a
  start, not that record.
