-- An MCP client opens workspaces with a permission its person gives for their account, and renames
-- them or sets their repository with the `manage_workspace` grant. Deleting one stays the web's
-- (docs/auth.md).

create type public.account_action as enum ('create_workspaces');

-- What a client may do on the person's account, outside any workspace. No row, no permission.
create table public.mcp_account_grants (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id uuid not null,
  client_name text not null,
  action public.account_action not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id, action)
);

-- No update policy: a permission is given or removed, never changed.
alter table public.mcp_account_grants enable row level security;
create policy "account grants: read your own on the web" on public.mcp_account_grants for select to authenticated
using (user_id = auth.uid() and private.is_web());
create policy "account grants: give on the web" on public.mcp_account_grants for insert to authenticated
with check (user_id = auth.uid() and private.is_web());
create policy "account grants: revoke on the web" on public.mcp_account_grants for delete to authenticated
using (user_id = auth.uid() and private.is_web());
-- Said here rather than left to the project's default privileges, which decide differently from one
-- project to the next whether a new table is open to the API.
revoke all on public.mcp_account_grants from public, anon, authenticated;
grant select, insert, delete on public.mcp_account_grants to authenticated;

-- The client's name is Supabase's record of it, never the request's, as on `mcp_grants`.
create function private.guard_account_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  new.client_name := private.client_name(new.client_id);
  if new.client_name is null then
    raise exception 'that client no longer exists';
  end if;
  return new;
end $$;
create trigger mcp_account_grants_guard before insert on public.mcp_account_grants
for each row execute function private.guard_account_grant();

-- The grant audit holds both kinds: each row names a workspace or an account permission.
-- `grant.given_on_creation` is the access a client got in a workspace it opened, which the person
-- did not tick for that workspace.
alter table public.grant_audit
  alter column workspace_name drop not null,
  add column account_action public.account_action,
  add constraint grant_audit_one_subject check ((workspace_name is null) <> (account_action is null)),
  drop constraint grant_audit_kind_check,
  add constraint grant_audit_kind_check
    check (kind in ('grant.given', 'grant.changed', 'grant.removed', 'grant.given_on_creation'));

-- Nothing is logged when the account itself is going, as for `mcp_grants`.
create function private.log_account_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  g public.mcp_account_grants := coalesce(new, old);
begin
  if exists (select 1 from public.profiles p where p.id = g.user_id) then
    insert into public.grant_audit (user_id, client_id, client_name, account_action, kind)
    values (g.user_id, g.client_id, g.client_name, g.action,
            case tg_op when 'INSERT' then 'grant.given' else 'grant.removed' end);
  end if;
  return null;
end $$;
create trigger mcp_account_grants_log after insert or delete on public.mcp_account_grants
for each row execute function private.log_account_grant();

-- As before, and a grant written in a client's own request is `grant.given_on_creation`: only
-- `private.setup_workspace` writes one there.
create or replace function private.log_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  g public.mcp_grants := coalesce(new, old);
  ws_name text;
begin
  select w.name into ws_name from public.workspaces w where w.id = g.workspace_id;
  if ws_name is null or not exists (select 1 from public.profiles p where p.id = g.user_id) then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.actions @> old.actions and old.actions @> new.actions then
    return null;
  end if;
  insert into public.grant_audit (user_id, client_id, client_name, workspace_id, workspace_name, kind, actions, previous)
  values (g.user_id, g.client_id, g.client_name, g.workspace_id, ws_name,
          case when tg_op = 'INSERT' and private.request_client() is not null then 'grant.given_on_creation'
               when tg_op = 'INSERT' then 'grant.given'
               when tg_op = 'UPDATE' then 'grant.changed'
               else 'grant.removed' end,
          case when tg_op = 'DELETE' then '{}' else new.actions end,
          case when tg_op = 'INSERT' then '{}' else old.actions end);
  return null;
end $$;

-- Which client opened the workspace; null on the web.
alter table public.workspaces add column client_id uuid, add column client_name text;

-- Whether `client` holds the caller's permission to create workspaces, its row held until the
-- transaction ends. Whatever gives, edits or revokes a client's access takes this row first, then
-- its `mcp_grants`: it waits for a creation in flight and sees the grant that creation wrote.
-- Runs as the owner because a row lock needs an update policy, and the table has none.
create function private.hold_create_permission(client uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.mcp_account_grants g
  where g.user_id = auth.uid() and g.client_id = client and g.action = 'create_workspaces'
  for no key update;
  return found;
end $$;

-- Holds all a client has of the caller's, the permission above first and then its grants, in the
-- order of their key: whatever changes a client's access starts here, and `touch_client` and an
-- account's deletion take the grants in that order too, so none of them waits on another in turn.
create function private.hold_client_access(client uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hold_create_permission(client);
  perform 1 from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = client
  order by g.workspace_id for update;
end $$;

-- Refuses a client without the permission. With it, its creations follow one another.
create function private.lock_workspace_creation() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.request_client() is not null and not private.hold_create_permission(private.request_client()) then
    raise exception 'this client may not create workspaces; the person can allow it in Connections, Change access';
  end if;
end $$;

-- What two workspace names are compared by: case, and characters that print nothing or a blank, do
-- not tell them apart. First go the controls, the format characters, the variation selectors and the
-- fillers, since one between a letter and its accent would keep the two from composing; then every
-- blank becomes one space, the Hangul filler and the empty braille cell included. The few format
-- characters that print a sign stay, and so do letters of two alphabets that look alike.
create function private.name_key(name text) returns text
language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(normalize(regexp_replace(name,
    '[\u0001-\u0008\u000E-\u001F\u007F-\u0084\u0086-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F'
    '\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFF0-\uFFFB\U00013430-\U0001343F'
    '\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]',
    '', 'g'), nfkc), '[\s\u0085\u1160\u1680\u2028\u2029\u2800]+', ' ', 'g')))
$$;

-- A client may not give a workspace the name of another the person belongs to, so none passes for
-- another. The web may. One with no member yet is an earlier row of the same insert. The lock on the
-- person's profile makes their other clients' creations and renames wait their turn.
create function private.refuse_name_clash(ws uuid, name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.request_client() is null then
    return;
  end if;
  perform 1 from public.profiles p where p.id = auth.uid() for no key update;
  if exists (
    select 1 from public.workspaces w
    where w.id <> ws and private.name_key(w.name) = private.name_key(refuse_name_clash.name) and (
      exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = auth.uid())
      or (w.created_by = auth.uid() and not exists (select 1 from public.memberships m where m.workspace_id = w.id))
    )
  ) then
    raise exception 'the person already has a workspace with that name; they can give this client access to it in Connections, Change access';
  end if;
end $$;

-- The limit counts under the lock above, row by row, so neither two requests at once nor one insert
-- of many rows passes it.
create or replace function private.stamp_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  most constant int := 20;
begin
  perform private.lock_workspace_creation();
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  perform private.refuse_name_clash(new.id, new.name);
  if new.client_id is not null and (
    select count(*) from public.workspaces w where w.created_by = new.created_by and w.client_id = new.client_id
  ) >= most then
    raise exception 'this client already opened % workspaces for the person, the most it may; ask them to delete one, or to create this one on the website', most;
  end if;
  return new;
end $$;

-- As before, and a client gets its access to the workspace it opened: the one place a grant is
-- written outside the person's own web session.
create or replace function private.setup_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  french boolean := lower(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'accept-language', ''))
    like 'fr%';
begin
  insert into public.memberships (workspace_id, user_id, role) values (new.id, new.created_by, 'owner');
  if new.client_id is not null then
    insert into public.mcp_grants (user_id, client_id, client_name, workspace_id, actions)
    values (new.created_by, new.client_id, '', new.id, '{read,create,comment,claim,manage_cards,manage_board}');
  end if;
  if french then
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'À faire', 0), (new.id, 'En cours', 1), (new.id, 'En revue', 2), (new.id, 'Terminé', 3);
  else
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'Backlog', 0), (new.id, 'In progress', 1), (new.id, 'Review', 2), (new.id, 'Done', 3);
  end if;
  return new;
end $$;

-- Triggers of one event fire in name order: this one comes before `workspaces_log_repository`, so a
-- workspace is logged as created before its repository is.
create function private.log_workspace_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.log(new.id, null, 'workspace.created', jsonb_build_object('name', new.name));
  return new;
end $$;
create trigger workspaces_log_created after insert on public.workspaces
for each row execute function private.log_workspace_created();

-- As before; the client that opened it stays too, and a client's rename meets the same name check.
create or replace function private.guard_workspace_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id
     or (new.created_by is distinct from old.created_by and (
       new.created_by is not null
       or exists (select 1 from public.profiles p where p.id = old.created_by)
     )) then
    raise exception 'a workspace keeps its id and its creator';
  end if;
  new.created_at := old.created_at;
  new.client_id := old.client_id;
  new.client_name := old.client_name;
  if new.name <> old.name then
    perform private.refuse_name_clash(new.id, new.name);
  end if;
  return new;
end $$;

-- The stamp trigger has already refused a client without the permission; the policy says it again.
create function private.may_create_workspaces() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_web() or exists (
    select 1 from public.mcp_account_grants g
    where g.user_id = auth.uid() and g.client_id = private.request_client() and g.action = 'create_workspaces'
  )
$$;
drop policy "workspaces: create on the web" on public.workspaces;
create policy "workspaces: create" on public.workspaces for insert to authenticated
with check (private.may_create_workspaces());

-- `can` is true for any member on the web, so `is_owner` keeps it the owner's there. The delete
-- policy still asks for the web.
drop policy "workspaces: rename on the web, by an owner" on public.workspaces;
create policy "workspaces: change, by an owner" on public.workspaces for update to authenticated
using (private.is_owner(id) and private.can(id, 'read') and private.can(id, 'manage_workspace'))
with check (private.is_owner(id) and private.can(id, 'read') and private.can(id, 'manage_workspace'));

-- As before, and for a client: a workspace of that name it already opened for this person comes
-- back instead of a second one. The insert has no `returning`: a client may read the row only once
-- the trigger has written its grant.
create or replace function public.create_workspace(name text, repository text default null, id uuid default null)
returns setof public.workspaces
language plpgsql security invoker set search_path = '' as $$
declare
  taken text;
  made uuid := coalesce(create_workspace.id, gen_random_uuid());
begin
  perform private.lock_workspace_creation();
  return query select * from public.workspaces w
    where w.created_by = auth.uid() and (
      w.id = create_workspace.id
      or (w.client_id = private.request_client() and private.name_key(w.name) = private.name_key(create_workspace.name))
    )
    order by w.id = create_workspace.id desc nulls last, w.created_at limit 1;
  if found then
    return;
  end if;
  begin
    insert into public.workspaces (id, name, repository)
    values (made, create_workspace.name, create_workspace.repository);
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.workspaces w where w.id = made and w.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'workspaces_pkey');
    raise;
  end;
  return query select * from public.workspaces w where w.id = made;
end $$;

-- The consent page's one write, as before, plus the account permissions: what is not ticked this
-- time is removed, `account` left out included.
drop function public.set_client_grants(uuid, text, uuid[], public.grant_action[]);
create function public.set_client_grants(
  client uuid, client_name text, workspaces uuid[], actions public.grant_action[],
  account public.account_action[] default '{}'
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if private.is_web() then
    perform private.hold_client_access(set_client_grants.client);
  end if;
  delete from public.mcp_account_grants g
  where g.user_id = auth.uid() and g.client_id = set_client_grants.client
    and g.action <> all (coalesce(set_client_grants.account, '{}'));
  insert into public.mcp_account_grants (user_id, client_id, client_name, action)
  select distinct auth.uid(), set_client_grants.client, '', a
  from unnest(set_client_grants.account) as a
  on conflict (user_id, client_id, action) do nothing;

  delete from public.mcp_grants g
  where g.user_id = auth.uid() and g.client_id = set_client_grants.client
    and g.workspace_id <> all (set_client_grants.workspaces);
  insert into public.mcp_grants (user_id, client_id, client_name, workspace_id, actions)
  select auth.uid(), set_client_grants.client, set_client_grants.client_name, w, set_client_grants.actions
  from unnest(set_client_grants.workspaces) as w
  on conflict (user_id, client_id, workspace_id)
  do update set actions = excluded.actions, client_name = excluded.client_name;
end $$;

-- Connections' write, as before, plus the account permissions: `account` is the whole set the
-- client keeps, and null leaves it as it is. A client may be left with no workspace while it keeps
-- an account permission.
drop function public.edit_client_grants(uuid, jsonb);
create function public.edit_client_grants(
  client uuid, grants jsonb, account public.account_action[] default null
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  outsider uuid;
  kept int;
begin
  if not private.is_web() then
    raise exception 'change a client''s grants from the web app';
  end if;
  perform private.hold_client_access(edit_client_grants.client);
  if not exists (
    select 1 from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = edit_client_grants.client
  ) and not exists (
    select 1 from public.mcp_account_grants g where g.user_id = auth.uid() and g.client_id = edit_client_grants.client
  ) then
    raise exception 'that client holds no grant of yours';
  end if;
  if account is null then
    select count(*) into kept from public.mcp_account_grants g
    where g.user_id = auth.uid() and g.client_id = edit_client_grants.client;
  else
    kept := cardinality(account);
  end if;
  if jsonb_typeof(grants) is distinct from 'array' or (jsonb_array_length(grants) = 0 and kept = 0) then
    raise exception 'keep at least one permission, or revoke the client';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(grants) as x(workspace uuid, actions public.grant_action[])
    where x.workspace is null or coalesce(cardinality(x.actions), 0) = 0 or array_position(x.actions, null) is not null
  ) then
    raise exception 'each workspace needs at least one action';
  end if;
  if (select count(distinct x.workspace) <> count(*) from jsonb_to_recordset(grants) as x(workspace uuid)) then
    raise exception 'a workspace is listed twice';
  end if;
  select x.workspace into outsider
  from jsonb_to_recordset(grants) as x(workspace uuid)
  where not private.is_member(x.workspace)
  limit 1;
  if outsider is not null then
    raise exception 'you can grant a client only workspaces you belong to';
  end if;

  if account is not null then
    delete from public.mcp_account_grants g
    where g.user_id = auth.uid() and g.client_id = edit_client_grants.client
      and g.action <> all (account);
    insert into public.mcp_account_grants (user_id, client_id, client_name, action)
    select distinct auth.uid(), edit_client_grants.client, '', a from unnest(account) as a
    on conflict (user_id, client_id, action) do nothing;
  end if;

  delete from public.mcp_grants g
  where g.user_id = auth.uid() and g.client_id = edit_client_grants.client
    and g.workspace_id not in (select x.workspace from jsonb_to_recordset(grants) as x(workspace uuid));

  insert into public.mcp_grants (user_id, client_id, client_name, workspace_id, actions)
  select auth.uid(), edit_client_grants.client, '', x.workspace,
         array(select distinct a from unnest(x.actions) as a order by a)
  from jsonb_to_recordset(grants) as x(workspace uuid, actions public.grant_action[])
  on conflict (user_id, client_id, workspace_id)
  do update set actions = excluded.actions
  where not (public.mcp_grants.actions @> excluded.actions and excluded.actions @> public.mcp_grants.actions);
end $$;

-- Everything a client holds goes at once. The lock waits for a creation in flight, in a statement of
-- its own, so the deletes see the grant it wrote.
create function public.revoke_client_grants(client uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception 'revoke a client from the web app';
  end if;
  perform private.hold_client_access(client);
  delete from public.mcp_account_grants g where g.user_id = auth.uid() and g.client_id = client;
  delete from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = client;
end $$;

-- As before, for a client holding a grant of either kind.
create or replace function public.touch_client() returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  if client is null or auth.uid() is null then
    raise exception 'only an MCP client records its use';
  end if;
  -- The locks make a revoke in flight finish first, so a stamp never outlives the last grant.
  perform 1 from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = client
  order by g.workspace_id for key share;
  if not found then
    perform 1 from public.mcp_account_grants g where g.user_id = auth.uid() and g.client_id = client for key share;
    if not found then
      return;
    end if;
  end if;
  insert into public.client_use (user_id, client_id) values (auth.uid(), client)
  on conflict (user_id, client_id) do update set last_used_at = now()
  where public.client_use.last_used_at < now() - interval '5 minutes';
end $$;

create or replace function private.forget_client_use() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.client_use u
  where u.user_id = old.user_id and u.client_id = old.client_id
    and not exists (select 1 from public.mcp_grants g where g.user_id = old.user_id and g.client_id = old.client_id)
    and not exists (
      select 1 from public.mcp_account_grants g where g.user_id = old.user_id and g.client_id = old.client_id
    );
  return null;
end $$;
create constraint trigger mcp_account_grants_forget_use after delete on public.mcp_account_grants
deferrable initially deferred for each row execute function private.forget_client_use();

-- As before, for clients holding a grant of either kind: one that keeps only an account permission
-- must still be seen, edited and revoked.
create or replace function public.connected_clients()
returns table (client_id uuid, redirect_uris text, connected_at timestamptz, last_used_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception 'list your connections from the web app';
  end if;
  return query
  select g.client_id,
         c.redirect_uris,
         least(min(g.created_at), (
           select min(k.granted_at) from auth.oauth_consents k
           where k.user_id = auth.uid() and k.client_id = g.client_id and k.revoked_at is null
         )),
         (select u.last_used_at from public.client_use u where u.user_id = auth.uid() and u.client_id = g.client_id)
  from (
    select w.client_id, w.created_at from public.mcp_grants w where w.user_id = auth.uid()
    union all
    select a.client_id, a.created_at from public.mcp_account_grants a where a.user_id = auth.uid()
  ) g
  left join auth.oauth_clients c on c.id = g.client_id
  group by g.client_id, c.redirect_uris;
end $$;

-- Whoever leaves a workspace takes their clients' grants on it with them, so none works again if
-- they return.
create function private.forget_member_grants() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mcp_grants g where g.user_id = old.user_id and g.workspace_id = old.workspace_id;
  return null;
end $$;
create trigger memberships_forget_grants after delete on public.memberships
for each row execute function private.forget_member_grants();

-- As before, in an order that leaves no workspace without a member, which no one could open or
-- delete. A client's creation in flight ends first. Two members of one workspace leave it one after
-- the other, the second seeing it has become theirs. The profile's row holds back any other
-- creation, whose membership refers to it, and the workspaces of the person alone are looked for
-- again once it is held. It comes after the workspaces and the grants because a comment or a
-- `touch_client` in flight holds one of those while it waits for the profile. The grants come before
-- any workspace goes, since its cascade would take them one workspace at a time.
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  heir record;
begin
  if not private.is_web() then
    raise exception 'delete your account from the web app';
  end if;
  delete from public.mcp_account_grants g where g.user_id = me;
  perform 1 from public.workspaces w
  where exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = me)
  order by w.id for no key update;
  perform 1 from public.mcp_grants g where g.user_id = me
  order by g.client_id, g.workspace_id for update;
  delete from public.workspaces w
  where exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = me)
    and not exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id <> me);
  perform 1 from public.profiles p where p.id = me for update;

  delete from public.workspaces w
  where exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = me)
    and not exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id <> me);

  for heir in
    select distinct on (other.workspace_id) other.workspace_id, other.user_id
    from public.memberships mine
    join public.memberships other on other.workspace_id = mine.workspace_id and other.user_id <> me
    where mine.user_id = me and mine.role = 'owner'
    order by other.workspace_id, other.created_at, other.user_id
  loop
    update public.memberships m set role = 'owner'
    where m.workspace_id = heir.workspace_id and m.user_id = heir.user_id;
    perform private.log(heir.workspace_id, null, 'owner.changed', jsonb_build_object('to', heir.user_id));
  end loop;

  -- Logged as the person, whose actor id the deletion below then sets to null.
  perform private.log(m.workspace_id, null, 'member.deleted', '{}')
  from public.memberships m where m.user_id = me;

  update public.activity a set data = a.data || jsonb_build_object(
    'from', case when a.data ->> 'from' = me::text then null else a.data -> 'from' end,
    'to', case when a.data ->> 'to' = me::text then null else a.data -> 'to' end
  ) || case when a.data ->> 'from' = me::text then '{"from_deleted": true}'::jsonb else '{}'::jsonb end
    || case when a.data ->> 'to' = me::text then '{"to_deleted": true}'::jsonb else '{}'::jsonb end
  where a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text);
  update public.activity a set data = a.data || jsonb_build_object('to', null)
  where a.kind = 'owner.changed' and a.data ->> 'to' = me::text;
  update public.activity a set data = jsonb_set(a.data, '{holder,user_id}', 'null')
  where a.kind = 'card.claim_released' and a.data -> 'holder' ->> 'user_id' = me::text;
  update public.activity a set data = jsonb_set(a.data, '{from,user_id}', 'null')
  where a.kind = 'card.claim_taken_over' and a.data -> 'from' ->> 'user_id' = me::text;

  -- Auth's audit trail names the person by email, as the actor or, for an admin's change, in
  -- its traits; it has no foreign key to cascade through.
  delete from auth.audit_log_entries a
  where a.payload ->> 'actor_id' = me::text or a.payload -> 'traits' ->> 'user_id' = me::text;
  delete from auth.users u where u.id = me;
end $$;

-- As before, plus the account permissions given to clients.
create or replace function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if not private.is_web() then
    raise exception 'export your data from the web app';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (
      select jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'metadata', u.raw_user_meta_data,
        'identities', coalesce((
          select jsonb_agg(jsonb_build_object(
            'provider', i.provider, 'data', i.identity_data, 'created_at', i.created_at,
            'last_sign_in_at', i.last_sign_in_at
          ) order by i.created_at)
          from auth.identities i where i.user_id = u.id
        ), '[]'),
        'sessions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'created_at', s.created_at, 'updated_at', s.updated_at, 'ip', s.ip, 'user_agent', s.user_agent
          ) order by s.created_at)
          from auth.sessions s where s.user_id = u.id
        ), '[]')
      )
      from auth.users u where u.id = me
    ),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspace_id', m.workspace_id, 'workspace', w.name, 'role', m.role, 'since', m.created_at
      ) order by m.created_at)
      from public.memberships m join public.workspaces w on w.id = m.workspace_id
      where m.user_id = me
    ), '[]'),
    'cards_created', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.created_at) from public.cards c where c.created_by = me), '[]'
    ),
    'cards_assigned', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'workspace_id', c.workspace_id)
        order by c.created_at)
      from public.cards c where c.assignee_id = me
    ), '[]'),
    'comments', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.created_at) from public.comments c where c.author_id = me), '[]'
    ),
    'labels', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.labels l where l.created_by = me), '[]'
    ),
    'card_labels', coalesce(
      (select jsonb_agg(to_jsonb(k) order by k.created_at) from public.card_labels k where k.created_by = me), '[]'
    ),
    'checklist_items', coalesce(
      (select jsonb_agg(to_jsonb(i) order by i.created_at, i.id) from public.checklist_items i where i.created_by = me), '[]'
    ),
    'columns', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.workspace_id, c.position, c.id) from public.columns c where c.created_by = me),
      '[]'
    ),
    'milestones', coalesce(
      (select jsonb_agg(to_jsonb(m) order by m.created_at, m.id) from public.milestones m where m.created_by = me), '[]'
    ),
    'claims', coalesce(
      (select jsonb_agg(to_jsonb(k) order by k.claimed_at, k.id) from public.card_claims k where k.user_id = me), '[]'
    ),
    'token_counts', coalesce(
      (select jsonb_agg(to_jsonb(u) || jsonb_build_object('models', coalesce((
         select jsonb_agg(to_jsonb(m) - 'claim_id' order by m.model)
         from public.claim_usage_models m where m.claim_id = u.claim_id), '[]')) order by u.started_at, u.claim_id)
       from public.claim_usage u where u.user_id = me), '[]'
    ),
    'dependencies', coalesce(
      (select jsonb_agg(to_jsonb(d) order by d.created_at, d.card_id, d.blocker_id)
       from public.card_dependencies d where d.created_by = me), '[]'
    ),
    'card_links', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.card_links l where l.created_by = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a
       where a.actor_id = me
          or (a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text))
          or (a.kind = 'owner.changed' and a.data ->> 'to' = me::text)
          or (a.kind = 'card.claim_released' and a.data -> 'holder' ->> 'user_id' = me::text)
          or (a.kind = 'card.claim_taken_over' and a.data -> 'from' ->> 'user_id' = me::text)), '[]'
    ),
    -- The activity rows that notify the person, every one, in the workspaces they still belong to:
    -- the export runs as the owner, so activity's read policy does not apply here.
    'notifications', coalesce(
      (select jsonb_agg(to_jsonb(n) order by n.id)
       from private.notifications(auth.uid(), 0, 9223372036854775807, 2147483647, false, null) n
       where private.is_member(n.workspace_id)), '[]'
    ),
    'notification_marks', coalesce(
      (select jsonb_agg(to_jsonb(m)) from public.notification_marks m where m.user_id = me), '[]'
    ),
    'notification_reads', coalesce(
      (select jsonb_agg(to_jsonb(r) order by r.activity_id) from public.notification_reads r where r.user_id = me), '[]'
    ),
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    ),
    'mcp_account_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_account_grants g where g.user_id = me), '[]'
    ),
    'grant_audit', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.grant_audit a where a.user_id = me), '[]'
    ),
    'client_use', coalesce(
      (select jsonb_agg(to_jsonb(u) order by u.last_used_at desc) from public.client_use u where u.user_id = me), '[]'
    ),
    'github_installations_linked', coalesce(
      (select jsonb_agg(jsonb_build_object(
         'workspace_id', l.workspace_id, 'installation_id', l.installation_id, 'account', i.account_login,
         'created_at', l.created_at,
         'repositories', coalesce((
           select jsonb_agg(jsonb_build_object('id', r.repo_id, 'owner', n.owner, 'name', n.repo) order by r.repo_id)
           from public.workspace_github_repos r
           left join public.github_installation_repos n on n.installation_id = r.installation_id and n.repo_id = r.repo_id
           where r.workspace_id = l.workspace_id and r.installation_id = l.installation_id), '[]'))
         order by l.created_at)
       from public.workspace_github_installations l join public.github_installations i on i.id = l.installation_id
       where l.linked_by = me), '[]'
    )
  );
end $$;

revoke all on function private.guard_account_grant, private.log_account_grant, private.hold_create_permission, private.hold_client_access,
  private.lock_workspace_creation, private.name_key, private.refuse_name_clash, private.log_workspace_created,
  private.may_create_workspaces, private.forget_member_grants from public, anon;
grant execute on function private.guard_account_grant, private.log_account_grant, private.hold_create_permission, private.hold_client_access,
  private.lock_workspace_creation, private.name_key, private.refuse_name_clash, private.log_workspace_created,
  private.may_create_workspaces, private.forget_member_grants to authenticated;
revoke all on function public.set_client_grants, public.edit_client_grants, public.revoke_client_grants
  from public, anon;
grant execute on function public.set_client_grants, public.edit_client_grants, public.revoke_client_grants
  to authenticated;
