-- Dropping a card between two others (docs/decisions.md): the caller names the neighbours and the
-- position is the midpoint of their current positions. When a double has no room left between
-- them, the column is renumbered first, quietly: a renumber keeps every card's order, so it is no
-- one's action, writes no activity row and leaves each card's updated_at alone.

-- Positions are epoch seconds: a bound keeps out infinities and values so large that one
-- second's step vanishes, either of which would make a renumber collapse the column into a tie.
alter table public.cards add constraint cards_position_bounded check (position between -1e11 and 1e11);

-- `punaise.renumbering` is on only inside private.renumber_column's own update. Nothing an API
-- caller sends can set it: PostgREST runs no SET and exposes no pg_catalog function.
create function private.renumbering() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('punaise.renumbering', true), '') = 'on'
$$;

create or replace function private.guard_card_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.workspace_id <> old.workspace_id
     or (new.created_by is distinct from old.created_by and (
       new.created_by is not null
       or exists (select 1 from public.profiles p where p.id = old.created_by)
     )) then
    raise exception 'a card stays in its workspace and keeps its author';
  end if;
  if private.request_client() is not null
     and (new.title <> old.title or new.description <> old.description) then
    raise exception 'an MCP client may move a card or comment on it, not edit it';
  end if;
  if old.archived_at is not null and new.archived_at is null and private.request_client() is not null then
    raise exception 'an MCP client may archive a card, not restore it';
  end if;
  if new.archived_at is not null then
    new.archived_at := coalesce(old.archived_at, now());
  end if;
  new.created_at := old.created_at;
  if new.column_id <> old.column_id and not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this card''s workspace';
  end if;
  if private.renumbering() then
    new.updated_at := old.updated_at;
  elsif not (new.created_by is null and old.created_by is not null
          and new.column_id = old.column_id and new.position = old.position
          and new.title = old.title and new.description = old.description) then
    new.updated_at := now();
  end if;
  return new;
end $$;

create or replace function private.log_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, new.id, 'card.created', jsonb_build_object('title', new.title));
    return new;
  end if;
  -- Archiving is its own row, so an update that also moves or edits the card still logs that.
  if new.archived_at is distinct from old.archived_at then
    perform private.log(new.workspace_id, new.id,
      case when new.archived_at is null then 'card.restored' else 'card.archived' end, '{}');
  end if;
  if new.column_id <> old.column_id then
    perform private.log(new.workspace_id, new.id, 'card.moved',
      jsonb_build_object('from', old.column_id, 'to', new.column_id));
  elsif new.title <> old.title or new.description <> old.description then
    perform private.log(new.workspace_id, new.id, 'card.edited', '{}');
  elsif new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

-- Spaces a column's cards one second apart from its first one, in their current order. Only the
-- positions change, and only for someone who may move cards in that workspace. The column's cards
-- are locked first, so a move that commits meanwhile is ranked as it now is, and a row that still
-- changed under the update (moved out, archived, repositioned) is left as it is.
create function private.renumber_column(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.columns c where c.id = target;
  if ws is null or not private.can(ws, 'move') then
    raise exception 'you may not move cards in that column';
  end if;
  perform 1 from public.cards k where k.column_id = target and k.archived_at is null order by k.id for update;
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

-- Moves `moved` into `target` between `above` and `below`, either absent at an end: last takes
-- now, as a new card does, first takes one less than the first card. A neighbour that is not in
-- the column any more counts as absent. It runs as the caller, so RLS, the guard and the log
-- apply to the move itself as to any update.
create function public.move_card_between(moved uuid, target uuid, above uuid default null, below uuid default null)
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
  order by k.id for update;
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

revoke all on function private.renumbering, private.renumber_column from public, anon;
grant execute on function private.renumbering, private.renumber_column to authenticated;
revoke all on function public.move_card_between from public, anon;
grant execute on function public.move_card_between to authenticated;
