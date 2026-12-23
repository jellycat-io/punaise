-- Editing a client's grants in place from Connections, without revoking and reconnecting. Web
-- only and your own grants only; every grant given, changed or removed leaves a row in the
-- person's private grant audit.

-- A grant row edited on the web stays on a workspace the person belongs to.
drop policy "grants: change on the web" on public.mcp_grants;
create policy "grants: change on the web" on public.mcp_grants for update to authenticated
using (user_id = auth.uid() and private.is_web())
with check (user_id = auth.uid() and private.is_web() and private.is_member(workspace_id));

-- A grant row keeps its person, client and workspace for life: a change of any of them is a
-- removal and a new grant, each logged. The client's name is Supabase's record of it, never the
-- request's, and an action list holds no null.
create function private.guard_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.user_id <> old.user_id or new.client_id <> old.client_id
                           or new.workspace_id <> old.workspace_id) then
    raise exception 'a grant keeps its person, client and workspace';
  end if;
  if array_position(new.actions, null) is not null then
    raise exception 'an action list holds no null';
  end if;
  new.client_name := private.client_name(new.client_id);
  if new.client_name is null then
    raise exception 'that client no longer exists';
  end if;
  return new;
end $$;

create trigger mcp_grants_guard before insert or update on public.mcp_grants
for each row execute function private.guard_grant();

-- The person's own record of what they gave each client: one row per workspace a client gains,
-- keeps with other actions, or loses, from the consent page, Connections or revoking. Private:
-- only its person reads it, on the web, and no one writes it but the trigger below. It is not
-- workspace activity, so co-members and MCP clients never see which clients someone connected.
-- It goes with the account; a deleted workspace leaves its name in the rows that named it.
create table public.grant_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid not null,
  client_name text not null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  workspace_name text not null,
  kind text not null check (kind in ('grant.given', 'grant.changed', 'grant.removed')),
  actions public.grant_action[] not null default '{}',
  previous public.grant_action[] not null default '{}',
  created_at timestamptz not null default now()
);
create index grant_audit_user on public.grant_audit (user_id, id desc);

alter table public.grant_audit enable row level security;
create policy "grant audit: read your own on the web" on public.grant_audit for select to authenticated
using (user_id = auth.uid() and private.is_web());

-- A row deleted because its workspace or its person is being deleted logs nothing: the person's
-- audit goes with them, and a deleted workspace takes every grant on it at once.
create function private.log_grant() returns trigger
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
          case tg_op when 'INSERT' then 'grant.given' when 'UPDATE' then 'grant.changed' else 'grant.removed' end,
          case when tg_op = 'DELETE' then '{}' else new.actions end,
          case when tg_op = 'INSERT' then '{}' else old.actions end);
  return null;
end $$;

create trigger mcp_grants_log after insert or update or delete on public.mcp_grants
for each row execute function private.log_grant();

-- Connections' write: the client keeps exactly these workspaces, each with its own actions, and
-- loses the rest. `grants` is `[{"workspace": uuid, "actions": [grant_action, …]}, …]`. Only a
-- client that already holds a grant of the caller's can be edited (a new client goes through the
-- consent page); its name is stamped from Supabase's client record by the guard. Runs
-- as the caller, so the grant policies (web session, own rows, member only) apply on top.
create function public.edit_client_grants(client uuid, grants jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  outsider uuid;
begin
  if not private.is_web() then
    raise exception 'change a client''s grants from the web app';
  end if;
  if not exists (
    select 1 from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = edit_client_grants.client
  ) then
    raise exception 'that client holds no grant of yours';
  end if;
  if jsonb_typeof(grants) is distinct from 'array' or jsonb_array_length(grants) = 0 then
    raise exception 'keep at least one workspace, or revoke the client';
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

-- As before, plus the person's grant audit.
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
    'card_links', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.card_links l where l.created_by = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a
       where a.actor_id = me
          or (a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text))
          or (a.kind = 'owner.changed' and a.data ->> 'to' = me::text)), '[]'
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
    'grant_audit', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.grant_audit a where a.user_id = me), '[]'
    )
  );
end $$;

revoke all on function private.guard_grant, private.log_grant from public, anon;
grant execute on function private.guard_grant, private.log_grant to authenticated;
revoke all on function public.edit_client_grants from public, anon;
grant execute on function public.edit_client_grants to authenticated;
