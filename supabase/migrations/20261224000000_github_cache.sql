-- The GitHub App's status cache and its ingest (docs/plans/github-app.md). The App's webhook and
-- refresh have no user token: they call the `github_*` functions below as `anon`, with an ingest
-- secret whose SHA-256 alone is stored here, and every row they cause is stamped with the source
-- `github`. The cache holds pull request state and check counts only, for linked pull requests.

-- Who caused an activity row when it is neither a person nor an OAuth client.
create type public.activity_source as enum ('github');

alter table public.activity add column source public.activity_source;
alter table public.activity
  add constraint activity_source_alone check (source is null or (actor_id is null and client_id is null));

-- The source behind this request: set by an ingest function for its own transaction, and honoured
-- only while no one is signed in, so no person's request is ever stamped GitHub. PostgREST lets a
-- client set only `request.*` settings, so `punaise.source` comes from the functions below alone.
create function private.request_source() returns public.activity_source
language sql stable set search_path = '' as $$
  select case when auth.uid() is null
    then nullif(current_setting('punaise.source', true), '')::public.activity_source end
$$;

-- As in `20261223120000_claims.sql`, plus the row's source.
create or replace function private.log_with(ws uuid, card uuid, kind text, data jsonb, creator uuid, assignee uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  insert into public.activity (workspace_id, card_id, actor_id, client_id, client_name, kind, data,
                               card_creator, card_assignee, source)
  values (ws, card, auth.uid(), client,
          case when client is null then null else private.client_name(client) end, kind, data,
          creator, assignee, private.request_source());
  if card is not null and kind not like 'card.claim%' then
    update public.card_claims k set lease = k.lease
    where k.card_id = card and k.user_id = auth.uid() and k.client_id is not distinct from client
      and k.expires_at > now() and k.expires_at < now() + k.lease - interval '5 minutes'
      and private.can(k.workspace_id, 'claim');
  end if;
end $$;

-- The ingest secret's hash, one row. Set by the project's owner in the SQL editor; no API role
-- reads or writes it.
create table private.github_settings (
  id boolean primary key default true check (id),
  ingest_secret_hash bytea not null check (octet_length(ingest_secret_hash) = 32),
  updated_at timestamptz not null default now()
);

create function private.set_github_ingest_secret(secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if secret is null or length(secret) < 32 then
    raise exception 'an ingest secret has at least 32 characters';
  end if;
  insert into private.github_settings (ingest_secret_hash) values (extensions.digest(secret, 'sha256'))
  on conflict (id) do update set ingest_secret_hash = excluded.ingest_secret_hash, updated_at = now();
end $$;

-- Lets an ingest function through, or refuses it in fixed words. Two hashes are compared, so
-- the time taken says nothing about the secret. Then marks the transaction as GitHub's.
create function private.github_ingest(secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if secret is null or length(secret) > 200 or not exists (
    select 1 from private.github_settings s where s.ingest_secret_hash = extensions.digest(secret, 'sha256')
  ) then
    raise exception 'not allowed';
  end if;
  perform set_config('punaise.source', 'github', true);
end $$;

create function private.github_owner_valid(owner text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select owner ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$' and position('--' in owner) = 0
$$;

create function private.github_repo_valid(repo text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select repo ~ '^[A-Za-z0-9._-]{1,100}$' and repo not in ('.', '..')
$$;

-- The App's installations, as GitHub reports them.
create table public.github_installations (
  id bigint primary key check (id > 0),
  account_login text not null check (private.github_owner_valid(account_login)),
  account_type text not null check (account_type in ('User', 'Organization')),
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Each installation's repositories, by GitHub's id, with their current names.
create table public.github_installation_repos (
  installation_id bigint not null references public.github_installations (id) on delete cascade,
  repo_id bigint not null check (repo_id > 0),
  owner text not null check (private.github_owner_valid(owner)),
  repo text not null check (private.github_repo_valid(repo)),
  primary key (installation_id, repo_id)
);
create index github_installation_repos_name on public.github_installation_repos (lower(owner), lower(repo));
create index github_installation_repos_repo on public.github_installation_repos (repo_id);

-- An installation linked to a workspace by one of its owners, and the repositories that owner
-- proved they can reach in it. Coverage is `workspace_github_repos`: a link's status shows only
-- where its workspace holds the repository.
create table public.workspace_github_installations (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  installation_id bigint not null references public.github_installations (id) on delete cascade,
  linked_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (workspace_id, installation_id)
);
create index workspace_github_installations_installation on public.workspace_github_installations (installation_id);
create index workspace_github_installations_linker on public.workspace_github_installations (linked_by);

create table public.workspace_github_repos (
  workspace_id uuid not null,
  installation_id bigint not null,
  repo_id bigint not null check (repo_id > 0),
  primary key (workspace_id, installation_id, repo_id),
  foreign key (workspace_id, installation_id)
    references public.workspace_github_installations (workspace_id, installation_id) on delete cascade
);
create index workspace_github_repos_repo on public.workspace_github_repos (repo_id);

create type public.pr_state as enum ('open', 'draft', 'merged', 'closed');
create type public.checks_state as enum ('passing', 'failing', 'running', 'none');

-- One row per linked pull request, written by the App alone. No title, no people.
create table public.github_pr_status (
  repo_id bigint not null check (repo_id > 0),
  number bigint not null check (number > 0),
  state public.pr_state not null,
  head_sha text not null check (head_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'),
  checks public.checks_state,
  checks_passed smallint not null default 0 check (checks_passed >= 0),
  checks_failed smallint not null default 0 check (checks_failed >= 0),
  checks_running smallint not null default 0 check (checks_running >= 0),
  checks_sha text check (checks_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'),
  checks_observed_at timestamptz,
  pr_updated_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  primary key (repo_id, number),
  constraint github_pr_status_checks_known check (checks is null or checks_sha is not null)
);
create index github_pr_status_head on public.github_pr_status (repo_id, head_sha);

-- The lookup from a pull request to the links that point at it.
create index card_links_target on public.card_links (lower(owner), lower(repo), ref) where kind = 'pr';

-- Which cards' status changed, for open boards to reload. Insert only, kept an hour.
create table public.github_card_signals (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index github_card_signals_created on public.github_card_signals (created_at);
create index github_card_signals_card on public.github_card_signals (card_id);

-- Webhook deliveries processed, to refuse a repeat. Kept 7 days.
create table public.github_deliveries (
  delivery uuid primary key,
  event text not null check (length(event) between 1 and 60),
  received_at timestamptz not null default now()
);
create index github_deliveries_received on public.github_deliveries (received_at);

-- The repository a workspace's link points at, when the workspace covers it: by the covered
-- repositories' current names.
create function private.link_repo(ws uuid, owner text, repo text) returns bigint
language sql stable security definer set search_path = '' as $$
  select r.repo_id
  from public.workspace_github_repos w
  join public.github_installation_repos r on r.installation_id = w.installation_id and r.repo_id = w.repo_id
  join public.github_installations i on i.id = w.installation_id
  where w.workspace_id = ws and lower(r.owner) = lower(link_repo.owner) and lower(r.repo) = lower(link_repo.repo)
    and i.suspended_at is null
  limit 1
$$;

-- The covered links that point at a pull request, in every workspace: through the repository's
-- current names and each workspace's coverage.
create function private.covered_links(target_repo bigint, target_number bigint) returns setof public.card_links
language sql stable security definer set search_path = '' as $$
  select distinct l.*
  from public.github_installation_repos r
  join public.github_installations i on i.id = r.installation_id and i.suspended_at is null
  join public.card_links l
    on l.kind = 'pr' and lower(l.owner) = lower(r.owner) and lower(l.repo) = lower(r.repo) and l.ref = target_number::text
  join public.workspace_github_repos w
    on w.workspace_id = l.workspace_id and w.installation_id = r.installation_id and w.repo_id = r.repo_id
  where r.repo_id = target_repo
$$;

-- Whether the caller may see a pull request's status: they can read a workspace that covers its
-- repository and links to it.
create function private.can_see_pr(target_repo bigint, target_number bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.covered_links(target_repo, target_number) l where private.can(l.workspace_id, 'read')
  )
$$;

-- Drops the status rows no covered link points at any more: one pull request's, one repository's,
-- or every row.
create function private.purge_github_status(target_repo bigint default null, target_number bigint default null)
returns void
language sql security definer set search_path = '' as $$
  delete from public.github_pr_status s
  where (target_repo is null or s.repo_id = target_repo) and (target_number is null or s.number = target_number)
    and not exists (select 1 from private.covered_links(s.repo_id, s.number))
$$;

create function private.purge_after_link_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.kind = 'pr' then
    perform private.purge_github_status(r.repo_id, old.ref::bigint)
    from public.github_installation_repos r
    where lower(r.owner) = lower(old.owner) and lower(r.repo) = lower(old.repo);
  end if;
  return old;
end $$;

create trigger card_links_purge_github after delete on public.card_links
for each row execute function private.purge_after_link_delete();

create function private.purge_after_coverage_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.purge_github_status(old.repo_id);
  return old;
end $$;

create trigger workspace_github_repos_purge after delete on public.workspace_github_repos
for each row execute function private.purge_after_coverage_delete();

-- A link with its pull request's status, where its workspace covers the repository.
create view public.card_link_status with (security_invoker = true) as
select l.id as link_id, l.card_id, l.workspace_id, s.state, s.checks, s.checks_passed, s.checks_failed,
       s.checks_running, s.fetched_at
from public.card_links l
join public.github_pr_status s
  on l.kind = 'pr' and s.number = l.ref::bigint and s.repo_id = private.link_repo(l.workspace_id, l.owner, l.repo);

-- Every API role is refused these tables' writes; reads are below.
alter table public.github_installations enable row level security;
alter table public.github_installation_repos enable row level security;
alter table public.workspace_github_installations enable row level security;
alter table public.workspace_github_repos enable row level security;
alter table public.github_pr_status enable row level security;
alter table public.github_card_signals enable row level security;
alter table public.github_deliveries enable row level security;

create policy "github installations: read where linked" on public.github_installations for select to authenticated
using (exists (
  select 1 from public.workspace_github_installations w
  where w.installation_id = github_installations.id and private.can(w.workspace_id, 'read')
));
create policy "workspace installations: read" on public.workspace_github_installations for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "workspace repositories: read" on public.workspace_github_repos for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "pull request status: read where covered and linked" on public.github_pr_status for select to authenticated
using (private.can_see_pr(repo_id, number));
create policy "github signals: read" on public.github_card_signals for select to authenticated
using (private.can(workspace_id, 'read'));

alter publication supabase_realtime add table public.github_card_signals;

-- The ingest's own helpers.

-- One signal per card a pull request's covered links sit on, and signals past an hour pruned.
create function private.signal_cards(target_repo bigint, target_number bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.github_card_signals (workspace_id, card_id)
  select distinct l.workspace_id, l.card_id from private.covered_links(target_repo, target_number) l;
  delete from public.github_card_signals g
  where g.id in (select k.id from public.github_card_signals k where k.created_at < now() - interval '1 hour' limit 100);
end $$;

-- The workspaces an installation is linked to lose it: GitHub uninstalled or suspended it.
create function private.log_installation_removed(installation bigint, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w record;
begin
  for w in
    select l.workspace_id, i.account_login
    from public.workspace_github_installations l join public.github_installations i on i.id = l.installation_id
    where l.installation_id = installation
  loop
    perform private.log(w.workspace_id, null, 'github.installation_removed',
      jsonb_build_object('installation_id', installation, 'account', w.account_login, 'reason', reason));
  end loop;
end $$;

-- The ingest functions, run by `anon` with the secret.

-- Whether a delivery was already processed.
create function public.github_seen(secret text, delivery uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.github_ingest(secret);
  return exists (select 1 from public.github_deliveries d where d.delivery = github_seen.delivery);
end $$;

-- Records a processed delivery, and prunes those past 7 days, 100 at a time.
create function public.github_done(secret text, delivery uuid, event text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.github_ingest(secret);
  insert into public.github_deliveries (delivery, event) values (github_done.delivery, left(github_done.event, 60))
  on conflict do nothing;
  delete from public.github_deliveries d
  where d.delivery in (
    select k.delivery from public.github_deliveries k where k.received_at < now() - interval '7 days' limit 100
  );
end $$;

-- An installation's life and its repositories: `created`, `new_permissions_accepted`,
-- `unsuspend` and `added` upsert what they carry; `deleted` removes it, `suspend` marks it, and
-- `removed` drops the repositories named, each purging the statuses it no longer covers.
-- `repos` is `[{id, owner, name}]`, at most 1,000.
create function public.github_installation(secret text, installation bigint, action text, account text,
  account_type text, repos jsonb default '[]') returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids bigint[];
begin
  perform private.github_ingest(secret);
  if installation is null or installation <= 0 then
    raise exception 'an installation id is a positive number';
  end if;
  if jsonb_typeof(coalesce(repos, '[]')) <> 'array' or jsonb_array_length(coalesce(repos, '[]')) > 1000 then
    raise exception 'repositories are a list of at most 1,000';
  end if;
  select coalesce(array_agg((e.v ->> 'id')::bigint), '{}') into ids from jsonb_array_elements(coalesce(repos, '[]')) e(v);

  if action = 'deleted' then
    perform private.log_installation_removed(installation, 'uninstalled');
    delete from public.github_installations i where i.id = installation;
    perform private.purge_github_status();
    return;
  end if;
  if action = 'removed' then
    delete from public.workspace_github_repos w where w.installation_id = installation and w.repo_id = any (ids);
    delete from public.github_installation_repos r where r.installation_id = installation and r.repo_id = any (ids);
    perform private.purge_github_status(x) from unnest(ids) x;
    return;
  end if;
  if action not in ('created', 'new_permissions_accepted', 'suspend', 'unsuspend', 'added') then
    raise exception 'not an installation action';
  end if;

  insert into public.github_installations (id, account_login, account_type)
  values (installation, account, account_type)
  on conflict (id) do update set account_login = excluded.account_login, account_type = excluded.account_type,
    updated_at = now();
  insert into public.github_installation_repos (installation_id, repo_id, owner, repo)
  select installation, (e.v ->> 'id')::bigint, e.v ->> 'owner', e.v ->> 'name' from jsonb_array_elements(coalesce(repos, '[]')) e(v)
  on conflict (installation_id, repo_id) do update set owner = excluded.owner, repo = excluded.repo;
  -- A repository listed under a new name may leave statuses no covered link reaches.
  perform private.purge_github_status(x) from unnest(ids) x;

  if action = 'suspend' then
    if exists (select 1 from public.github_installations i where i.id = installation and i.suspended_at is null) then
      perform private.log_installation_removed(installation, 'suspended');
    end if;
    update public.github_installations i set suspended_at = coalesce(i.suspended_at, now()) where i.id = installation;
    perform private.purge_github_status(r.repo_id)
    from public.github_installation_repos r where r.installation_id = installation;
  elsif action = 'unsuspend' then
    update public.github_installations i set suspended_at = null where i.id = installation;
  end if;
end $$;

-- A pull request's state, from a delivery or a refresh. Stored only for a repository the
-- installation holds and when a covered link points at it. An older `pr_updated_at` is ignored;
-- an equal or newer one is applied (GitHub's timestamps have one-second resolution) and always
-- moves the stored time, so a late delivery cannot undo a newer one that changed nothing. A new
-- head clears the check counts. Returns whether the state or the head changed.
create function public.github_pr_status(secret text, installation bigint, repo_id bigint, owner text, repo text,
  number bigint, state public.pr_state, head_sha text, pr_updated_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  stored public.github_pr_status;
  renamed integer;
begin
  perform private.github_ingest(secret);
  if not exists (
    select 1 from public.github_installation_repos r join public.github_installations i on i.id = r.installation_id
    where r.installation_id = installation and r.repo_id = github_pr_status.repo_id and i.suspended_at is null
  ) then
    raise exception 'that repository is not in this installation';
  end if;
  if number is null or number <= 0 or pr_updated_at is null or state is null then
    raise exception 'a pull request needs its number, state and time';
  end if;
  -- GitHub's current names, from the payload: a rename updates the rows that hold them, and the
  -- repository's statuses no covered link reaches any more go.
  update public.github_installation_repos r set owner = github_pr_status.owner, repo = github_pr_status.repo
  where r.repo_id = github_pr_status.repo_id
    and (r.owner is distinct from github_pr_status.owner or r.repo is distinct from github_pr_status.repo);
  get diagnostics renamed = row_count;
  if renamed > 0 then
    perform private.purge_github_status(github_pr_status.repo_id);
  end if;

  if not exists (select 1 from private.covered_links(github_pr_status.repo_id, number)) then
    perform private.purge_github_status(github_pr_status.repo_id, number);
    return false;
  end if;

  select * into stored from public.github_pr_status s
  where s.repo_id = github_pr_status.repo_id and s.number = github_pr_status.number
  for update;
  if not found then
    insert into public.github_pr_status (repo_id, number, state, head_sha, pr_updated_at)
    values (github_pr_status.repo_id, number, state, head_sha, pr_updated_at)
    on conflict on constraint github_pr_status_pkey do nothing;
    if found then
      perform private.signal_cards(github_pr_status.repo_id, number);
      return true;
    end if;
    -- Another write stored the first row meanwhile: compare with it as with any stored row.
    select * into stored from public.github_pr_status s
    where s.repo_id = github_pr_status.repo_id and s.number = github_pr_status.number
    for update;
  end if;
  if pr_updated_at < stored.pr_updated_at then
    return false;
  elsif stored.state = state and stored.head_sha = head_sha then
    update public.github_pr_status s set pr_updated_at = github_pr_status.pr_updated_at, fetched_at = now()
    where s.repo_id = github_pr_status.repo_id and s.number = github_pr_status.number;
    return false;
  else
    update public.github_pr_status s
    set state = github_pr_status.state,
        head_sha = github_pr_status.head_sha,
        pr_updated_at = github_pr_status.pr_updated_at,
        fetched_at = now(),
        checks = case when s.checks_sha = github_pr_status.head_sha then s.checks end,
        checks_passed = case when s.checks_sha = github_pr_status.head_sha then s.checks_passed else 0 end,
        checks_failed = case when s.checks_sha = github_pr_status.head_sha then s.checks_failed else 0 end,
        checks_running = case when s.checks_sha = github_pr_status.head_sha then s.checks_running else 0 end,
        checks_observed_at = case when s.checks_sha = github_pr_status.head_sha then s.checks_observed_at end,
        checks_sha = case when s.checks_sha = github_pr_status.head_sha then s.checks_sha end
    where s.repo_id = github_pr_status.repo_id and s.number = github_pr_status.number;
  end if;
  perform private.signal_cards(github_pr_status.repo_id, number);
  return true;
end $$;

-- Whether a commit's checks are worth reading: a stored pull request of that repository has it
-- as its head. Saves GitHub calls for the many commits nobody links.
create function public.github_wants_checks(secret text, installation bigint, repo_id bigint, head_sha text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.github_ingest(secret);
  return exists (
    select 1 from public.github_pr_status s
    join public.github_installation_repos r on r.repo_id = s.repo_id and r.installation_id = installation
    join public.github_installations i on i.id = r.installation_id and i.suspended_at is null
    where s.repo_id = github_wants_checks.repo_id and s.head_sha = github_wants_checks.head_sha
  );
end $$;

-- The checks on one head commit of a repository, summarized by the server: `{passed, failed,
-- running}`. Applied to every stored pull request on that head, unless a later snapshot is
-- already there.
create function public.github_checks(secret text, installation bigint, repo_id bigint, head_sha text,
  observed_at timestamptz, passed integer, failed integer, running integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  numbers bigint[];
  k bigint;
begin
  perform private.github_ingest(secret);
  if not exists (
    select 1 from public.github_installation_repos r join public.github_installations i on i.id = r.installation_id
    where r.installation_id = installation and r.repo_id = github_checks.repo_id and i.suspended_at is null
  ) then
    raise exception 'that repository is not in this installation';
  end if;
  if least(passed, failed, running) < 0 or greatest(passed, failed, running) > 10000 or observed_at is null then
    raise exception 'check counts are between 0 and 10,000, with the time they were read';
  end if;
  with changed as (
  update public.github_pr_status s
  set checks = case when failed > 0 then 'failing' when running > 0 then 'running'
                    when passed > 0 then 'passing' else 'none' end::public.checks_state,
      checks_passed = passed, checks_failed = failed, checks_running = running,
      checks_sha = github_checks.head_sha, checks_observed_at = observed_at, fetched_at = now()
  where s.repo_id = github_checks.repo_id and s.head_sha = github_checks.head_sha
    and (s.checks_observed_at is null or s.checks_observed_at <= observed_at)
    and (s.checks, s.checks_passed, s.checks_failed, s.checks_running) is distinct from
        (case when failed > 0 then 'failing' when running > 0 then 'running'
              when passed > 0 then 'passing' else 'none' end::public.checks_state, passed, failed, running)
  returning s.number
  )
  select coalesce(array_agg(c.number), '{}') into numbers from changed c;
  foreach k in array numbers loop
    perform private.signal_cards(github_checks.repo_id, k);
  end loop;
  return cardinality(numbers);
end $$;

-- A pull request GitHub no longer serves (404 on a refresh): its row goes.
create function public.github_pr_gone(secret text, installation bigint, repo_id bigint, number bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.github_ingest(secret);
  delete from public.github_pr_status s
  where s.repo_id = github_pr_gone.repo_id and s.number = github_pr_gone.number
    and exists (select 1 from public.github_installation_repos r
                join public.github_installations i on i.id = r.installation_id and i.suspended_at is null
                where r.installation_id = installation and r.repo_id = github_pr_gone.repo_id);
end $$;

-- An installation repository's current names, for a caller who reads `workspace_github_repos`.
create function private.github_repo_names(target_installation bigint, target_repo bigint)
returns table (repo_id bigint, owner text, repo text)
language sql stable security definer set search_path = '' as $$
  select r.repo_id, r.owner, r.repo from public.github_installation_repos r
  join public.github_installations i on i.id = r.installation_id and i.suspended_at is null
  where r.installation_id = target_installation and r.repo_id = target_repo
$$;

-- Where a refresh asks: the pull requests a card or workspace links that its workspace covers,
-- with the installation and repository to read them through, those never read or read over a
-- minute ago first, 50 at most. Runs as the caller, so RLS on `card_links` decides which links
-- count.
create function public.github_links_to_refresh(card uuid default null, ws uuid default null)
returns table (installation_id bigint, repo_id bigint, owner text, repo text, number bigint, fetched_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select t.* from (
    select distinct on (r.repo_id, l.ref::bigint) w.installation_id, r.repo_id, r.owner, r.repo, l.ref::bigint as number,
           (select s.fetched_at from public.github_pr_status s where s.repo_id = r.repo_id and s.number = l.ref::bigint)
             as fetched_at
    from public.card_links l
    join public.workspace_github_repos w on w.workspace_id = l.workspace_id
    join private.github_repo_names(w.installation_id, w.repo_id) r
      on lower(r.owner) = lower(l.owner) and lower(r.repo) = lower(l.repo)
    where l.kind = 'pr' and (card is null or l.card_id = card) and (ws is null or l.workspace_id = ws)
      and (card is not null or ws is not null)
    order by r.repo_id, l.ref::bigint
  ) t
  where t.fetched_at is null or t.fetched_at < now() - interval '1 minute'
  order by t.fetched_at nulls first, t.repo_id, t.number
  limit 50
$$;

revoke all on function private.request_source, private.set_github_ingest_secret, private.github_ingest,
  private.link_repo, private.covered_links, private.can_see_pr, private.purge_github_status,
  private.purge_after_link_delete, private.purge_after_coverage_delete, private.signal_cards,
  private.log_installation_removed, private.github_repo_names, private.github_owner_valid,
  private.github_repo_valid from public, anon, authenticated;
grant execute on function private.request_source, private.link_repo, private.can_see_pr, private.github_repo_names,
  private.github_owner_valid, private.github_repo_valid to authenticated;
grant execute on function private.request_source, private.github_owner_valid, private.github_repo_valid to anon;

revoke all on function public.github_seen, public.github_done, public.github_installation, public.github_pr_status,
  public.github_wants_checks, public.github_checks, public.github_pr_gone from public, anon, authenticated;
grant execute on function public.github_seen, public.github_done, public.github_installation, public.github_pr_status,
  public.github_wants_checks, public.github_checks, public.github_pr_gone to anon;

revoke all on function public.github_links_to_refresh from public, anon;
grant execute on function public.github_links_to_refresh to authenticated;

revoke all on public.github_installations, public.github_installation_repos, public.workspace_github_installations,
  public.workspace_github_repos, public.github_pr_status, public.github_card_signals, public.github_deliveries
  from anon, authenticated;
grant select on public.github_installations, public.workspace_github_installations, public.workspace_github_repos,
  public.github_pr_status, public.github_card_signals to authenticated;
revoke all on public.card_link_status from anon, authenticated;
grant select on public.card_link_status to authenticated;
