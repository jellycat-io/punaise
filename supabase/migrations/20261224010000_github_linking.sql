-- Linking the GitHub App's installations to workspaces (docs/plans/github-app.md, "Matching
-- installations to workspaces"). A workspace owner starts on the web; the App's callback, with
-- the ingest secret, records what GitHub says the person's own token reaches; the owner then
-- links an installation under their own token, and only those repositories are covered.

-- A linking in progress: who started it, for which workspace, and once the callback has run, each
-- installation the person can reach with the repository ids they can reach in it. Single use,
-- ten minutes. Read and written by the functions below only.
create table private.github_link_requests (
  nonce uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  verified jsonb,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index github_link_requests_user on private.github_link_requests (user_id);
create index github_link_requests_expires on private.github_link_requests (expires_at);

create function private.prune_link_requests() returns void
language sql security definer set search_path = '' as $$
  delete from private.github_link_requests r
  where r.nonce in (select k.nonce from private.github_link_requests k where k.expires_at < now() limit 100)
$$;

-- Starts a linking for a workspace the caller owns, on the web. Returns the nonce the App's
-- install or authorize page carries as `state`.
create function public.start_github_link(ws uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  nonce uuid;
begin
  if not private.is_web() then
    raise exception 'link the GitHub App from the web app';
  end if;
  if not private.is_owner(ws) then
    raise exception 'only a workspace owner links the GitHub App';
  end if;
  perform private.prune_link_requests();
  if (select count(*) from private.github_link_requests r where r.user_id = auth.uid()) >= 5 then
    raise exception 'too many linkings in progress; wait ten minutes';
  end if;
  insert into private.github_link_requests (workspace_id, user_id) values (ws, auth.uid())
  returning github_link_requests.nonce into nonce;
  return nonce;
end $$;

-- The callback's record of what GitHub says the person reaches: `[{id, account, account_type,
-- repos: [{id, owner, name}]}]`, at most 100 installations of at most 1,000 repositories each.
-- Upserts each installation and those repositories (the callback can arrive before the
-- `installation` webhook), and fills the request once. Returns the linking's workspace, where the
-- callback sends the person back.
create function public.github_verified(secret text, nonce uuid, installations jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i jsonb;
  ws uuid;
begin
  perform private.github_ingest(secret);
  perform private.prune_link_requests();
  if jsonb_typeof(installations) <> 'array' or jsonb_array_length(installations) > 100 then
    raise exception 'installations are a list of at most 100';
  end if;
  select r.workspace_id into ws from private.github_link_requests r
  where r.nonce = github_verified.nonce and r.expires_at > now() and r.verified is null
  for update;
  if not found then
    raise exception 'that linking has expired or was already verified';
  end if;
  for i in select e.v from jsonb_array_elements(installations) e(v) loop
    if jsonb_typeof(i -> 'repos') <> 'array' or jsonb_array_length(i -> 'repos') > 1000 then
      raise exception 'repositories are a list of at most 1,000';
    end if;
    insert into public.github_installations (id, account_login, account_type)
    values ((i ->> 'id')::bigint, i ->> 'account', i ->> 'account_type')
    on conflict (id) do update set account_login = excluded.account_login, account_type = excluded.account_type,
      updated_at = now();
    insert into public.github_installation_repos (installation_id, repo_id, owner, repo)
    select (i ->> 'id')::bigint, (r.v ->> 'id')::bigint, r.v ->> 'owner', r.v ->> 'name'
    from jsonb_array_elements(i -> 'repos') r(v)
    on conflict (installation_id, repo_id) do update set owner = excluded.owner, repo = excluded.repo;
  end loop;
  update private.github_link_requests r
  set verified = coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', (e.v ->> 'id')::bigint,
      'repos', coalesce((select jsonb_agg((x.v ->> 'id')::bigint) from jsonb_array_elements(e.v -> 'repos') x(v)), '[]')))
    from jsonb_array_elements(installations) e(v)), '[]')
  where r.nonce = github_verified.nonce;
  return ws;
end $$;

-- A linking's verified installations, for the owner who started it, on the web: each with its
-- account and the repositories the person can reach in it.
create function public.github_link_choices(nonce uuid)
returns table (installation_id bigint, account text, account_type text, repos jsonb, linked boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  request private.github_link_requests;
begin
  select * into request from private.github_link_requests r
  where r.nonce = github_link_choices.nonce and r.user_id = auth.uid() and r.expires_at > now();
  if not found or not private.is_web() then
    raise exception 'that linking has expired; connect GitHub again';
  end if;
  return query
  select i.id, i.account_login, i.account_type,
         coalesce((select jsonb_agg(jsonb_build_object('id', n.repo_id, 'owner', n.owner, 'name', n.repo)
                                    order by lower(n.owner), lower(n.repo))
                   from public.github_installation_repos n
                   where n.installation_id = i.id
                     and n.repo_id in (select (x.v)::bigint from jsonb_array_elements(v.v -> 'repos') x(v))), '[]'),
         exists (select 1 from public.workspace_github_installations w
                 where w.workspace_id = request.workspace_id and w.installation_id = i.id)
  from jsonb_array_elements(coalesce(request.verified, '[]')) v(v)
  join public.github_installations i on i.id = (v.v ->> 'id')::bigint
  where i.suspended_at is null
  order by lower(i.account_login);
end $$;

-- Links one verified installation to the request's workspace under the owner's own token: the
-- workspace covers exactly the repositories they proved they reach, replacing what it covered of
-- that installation before. That installation leaves the request, which goes with its last one.
create function public.link_github_installation(nonce uuid, installation bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  request private.github_link_requests;
  repos bigint[];
  account text;
  was boolean;
begin
  if not private.is_web() then
    raise exception 'link the GitHub App from the web app';
  end if;
  perform private.prune_link_requests();
  select * into request from private.github_link_requests r
  where r.nonce = link_github_installation.nonce and r.user_id = auth.uid() and r.expires_at > now()
  for update;
  if not found or request.verified is null then
    raise exception 'that linking has expired; connect GitHub again';
  end if;
  if not private.is_owner(request.workspace_id) then
    raise exception 'only a workspace owner links the GitHub App';
  end if;
  if not exists (select 1 from jsonb_array_elements(request.verified) v(v) where (v.v ->> 'id')::bigint = installation)
  then
    raise exception 'GitHub did not show that installation to you';
  end if;
  -- Possibly none: the person no longer reaches any of its repositories, and coverage shrinks to that.
  select coalesce(array_agg(x.v::bigint), '{}') into repos
  from jsonb_array_elements(request.verified) v(v), jsonb_array_elements(v.v -> 'repos') x(v)
  where (v.v ->> 'id')::bigint = installation;
  select i.account_login into account from public.github_installations i
  where i.id = installation and i.suspended_at is null;
  if account is null then
    raise exception 'that installation is suspended or gone';
  end if;

  was := exists (select 1 from public.workspace_github_installations w
                 where w.workspace_id = request.workspace_id and w.installation_id = installation);
  insert into public.workspace_github_installations (workspace_id, installation_id, linked_by)
  values (request.workspace_id, installation, auth.uid())
  on conflict (workspace_id, installation_id) do update set linked_by = excluded.linked_by, created_at = now();
  delete from public.workspace_github_repos w
  where w.workspace_id = request.workspace_id and w.installation_id = installation
    and w.repo_id <> all (repos);
  insert into public.workspace_github_repos (workspace_id, installation_id, repo_id)
  select request.workspace_id, installation, r
  from unnest(repos) r
  where exists (select 1 from public.github_installation_repos n where n.installation_id = installation and n.repo_id = r)
  on conflict do nothing;
  update private.github_link_requests r
  set verified = coalesce((select jsonb_agg(v.v) from jsonb_array_elements(request.verified) v(v)
                           where (v.v ->> 'id')::bigint <> installation), '[]')
  where r.nonce = link_github_installation.nonce;
  delete from private.github_link_requests r
  where r.nonce = link_github_installation.nonce and r.verified = '[]'::jsonb;
  perform private.log(request.workspace_id, null, 'github.installation_linked', jsonb_build_object(
    'installation_id', installation, 'account', account, 'updated', was,
    'repositories', (select count(*) from public.workspace_github_repos w
                     where w.workspace_id = request.workspace_id and w.installation_id = installation)));
end $$;

-- Drops a linking its owner is done with, linked or not, and what GitHub showed them with it.
create function public.cancel_github_link(nonce uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.github_link_requests r where r.nonce = cancel_github_link.nonce and r.user_id = auth.uid();
  select private.prune_link_requests();
$$;

-- Unlinks an installation from a workspace the caller owns, on the web. The installation stays.
create function public.unlink_github_installation(ws uuid, installation bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  account text;
begin
  if not private.is_web() then
    raise exception 'unlink the GitHub App from the web app';
  end if;
  if not private.is_owner(ws) then
    raise exception 'only a workspace owner unlinks the GitHub App';
  end if;
  select i.account_login into account
  from public.workspace_github_installations w join public.github_installations i on i.id = w.installation_id
  where w.workspace_id = ws and w.installation_id = installation;
  if account is null then
    raise exception 'that installation is not linked to this workspace';
  end if;
  delete from public.workspace_github_installations w where w.workspace_id = ws and w.installation_id = installation;
  perform private.log(ws, null, 'github.installation_unlinked',
    jsonb_build_object('installation_id', installation, 'account', account));
end $$;

-- A member who leaves a workspace takes the installations they linked to it, since their proof
-- goes with them. Logged when the workspace and the person remain; an account deletion removes the
-- links through its own cascade, under its `member.deleted` row.
create function private.unlink_leaver() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  for w in
    delete from public.workspace_github_installations l
    where l.workspace_id = old.workspace_id and l.linked_by = old.user_id
    returning l.installation_id
  loop
    if exists (select 1 from public.workspaces x where x.id = old.workspace_id)
       and exists (select 1 from public.profiles p where p.id = old.user_id) then
      perform private.log(old.workspace_id, null, 'github.installation_removed', jsonb_build_object(
        'installation_id', w.installation_id, 'reason', 'linker_left',
        'account', (select i.account_login from public.github_installations i where i.id = w.installation_id)));
    end if;
  end loop;
  return old;
end $$;

create trigger memberships_unlink_github after delete on public.memberships
for each row execute function private.unlink_leaver();

-- As in `20261223140000_card_dependencies.sql`, plus the installations the person linked.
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
    'milestones', coalesce(
      (select jsonb_agg(to_jsonb(m) order by m.created_at, m.id) from public.milestones m where m.created_by = me), '[]'
    ),
    'claims', coalesce(
      (select jsonb_agg(to_jsonb(k) order by k.claimed_at, k.id) from public.card_claims k where k.user_id = me), '[]'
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


revoke all on function private.prune_link_requests, private.unlink_leaver from public, anon, authenticated;
revoke all on function public.github_verified from public, anon, authenticated;
grant execute on function public.github_verified to anon;
revoke all on function public.start_github_link, public.github_link_choices, public.link_github_installation,
  public.unlink_github_installation, public.cancel_github_link from public, anon;
grant execute on function public.start_github_link, public.github_link_choices, public.link_github_installation,
  public.unlink_github_installation, public.cancel_github_link to authenticated;
