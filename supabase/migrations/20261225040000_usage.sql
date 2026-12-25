-- Token counts per claim, reported by Claude Code's plugin while a session holds a card: what a card
-- cost at least, once priced (src/domain/prices.ts). Written only by `report_usage`, read by
-- members only through `card_costs`, which names no person and no claim (docs/board.md, "Token counts").

-- One row per claim made with the `report_usage` grant, opened by the trigger below. `claim_id` has
-- no foreign key: a claim's own row goes when it ends, and its counts stay on the card.
create table public.claim_usage (
  claim_id uuid primary key,
  card_id uuid not null references public.cards (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  client_id uuid,
  started_at timestamptz not null,
  ended_at timestamptz,
  first_reported_at timestamptz,
  last_reported_at timestamptz
);
create index claim_usage_card on public.claim_usage (card_id);
create index claim_usage_workspace on public.claim_usage (workspace_id);
create index claim_usage_user on public.claim_usage (user_id);

create table public.claim_usage_models (
  claim_id uuid not null references public.claim_usage (claim_id) on delete cascade,
  model text not null,
  input bigint not null,
  output bigint not null,
  cache_write_5m bigint not null,
  cache_write_1h bigint not null,
  cache_read bigint not null,
  primary key (claim_id, model)
);

-- No policy on either: the functions below are the only way in and out.
alter table public.claim_usage enable row level security;
alter table public.claim_usage_models enable row level security;

-- A row whose person goes with their account loses its client too, in the same write, so no moment of
-- the deletion leaves one behind. The tokens stay with their card.
create function private.forget_usage_client() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is null then
    new.client_id := null;
  end if;
  return new;
end $$;

create trigger claim_usage_forget_client before update of user_id on public.claim_usage
for each row execute function private.forget_usage_client();

-- A claim made by an MCP client with the grant opens its row; `can` alone says yes to any member on
-- the web. A takeover, which only the web does, ends the old claim and measures nothing. The person's
-- earlier rows that ended with no report, and can take none any more, go: they would only say who
-- claimed what when. `skip locked`, so this waits for no other lock.
create function private.open_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id then
      update public.claim_usage u set ended_at = least(now(), old.expires_at) where u.claim_id = old.id;
    end if;
  elsif private.request_client() is not null and private.can(new.workspace_id, 'report_usage') then
    delete from public.claim_usage u where u.claim_id in (
      select o.claim_id from public.claim_usage o
      where o.user_id = new.user_id and o.first_reported_at is null and o.ended_at < now() - interval '10 minutes'
      for update skip locked);
    insert into public.claim_usage (claim_id, card_id, workspace_id, user_id, client_id, started_at)
    values (new.id, new.card_id, new.workspace_id, new.user_id, new.client_id, new.claimed_at);
  end if;
  return null;
end $$;

create trigger card_claims_open_usage after insert or update on public.card_claims
for each row execute function private.open_usage();

-- Every other ending deletes the claim. One statement can end several claims (`next_card`'s sweep, a
-- member leaving), so their rows are locked in id order, as `delete_my_usage` locks them. A deleted
-- card or workspace cascades in its own order: Postgres aborts one side of that rare deadlock.
create function private.end_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.claim_usage u where u.claim_id in (select g.id from gone g)
  order by u.claim_id for no key update;
  update public.claim_usage u set ended_at = least(now(), g.expires_at) from gone g where u.claim_id = g.id;
  return null;
end $$;

create trigger card_claims_end_usage after delete on public.card_claims
referencing old table as gone for each statement execute function private.end_usage();

-- Whether a claim of the calling client's own takes token counts: what `claim_card` and `next_card`
-- tell the plugin, which counts nothing without it.
create function public.claim_takes_usage(claim uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.claim_usage u
                 where u.claim_id = claim_takes_usage.claim and u.user_id = auth.uid()
                   and u.client_id = private.request_client())
$$;

-- Whether `usage` is what the plugin sends: 1 to 8 models, each named once with its five counts,
-- whole numbers up to five billion.
create function private.usage_valid(usage jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  field text;
  seen text[] := '{}';
begin
  if jsonb_typeof(usage) is distinct from 'array' or jsonb_array_length(usage) not between 1 and 8 then
    return false;
  end if;
  for item in select * from jsonb_array_elements(usage) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'model') is distinct from 'string'
       or item ->> 'model' !~ '^[a-z0-9.-]{1,64}$' or item ->> 'model' = any (seen) then
      return false;
    end if;
    seen := seen || (item ->> 'model');
    foreach field in array array['input', 'output', 'cache_write_5m', 'cache_write_1h', 'cache_read'] loop
      if jsonb_typeof(item -> field) is distinct from 'number' then
        return false;
      end if;
      if (item ->> field)::numeric not between 0 and 5000000000 or (item ->> field)::numeric % 1 <> 0 then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end $$;

-- A claim's running totals, from the client that holds it: `{stored}`. Each count keeps the larger of
-- the stored and the given value, so a repeated, late or out-of-order report does no harm.
-- Totals sent after the claim ended may hold work done since, so they are refused with
-- `ended_ms_ago`: the session may not know that the claim was released or taken over on the web, or
-- that it ran out. For ten minutes it can then send, `closing`, its totals as they stood at the end.
-- An expired claim ended at its expiry, whoever deletes its row later. Every other refusal is the same
-- `{stored: false}`, so a caller learns nothing about a claim that is not its own. Writes no activity
-- and does not renew the claim.
create function public.report_usage(claim uuid, usage jsonb, closing boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  held public.claim_usage;
  ended timestamptz;
  refused constant jsonb := '{"stored": false}';
begin
  if private.request_client() is null or not private.usage_valid(usage) then
    return refused;
  end if;
  -- The one row lock taken here: a release waits for it, or this report waits for the release and
  -- then reads its `ended_at`. The claim itself is read without a lock.
  select * into held from public.claim_usage u
  where u.claim_id = report_usage.claim and u.user_id = auth.uid() and u.client_id = private.request_client()
  for no key update;
  if held.claim_id is null or not private.can(held.workspace_id, 'report_usage') then
    return refused;
  end if;
  ended := coalesce(held.ended_at, (
    select k.expires_at from public.card_claims k where k.id = held.claim_id and k.expires_at <= now()
  ));
  if ended < now() - interval '10 minutes' then
    return refused;
  end if;
  -- The clock, not the transaction's start: this report may have waited for the release.
  if ended is not null and closing is not true then
    return refused || jsonb_build_object(
      'ended_ms_ago', ceil(extract(epoch from clock_timestamp() - ended) * 1000)::bigint);
  end if;
  if (select count(*) from (
        select m.model from public.claim_usage_models m where m.claim_id = held.claim_id
        union select item ->> 'model' from jsonb_array_elements(usage) as item
      ) as models) > 8 then
    return refused;
  end if;
  insert into public.claim_usage_models as m
    (claim_id, model, input, output, cache_write_5m, cache_write_1h, cache_read)
  select held.claim_id, x.model, x.input, x.output, x.cache_write_5m, x.cache_write_1h, x.cache_read
  from jsonb_to_recordset(usage)
    as x(model text, input numeric, output numeric, cache_write_5m numeric, cache_write_1h numeric, cache_read numeric)
  on conflict (claim_id, model) do update set
    input = greatest(m.input, excluded.input),
    output = greatest(m.output, excluded.output),
    cache_write_5m = greatest(m.cache_write_5m, excluded.cache_write_5m),
    cache_write_1h = greatest(m.cache_write_1h, excluded.cache_write_1h),
    cache_read = greatest(m.cache_read, excluded.cache_read);
  -- Never later than the claim, so a last count can't pass for one of the claim that follows.
  update public.claim_usage u
  set first_reported_at = coalesce(u.first_reported_at, least(now(), ended)), last_reported_at = least(now(), ended)
  where u.claim_id = held.claim_id;
  return '{"stored": true}';
end $$;

-- A workspace's token counts by card and model, archived cards included, for its members on the web:
-- `[{card_id, milestone_id, model, input, …, first_day, last_day, last_reported_at}]`. The days span
-- every claim that used the model, for the price in force. A claim's exact time is in the activity
-- beside its person, so a model comes with days only, and the time of the last report is the card's.
-- That blurs who used which model and does not hide it: two claims on different days still tell. One
-- JSON value, since a list of rows is cut at the API's row limit. It names no person, client or
-- claim, which a view could not hide.
create function public.card_costs(ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception 'read costs from the web app';
  end if;
  if not private.is_member(ws) then
    return '[]';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.card_id, r.model) from (
      select u.card_id, c.milestone_id, m.model,
             sum(m.input) as input, sum(m.output) as output,
             sum(m.cache_write_5m) as cache_write_5m, sum(m.cache_write_1h) as cache_write_1h,
             sum(m.cache_read) as cache_read,
             min(u.started_at at time zone 'UTC')::date as first_day,
             max(u.last_reported_at at time zone 'UTC')::date as last_day,
             max(max(u.last_reported_at)) over (partition by u.card_id) as last_reported_at
      from public.claim_usage u
      join public.claim_usage_models m on m.claim_id = u.claim_id
      join public.cards c on c.id = u.card_id
      where u.workspace_id = ws
      group by u.card_id, c.milestone_id, m.model
    ) as r
  ), '[]');
end $$;

-- How many cards carry counts of the caller's, in every workspace, left ones included.
create function public.my_measured_cards() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception 'read costs from the web app';
  end if;
  return (select count(distinct u.card_id) from public.claim_usage u
          where u.user_id = auth.uid() and u.first_reported_at is not null);
end $$;

-- Deletes the caller's counts, in every workspace, left ones included. The rows go whole, so a claim
-- still held stores nothing more: a row opens only when a claim starts.
create function public.delete_my_usage() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception 'delete your counts from the web app';
  end if;
  perform 1 from public.claim_usage u where u.user_id = auth.uid() order by u.claim_id for update;
  delete from public.claim_usage u where u.user_id = auth.uid();
end $$;

-- As before, plus the person's token counts.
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

revoke all on function private.forget_usage_client, private.open_usage, private.end_usage,
  private.usage_valid from public, anon;
grant execute on function private.forget_usage_client, private.open_usage, private.end_usage,
  private.usage_valid to authenticated;
revoke all on function public.claim_takes_usage, public.report_usage, public.card_costs,
  public.my_measured_cards, public.delete_my_usage from public, anon;
grant execute on function public.claim_takes_usage, public.report_usage, public.card_costs,
  public.my_measured_cards, public.delete_my_usage to authenticated;
