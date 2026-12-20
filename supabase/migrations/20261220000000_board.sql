-- The board: workspaces, columns, cards, comments, activity, and the MCP grants that
-- limit what an OAuth client may do. Every access rule lives here, in RLS and in the
-- write functions, so the web app and the MCP server hit the same checks.

create schema if not exists private;

-- People, apart from how they sign in: a profile is keyed by auth.users.id whatever the
-- provider (GitHub, magic link, later SAML), so membership never depends on the provider.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  avatar_url text,
  created_at timestamptz not null default now()
);

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'user_name',
      new.raw_user_meta_data ->> 'full_name',
      split_part(new.email, '@', 1),
      'someone'
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);

create type public.member_role as enum ('owner', 'member');

create table public.memberships (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_user on public.memberships (user_id);

create table public.columns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  position integer not null,
  unique (workspace_id, position)
);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  column_id uuid not null references public.columns (id),
  title text not null check (length(title) between 1 and 200),
  description text not null default '',
  -- Fractional ordering inside a column: a move writes one row.
  position double precision not null default extract(epoch from now()),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cards_workspace on public.cards (workspace_id, column_id, position);

-- What every MCP tool and the board's "card" view reads as a comment. `kind = 'handoff'`
-- carries the structured fields a fresh session needs (changed, decided, links, next).
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id),
  client_id uuid,
  client_name text,
  kind text not null default 'note' check (kind in ('note', 'handoff')),
  body text not null check (length(body) between 1 and 20000),
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index comments_card on public.comments (card_id, created_at);

create table public.activity (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  card_id uuid references public.cards (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  client_id uuid,
  client_name text,
  kind text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index activity_card on public.activity (card_id, created_at);

-- What an OAuth client may do, per user and workspace. No row: the client sees nothing
-- of that workspace. Deleting the row revokes it at the next query, whatever tokens the
-- client still holds.
create type public.grant_action as enum ('read', 'create', 'comment', 'move');

create table public.mcp_grants (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id uuid not null,
  client_name text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actions public.grant_action[] not null check (cardinality(actions) > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, client_id, workspace_id)
);

-- The OAuth client behind this request, null for the web app's own session. Supabase's
-- OAuth server puts `client_id` in the access tokens it issues to MCP clients.
create function private.request_client() returns uuid
language sql stable set search_path = '' as $$
  select nullif(auth.jwt() ->> 'client_id', '')::uuid
$$;

create function private.client_name(client uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(c.client_name, 'OAuth client') from auth.oauth_clients c where c.id = client
$$;

create function private.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m where m.workspace_id = ws and m.user_id = auth.uid()
  )
$$;

-- The one access check: the user is a member, and if an OAuth client is acting, the user
-- granted that client this action on this workspace.
create function private.can(ws uuid, action public.grant_action) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(ws) and (
    private.request_client() is null or exists (
      select 1 from public.mcp_grants g
      where g.user_id = auth.uid()
        and g.client_id = private.request_client()
        and g.workspace_id = ws
        and action = any (g.actions)
    )
  )
$$;

create function private.is_web() returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is not null and private.request_client() is null
$$;

-- Writes stamped server-side: who and through which client, never trusted from the body.
create function private.stamp_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.author_id := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id;
  return new;
end $$;

create trigger comments_stamp before insert on public.comments
for each row execute function private.stamp_comment();

create function private.guard_card_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.workspace_id <> old.workspace_id or new.created_by <> old.created_by then
    raise exception 'a card stays in its workspace and keeps its author';
  end if;
  if private.request_client() is not null
     and (new.title <> old.title or new.description <> old.description) then
    raise exception 'an MCP client may move a card or comment on it, not edit it';
  end if;
  new.created_at := old.created_at;
  if new.column_id <> old.column_id and not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this card''s workspace';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger cards_guard before update on public.cards
for each row execute function private.guard_card_update();

create function private.guard_card_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  if not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this workspace';
  end if;
  return new;
end $$;

create trigger cards_guard_insert before insert on public.cards
for each row execute function private.guard_card_insert();

-- The activity log, written by triggers so no path can skip it.
create function private.log(ws uuid, card uuid, kind text, data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  insert into public.activity (workspace_id, card_id, actor_id, client_id, client_name, kind, data)
  values (ws, card, auth.uid(), client,
          case when client is null then null else private.client_name(client) end, kind, data);
end $$;

create function private.log_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, new.id, 'card.created', jsonb_build_object('title', new.title));
  elsif new.column_id <> old.column_id then
    perform private.log(new.workspace_id, new.id, 'card.moved',
      jsonb_build_object('from', old.column_id, 'to', new.column_id));
  elsif new.title <> old.title or new.description <> old.description then
    perform private.log(new.workspace_id, new.id, 'card.edited', '{}');
  elsif new.position <> old.position then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

create trigger cards_log after insert or update on public.cards
for each row execute function private.log_card();

create function private.log_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.log(new.workspace_id, new.card_id, 'comment.added',
    jsonb_build_object('comment_id', new.id, 'kind', new.kind));
  return new;
end $$;

create trigger comments_log after insert on public.comments
for each row execute function private.log_comment();

-- One write path for comments, from the web and from MCP. It runs as the caller, so the
-- card must be visible and the comment allowed by RLS; nothing is returned otherwise.
create function public.add_comment(card uuid, body text, kind text default 'note', data jsonb default '{}')
returns setof public.comments
language sql security invoker set search_path = '' as $$
  insert into public.comments (card_id, workspace_id, body, kind, data)
  select c.id, c.workspace_id, add_comment.body, add_comment.kind, add_comment.data
  from public.cards c where c.id = add_comment.card
  returning *
$$;

-- The consent page's one write: the client gets exactly the workspaces and actions ticked
-- this time, and loses any it held before that are not ticked. Runs as the caller, so the
-- grant policies (web session only, member only) apply.
create function public.set_client_grants(
  client uuid, client_name text, workspaces uuid[], actions public.grant_action[]
) returns void
language sql security invoker set search_path = '' as $$
  delete from public.mcp_grants g
  where g.user_id = auth.uid() and g.client_id = set_client_grants.client
    and g.workspace_id <> all (set_client_grants.workspaces);
  insert into public.mcp_grants (user_id, client_id, client_name, workspace_id, actions)
  select auth.uid(), set_client_grants.client, set_client_grants.client_name, w, set_client_grants.actions
  from unnest(set_client_grants.workspaces) as w
  on conflict (user_id, client_id, workspace_id)
  do update set actions = excluded.actions, client_name = excluded.client_name;
$$;

-- Supabase Auth's password-verification hook: every attempt is refused (config.toml).
create function private.refuse_password_sign_in(event jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'decision', 'reject',
    'message', 'Sign in with GitHub or an email link.',
    'should_logout_user', false
  )
$$;

-- A new workspace gets its owner and the four default columns.
create function private.setup_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.memberships (workspace_id, user_id, role) values (new.id, new.created_by, 'owner');
  insert into public.columns (workspace_id, name, position)
  values (new.id, 'Backlog', 0), (new.id, 'In progress', 1), (new.id, 'Review', 2), (new.id, 'Done', 3);
  return new;
end $$;

create trigger workspaces_setup after insert on public.workspaces
for each row execute function private.setup_workspace();

create function private.stamp_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end $$;

create trigger workspaces_stamp before insert on public.workspaces
for each row execute function private.stamp_workspace();

-- Row-level security: reads go through `can(…, 'read')`, writes through the action they are.
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.memberships enable row level security;
alter table public.columns enable row level security;
alter table public.cards enable row level security;
alter table public.comments enable row level security;
alter table public.activity enable row level security;
alter table public.mcp_grants enable row level security;

create policy "profiles: self or a co-member" on public.profiles for select to authenticated
using (
  id = auth.uid() or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = auth.uid() and theirs.user_id = profiles.id
      and private.can(mine.workspace_id, 'read')
  )
);
create policy "profiles: edit your own on the web" on public.profiles for update to authenticated
using (id = auth.uid() and private.is_web());

-- The creator clause lets `insert … returning` see the row: Postgres checks it before the
-- trigger that adds the owner's membership runs.
create policy "workspaces: read" on public.workspaces for select to authenticated
using (private.can(id, 'read') or (created_by = auth.uid() and private.is_web()));
create policy "workspaces: create on the web" on public.workspaces for insert to authenticated
with check (private.is_web());

create policy "memberships: read" on public.memberships for select to authenticated
using (private.can(workspace_id, 'read'));

create policy "columns: read" on public.columns for select to authenticated
using (private.can(workspace_id, 'read'));

create policy "cards: read" on public.cards for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "cards: create" on public.cards for insert to authenticated
with check (private.can(workspace_id, 'create'));
-- `move` covers updates; the guard trigger narrows a client's update to column and position.
create policy "cards: update" on public.cards for update to authenticated
using (private.can(workspace_id, 'move'));

create policy "comments: read" on public.comments for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "comments: add" on public.comments for insert to authenticated
with check (private.can(workspace_id, 'comment'));

create policy "activity: read" on public.activity for select to authenticated
using (private.can(workspace_id, 'read'));

-- Grants are managed on the web only: a client can never widen its own access.
create policy "grants: read your own on the web" on public.mcp_grants for select to authenticated
using (user_id = auth.uid() and private.is_web());
create policy "grants: give on the web" on public.mcp_grants for insert to authenticated
with check (user_id = auth.uid() and private.is_web() and private.is_member(workspace_id));
create policy "grants: change on the web" on public.mcp_grants for update to authenticated
using (user_id = auth.uid() and private.is_web());
create policy "grants: revoke on the web" on public.mcp_grants for delete to authenticated
using (user_id = auth.uid() and private.is_web());

grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
revoke all on function public.add_comment from public, anon;
grant execute on function public.add_comment to authenticated;
revoke all on function public.set_client_grants from public, anon;
grant execute on function public.set_client_grants to authenticated;
revoke execute on function private.refuse_password_sign_in from authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.refuse_password_sign_in to supabase_auth_admin;
grant execute on all functions in schema private to authenticated;

-- The board reloads when an activity row arrives; Realtime applies the same RLS.
alter publication supabase_realtime add table public.activity;
