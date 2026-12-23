-- A pull request GitHub answers 404 for (deleted, or the number is an issue's) is noted for ten
-- minutes, so a refresh does not ask GitHub for it again on every call.

create table private.github_pr_missing (
  repo_id bigint not null,
  number bigint not null,
  checked_at timestamptz not null default now(),
  primary key (repo_id, number)
);
alter table private.github_pr_missing enable row level security;
revoke all on private.github_pr_missing from public, anon, authenticated;

-- When a pull request a caller can see was last found missing; null otherwise.
create function private.github_missing_at(target_repo bigint, target_number bigint) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select m.checked_at from private.github_pr_missing m
  where m.repo_id = target_repo and m.number = target_number and private.can_see_pr(target_repo, target_number)
$$;

create or replace function public.github_pr_gone(secret text, installation bigint, repo_id bigint, number bigint)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.github_ingest(secret);
  if not exists (select 1 from public.github_installation_repos r
                 join public.github_installations i on i.id = r.installation_id and i.suspended_at is null
                 where r.installation_id = installation and r.repo_id = github_pr_gone.repo_id) then
    return;
  end if;
  delete from public.github_pr_status s where s.repo_id = github_pr_gone.repo_id and s.number = github_pr_gone.number;
  delete from private.github_pr_missing m where m.checked_at < now() - interval '1 day';
  insert into private.github_pr_missing (repo_id, number) values (github_pr_gone.repo_id, github_pr_gone.number)
  on conflict on constraint github_pr_missing_pkey do update set checked_at = now();
end $$;

-- As before, less the pull requests found missing in the last ten minutes and not read since.
create or replace function public.github_links_to_refresh(card uuid default null, ws uuid default null)
returns table (installation_id bigint, repo_id bigint, owner text, repo text, number bigint, fetched_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select t.installation_id, t.repo_id, t.owner, t.repo, t.number, t.fetched_at from (
    select distinct on (r.repo_id, l.ref::bigint) w.installation_id, r.repo_id, r.owner, r.repo, l.ref::bigint as number,
           (select s.fetched_at from public.github_pr_status s where s.repo_id = r.repo_id and s.number = l.ref::bigint)
             as fetched_at,
           private.github_missing_at(r.repo_id, l.ref::bigint) as missing_at
    from public.card_links l
    join public.workspace_github_repos w on w.workspace_id = l.workspace_id
    join private.github_repo_names(w.installation_id, w.repo_id) r
      on lower(r.owner) = lower(l.owner) and lower(r.repo) = lower(l.repo)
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

revoke all on function private.github_missing_at from public, anon, authenticated;
grant execute on function private.github_missing_at to authenticated;
revoke all on function public.github_pr_gone from public, anon, authenticated;
grant execute on function public.github_pr_gone to anon;
revoke all on function public.github_links_to_refresh from public, anon;
grant execute on function public.github_links_to_refresh to authenticated;
