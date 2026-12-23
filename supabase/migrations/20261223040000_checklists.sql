-- Checklists: items on a card, each with its text, a done mark stamped from the clock, and a
-- fractional position as cards have. Changed under card management, or under `create` for the
-- card the same transaction pinned. At most 100 per card, counted under a lock on the card. The
-- board reads `checklist_progress`, one row per card, rather than every item.

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  body text not null,
  done_at timestamptz,
  position double precision not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checklist_items_body_length check (length(body) between 1 and 500),
  constraint checklist_items_body_not_blank check (body ~ '\S'),
  constraint checklist_items_position_bounded check (position between -1e11 and 1e11)
);
create index checklist_items_card on public.checklist_items (card_id, position);

-- Stamped from the token and the clock, never the body; the card's workspace; at most 100 per
-- card. An item given no position goes last.
create function private.guard_checklist_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  new.done_at := case when new.done_at is not null then now() end;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id for no key update;
  if new.workspace_id is null then
    raise exception 'that card does not exist';
  end if;
  if (select count(*) from public.checklist_items i where i.card_id = new.card_id) >= 100 then
    raise exception 'a card holds at most 100 checklist items';
  end if;
  if new.position is null then
    select coalesce(max(i.position) + 1, 0) into new.position from public.checklist_items i where i.card_id = new.card_id;
  end if;
  return new;
end $$;

create trigger checklist_items_guard_insert before insert on public.checklist_items
for each row execute function private.guard_checklist_insert();

-- An item changes its text, its done mark and its place; it stays on its card and keeps its
-- author, save the null an account deletion writes. Ticking stamps the clock, and an item ticked
-- again keeps its first time. The quiet renumber and that null leave `updated_at` alone.
create function private.guard_checklist_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.card_id <> old.card_id or new.workspace_id <> old.workspace_id
     or new.created_at <> old.created_at or new.client_id is distinct from old.client_id
     or new.client_name is distinct from old.client_name
     or (new.created_by is distinct from old.created_by
         and (new.created_by is not null
              or exists (select 1 from public.profiles p where p.id = old.created_by))) then
    raise exception 'a checklist item changes its text, done mark and place only';
  end if;
  new.done_at := case when new.done_at is null then null else coalesce(old.done_at, now()) end;
  if private.renumbering()
     or (new.created_by is null and old.created_by is not null and new.body = old.body
         and new.done_at is not distinct from old.done_at and new.position = old.position) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger checklist_items_guard before update on public.checklist_items
for each row execute function private.guard_checklist_update();

-- One row per change, on the card. An item removed with its card or its workspace is not logged.
create function private.log_checklist_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i public.checklist_items := case when tg_op = 'DELETE' then old else new end;
begin
  if not exists (select 1 from public.workspaces w where w.id = i.workspace_id)
     or not exists (select 1 from public.cards c where c.id = i.card_id) then
    return i;
  end if;
  if tg_op = 'INSERT' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_added', jsonb_build_object('item_id', i.id, 'body', i.body));
  elsif tg_op = 'DELETE' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_removed', jsonb_build_object('item_id', i.id, 'body', i.body));
  else
    if new.body <> old.body then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_edited',
        jsonb_build_object('item_id', i.id, 'from', old.body, 'to', new.body));
    end if;
    if (new.done_at is null) <> (old.done_at is null) then
      perform private.log(i.workspace_id, i.card_id,
        case when new.done_at is null then 'checklist.item_unchecked' else 'checklist.item_checked' end,
        jsonb_build_object('item_id', i.id, 'body', new.body));
    end if;
    if new.position <> old.position and not private.renumbering() then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_moved', jsonb_build_object('item_id', i.id));
    end if;
  end if;
  return i;
end $$;

create trigger checklist_items_log after insert or update or delete on public.checklist_items
for each row execute function private.log_checklist_item();

alter table public.checklist_items enable row level security;

create policy "checklist items: read" on public.checklist_items for select to authenticated
using (private.can(workspace_id, 'read'));
-- Card management, or `create` for the card this transaction pinned (`public.create_card`).
create policy "checklist items: add" on public.checklist_items for insert to authenticated
with check (
  private.can(workspace_id, 'manage_cards')
  or (private.can(workspace_id, 'create') and private.created_here(card_id))
);
create policy "checklist items: change" on public.checklist_items for update to authenticated
using (private.can(workspace_id, 'manage_cards'));
create policy "checklist items: remove" on public.checklist_items for delete to authenticated
using (private.can(workspace_id, 'manage_cards'));

-- Done and total per card, as the caller reads them: RLS applies to the items.
create view public.checklist_progress with (security_invoker = true) as
  select i.card_id, i.workspace_id, count(*) filter (where i.done_at is not null)::int as done, count(*)::int as total
  from public.checklist_items i
  group by i.card_id, i.workspace_id;

-- Spaces a card's items one apart from its first, in their current order; quiet, as the cards'
-- renumber is. For someone who may manage cards in that workspace.
create function private.renumber_checklist(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.cards c where c.id = target;
  if ws is null or not private.can(ws, 'manage_cards') then
    raise exception 'you may not change this card''s checklist';
  end if;
  perform 1 from public.checklist_items i where i.card_id = target order by i.id for no key update;
  perform set_config('punaise.renumbering', 'on', true);
  update public.checklist_items c set position = r.base + r.rank
  from (
    select k.id, min(k.position) over () as base,
           row_number() over (order by k.position, k.id) - 1 as rank
    from public.checklist_items k where k.card_id = target
  ) r
  where c.id = r.id and c.position <> r.base + r.rank;
  perform set_config('punaise.renumbering', 'off', true);
end $$;

-- The position between the items `above` and `below` of `target`, renumbering first when no room
-- is left; `moving` is left out of the neighbours. One neighbour given stands for its place: the
-- item after `above`, or before `below`, is found here. Neither means last. A neighbour from
-- another card, the moving item itself, or two items that are not next to each other is refused,
-- so a stale request fails instead of landing somewhere else.
create function private.checklist_slot(target uuid, moving uuid, above uuid, below uuid) returns double precision
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
begin
  perform 1 from public.cards c where c.id = target for no key update;
  perform 1 from public.checklist_items i where i.card_id = target order by i.id for no key update;
  if (above is not null and not exists (select 1 from public.checklist_items i where i.id = above and i.card_id = target))
     or (below is not null and not exists (select 1 from public.checklist_items i where i.id = below and i.card_id = target)) then
    raise exception 'that checklist item is not on this card';
  end if;
  if moving is not null and (above = moving or below = moving) then
    raise exception 'a checklist item is not its own neighbour';
  end if;
  for attempt in 1..2 loop
    lo := null;
    hi := null;
    if above is not null then
      select i.position into lo from public.checklist_items i where i.id = above;
    end if;
    if below is not null then
      select i.position into hi from public.checklist_items i where i.id = below;
    end if;
    if above is not null and below is null then
      select min(i.position) into hi from public.checklist_items i
      where i.card_id = target and i.id is distinct from moving and i.id <> above
        and (i.position, i.id) > (select a.position, a.id from public.checklist_items a where a.id = above);
    elsif below is not null and above is null then
      select max(i.position) into lo from public.checklist_items i
      where i.card_id = target and i.id is distinct from moving and i.id <> below
        and (i.position, i.id) < (select b.position, b.id from public.checklist_items b where b.id = below);
    elsif above is null and below is null then
      select max(i.position) into lo from public.checklist_items i where i.card_id = target and i.id is distinct from moving;
    elsif exists (
      select 1 from public.checklist_items i
      where i.card_id = target and i.id is distinct from moving and i.id not in (above, below)
        and (i.position, i.id) > (select a.position, a.id from public.checklist_items a where a.id = above)
        and (i.position, i.id) < (select b.position, b.id from public.checklist_items b where b.id = below)
    ) or (select (a.position, a.id) >= (b.position, b.id) from public.checklist_items a, public.checklist_items b
          where a.id = above and b.id = below) then
      raise exception 'those checklist items are not next to each other';
    end if;
    pos := case
      when hi is null then coalesce(lo + 1, 0)
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_checklist(target);
  end loop;
  return pos;
end $$;

-- A new item after `after`, or last. Runs as the caller, so RLS and the guard apply.
create function public.add_checklist_item(card uuid, body text, after uuid default null)
returns setof public.checklist_items
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.cards c where c.id = card) then
    raise exception 'that card does not exist, or you may not read it';
  end if;
  return query
    insert into public.checklist_items (card_id, workspace_id, body, position)
    select c.id, c.workspace_id, add_checklist_item.body, private.checklist_slot(c.id, null, after, null)
    from public.cards c where c.id = card
    returning *;
end $$;

-- Moves `moved` between the items `above` and `below` of its card; neither means first.
create function public.move_checklist_item_between(moved uuid, above uuid default null, below uuid default null)
returns setof public.checklist_items
language plpgsql security invoker set search_path = '' as $$
declare
  target uuid;
  pos double precision;
begin
  select i.card_id into target from public.checklist_items i where i.id = moved;
  if target is null then
    return;
  end if;
  if above is null and below is null then
    -- The first item is read under the card's lock, so an item added first meanwhile is seen.
    perform 1 from public.cards c where c.id = target for no key update;
    select i.id into below from public.checklist_items i
    where i.card_id = target and i.id <> moved order by i.position, i.id limit 1;
    if below is null then
      return query select * from public.checklist_items i where i.id = moved;
      return;
    end if;
  end if;
  pos := private.checklist_slot(target, moved, above, below);
  return query update public.checklist_items i set position = pos where i.id = moved returning i.*;
end $$;

-- `create_card` gains the card's checklist, written in its transaction under the policy above.
drop function public.create_card(uuid, text, text, uuid, public.card_priority, date, uuid, boolean, text, uuid[]);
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
  checklist text[] default '{}'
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
                            blocked_at, blocked_reason)
  values (ws, target, title, coalesce(description, ''), coalesce(priority, 'none'), due_on, assignee,
          case when blocked or blocked_reason is not null then now() end, blocked_reason)
  returning * into card;
  insert into public.card_labels (card_id, label_id)
  select card.id, l from unnest(coalesce(create_card.labels, '{}')) with ordinality as chosen (l, at)
  group by l order by min(at);
  insert into public.checklist_items (card_id, body, position)
  select card.id, item, at from unnest(coalesce(create_card.checklist, '{}')) with ordinality as given (item, at);
  return card;
end $$;

-- The export adds the checklist items the person wrote.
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
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    )
  );
end $$;

revoke all on function private.guard_checklist_insert, private.guard_checklist_update, private.log_checklist_item,
  private.renumber_checklist, private.checklist_slot from public, anon;
grant execute on function private.guard_checklist_insert, private.guard_checklist_update, private.log_checklist_item,
  private.renumber_checklist, private.checklist_slot to authenticated;
revoke all on function public.create_card, public.add_checklist_item, public.move_checklist_item_between from public, anon;
grant execute on function public.create_card, public.add_checklist_item, public.move_checklist_item_between to authenticated;
