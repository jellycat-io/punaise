-- Two management grants instead of `move` (docs/decisions.md): `manage_cards` is the old `move`
-- renamed, so every grant row and every policy that named it follow with no row rewritten, and
-- tokens already issued keep working (grants are read per query, never from the token).
-- `manage_board` is new and no existing grant gets it; a value added in a transaction cannot be
-- used in it, so the next migration is the first to name it.

alter type public.grant_action rename value 'move' to 'manage_cards';
alter type public.grant_action add value 'manage_board';

-- Function bodies are text, not parsed constants, so the one that named `move` is replaced.
create or replace function private.renumber_column(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.columns c where c.id = target;
  if ws is null or not private.can(ws, 'manage_cards') then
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

-- A client with card management edits a card's title and description too, stamped and logged
-- like any other change. The guard still pins the workspace, the author and the creation time,
-- and restoring stays the web's own.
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
