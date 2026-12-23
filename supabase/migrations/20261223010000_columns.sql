-- Columns a workspace manages itself: create, rename, reorder, mark one as done, and delete when
-- empty (docs/decisions.md). Every write needs `manage_board` from a client; the web needs
-- membership. Empty means no live card: the archived cards of a deleted column lose their column
-- and are restored to one the person picks.

-- Fractional positions, as cards have, so a reorder writes one row.
alter table public.columns drop constraint columns_workspace_id_position_key;
alter table public.columns alter column position type double precision;
alter table public.columns add constraint columns_position_bounded check (position between -1e11 and 1e11);
create index columns_workspace on public.columns (workspace_id, position);

-- The done column: cards in it are never overdue. At most one per workspace.
alter table public.columns add column done boolean not null default false;
create unique index columns_one_done on public.columns (workspace_id) where done;

-- Only an archived card may be without a column, and only the column's own delete writes that
-- null (the card guard below).
alter table public.cards alter column column_id drop not null;
alter table public.cards add constraint cards_column_or_archived check (column_id is not null or archived_at is not null);

-- Set only inside the column-delete trigger's own update, to the id of the column it deletes.
create function private.deleting_column() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('punaise.deleting_column', true), '')::uuid
$$;

-- A new column is never born done (set_done_column marks one), and a workspace holds at most
-- 20. The workspace row is locked first, so two inserts cannot both pass the count.
create function private.guard_column_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.done := false;
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select count(*) from public.columns c where c.workspace_id = new.workspace_id) >= 20 then
    raise exception 'a workspace holds at most 20 columns';
  end if;
  return new;
end $$;

create trigger columns_guard_insert before insert on public.columns
for each row execute function private.guard_column_insert();

create function private.guard_column_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.workspace_id <> old.workspace_id then
    raise exception 'a column stays in its workspace';
  end if;
  return new;
end $$;

create trigger columns_guard before update on public.columns
for each row execute function private.guard_column_update();

-- A column with live cards is never deleted, nor a workspace's last column. Its archived cards
-- lose their column under the flag the card guard checks. A workspace's own delete cascades
-- through untouched: there is nothing left to keep.
create function private.delete_column() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  orphaned integer;
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;
  end if;
  perform 1 from public.workspaces w where w.id = old.workspace_id for no key update;
  if exists (select 1 from public.cards k where k.column_id = old.id and k.archived_at is null) then
    raise exception 'a column with cards on it can''t be deleted: move, archive or delete them first';
  end if;
  if (select count(*) from public.columns c where c.workspace_id = old.workspace_id) <= 1 then
    raise exception 'a workspace keeps at least one column';
  end if;
  perform set_config('punaise.deleting_column', old.id::text, true);
  update public.cards k set column_id = null where k.column_id = old.id;
  get diagnostics orphaned = row_count;
  perform set_config('punaise.deleting_column', '', true);
  perform private.log(old.workspace_id, null, 'column.deleted',
    jsonb_build_object('column_id', old.id, 'name', old.name, 'archived_cards', orphaned));
  return old;
end $$;

create trigger columns_delete before delete on public.columns
for each row execute function private.delete_column();

-- Created, renamed, moved (not the quiet renumber) and marked or unmarked as done. A new
-- workspace's default columns are part of its creation, not a change to its board: a column
-- inserted in the transaction that created its workspace (stamped `created_at = now()`) logs
-- nothing.
create function private.log_column() returns trigger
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
  return new;
end $$;

create trigger columns_log after insert or update on public.columns
for each row execute function private.log_column();

create policy "columns: create" on public.columns for insert to authenticated
with check (private.can(workspace_id, 'manage_board'));
create policy "columns: change" on public.columns for update to authenticated
using (private.can(workspace_id, 'manage_board'));
create policy "columns: delete when empty" on public.columns for delete to authenticated
using (private.can(workspace_id, 'manage_board'));

-- The card guard, as before, plus the null column: only the column-delete trigger writes it, on
-- an archived card of that column, and leaves its `updated_at`; a restore must name a column when
-- the card has none.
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
  if private.renumbering() or private.deleting_column() = old.column_id then
    new.updated_at := old.updated_at;
  elsif not (new.created_by is null and old.created_by is not null
          and new.column_id is not distinct from old.column_id and new.position = old.position
          and new.title = old.title and new.description = old.description) then
    new.updated_at := now();
  end if;
  return new;
end $$;

-- As before, with the null column: the delete's own null is the column's `column.deleted` row,
-- and a restore into a chosen column says which.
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

-- Spaces a workspace's columns one apart from the first, in their current order, for someone who
-- may manage its board; quiet, as the cards' renumber is.
create function private.renumber_columns(ws uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can(ws, 'manage_board') then
    raise exception 'you may not manage this board';
  end if;
  perform 1 from public.columns c where c.workspace_id = ws order by c.id for no key update;
  perform set_config('punaise.renumbering', 'on', true);
  update public.columns c set position = r.base + r.rank
  from (
    select k.id, min(k.position) over () as base,
           row_number() over (order by k.position, k.id) - 1 as rank
    from public.columns k where k.workspace_id = ws
  ) r
  where c.id = r.id and c.position <> r.base + r.rank;
  perform set_config('punaise.renumbering', 'off', true);
end $$;

-- The position between the columns `above` (left) and `below` (right) of `ws`, either absent at
-- an end, renumbering first when no room is left; `moving` is left out of the neighbours.
create function private.column_slot(ws uuid, moving uuid, above uuid, below uuid) returns double precision
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
begin
  perform 1 from public.columns c where c.workspace_id = ws order by c.id for no key update;
  if (above is not null and not exists (select 1 from public.columns c where c.id = above and c.workspace_id = ws))
     or (below is not null and not exists (select 1 from public.columns c where c.id = below and c.workspace_id = ws)) then
    raise exception 'that column is not in this workspace';
  end if;
  for attempt in 1..2 loop
    select c.position into lo from public.columns c
    where c.id = above and c.workspace_id = ws and c.id is distinct from moving;
    select c.position into hi from public.columns c
    where c.id = below and c.workspace_id = ws and c.id is distinct from moving;
    if lo is null and hi is null then
      select max(c.position) into lo from public.columns c where c.workspace_id = ws and c.id is distinct from moving;
    end if;
    pos := case
      when hi is null then coalesce(lo + 1, 0)
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_columns(ws);
  end loop;
  return pos;
end $$;

-- A new column after `after`, or last. Runs as the caller, so RLS and the guard apply; the
-- column after `after` is read under the workspace's column locks, so no move can stale it.
create function public.create_column(ws uuid, name text, after uuid default null)
returns setof public.columns
language plpgsql security invoker set search_path = '' as $$
declare
  following uuid;
begin
  perform 1 from public.columns c where c.workspace_id = ws order by c.id for no key update;
  if after is not null then
    if not exists (select 1 from public.columns a where a.id = after and a.workspace_id = ws) then
      raise exception 'that column is not in this workspace';
    end if;
    select c.id into following from public.columns c
    where c.workspace_id = ws
      and c.position > (select a.position from public.columns a where a.id = after and a.workspace_id = ws)
    order by c.position, c.id limit 1;
  end if;
  return query
    insert into public.columns (workspace_id, name, position)
    values (ws, create_column.name, private.column_slot(ws, null, after, following))
    returning *;
end $$;

-- Moves `moved` between the columns `above` and `below` of its workspace, either absent at an end.
create function public.move_column_between(moved uuid, above uuid default null, below uuid default null)
returns setof public.columns
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  pos double precision;
begin
  select c.workspace_id into ws from public.columns c where c.id = moved;
  if ws is null then
    return;
  end if;
  -- First, apart: the slot may renumber the workspace's columns, the moved one included.
  pos := private.column_slot(ws, moved, above, below);
  return query update public.columns c set position = pos where c.id = moved returning c.*;
end $$;

-- Marks `target` as the workspace's done column, or none for null, clearing the old one first so
-- the one-per-workspace index never trips. The workspace's column locks serialise two calls, and a
-- target outside the workspace, or a caller without board management, is refused before anything
-- changes. Returns the done column, if any.
create function public.set_done_column(ws uuid, target uuid default null)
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
  update public.columns c set done = false where c.workspace_id = ws and c.done and c.id is distinct from target;
  if target is not null then
    update public.columns c set done = true where c.id = target and c.workspace_id = ws and not c.done;
  end if;
  return query select * from public.columns c where c.workspace_id = ws and c.done;
end $$;

revoke all on function private.deleting_column, private.guard_column_insert, private.guard_column_update,
  private.delete_column, private.log_column, private.renumber_columns, private.column_slot from public, anon;
grant execute on function private.deleting_column, private.guard_column_insert, private.guard_column_update,
  private.delete_column, private.log_column, private.renumber_columns, private.column_slot to authenticated;
revoke all on function public.create_column, public.move_column_between, public.set_done_column from public, anon;
grant execute on function public.create_column, public.move_column_between, public.set_done_column to authenticated;
