# Debugging an MCP request end to end

The path of one `comment_on_card` call, and where to look at each hop.

```
MCP client ──POST /mcp, Bearer token──▶ MCP server (server/mcp.ts)
                                          │ getUser(token) ─▶ Supabase Auth   (token valid? session alive?)
                                          │ decode client_id                  (an OAuth client, not the web?)
                                          ▼
                                   tool handler ─▶ PostgREST, with the same token
                                                     ▼
                                              Postgres: RLS private.can(...)  (member? grant for this action?)
                                                        triggers: stamp author + client, write activity
                                                     ▼
                                              Realtime: activity INSERT ─▶ the open board reloads
```

## 1. Run everything locally

```bash
supabase start          # Postgres, Auth with the OAuth server, Realtime, Mailpit
bun run mcp             # MCP server on 127.0.0.1:8787, one log line per request and tool call
bun run dev             # the board on 127.0.0.1:5199
```

Magic-link emails land in Mailpit at http://127.0.0.1:54324.

## 2. Drive it with the debugging client

`scripts/mcp-client.ts` runs the MCP SDK's own OAuth flow, the one Claude Code uses, and prints
every HTTP hop:

```bash
bun scripts/mcp-client.ts call read_card '{"card":"<card link>"}'
```

A first run shows the whole discovery:

```
[http] POST /mcp -> 401  www-authenticate: Bearer … resource_metadata=".../oauth-protected-resource/mcp"
[http] GET  /.well-known/oauth-protected-resource/mcp -> 200
[http] GET  <supabase>/.well-known/oauth-authorization-server/auth/v1 -> 404   (expected: path-inserted form)
[http] GET  <supabase>/.well-known/openid-configuration/auth/v1 -> 404         (expected)
[http] GET  <supabase>/auth/v1/.well-known/openid-configuration -> 200         (the one Supabase serves)
[http] POST <supabase>/auth/v1/oauth/clients/register -> 201
[auth] open this in a browser to authorize: …
```

Open the URL, consent, and the run finishes (`oauth/token -> 200`, then `POST /mcp -> 200`).
Tokens stay in `.cache/mcp-client.json`; `bun scripts/mcp-client.ts reset` starts over.
`MCP_CLIENT_NAME="Codex test"` registers a second, separate client.

## 3. Read each hop

| Symptom | Where | Meaning |
| --- | --- | --- |
| `401 no bearer token` | MCP log | The client has not authorized yet. Normal on first connect. |
| `401 token refused by Supabase Auth` | MCP log | Expired token or ended session (revoked consent). The client should refresh or re-authorize. |
| `401 not an OAuth client token` | MCP log | A web-session JWT was used. Authorize the client through the flow. |
| `tool … error "…: not found, or not granted"` | MCP log | RLS hid the row: no grant for this workspace, or not a member. |
| `tool … error "…violates row-level security"` | MCP log | The grant lacks this action (comment, manage_cards, create). |
| `authorization not found` on approve | browser console | The consent page approved without first reading the details. |

Decode a token's claims (no secret needed) to see `sub`, `client_id` and `exp`:

```bash
bun -e 'const t=JSON.parse(require("fs").readFileSync(".cache/mcp-client.json","utf8")).tokens.access_token; console.log(JSON.parse(Buffer.from(t.split(".")[1],"base64url")))'
```

## 4. Look at the database

Studio at http://127.0.0.1:54323, or SQL:

```bash
supabase db query "select kind, client_name, created_at from activity order by id desc limit 5"
supabase db query "select client_name, workspace_id, actions from mcp_grants"
```

`supabase db query` targets the local stack unless given `--remote`. It runs one statement at a
time, so it cannot hold the transaction below.

To replay a query exactly as a client would, set its claims in a transaction. Run it with the
`psql` inside the database container (`docker exec -it supabase_db_punaise psql -U postgres`),
or with a local one (`brew install libpq`; it is keg-only, so add `$(brew --prefix libpq)/bin` to
`PATH`, then `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres`):

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"<user id>","client_id":"<client id>","role":"authenticated"}', true);
select private.can('<workspace id>', 'comment');
select id, title from cards;
rollback;
```

## 5. The automated version

`bun run test:db` runs the whole flow headlessly against local Supabase (registration, consent,
token, MCP calls, isolation between workspaces and users, revocation): see
`tests/integration/mcp.test.ts`.
