# Security

## Reporting a vulnerability

Report it privately through GitHub, never in a public issue or pull request:
[report a vulnerability](https://github.com/jellycat-io/punaise/security/advisories/new).

Say what you found, how to reproduce it and what it exposes. You get an answer once the report is
read, and credit in the fix if you want it.

Test on a local copy (the README says how to run one), with accounts and data of your own. Please
don't load-test the live site or try to reach anyone else's data.

## What is covered

Punaise is live at https://punaise.jellycat.fr. The deployed version and the `main` branch are
maintained; older versions are not.

- The web app, and its access rules in Postgres (`supabase/migrations/`).
- The MCP server (`server/mcp.ts`) and its OAuth flow through Supabase Auth.
- The GitHub App's webhook, linking and refresh (`server/github*.ts`).
- The Claude Code plugin (`plugins/punaise/`).

`docs/auth.md` explains who can reach what. Reports about Supabase, Vercel or GitHub themselves go to
those companies.
