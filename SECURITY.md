# Security

## Reporting a vulnerability

Please report a vulnerability privately, never in a public issue or pull request.

- **Email:** _[the owner's security contact: not chosen yet]_

Say what you found, how to reproduce it, and what it exposes. You get an answer once the report
is read, and credit in the fix if you want it.

## Scope

- The web app and its access rules: Postgres row-level security and triggers in
  `supabase/migrations/`.
- The MCP server (`server/mcp.ts`) and its OAuth flow through Supabase Auth (`docs/auth.md`).

Punaise is not deployed yet; only the `main` branch is maintained. Reports about Supabase,
Vercel or GitHub themselves go to those vendors.
