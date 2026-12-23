-- When each MCP client last acted for its person, so Connections can tell apart clients that
-- registered with the same name. Private to the person, like the grant audit.

-- One row per person and client. Only `touch_client` writes it, with the database's clock, and
-- it goes when the client's last grant does (revoking) or with the account.
create table public.client_use (
  user_id uuid not null references public.profiles (id) on delete cascade,
  client_id uuid not null,
  last_used_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

alter table public.client_use enable row level security;
create policy "client use: read your own on the web" on public.client_use for select to authenticated
using (user_id = auth.uid() and private.is_web());

-- Called by the MCP server for the client token it serves: stamps this person and this client
-- now, at most once per five minutes, and only while the client holds a grant of the person's.
-- Takes no argument, so a client touches its own row only and cannot pick the time.
create function public.touch_client() returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  if client is null or auth.uid() is null then
    raise exception 'only an MCP client records its use';
  end if;
  -- The lock makes a revoke in flight finish first, so a stamp never outlives the last grant.
  perform 1 from public.mcp_grants g where g.user_id = auth.uid() and g.client_id = client for key share;
  if not found then
    return;
  end if;
  insert into public.client_use (user_id, client_id) values (auth.uid(), client)
  on conflict (user_id, client_id) do update set last_used_at = now()
  where public.client_use.last_used_at < now() - interval '5 minutes';
end $$;

-- A client left with no grant of its person's (revoked, or its last workspace deleted) loses
-- its stamp. Checked at commit, so an edit that swaps every workspace, deleting before it
-- inserts, keeps it.
create function private.forget_client_use() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.client_use u
  where u.user_id = old.user_id and u.client_id = old.client_id
    and not exists (select 1 from public.mcp_grants g where g.user_id = old.user_id and g.client_id = old.client_id);
  return null;
end $$;

create constraint trigger mcp_grants_forget_use after delete on public.mcp_grants
deferrable initially deferred for each row execute function private.forget_client_use();

-- Connections' list of the person's clients: each one holding a grant, with its registered
-- redirect URIs (for the source hint), when it was connected and when it was last used.
-- Connected is the earlier of its first grant still held and Supabase's live consent: each is
-- written when the person approves the client, and neither is ever moved earlier.
create function public.connected_clients()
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
  from public.mcp_grants g
  left join auth.oauth_clients c on c.id = g.client_id
  where g.user_id = auth.uid()
  group by g.client_id, c.redirect_uris;
end $$;

-- As before, plus when each of the person's clients was last used.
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
    ),
    'client_use', coalesce(
      (select jsonb_agg(to_jsonb(u) order by u.last_used_at desc) from public.client_use u where u.user_id = me), '[]'
    )
  );
end $$;

revoke all on function private.forget_client_use from public, anon;
grant execute on function private.forget_client_use to authenticated;
revoke all on function public.touch_client, public.connected_clients from public, anon;
grant execute on function public.touch_client, public.connected_clients to authenticated;
