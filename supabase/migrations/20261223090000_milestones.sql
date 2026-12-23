-- Milestones: per workspace, a name, an optional due date, an order, open or closed, under board
-- management; a card belongs to at most one, set under card management (or `create` at
-- creation). Progress counts the cards in the done column. Deleting one is the web's own; its
-- cards lose it quietly.

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  due_on date,
  position double precision not null,
  closed_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milestones_name_length check (length(name) between 1 and 40),
  constraint milestones_name_not_blank check (name ~ '\S'),
  constraint milestones_position_bounded check (position between -1e11 and 1e11),
  -- The target of the cards' composite key, which keeps a card's milestone in its workspace.
  constraint milestones_workspace_id_id_key unique (workspace_id, id)
);
create unique index milestones_name_unique on public.milestones (workspace_id, lower(name));
create index milestones_workspace on public.milestones (workspace_id, position);

-- A deleted milestone leaves its cards with none; the card guard keeps that null quiet.
alter table public.cards add column milestone_id uuid;
alter table public.cards add constraint cards_milestone_id_fkey foreign key (workspace_id, milestone_id)
  references public.milestones (workspace_id, id) on delete set null (milestone_id);
create index cards_milestone on public.cards (workspace_id, milestone_id);

-- Stamped from the token and the clock, never the body; at most 50 per workspace, counted under
-- a lock on the workspace row. A milestone is born open unless the caller closes it.
create function private.guard_milestone_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  if new.closed_at is not null then
    new.closed_at := now();
  end if;
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select count(*) from public.milestones m where m.workspace_id = new.workspace_id) >= 50 then
    raise exception 'a workspace holds at most 50 milestones';
  end if;
  return new;
end $$;

create trigger milestones_guard_insert before insert on public.milestones
for each row execute function private.guard_milestone_insert();

-- A milestone changes its name, due date, place and open state only, save the null an account
-- deletion writes into its author. Closing stamps the clock and keeps the first close's time;
-- a renumber keeps `updated_at`.
create function private.guard_milestone_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.workspace_id <> old.workspace_id
     or new.created_at <> old.created_at or new.client_id is distinct from old.client_id
     or new.client_name is distinct from old.client_name
     or (new.created_by is distinct from old.created_by
         and (new.created_by is not null
              or exists (select 1 from public.profiles p where p.id = old.created_by))) then
    raise exception 'a milestone changes its name, due date, place and open state only';
  end if;
  if new.closed_at is not null then
    new.closed_at := coalesce(old.closed_at, now());
  end if;
  if private.renumbering() or new.created_by is distinct from old.created_by then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger milestones_guard before update on public.milestones
for each row execute function private.guard_milestone_update();

create function private.log_milestone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, null, 'milestone.created',
      jsonb_build_object('milestone_id', new.id, 'name', new.name, 'due', new.due_on));
    if new.closed_at is not null then
      perform private.log(new.workspace_id, null, 'milestone.closed',
        jsonb_build_object('milestone_id', new.id, 'name', new.name));
    end if;
    return new;
  end if;
  if new.name <> old.name or new.due_on is distinct from old.due_on then
    perform private.log(new.workspace_id, null, 'milestone.changed', jsonb_build_object(
      'milestone_id', new.id,
      'from', jsonb_build_object('name', old.name, 'due', old.due_on),
      'to', jsonb_build_object('name', new.name, 'due', new.due_on)));
  end if;
  if new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, null, 'milestone.moved', jsonb_build_object('milestone_id', new.id));
  end if;
  if (new.closed_at is null) <> (old.closed_at is null) then
    perform private.log(new.workspace_id, null,
      case when new.closed_at is null then 'milestone.reopened' else 'milestone.closed' end,
      jsonb_build_object('milestone_id', new.id, 'name', new.name));
  end if;
  return new;
end $$;

create trigger milestones_log after insert or update on public.milestones
for each row execute function private.log_milestone();

-- Logged before the delete, while its cards still carry it; a workspace's own delete is not.
create function private.log_milestone_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    perform private.log(old.workspace_id, null, 'milestone.deleted', jsonb_build_object(
      'milestone_id', old.id, 'name', old.name,
      'cards', (select count(*) from public.cards c where c.milestone_id = old.id)));
  end if;
  return old;
end $$;

create trigger milestones_log_delete before delete on public.milestones
for each row execute function private.log_milestone_deleted();

alter table public.milestones enable row level security;

create policy "milestones: read" on public.milestones for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "milestones: create" on public.milestones for insert to authenticated
with check (private.can(workspace_id, 'manage_board'));
create policy "milestones: change" on public.milestones for update to authenticated
using (private.can(workspace_id, 'manage_board'));
create policy "milestones: delete on the web" on public.milestones for delete to authenticated
using (private.is_web() and private.can(workspace_id, 'manage_board'));

-- Spaces a workspace's milestones one apart from its first, in their current order; quiet, as the
-- columns' renumber is. For someone who may manage that board.
create function private.renumber_milestones(ws uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can(ws, 'manage_board') then
    raise exception 'you may not manage this board';
  end if;
  perform 1 from public.milestones m where m.workspace_id = ws order by m.id for no key update;
  perform set_config('punaise.renumbering', 'on', true);
  update public.milestones m set position = r.base + r.rank
  from (
    select k.id, min(k.position) over () as base,
           row_number() over (order by k.position, k.id) - 1 as rank
    from public.milestones k where k.workspace_id = ws
  ) r
  where m.id = r.id and m.position <> r.base + r.rank;
  perform set_config('punaise.renumbering', 'off', true);
end $$;

-- The position between `above` and `below` (either null at an end; both null: last), as columns
-- take theirs, renumbering once when no room is left. Neighbours from another workspace are refused.
create function private.milestone_slot(ws uuid, moving uuid, above uuid, below uuid) returns double precision
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
begin
  perform 1 from public.milestones m where m.workspace_id = ws order by m.id for no key update;
  if (above is not null and not exists (select 1 from public.milestones m where m.id = above and m.workspace_id = ws))
     or (below is not null and not exists (select 1 from public.milestones m where m.id = below and m.workspace_id = ws)) then
    raise exception 'that milestone is not in this workspace';
  end if;
  for attempt in 1..2 loop
    select m.position into lo from public.milestones m
    where m.id = above and m.workspace_id = ws and m.id is distinct from moving;
    select m.position into hi from public.milestones m
    where m.id = below and m.workspace_id = ws and m.id is distinct from moving;
    if lo is null and hi is null then
      select max(m.position) into lo from public.milestones m where m.workspace_id = ws and m.id is distinct from moving;
    end if;
    pos := case
      when hi is null then coalesce(lo + 1, 0)
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_milestones(ws);
  end loop;
  return pos;
end $$;

-- A new milestone, after `after` or else last, as the caller (the policies apply).
create function public.create_milestone(ws uuid, name text, due_on date default null, after uuid default null)
returns setof public.milestones
language plpgsql security invoker set search_path = '' as $$
declare
  following uuid;
begin
  perform 1 from public.milestones m where m.workspace_id = ws order by m.id for no key update;
  if after is not null then
    if not exists (select 1 from public.milestones a where a.id = after and a.workspace_id = ws) then
      raise exception 'that milestone is not in this workspace';
    end if;
    select m.id into following from public.milestones m
    where m.workspace_id = ws
      and m.position > (select a.position from public.milestones a where a.id = after and a.workspace_id = ws)
    order by m.position, m.id limit 1;
  end if;
  return query
    insert into public.milestones (workspace_id, name, due_on, position)
    values (ws, create_milestone.name, create_milestone.due_on, private.milestone_slot(ws, null, after, following))
    returning *;
end $$;

create function public.move_milestone_between(moved uuid, above uuid default null, below uuid default null)
returns setof public.milestones
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  pos double precision;
begin
  select m.workspace_id into ws from public.milestones m where m.id = moved;
  if ws is null then
    return;
  end if;
  pos := private.milestone_slot(ws, moved, above, below);
  return query update public.milestones m set position = pos where m.id = moved returning m.*;
end $$;

-- Per milestone: the cards in the done column, live or archived, out of the live cards plus those
-- archived from the done column. Work archived elsewhere drops out; with no done column, done is 0.
create view public.milestone_progress with (security_invoker = true) as
  select m.id as milestone_id, m.workspace_id,
         count(c.id) filter (where c.column_id = d.id)::int as done,
         count(c.id) filter (where c.archived_at is null or c.column_id = d.id)::int as total
  from public.milestones m
  left join public.columns d on d.workspace_id = m.workspace_id and d.done
  left join public.cards c on c.milestone_id = m.id
  group by m.id, m.workspace_id;

-- Whether a milestone is closed; the card guards refuse putting a card into one.
create function private.milestone_closed(milestone uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.milestones m where m.id = milestone and m.closed_at is not null)
$$;

-- As before, plus a card is never pinned into a closed milestone.
create or replace function private.guard_card_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.archived_at := null;
  if new.blocked_at is not null then
    new.blocked_at := now();
  end if;
  if not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this workspace';
  end if;
  if new.assignee_id is not null and not private.has_member(new.workspace_id, new.assignee_id) then
    raise exception 'a card''s assignee must be a member of its workspace';
  end if;
  if new.milestone_id is not null and private.milestone_closed(new.milestone_id) then
    raise exception 'that milestone is closed';
  end if;
  return new;
end $$;

-- As before, plus: a card is never put into a closed milestone (one it already has may close),
-- and its milestone going null because the milestone was deleted is the foreign key's work, not
-- anyone's change, so `updated_at` stays, as for a deleted assignee.
create or replace function private.guard_card_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quiet public.cards;
begin
  if new.workspace_id <> old.workspace_id
     or (new.created_by is distinct from old.created_by and (
       new.created_by is not null
       or exists (select 1 from public.profiles p where p.id = old.created_by)
     )) then
    raise exception 'a card stays in its workspace and keeps its author';
  end if;
  if old.archived_at is not null and new.archived_at is null and private.request_client() is not null then
    raise exception 'an MCP client may archive a card, not restore it';
  end if;
  if new.archived_at is null and new.column_id is null then
    raise exception 'choose a column to restore this card to';
  end if;
  if new.column_id is null and old.column_id is not null
     and private.deleting_column() is distinct from old.column_id then
    raise exception 'a card keeps its column; archive it instead';
  end if;
  if new.archived_at is not null then
    new.archived_at := coalesce(old.archived_at, now());
  end if;
  new.created_at := old.created_at;
  if new.column_id is distinct from old.column_id and new.column_id is not null and not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this card''s workspace';
  end if;
  if new.blocked_at is null and old.blocked_at is not null then
    new.blocked_reason := null;
  elsif new.blocked_at is not null then
    new.blocked_at := coalesce(old.blocked_at, now());
  end if;
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null
     and not private.has_member(new.workspace_id, new.assignee_id) then
    raise exception 'a card''s assignee must be a member of its workspace';
  end if;
  if new.milestone_id is distinct from old.milestone_id and new.milestone_id is not null
     and private.milestone_closed(new.milestone_id) then
    raise exception 'that milestone is closed';
  end if;
  quiet := new;
  quiet.created_by := old.created_by;
  quiet.assignee_id := old.assignee_id;
  quiet.milestone_id := old.milestone_id;
  quiet.updated_at := old.updated_at;
  if private.renumbering() or private.deleting_column() = old.column_id then
    new.updated_at := old.updated_at;
  elsif quiet is not distinct from old
        and (new.created_by is distinct from old.created_by or new.assignee_id is distinct from old.assignee_id
             or new.milestone_id is distinct from old.milestone_id)
        and (new.created_by is not distinct from old.created_by or new.created_by is null)
        and (new.assignee_id is not distinct from old.assignee_id or (
          new.assignee_id is null and not exists (select 1 from public.profiles p where p.id = old.assignee_id)
        ))
        and (new.milestone_id is not distinct from old.milestone_id or (
          new.milestone_id is null and not exists (select 1 from public.milestones m where m.id = old.milestone_id)
        )) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

-- As before, plus `card.milestone_set`, unless the milestone went because it was deleted.
create or replace function private.log_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, new.id, 'card.created', jsonb_build_object('title', new.title));
    return new;
  end if;
  if new.archived_at is distinct from old.archived_at then
    perform private.log(new.workspace_id, new.id,
      case when new.archived_at is null then 'card.restored' else 'card.archived' end,
      case when new.archived_at is null and old.column_id is distinct from new.column_id
        then jsonb_build_object('column_id', new.column_id) else '{}'::jsonb end);
  end if;
  if old.blocked_at is null and new.blocked_at is not null then
    perform private.log(new.workspace_id, new.id, 'card.blocked', jsonb_build_object('reason', new.blocked_reason));
  elsif old.blocked_at is not null and new.blocked_at is null then
    perform private.log(new.workspace_id, new.id, 'card.unblocked', '{}');
  elsif new.blocked_reason is distinct from old.blocked_reason then
    perform private.log(new.workspace_id, new.id, 'card.block_reason_changed',
      jsonb_build_object('reason', new.blocked_reason));
  end if;
  if new.priority <> old.priority then
    perform private.log(new.workspace_id, new.id, 'card.priority_changed',
      jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.due_on is distinct from old.due_on then
    perform private.log(new.workspace_id, new.id, 'card.due_changed',
      jsonb_build_object('from', old.due_on, 'to', new.due_on));
  end if;
  if new.assignee_id is distinct from old.assignee_id and (
    new.assignee_id is not null or exists (select 1 from public.profiles p where p.id = old.assignee_id)
  ) then
    perform private.log(new.workspace_id, new.id, 'card.assigned',
      jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id));
  end if;
  if new.milestone_id is distinct from old.milestone_id and (
    new.milestone_id is not null or exists (select 1 from public.milestones m where m.id = old.milestone_id)
  ) then
    perform private.log(new.workspace_id, new.id, 'card.milestone_set', jsonb_build_object(
      'from', old.milestone_id, 'to', new.milestone_id,
      'name', (select m.name from public.milestones m where m.id = coalesce(new.milestone_id, old.milestone_id))));
  end if;
  if new.column_id is null then
    return new;
  end if;
  if old.column_id is not null and new.column_id <> old.column_id then
    perform private.log(new.workspace_id, new.id, 'card.moved',
      jsonb_build_object('from', old.column_id, 'to', new.column_id));
  elsif old.column_id is null then
    null;
  elsif new.title <> old.title or new.description <> old.description then
    perform private.log(new.workspace_id, new.id, 'card.edited', '{}');
  elsif new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

-- `update_card` gains `milestone_id`; the rest is as before.
create or replace function public.update_card(
  card uuid,
  fields jsonb default '{}',
  add_labels uuid[] default '{}',
  remove_labels uuid[] default '{}'
) returns setof public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  changed uuid;
  unknown text;
begin
  select k into unknown from jsonb_object_keys(coalesce(fields, '{}')) k
  where k not in ('title', 'description', 'priority', 'due_on', 'assignee_id', 'blocked', 'blocked_reason',
                  'milestone_id')
  limit 1;
  if unknown is not null then
    raise exception 'a card has no field %', unknown;
  end if;
  if coalesce(fields, '{}') <> '{}' then
    update public.cards c set
      title = case when fields ? 'title' then fields ->> 'title' else c.title end,
      description = case when fields ? 'description' then fields ->> 'description' else c.description end,
      priority = case when fields ? 'priority' then (fields ->> 'priority')::public.card_priority else c.priority end,
      due_on = case when fields ? 'due_on' then (fields ->> 'due_on')::date else c.due_on end,
      assignee_id = case when fields ? 'assignee_id' then (fields ->> 'assignee_id')::uuid else c.assignee_id end,
      blocked_at = case
        when not fields ? 'blocked' then c.blocked_at
        when (fields ->> 'blocked')::boolean then now()
      end,
      blocked_reason = case when fields ? 'blocked_reason' then fields ->> 'blocked_reason' else c.blocked_reason end,
      milestone_id = case when fields ? 'milestone_id' then (fields ->> 'milestone_id')::uuid else c.milestone_id end
    where c.id = update_card.card
    returning c.id into changed;
    if changed is null then
      return;
    end if;
  end if;
  if coalesce(cardinality(add_labels), 0) + coalesce(cardinality(remove_labels), 0) > 0 then
    perform public.set_card_labels(update_card.card, add_labels, remove_labels);
  end if;
  return query select * from public.cards c where c.id = update_card.card;
end $$;

-- `create_card` gains the card's milestone, under `create` as every field at creation.
drop function public.create_card(uuid, text, text, uuid, public.card_priority, date, uuid, boolean, text, uuid[], text[]);
create function public.create_card(
  ws uuid,
  title text,
  description text default '',
  col uuid default null,
  priority public.card_priority default 'none',
  due_on date default null,
  assignee uuid default null,
  blocked boolean default false,
  blocked_reason text default null,
  labels uuid[] default '{}',
  checklist text[] default '{}',
  milestone uuid default null
) returns public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  target uuid := col;
  card public.cards;
begin
  if target is null then
    select c.id into target from public.columns c where c.workspace_id = ws order by c.position, c.id limit 1;
    if target is null then
      raise exception 'this workspace has no column, or you may not read it';
    end if;
  end if;
  insert into public.cards (workspace_id, column_id, title, description, priority, due_on, assignee_id,
                            blocked_at, blocked_reason, milestone_id)
  values (ws, target, title, coalesce(description, ''), coalesce(priority, 'none'), due_on, assignee,
          case when blocked or blocked_reason is not null then now() end, blocked_reason, milestone)
  returning * into card;
  insert into public.card_labels (card_id, label_id)
  select card.id, l from unnest(coalesce(create_card.labels, '{}')) with ordinality as chosen (l, at)
  group by l order by min(at);
  insert into public.checklist_items (card_id, body, position)
  select card.id, item, at from unnest(coalesce(create_card.checklist, '{}')) with ordinality as given (item, at);
  return card;
end $$;

-- The export adds the milestones the person created; the rest is as before.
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

revoke all on function private.guard_milestone_insert, private.guard_milestone_update, private.log_milestone,
  private.log_milestone_deleted, private.renumber_milestones, private.milestone_slot, private.milestone_closed
  from public, anon;
grant execute on function private.guard_milestone_insert, private.guard_milestone_update, private.log_milestone,
  private.log_milestone_deleted, private.renumber_milestones, private.milestone_slot, private.milestone_closed
  to authenticated;
revoke all on function public.create_milestone, public.move_milestone_between, public.create_card from public, anon;
grant execute on function public.create_milestone, public.move_milestone_between, public.create_card to authenticated;
