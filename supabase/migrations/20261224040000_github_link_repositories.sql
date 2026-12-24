-- A workspace links the repositories its owner picks, not whole installations: of what GitHub
-- showed the owner they reach, only the ones they tick. An installation stays linked while it
-- covers at least one repository.

-- What GitHub showed the person, as before, and for each repository whether the request's
-- workspace covers it now, so an update starts from what is linked; `others` counts the
-- repositories the workspace covers there that GitHub did not show this person, which a save drops.
drop function public.github_link_choices(uuid);
create function public.github_link_choices(nonce uuid)
returns table (installation_id bigint, account text, account_type text, repos jsonb, linked boolean, others integer)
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
         coalesce((select jsonb_agg(jsonb_build_object(
                            'id', n.repo_id, 'owner', n.owner, 'name', n.repo,
                            'covered', exists (select 1 from public.workspace_github_repos c
                                               where c.workspace_id = request.workspace_id
                                                 and c.installation_id = i.id and c.repo_id = n.repo_id))
                          order by lower(n.owner), lower(n.repo))
                   from public.github_installation_repos n
                   where n.installation_id = i.id
                     and n.repo_id in (select (x.v)::bigint from jsonb_array_elements(v.v -> 'repos') x(v))), '[]'),
         exists (select 1 from public.workspace_github_installations w
                 where w.workspace_id = request.workspace_id and w.installation_id = i.id),
         (select count(*)::integer from public.workspace_github_repos c
          where c.workspace_id = request.workspace_id and c.installation_id = i.id
            and c.repo_id not in (select (x.v)::bigint from jsonb_array_elements(v.v -> 'repos') x(v)))
  from jsonb_array_elements(coalesce(request.verified, '[]')) v(v)
  join public.github_installations i on i.id = (v.v ->> 'id')::bigint
  where i.suspended_at is null
  order by lower(i.account_login);
end $$;

-- Links the repositories the owner picked in one verified installation to the request's
-- workspace, under their own token: the workspace covers there exactly the picked ones GitHub
-- showed this owner, as their proof (`linked_by`), so it goes with them when they leave. None
-- picked unlinks the installation. A save that changes nothing writes and logs nothing. That
-- installation leaves the request, which goes with its last one. Returns how many repositories
-- the workspace covers there now.
create function public.link_github_repositories(nonce uuid, installation bigint, repos bigint[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  request private.github_link_requests;
  shown bigint[];
  chosen bigint[];
  before bigint[];
  prover uuid;
  account text;
  was boolean;
  covered integer;
begin
  if not private.is_web() then
    raise exception 'link the GitHub App from the web app';
  end if;
  perform private.prune_link_requests();
  select * into request from private.github_link_requests r
  where r.nonce = link_github_repositories.nonce and r.user_id = auth.uid() and r.expires_at > now()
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
  if coalesce(cardinality(repos), 0) > 1000 then
    raise exception 'link at most 1,000 repositories at once';
  end if;
  select coalesce(array_agg(distinct x.v::bigint), '{}') into shown
  from jsonb_array_elements(request.verified) v(v), jsonb_array_elements(v.v -> 'repos') x(v)
  where (v.v ->> 'id')::bigint = installation;
  -- Only what GitHub showed this person in that installation, and the installation still holds.
  select coalesce(array_agg(r), '{}') into chosen
  from unnest(shown) r
  where r = any (coalesce(repos, '{}'))
    and exists (select 1 from public.github_installation_repos n where n.installation_id = installation and n.repo_id = r);
  select i.account_login into account from public.github_installations i
  where i.id = installation and i.suspended_at is null;
  if account is null then
    raise exception 'that installation is suspended or gone';
  end if;

  select w.linked_by into prover from public.workspace_github_installations w
  where w.workspace_id = request.workspace_id and w.installation_id = installation;
  was := found;
  select coalesce(array_agg(w.repo_id order by w.repo_id), '{}') into before from public.workspace_github_repos w
  where w.workspace_id = request.workspace_id and w.installation_id = installation;
  select coalesce(array_agg(r order by r), '{}') into chosen from unnest(chosen) r;
  if cardinality(chosen) = 0 then
    -- The repositories go with the link, so the empty-installation trigger finds nothing to log.
    delete from public.workspace_github_installations w
    where w.workspace_id = request.workspace_id and w.installation_id = installation;
  elsif not (was and prover = auth.uid() and before = chosen) then
    insert into public.workspace_github_installations (workspace_id, installation_id, linked_by)
    values (request.workspace_id, installation, auth.uid())
    on conflict (workspace_id, installation_id) do update set linked_by = excluded.linked_by, created_at = now();
    -- The new ones first: an installation left with no repository is unlinked.
    insert into public.workspace_github_repos (workspace_id, installation_id, repo_id)
    select request.workspace_id, installation, r from unnest(chosen) r
    on conflict do nothing;
    delete from public.workspace_github_repos w
    where w.workspace_id = request.workspace_id and w.installation_id = installation and w.repo_id <> all (chosen);
  end if;

  update private.github_link_requests r
  set verified = coalesce((select jsonb_agg(v.v) from jsonb_array_elements(request.verified) v(v)
                           where (v.v ->> 'id')::bigint <> installation), '[]')
  where r.nonce = link_github_repositories.nonce;
  delete from private.github_link_requests r
  where r.nonce = link_github_repositories.nonce and r.verified = '[]'::jsonb;

  covered := cardinality(chosen);
  if covered = 0 then
    if was then
      perform private.log(request.workspace_id, null, 'github.installation_unlinked',
        jsonb_build_object('installation_id', installation, 'account', account));
    end if;
  elsif not (was and prover = auth.uid() and before = chosen) then
    perform private.log(request.workspace_id, null, 'github.installation_linked', jsonb_build_object(
      'installation_id', installation, 'account', account, 'updated', was, 'repositories', covered));
  end if;
  return covered;
end $$;

drop function public.link_github_installation(uuid, bigint);

-- A repository that leaves an installation on GitHub leaves every workspace; an installation
-- left covering none of a workspace's repositories is unlinked from it.
create function private.unlink_empty_installations() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  for w in
    delete from public.workspace_github_installations l
    using (select distinct o.workspace_id, o.installation_id from gone o) g
    where l.workspace_id = g.workspace_id and l.installation_id = g.installation_id
      and not exists (select 1 from public.workspace_github_repos r
                      where r.workspace_id = l.workspace_id and r.installation_id = l.installation_id)
    returning l.workspace_id, l.installation_id
  loop
    perform private.log(w.workspace_id, null, 'github.installation_removed', jsonb_build_object(
      'installation_id', w.installation_id,
      'account', (select i.account_login from public.github_installations i where i.id = w.installation_id),
      'reason', 'no repository'));
  end loop;
  return null;
end $$;

create trigger workspace_github_repos_unlink_empty after delete on public.workspace_github_repos
referencing old table as gone
for each statement execute function private.unlink_empty_installations();

-- Links that cover no repository, which linking allowed before, go now.
with gone as (
  delete from public.workspace_github_installations l
  where not exists (select 1 from public.workspace_github_repos r
                    where r.workspace_id = l.workspace_id and r.installation_id = l.installation_id)
  returning l.workspace_id, l.installation_id
)
select private.log(g.workspace_id, null, 'github.installation_removed', jsonb_build_object(
  'installation_id', g.installation_id,
  'account', (select i.account_login from public.github_installations i where i.id = g.installation_id),
  'reason', 'no repository'))
from gone g;

revoke all on function private.unlink_empty_installations from public, anon, authenticated;
revoke all on function public.github_link_choices from public, anon;
grant execute on function public.github_link_choices to authenticated;
revoke all on function public.link_github_repositories from public, anon;
grant execute on function public.link_github_repositories to authenticated;
