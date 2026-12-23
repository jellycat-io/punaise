-- Card dependencies: a card waits on other cards of its workspace ("blocked by"), never on itself
-- and never in a loop. A link is open while its blocker is live and outside the done column;
-- `next_card` skips a card with an open one (docs/plans/dependencies.md).

alter table public.cards add constraint cards_workspace_id_id_key unique (workspace_id, id);

create table public.card_dependencies (
  card_id uuid not null,
  blocker_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  primary key (card_id, blocker_id),
  constraint card_dependencies_card_fkey foreign key (workspace_id, card_id)
    references public.cards (workspace_id, id) on delete cascade,
  constraint card_dependencies_blocker_fkey foreign key (workspace_id, blocker_id)
    references public.cards (workspace_id, id) on delete cascade,
  constraint card_dependencies_not_self check (card_id <> blocker_id)
);
create index card_dependencies_blocker on public.card_dependencies (blocker_id);

-- Whether a card, as a blocker, keeps its links open: live and outside the done column. The one
-- definition every reader shares, through card_dependency_state and the ready trigger.
create function private.blocker_open(archived_at timestamptz, column_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select archived_at is null
     and not coalesce((select col.done from public.columns col where col.id = column_id), false)
$$;

-- One row per link, with both cards' titles and archive times and whether the link is open.
create view public.card_dependency_state with (security_invoker = true) as
  select d.workspace_id, d.card_id, d.blocker_id, d.created_at, d.created_by, d.client_name,
         c.title as card_title, c.archived_at as card_archived_at,
         b.title as blocker_title, b.archived_at as blocker_archived_at,
         private.blocker_open(b.archived_at, b.column_id) as open
  from public.card_dependencies d
  join public.cards c on c.id = d.card_id
  join public.cards b on b.id = d.blocker_id;

-- Set only while a card's delete removes its links, to the id of the card going.
create function private.deleting_card() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('punaise.deleting_card', true), '')::uuid
$$;

-- Stamped from the token; both cards live and in one workspace; at most 20 blockers per card; no
-- loop. The workspace's dependency lock makes adds run one at a time, and the loop check is a
-- statement after it, so in read committed it sees every link committed before the lock was
-- granted: two adds that would close a loop together cannot both pass.
create function private.guard_dependency() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  waiter public.cards;
  blocker public.cards;
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  -- A card that does not exist reads as one the caller may not manage: no id says which.
  select * into waiter from public.cards c where c.id = new.card_id;
  if waiter.id is null or not private.can(waiter.workspace_id, 'manage_cards') then
    raise exception 'you may not manage cards in this workspace';
  end if;
  new.workspace_id := waiter.workspace_id;
  select * into blocker from public.cards c where c.id = new.blocker_id and c.workspace_id = new.workspace_id;
  if blocker.id is null then
    raise exception 'both cards must be in the same workspace';
  end if;
  if new.card_id = new.blocker_id then
    raise exception 'a card can''t wait on itself';
  end if;
  if waiter.archived_at is not null or blocker.archived_at is not null then
    raise exception 'an archived card can''t take a dependency';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'dependencies are added in read committed';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('punaise.dependency:' || new.workspace_id::text, 0));
  if (select count(*) from public.card_dependencies d where d.card_id = new.card_id) >= 20 then
    raise exception 'a card waits on at most 20 cards';
  end if;
  if exists (
    with recursive upstream(id) as (
      select d.blocker_id from public.card_dependencies d where d.card_id = new.blocker_id
      union
      select d.blocker_id from public.card_dependencies d join upstream u on d.card_id = u.id
    )
    select 1 from upstream u where u.id = new.card_id
  ) then
    -- The titles only for a caller who may read them.
    if private.can(new.workspace_id, 'read') then
      raise exception '"%" already waits on "%", directly or through other cards', blocker.title, waiter.title;
    end if;
    raise exception 'that would close a loop: the blocker already waits on the card, directly or through other cards';
  end if;
  return new;
end $$;

create trigger card_dependencies_guard before insert on public.card_dependencies
for each row execute function private.guard_dependency();

-- Writes `card.ready` on `waiter` when it is live, outside the done column and has no open link
-- left. The waiter's ready lock makes two closings check one after the other, and the test is a
-- statement after it, so exactly one of them sees no open link. An advisory lock, not the row:
-- `move_card_between` row-locks whole columns, and a waiter's row lock here could cycle with it.
-- The test takes `key share` on the waiter, the lock the ready row's foreign key takes anyway: a
-- waiter deleted meanwhile is skipped, and nothing is written.
create function private.check_ready(waiter uuid, blocker uuid, blocker_title text, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('punaise.ready:' || waiter::text, 0));
  select c.workspace_id into ws from public.cards c
  where c.id = waiter and private.blocker_open(c.archived_at, c.column_id)
    and not exists (select 1 from public.card_dependency_state s where s.card_id = waiter and s.open)
  for key share of c;
  if ws is not null then
    perform private.log(ws, waiter, 'card.ready',
      jsonb_build_object('blocker_id', blocker, 'blocker_title', blocker_title, 'reason', reason));
  end if;
end $$;

create function private.log_dependency_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.log(new.workspace_id, new.card_id, 'card.dependency_added', jsonb_build_object(
    'role', 'blocked_by', 'other_id', new.blocker_id,
    'other_title', (select c.title from public.cards c where c.id = new.blocker_id)));
  perform private.log(new.workspace_id, new.blocker_id, 'card.dependency_added', jsonb_build_object(
    'role', 'blocks', 'other_id', new.card_id,
    'other_title', (select c.title from public.cards c where c.id = new.card_id)));
  return new;
end $$;

create trigger card_dependencies_log_insert after insert on public.card_dependencies
for each row execute function private.log_dependency_added();

-- A removed link leaves a row on each card that stays, and readies the waiter when it was the
-- last open link. While a card's delete removes its links (`deleting_card`), nothing is written
-- on that card and the reason is `deleted`. A workspace's deletion logs nothing.
create function private.log_dependency_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  doomed uuid := private.deleting_card();
  waiter public.cards;
  blocker public.cards;
  reason text;
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;
  end if;
  select * into waiter from public.cards c where c.id = old.card_id;
  select * into blocker from public.cards c where c.id = old.blocker_id;
  if waiter.id is null or blocker.id is null then
    return old;
  end if;
  reason := case when doomed in (old.card_id, old.blocker_id) then 'deleted' else 'removed' end;
  if doomed is distinct from old.card_id then
    perform private.log(old.workspace_id, old.card_id, 'card.dependency_removed', jsonb_build_object(
      'role', 'blocked_by', 'other_id', old.blocker_id, 'other_title', blocker.title, 'reason', reason));
  end if;
  if doomed is distinct from old.blocker_id then
    perform private.log(old.workspace_id, old.blocker_id, 'card.dependency_removed', jsonb_build_object(
      'role', 'blocks', 'other_id', old.card_id, 'other_title', waiter.title, 'reason', reason));
  end if;
  if doomed is distinct from old.card_id and private.blocker_open(blocker.archived_at, blocker.column_id) then
    perform private.check_ready(old.card_id, old.blocker_id, blocker.title, reason);
  end if;
  return old;
end $$;

create trigger card_dependencies_log_delete after delete on public.card_dependencies
for each row execute function private.log_dependency_removed();

-- A blocker that closes (moved into the done column, or archived) readies each card that waited
-- on it and has no other open link, the waiters in id order. Reopening (out of Done, restored)
-- writes nothing.
create function private.dependents_ready() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reason text;
  waiter uuid;
begin
  if not exists (select 1 from public.card_dependencies d where d.blocker_id = new.id)
     or not private.blocker_open(old.archived_at, old.column_id)
     or private.blocker_open(new.archived_at, new.column_id) then
    return new;
  end if;
  reason := case when new.archived_at is not null then 'archived' else 'done' end;
  for waiter in select d.card_id from public.card_dependencies d where d.blocker_id = new.id order by d.card_id loop
    perform private.check_ready(waiter, new.id, new.title, reason);
  end loop;
  return new;
end $$;

create trigger cards_dependents_ready after update of column_id, archived_at on public.cards
for each row execute function private.dependents_ready();

-- A card's delete removes its links itself while the card is still there, so the cards that stay
-- can name it; the waiters' ready locks first, in id order. Nothing here may update the card
-- going: Postgres would refuse its delete ("tuple to be deleted was already modified"). A card
-- deleted with its workspace logs nothing.
create function private.unlink_deleted_card() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  waiter uuid;
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id)
     or not exists (select 1 from public.card_dependencies d where d.card_id = old.id or d.blocker_id = old.id) then
    return old;
  end if;
  for waiter in select d.card_id from public.card_dependencies d where d.blocker_id = old.id order by d.card_id loop
    perform pg_advisory_xact_lock(hashtextextended('punaise.ready:' || waiter::text, 0));
  end loop;
  perform set_config('punaise.deleting_card', old.id::text, true);
  delete from public.card_dependencies d where d.card_id = old.id or d.blocker_id = old.id;
  perform set_config('punaise.deleting_card', '', true);
  return old;
end $$;

create trigger cards_unlink_deleted before delete on public.cards
for each row execute function private.unlink_deleted_card();

alter table public.card_dependencies enable row level security;

create policy "card dependencies: read" on public.card_dependencies for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "card dependencies: add" on public.card_dependencies for insert to authenticated
with check (private.can(workspace_id, 'manage_cards'));
create policy "card dependencies: remove" on public.card_dependencies for delete to authenticated
using (private.can(workspace_id, 'manage_cards'));

-- Whether a card may be picked up: no open link left.
create or replace function private.card_ready(card uuid) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from public.card_dependency_state s where s.card_id = card and s.open)
$$;

-- `card.ready` notifies the assignee and the creator. The predicates stay word for word the same
-- in the indexes and the query.
drop index public.activity_for_assignee;
drop index public.activity_for_creator;

create index activity_for_assignee on public.activity (card_assignee, id desc)
where kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked', 'card.unblocked',
               'card.due_changed', 'card.priority_changed', 'card.archived', 'card.deleted',
               'checklist.item_checked', 'checklist.item_removed', 'card.ready')
  and (actor_id is distinct from card_assignee or client_id is not null);

create index activity_for_creator on public.activity (card_creator, id desc)
where kind in ('comment.added', 'card.moved', 'card.blocked', 'card.unblocked', 'card.due_changed',
               'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked',
               'checklist.item_removed', 'card.ready')
  and (actor_id is distinct from card_creator or client_id is not null);

create or replace function private.notifications(me uuid, after bigint, before bigint, lim integer, unread boolean, card uuid)
returns setof public.activity
language sql stable security invoker set search_path = '' as $$
  select n.* from (
    (select a.* from public.activity a
     where a.card_assignee = me
       and a.kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked',
                      'card.unblocked', 'card.due_changed', 'card.priority_changed', 'card.archived',
                      'card.deleted', 'checklist.item_checked', 'checklist.item_removed', 'card.ready')
       and (a.actor_id is distinct from a.card_assignee or a.client_id is not null)
       and (a.kind not in ('checklist.item_checked', 'checklist.item_removed') or a.data ->> 'completes' = 'true')
       and a.id > after and a.id < before
       and (card is null or a.card_id = card)
       and not (unread and exists (
         select 1 from public.notification_reads r where r.user_id = me and r.activity_id = a.id))
     order by a.id desc limit lim)
    union all
    (select a.* from public.activity a
     where a.card_creator = me
       and a.card_assignee is distinct from me
       and a.kind in ('comment.added', 'card.moved', 'card.blocked', 'card.unblocked', 'card.due_changed',
                      'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked',
                      'checklist.item_removed', 'card.ready')
       and (a.actor_id is distinct from a.card_creator or a.client_id is not null)
       and (a.kind not in ('checklist.item_checked', 'checklist.item_removed') or a.data ->> 'completes' = 'true')
       and a.id > after and a.id < before
       and (card is null or a.card_id = card)
       and not (unread and exists (
         select 1 from public.notification_reads r where r.user_id = me and r.activity_id = a.id))
     order by a.id desc limit lim)
  ) n
  order by n.id desc
  limit lim
$$;

-- The export adds the links the person added. The rest is as before.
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
    )
  );
end $$;


-- `check_ready` and `deleting_card` are called only by the security definer triggers above, so no
-- caller role needs them.
revoke all on function private.blocker_open, private.deleting_card, private.guard_dependency, private.check_ready,
  private.log_dependency_added, private.log_dependency_removed, private.dependents_ready, private.unlink_deleted_card
  from public, anon, authenticated;
grant execute on function private.blocker_open, private.guard_dependency,
  private.log_dependency_added, private.log_dependency_removed, private.dependents_ready, private.unlink_deleted_card
  to authenticated;

-- A move locks its cards `for no key update`, not `for update`: it changes no key, and the
-- stronger lock blocked the `key share` that an activity row's foreign key takes on a card. A
-- ready row written on a card of the target column while another move held that column would
-- otherwise deadlock. Locked in id order: the moved card and the target column's live cards.
create or replace function private.renumber_column(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.columns c where c.id = target;
  if ws is null or not private.can(ws, 'manage_cards') then
    raise exception 'you may not move cards in that column';
  end if;
  perform 1 from public.cards k where k.column_id = target and k.archived_at is null order by k.id for no key update;
  perform set_config('punaise.renumbering', 'on', true);
  update public.cards c set position = r.base + r.rank
  from (
    select k.id, k.position, min(k.position) over () as base,
           row_number() over (order by k.position, k.id) - 1 as rank
    from public.cards k where k.column_id = target and k.archived_at is null
  ) r
  where c.id = r.id and c.position = r.position and c.column_id = target and c.archived_at is null
    and c.position <> r.base + r.rank;
  perform set_config('punaise.renumbering', 'off', true);
end $$;

create or replace function public.move_card_between(moved uuid, target uuid, above uuid default null, below uuid default null)
returns setof public.cards
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
  now_s double precision := extract(epoch from clock_timestamp());
begin
  -- The moved card and the column's cards are locked together in id order, the order the renumber
  -- locks in too, so two moves that cross between the same columns wait for each other instead of
  -- deadlocking.
  perform 1 from public.cards k
  where k.id = moved or (k.column_id = target and k.archived_at is null)
  order by k.id for no key update;
  for attempt in 1..2 loop
    select k.position into lo from public.cards k
    where k.id = above and k.column_id = target and k.archived_at is null and k.id <> moved;
    select k.position into hi from public.cards k
    where k.id = below and k.column_id = target and k.archived_at is null and k.id <> moved;
    pos := case
      when hi is null then greatest(now_s, coalesce(lo + 1, now_s))
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_column(target);
  end loop;
  return query
    update public.cards c set column_id = target, position = pos where c.id = moved returning c.*;
end $$;
