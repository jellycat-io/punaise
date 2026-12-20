-- Text a person reads must hold more than whitespace, for any caller, a direct RPC included. The
-- web app and the MCP server trim first; here whitespace is what Postgres's `\S` and the database
-- locale say it is, not quite JavaScript's trim(). btrim() would strip only spaces.
alter table public.comments add constraint comments_body_not_blank check (body ~ '\S');
alter table public.cards add constraint cards_title_not_blank check (title ~ '\S');
alter table public.workspaces add constraint workspaces_name_not_blank check (name ~ '\S');
alter table public.columns add constraint columns_name_not_blank check (name ~ '\S');
