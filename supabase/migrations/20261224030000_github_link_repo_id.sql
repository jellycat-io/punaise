-- A pull request link keeps the GitHub id of the repository it first matched, so a rename or a
-- transfer keeps its status: a link matches a covered repository by that id first, then by name.
-- The id is filled when a link matches a covered repository by name (when it is added, when its
-- workspace covers the repository, and just before the App records a rename), and once by the
-- App's refresh, from GitHub's redirect for a name it no longer holds. Nobody sets it by hand.
alter table public.card_links add column repo_id bigint check (repo_id > 0);
create index card_links_repo on public.card_links (repo_id, ref) where repo_id is not null;

-- Whether a workspace covers a repository, through an installation that is not suspended.
create function private.covers(ws uuid, target_repo bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_github_repos w
    join public.github_installations i on i.id = w.installation_id and i.suspended_at is null
    where w.workspace_id = ws and w.repo_id = target_repo
  )
$$;

-- The covered repository a link points at: its own id where its workspace covers it, else the
-- covered repository that has its name now.
create function private.covered_repo(ws uuid, link_repo_id bigint, owner text, repo text) returns bigint
language sql stable security definer set search_path = '' as $$
  select case
    when link_repo_id is not null and private.covers(ws, link_repo_id) then link_repo_id
    else private.link_repo(ws, owner, repo)
  end
$$;

-- A new link takes the id of the covered repository its name matches; any id sent is replaced.
create or replace function private.stamp_card_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id;
  new.repo_id := case when new.kind = 'pr' then private.link_repo(new.workspace_id, new.owner, new.repo) end;
  return new;
end $$;

-- Links of a workspace that name a repository it covers, and have no id yet, take its id.
create function private.pin_links(ws uuid, target_repo bigint, owner text, repo text) returns void
language sql security definer set search_path = '' as $$
  update public.card_links l set repo_id = target_repo
  where l.workspace_id = ws and l.kind = 'pr' and lower(l.owner) = lower(pin_links.owner)
    and lower(l.repo) = lower(pin_links.repo)
    and (l.repo_id is null or not private.covers(ws, l.repo_id))
$$;

create function private.pin_on_cover() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  names record;
begin
  select r.owner, r.repo into names from public.github_installation_repos r
  where r.installation_id = new.installation_id and r.repo_id = new.repo_id;
  if found then
    perform private.pin_links(new.workspace_id, new.repo_id, names.owner, names.repo);
  end if;
  -- A name GitHub was asked about may lead to this repository now.
  delete from private.github_name_misses m where m.workspace_id = new.workspace_id;
  return new;
end $$;

create trigger workspace_github_repos_pin after insert on public.workspace_github_repos
for each row execute function private.pin_on_cover();

-- Before a repository's names change, the links that still use the old ones keep its id.
create function private.pin_on_rename() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  for ws in
    select w.workspace_id from public.workspace_github_repos w
    where w.installation_id = old.installation_id and w.repo_id = old.repo_id
  loop
    perform private.pin_links(ws, old.repo_id, old.owner, old.repo);
  end loop;
  return new;
end $$;

create trigger github_installation_repos_pin before update of owner, repo on public.github_installation_repos
for each row when (lower(old.owner) <> lower(new.owner) or lower(old.repo) <> lower(new.repo))
execute function private.pin_on_rename();

-- Links already there take their ids from what their workspaces cover now.
update public.card_links l set repo_id = private.link_repo(l.workspace_id, l.owner, l.repo)
where l.kind = 'pr' and l.repo_id is null and private.link_repo(l.workspace_id, l.owner, l.repo) is not null;

-- The covered links that point at a pull request, in every workspace: by the repository's id,
-- else by its current names.
create or replace function private.covered_links(target_repo bigint, target_number bigint)
returns setof public.card_links
language sql stable security definer set search_path = '' as $$
  select l.* from (
    select l.id from public.card_links l
    where l.repo_id = target_repo and l.ref = target_number::text and l.kind = 'pr'
    union
    select l.id from public.github_installation_repos r
    join public.card_links l on l.kind = 'pr' and lower(l.owner) = lower(r.owner) and lower(l.repo) = lower(r.repo)
                            and l.ref = target_number::text
    where r.repo_id = target_repo
  ) m
  join public.card_links l on l.id = m.id
  where private.covered_repo(l.workspace_id, l.repo_id, l.owner, l.repo) = target_repo
$$;

create or replace view public.card_link_status with (security_invoker = true) as
select l.id as link_id, l.card_id, l.workspace_id, s.state, s.checks, s.checks_passed, s.checks_failed,
       s.checks_running, s.fetched_at, (r.repo_id is not null) as covered,
       (c.archived_at is not null) as card_archived
from public.card_links l
join public.cards c on c.id = l.card_id
left join lateral (select private.covered_repo(l.workspace_id, l.repo_id, l.owner, l.repo) as repo_id) r on true
left join public.github_pr_status s on s.repo_id = r.repo_id and s.number = l.ref::bigint
where l.kind = 'pr';

revoke all on public.card_link_status from anon, authenticated;
grant select on public.card_link_status to authenticated;

create or replace function public.github_links_to_refresh(card uuid default null, ws uuid default null)
returns table (installation_id bigint, repo_id bigint, owner text, repo text, number bigint, fetched_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select t.installation_id, t.repo_id, t.owner, t.repo, t.number, t.fetched_at from (
    select distinct on (r.repo_id, l.ref::bigint) w.installation_id, r.repo_id, r.owner, r.repo, l.ref::bigint as number,
           (select s.fetched_at from public.github_pr_status s where s.repo_id = r.repo_id and s.number = l.ref::bigint)
             as fetched_at,
           private.github_missing_at(r.repo_id, l.ref::bigint) as missing_at
    from public.card_links l
    cross join lateral (select private.covered_repo(l.workspace_id, l.repo_id, l.owner, l.repo) as id) c
    join public.workspace_github_repos w on w.workspace_id = l.workspace_id and w.repo_id = c.id
    join private.github_repo_names(w.installation_id, w.repo_id) r on true
    where l.kind = 'pr' and (card is null or l.card_id = card) and (ws is null or l.workspace_id = ws)
      and (card is not null or ws is not null)
    order by r.repo_id, l.ref::bigint
  ) t
  where (t.fetched_at is null or t.fetched_at < now() - interval '1 minute')
    and not (t.missing_at is not null and t.missing_at > now() - interval '10 minutes'
             and (t.fetched_at is null or t.fetched_at < t.missing_at))
  order by t.fetched_at nulls first, t.repo_id, t.number
  limit 50
$$;

-- A deleted link's status goes when no covered link reaches it any more, by its repository's id
-- as well as by the names it used.
create or replace function private.purge_after_link_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.kind = 'pr' then
    perform private.purge_github_status(r.id, old.ref::bigint)
    from (select old.repo_id as id where old.repo_id is not null
          union
          select n.repo_id from public.github_installation_repos n
          where lower(n.owner) = lower(old.owner) and lower(n.repo) = lower(old.repo)) r;
  end if;
  return old;
end $$;

-- A name GitHub was asked about for a workspace and did not lead to a repository it covers: not
-- asked again for an hour.
create table private.github_name_misses (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  owner text not null,
  repo text not null,
  tried_at timestamptz not null default now(),
  primary key (workspace_id, owner, repo)
);

create function private.github_name_missed(ws uuid, owner text, repo text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.github_name_misses m
    where m.workspace_id = ws and m.owner = lower(github_name_missed.owner) and m.repo = lower(github_name_missed.repo)
      and m.tried_at > now() - interval '1 hour' and private.is_member(ws)
  )
$$;

-- When GitHub was last asked about a name for a workspace, if ever.
create function private.github_name_tried_at(ws uuid, owner text, repo text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select m.tried_at from private.github_name_misses m
  where m.workspace_id = ws and m.owner = lower(github_name_tried_at.owner) and m.repo = lower(github_name_tried_at.repo)
    and private.is_member(ws)
$$;

create function private.github_misses_this_hour(ws uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from private.github_name_misses m
  where m.workspace_id = ws and m.tried_at > now() - interval '1 hour' and private.is_member(ws)
$$;

-- Where a refresh asks GitHub for a moved repository: the names a card's or a workspace's links use
-- that match no covered repository and were not asked about in the last hour, three at most (never
-- asked first, then the longest ago, so no name waits behind others that keep missing), each
-- with every installation the workspace links and the repositories it covers in it (500 at most,
-- GitHub's limit for one token). A workspace whose names missed twenty times in the hour asks
-- nothing more until it passes: an installation's rate limit is shared by every workspace linking it.
create function public.github_names_to_resolve(card uuid default null, ws uuid default null)
returns table (workspace_id uuid, owner text, repo text, installation_id bigint, repo_ids bigint[])
language sql stable security invoker set search_path = '' as $$
  with names as (
    select n.workspace_id, n.owner, n.repo from (
      select distinct l.workspace_id, lower(l.owner) as owner, lower(l.repo) as repo
      from public.card_links l
      where l.kind = 'pr' and (card is null or l.card_id = card) and (ws is null or l.workspace_id = ws)
        and (card is not null or ws is not null)
        and private.covered_repo(l.workspace_id, l.repo_id, l.owner, l.repo) is null
        and not private.github_name_missed(l.workspace_id, l.owner, l.repo)
        and private.github_misses_this_hour(l.workspace_id) < 20
    ) n
    order by private.github_name_tried_at(n.workspace_id, n.owner, n.repo) nulls first, 1, 2, 3
    limit 3
  )
  select n.workspace_id, n.owner, n.repo, c.installation_id, c.repo_ids
  from names n
  join lateral (
    select w.installation_id, (array_agg(w.repo_id order by w.repo_id))[1:500] as repo_ids
    from public.workspace_github_repos w
    join public.github_installations i on i.id = w.installation_id and i.suspended_at is null
    where w.workspace_id = n.workspace_id
    group by w.installation_id
  ) c on true
$$;


-- What GitHub said a name now is, for a workspace: a repository id from its redirect, or null when
-- the name leads nowhere the workspace covers. Links naming it take the id when the workspace
-- covers that repository; otherwise the name is not asked about again for an hour. Returns how
-- many links took the id; their cards are signalled.
create function public.github_name_resolved(secret text, ws uuid, owner text, repo text, repo_id bigint)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  pinned integer := 0;
begin
  perform private.github_ingest(secret);
  if repo_id is not null and private.covers(ws, repo_id) then
    with moved as (
      update public.card_links l set repo_id = github_name_resolved.repo_id
      where l.workspace_id = ws and l.kind = 'pr' and lower(l.owner) = lower(github_name_resolved.owner)
        and lower(l.repo) = lower(github_name_resolved.repo)
        and private.covered_repo(l.workspace_id, l.repo_id, l.owner, l.repo) is null
      returning l.card_id
    ), signalled as (
      insert into public.github_card_signals (workspace_id, card_id)
      select distinct ws, m.card_id from moved m
      returning 1
    )
    select count(*) into pinned from moved;
    delete from private.github_name_misses m
    where m.workspace_id = ws and m.owner = lower(github_name_resolved.owner) and m.repo = lower(github_name_resolved.repo);
    if pinned > 0 then
      return pinned;
    end if;
  end if;
  insert into private.github_name_misses (workspace_id, owner, repo)
  values (ws, lower(github_name_resolved.owner), lower(github_name_resolved.repo))
  on conflict on constraint github_name_misses_pkey do update set tried_at = now();
  return 0;
end $$;

revoke all on function private.covers, private.covered_repo, private.pin_links, private.pin_on_cover,
  private.pin_on_rename, private.github_name_missed, private.github_name_tried_at, private.github_misses_this_hour
  from public, anon, authenticated;
grant execute on function private.covers, private.covered_repo, private.github_name_missed,
  private.github_name_tried_at, private.github_misses_this_hour to authenticated;
revoke all on function public.github_names_to_resolve from public, anon;
grant execute on function public.github_names_to_resolve to authenticated;
revoke all on function public.github_name_resolved from public, anon, authenticated;
grant execute on function public.github_name_resolved to anon;
