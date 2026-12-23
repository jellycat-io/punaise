-- Claims: a person, through a client or the web, says they are working a card, for a lease that
-- expires on its own. Advisory: a claim stops no edit; `claim_card` and `next_card` respect it.
-- Also the ready column `next_card` reads, and `private.card_ready`, the hook the dependencies
-- batch fills in (docs/plans/claim-and-milestones.md).

-- The ready column: at most one per workspace, never the done column too.
alter table public.columns add column ready boolean not null default false;
create unique index columns_one_ready on public.columns (workspace_id) where ready;
alter table public.columns add constraint columns_ready_not_done check (not (done and ready));

-- A new column is never born done or ready; as before, at most 20 per workspace.
create or replace function private.guard_column_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.done := false;
  new.ready := false;
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select count(*) from public.columns c where c.workspace_id = new.workspace_id) >= 20 then
    raise exception 'a workspace holds at most 20 columns';
  end if;
  return new;
end $$;

-- As before, plus marking or unmarking the ready column, so a direct PATCH logs too.
create or replace function private.log_column() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and exists (
    select 1 from public.workspaces w where w.id = new.workspace_id and w.created_at = now()
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, null, 'column.created',
      jsonb_build_object('column_id', new.id, 'name', new.name));
    return new;
  end if;
  if new.name <> old.name then
    perform private.log(new.workspace_id, null, 'column.renamed',
      jsonb_build_object('column_id', new.id, 'from', old.name, 'to', new.name));
  end if;
  if new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, null, 'column.moved', jsonb_build_object('column_id', new.id));
  end if;
  if new.done <> old.done then
    perform private.log(new.workspace_id, null, case when new.done then 'column.done_set' else 'column.done_cleared' end,
      jsonb_build_object('column_id', new.id, 'name', new.name));
  end if;
  if new.ready <> old.ready then
    perform private.log(new.workspace_id, null, case when new.ready then 'column.ready_set' else 'column.ready_cleared' end,
      jsonb_build_object('column_id', new.id, 'name', new.name));
  end if;
  return new;
end $$;

-- Marks `target` as the workspace's ready column, or none for null, as `set_done_column` does
-- the done one. Returns the ready column, if any.
create function public.set_ready_column(ws uuid, target uuid default null)
returns setof public.columns
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.can(ws, 'manage_board') then
    raise exception 'you may not manage this board';
  end if;
  perform 1 from public.columns c where c.workspace_id = ws order by c.id for no key update;
  if target is not null and not exists (select 1 from public.columns c where c.id = target and c.workspace_id = ws) then
    raise exception 'that column is not in this workspace';
  end if;
  update public.columns c set ready = false where c.workspace_id = ws and c.ready and c.id is distinct from target;
  if target is not null then
    update public.columns c set ready = true where c.id = target and c.workspace_id = ws and not c.ready;
  end if;
  return query select * from public.columns c where c.workspace_id = ws and c.ready;
end $$;

-- One row per claimed card: the primary key is what makes a claim exclusive. `id` is the
-- claim's own, new on every claim and takeover, so a holder whose claim was taken over or ran out
-- and was claimed again cannot renew or release the new one. Two sessions of the same person and
-- client are one holder: the id does not tell them apart.
create table public.card_claims (
  card_id uuid primary key references public.cards (id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id uuid,
  client_name text,
  claimed_at timestamptz not null default now(),
  lease interval not null default interval '4 hours',
  expires_at timestamptz not null default now(),
  constraint card_claims_lease_bounds check (lease between interval '15 minutes' and interval '12 hours')
);
create index card_claims_expiry on public.card_claims (workspace_id, expires_at);

-- The claims still running: what the board and the tools read.
create view public.live_claims with (security_invoker = true) as
  select k.* from public.card_claims k where k.expires_at > now();

-- Every holder field and time comes from the token and the clock. An update by the holder (the
-- same person and client) is a renewal; by anyone else, which the policy lets only the web do,
-- a takeover with a new id.
create function private.guard_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  if tg_op = 'INSERT' then
    select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id;
    if new.workspace_id is null then
      raise exception 'no such card';
    end if;
  elsif new.card_id <> old.card_id or new.workspace_id <> old.workspace_id then
    raise exception 'a claim stays on its card';
  end if;
  if tg_op = 'UPDATE' and old.user_id = auth.uid() and old.client_id is not distinct from client then
    new.id := old.id;
    new.user_id := old.user_id;
    new.client_id := old.client_id;
    new.client_name := old.client_name;
    new.claimed_at := old.claimed_at;
  else
    new.id := gen_random_uuid();
    new.user_id := auth.uid();
    new.client_id := client;
    new.client_name := case when client is null then null else private.client_name(client) end;
    new.claimed_at := now();
  end if;
  new.expires_at := now() + new.lease;
  return new;
end $$;

create trigger card_claims_guard before insert or update on public.card_claims
for each row execute function private.guard_claim();

-- The one logger that takes its actor: an expiry is the holder's row, with the holder's client,
-- both from the stored claim, which was stamped from a token.
create function private.log_as(ws uuid, card uuid, kind text, data jsonb, actor uuid, client uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  creator uuid;
  assignee uuid;
begin
  select c.created_by, c.assignee_id into creator, assignee from public.cards c where c.id = card;
  insert into public.activity (workspace_id, card_id, actor_id, client_id, client_name, kind, data,
                               card_creator, card_assignee)
  values (ws, card, actor, client,
          case when client is null then null else private.client_name(client) end, kind, data,
          creator, assignee);
end $$;

-- As before, plus the implicit renewal: a logged write on a card renews the caller's own live
-- claim on it (same person and client) by its lease, once it has run down by five minutes, so
-- one write that logs several rows renews it once. Not for the claim's own rows.
create or replace function private.log_with(ws uuid, card uuid, kind text, data jsonb, creator uuid, assignee uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  insert into public.activity (workspace_id, card_id, actor_id, client_id, client_name, kind, data,
                               card_creator, card_assignee)
  values (ws, card, auth.uid(), client,
          case when client is null then null else private.client_name(client) end, kind, data,
          creator, assignee);
  if card is not null and kind not like 'card.claim%' then
    update public.card_claims k set lease = k.lease
    where k.card_id = card and k.user_id = auth.uid() and k.client_id is not distinct from client
      and k.expires_at > now() and k.expires_at < now() + k.lease - interval '5 minutes'
      and private.can(k.workspace_id, 'claim');
  end if;
end $$;

-- Claimed and taken over; a renewal logs nothing.
create function private.log_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, new.card_id, 'card.claimed',
      jsonb_build_object('claim_id', new.id, 'expires_at', new.expires_at));
  elsif new.id <> old.id then
    perform private.log(new.workspace_id, new.card_id, 'card.claim_taken_over', jsonb_build_object(
      'claim_id', new.id,
      'from', jsonb_build_object('user_id', old.user_id, 'client_id', old.client_id,
                                 'client_name', old.client_name, 'claimed_at', old.claimed_at)));
  end if;
  return new;
end $$;

create trigger card_claims_log after insert or update on public.card_claims
for each row execute function private.log_claim();

-- Released, or expired when the claim had run out: the expiry is written as its holder. A
-- cascade (the card, the workspace or the holder's account going) logs nothing. Done and archive
-- set `punaise.release_reason`, which no API caller can.
create function private.log_claim_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cards c where c.id = old.card_id)
     or not exists (select 1 from public.workspaces w where w.id = old.workspace_id)
     or not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return old;
  end if;
  if old.expires_at <= now() then
    perform private.log_as(old.workspace_id, old.card_id, 'card.claim_expired',
      jsonb_build_object('claim_id', old.id, 'expired_at', old.expires_at), old.user_id, old.client_id);
  else
    perform private.log(old.workspace_id, old.card_id, 'card.claim_released', jsonb_build_object(
      'claim_id', old.id,
      'holder', jsonb_build_object('user_id', old.user_id, 'client_name', old.client_name),
      'reason', coalesce(nullif(current_setting('punaise.release_reason', true), ''), 'released')));
  end if;
  return old;
end $$;

create trigger card_claims_log_delete before delete on public.card_claims
for each row execute function private.log_claim_deleted();

-- The card's workspace and whether it is live, for a caller who may claim but not read cards.
create function private.card_workspace(card uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c.workspace_id from public.cards c where c.id = card and private.is_member(c.workspace_id)
$$;

create function private.card_live(card uuid, ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cards c where c.id = card and c.workspace_id = ws and c.archived_at is null)
$$;

alter table public.card_claims enable row level security;

create policy "card_claims: read" on public.card_claims for select to authenticated
using (private.can(workspace_id, 'claim') or private.can(workspace_id, 'read'));
create policy "card_claims: claim a live card" on public.card_claims for insert to authenticated
with check (private.can(workspace_id, 'claim') and private.card_live(card_id, workspace_id));
-- The holder renews; the web takes over. An expired claim is deleted, never updated.
create policy "card_claims: renew or take over" on public.card_claims for update to authenticated
using (
  private.can(workspace_id, 'claim') and expires_at > now()
  and ((user_id = auth.uid() and client_id is not distinct from private.request_client()) or private.is_web())
);
create policy "card_claims: release or sweep" on public.card_claims for delete to authenticated
using (
  private.can(workspace_id, 'claim') and (
    expires_at <= now()
    or (user_id = auth.uid() and client_id is not distinct from private.request_client())
    or private.is_web()
  )
);

-- Moving a card into the done column, or archiving it, releases its claim, logged with why.
create function private.release_finished_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reason text;
begin
  if new.archived_at is not null and old.archived_at is null then
    reason := 'archived';
  elsif new.column_id is distinct from old.column_id
        and exists (select 1 from public.columns c where c.id = new.column_id and c.done) then
    reason := 'done';
  else
    return new;
  end if;
  if exists (select 1 from public.card_claims k where k.card_id = new.id) then
    perform set_config('punaise.release_reason', reason, true);
    delete from public.card_claims k where k.card_id = new.id;
    perform set_config('punaise.release_reason', '', true);
  end if;
  return new;
end $$;

create trigger cards_release_claim after update on public.cards
for each row execute function private.release_finished_claim();

-- Whether a card may be picked up. Always, until the dependencies batch gives it a body.
create function private.card_ready(card uuid) returns boolean
language sql stable set search_path = '' as $$
  select true
$$;

-- The holder of a card's live claim, in words: "Max through Claude Code, until 18:02 UTC". Only
-- for a caller who may see the workspace's claims; anyone else gets null.
create function private.claim_holder(card uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(p.display_name, 'someone')
         || coalesce(' through ' || k.client_name, ' on the web')
         || ', until ' || to_char(k.expires_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC'
  from public.card_claims k left join public.profiles p on p.id = k.user_id
  where k.card_id = card and k.expires_at > now()
    and (private.can(k.workspace_id, 'read') or private.can(k.workspace_id, 'claim'))
$$;

create function private.lease_of(minutes integer) returns interval
language plpgsql immutable set search_path = '' as $$
begin
  if minutes is null then
    return interval '4 hours';
  end if;
  if minutes < 15 or minutes > 720 then
    raise exception 'a claim lasts 15 minutes to 12 hours';
  end if;
  return make_interval(mins => minutes);
end $$;

-- Claims a live card for `minutes` (4 hours by default). An expired claim goes first, logged as
-- its expiry; a live one, the caller's own included, is refused with its holder.
create function public.claim_card(card uuid, minutes integer default null)
returns setof public.card_claims
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  made public.card_claims;
begin
  ws := private.card_workspace(card);
  if ws is null then
    raise exception 'no such card';
  end if;
  if not private.can(ws, 'claim') then
    raise exception 'you may not claim cards in this workspace';
  end if;
  delete from public.card_claims k where k.card_id = card and k.expires_at <= now();
  insert into public.card_claims (card_id, lease)
  select card, private.lease_of(minutes) where private.card_live(card, ws)
  on conflict (card_id) do nothing
  returning * into made;
  if made.id is null then
    if not private.card_live(card, ws) then
      raise exception 'an archived card can''t be claimed';
    end if;
    raise exception 'already claimed by %', coalesce(private.claim_holder(card), 'someone');
  end if;
  return next made;
end $$;

-- Extends the caller's own live claim, named by its id, by `minutes` or its own lease.
create function public.renew_claim(card uuid, claim uuid, minutes integer default null)
returns setof public.card_claims
language plpgsql security invoker set search_path = '' as $$
declare
  renewed public.card_claims;
begin
  update public.card_claims k
  set lease = coalesce(case when minutes is null then null else private.lease_of(minutes) end, k.lease)
  where k.card_id = card and k.id = claim and k.expires_at > now()
    and k.user_id = auth.uid() and k.client_id is not distinct from private.request_client()
  returning * into renewed;
  if renewed.id is null then
    raise exception '%', coalesce('that claim is no longer yours: the card is claimed by ' || private.claim_holder(card),
                                  'that card has no live claim');
  end if;
  return next renewed;
end $$;

-- Releases the caller's own live claim, named by its id; on the web, with no id, anyone's.
create function public.release_claim(card uuid, claim uuid default null)
returns setof public.card_claims
language plpgsql security invoker set search_path = '' as $$
declare
  gone public.card_claims;
begin
  if claim is null and not private.is_web() then
    raise exception 'name the claim to release it';
  end if;
  delete from public.card_claims k
  where k.card_id = card and k.expires_at > now() and (claim is null or k.id = claim)
    and (private.is_web() or (k.user_id = auth.uid() and k.client_id is not distinct from private.request_client()))
  returning * into gone;
  if gone.id is null then
    raise exception '%', coalesce('that claim is no longer yours: the card is claimed by ' || private.claim_holder(card),
                                  'that card has no live claim');
  end if;
  return next gone;
end $$;

-- The web's own: replaces anyone's live claim with the caller's, in one statement, or claims the
-- card when no one holds it.
create function public.take_over_claim(card uuid, minutes integer default null)
returns setof public.card_claims
language plpgsql security invoker set search_path = '' as $$
declare
  taken public.card_claims;
begin
  if not private.is_web() then
    raise exception 'taking over a claim is done on the web';
  end if;
  update public.card_claims k set lease = private.lease_of(minutes)
  where k.card_id = card and k.expires_at > now()
  returning * into taken;
  if taken.id is null then
    return query select * from public.claim_card(card, minutes);
    return;
  end if;
  return next taken;
end $$;

-- Claims the top card a caller may pick up, in one call: in `col`, else the marked ready column,
-- else one named Ready; live, not blocked, ready (`card_ready`), in the milestone and carrying the
-- label when given, assigned to the caller (`mine`) or to the caller or nobody, with no live
-- claim; by priority, due date, then the board's order. Cards another call holds the advisory
-- lock on are skipped, so parallel callers each get a different card. Returns no row when none.
create function public.next_card(
  ws uuid,
  col uuid default null,
  milestone uuid default null,
  label uuid default null,
  mine boolean default false,
  minutes integer default null
)
returns table (card_id uuid, claim_id uuid, expires_at timestamptz, column_id uuid, column_rule text)
language plpgsql security invoker set search_path = '' as $$
declare
  target uuid;
  rule text;
  lease interval := private.lease_of(minutes);
  cand uuid;
  made public.card_claims;
begin
  if not (private.can(ws, 'read') and private.can(ws, 'claim')) then
    raise exception 'picking up a card needs the read and claim grants on this workspace';
  end if;
  delete from public.card_claims k where k.workspace_id = ws and k.expires_at <= now();

  if col is not null then
    select c.id into target from public.columns c where c.id = col and c.workspace_id = ws;
    if target is null then
      raise exception 'that column is not in this workspace';
    end if;
    rule := 'named';
  else
    select c.id into target from public.columns c where c.workspace_id = ws and c.ready;
    rule := 'marked';
    if target is null then
      select c.id into target from public.columns c
      where c.workspace_id = ws and lower(btrim(c.name)) = 'ready' order by c.position, c.id limit 1;
      rule := 'by_name';
    end if;
    if target is null then
      raise exception 'no ready column: mark one from its column menu, name a column Ready, or pass column';
    end if;
  end if;

  for cand in
    select c.id from public.cards c
    where c.workspace_id = ws and c.column_id = target and c.archived_at is null and c.blocked_at is null
      and (milestone is null or c.milestone_id = milestone)
      and (label is null or exists (select 1 from public.card_labels l where l.card_id = c.id and l.label_id = label))
      and (case when mine then c.assignee_id = auth.uid() else c.assignee_id is null or c.assignee_id = auth.uid() end)
      and not exists (select 1 from public.card_claims k where k.card_id = c.id and k.expires_at > now())
      and private.card_ready(c.id)
    order by c.priority desc, c.due_on asc nulls last, c.position, c.id
  loop
    continue when not pg_try_advisory_xact_lock(hashtextextended('punaise.claim:' || cand::text, 0));
    insert into public.card_claims (card_id, lease)
    select c.id, lease from public.cards c
    where c.id = cand and c.workspace_id = ws and c.column_id = target and c.archived_at is null
      and c.blocked_at is null
      and (milestone is null or c.milestone_id = milestone)
      and (label is null or exists (select 1 from public.card_labels l where l.card_id = c.id and l.label_id = label))
      and (case when mine then c.assignee_id = auth.uid() else c.assignee_id is null or c.assignee_id = auth.uid() end)
      and private.card_ready(c.id)
    on conflict on constraint card_claims_pkey do nothing
    returning * into made;
    if made.id is not null then
      return query select made.card_id, made.id, made.expires_at, target, rule;
      return;
    end if;
  end loop;
end $$;

-- The export adds the person's claim rows, and the claim rows that name them: a takeover or a
-- release of their claim by someone else. The rest is as before.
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
    )
  );
end $$;

-- As before, plus: the person's id leaves the claim rows that name them (a release or takeover
-- of their claim); their claims go with their profile, logging nothing.
create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  heir record;
begin
  if not private.is_web() then
    raise exception 'delete your account from the web app';
  end if;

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

revoke all on function private.guard_claim, private.log_as, private.log_claim, private.log_claim_deleted,
  private.release_finished_claim, private.card_ready, private.claim_holder, private.lease_of, private.card_workspace, private.card_live
  from public, anon;
grant execute on function private.guard_claim, private.log_as, private.log_claim, private.log_claim_deleted,
  private.release_finished_claim, private.card_ready, private.claim_holder, private.lease_of, private.card_workspace, private.card_live
  to authenticated;
revoke all on function public.set_ready_column, public.claim_card, public.renew_claim, public.release_claim,
  public.take_over_claim, public.next_card from public, anon;
grant execute on function public.set_ready_column, public.claim_card, public.renew_claim, public.release_claim,
  public.take_over_claim, public.next_card to authenticated;
