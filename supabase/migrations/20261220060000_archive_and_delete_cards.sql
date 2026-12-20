-- Archiving a card hides it from the board and can be undone; deleting it is permanent. Any member
-- who may move a card may archive it, an MCP client included under its `move` grant. Restoring is
-- the web's own, and so is deleting, by the card's author or a workspace owner (docs/decisions.md).

alter table public.cards add column archived_at timestamptz;

-- The archive stamp: archiving sets the time from the clock, never from the body, an archived
-- card stays archived at its first time, and only the web session restores one.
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
  if not (new.created_by is null and old.created_by is not null
          and new.column_id = old.column_id and new.position = old.position
          and new.title = old.title and new.description = old.description) then
    new.updated_at := now();
  end if;
  return new;
end $$;

-- A new card is never born archived.
create or replace function private.guard_card_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.archived_at := null;
  if not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this workspace';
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
  elsif new.position <> old.position then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

create function private.is_owner(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.role = 'owner'
  )
$$;

-- A deleted card takes its comments, links and its own activity with it (their foreign keys
-- cascade); the workspace keeps one row that names it. A card deleted with its workspace, or
-- with an account's last workspace, leaves no row: there is no workspace left to log in.
create function private.log_card_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    perform private.log(old.workspace_id, null, 'card.deleted',
      jsonb_build_object('card_id', old.id, 'title', old.title));
  end if;
  return old;
end $$;

create trigger cards_log_delete after delete on public.cards
for each row execute function private.log_card_deleted();

create policy "cards: delete on the web, by the author or an owner" on public.cards for delete to authenticated
using (
  private.is_web()
  and private.is_member(workspace_id)
  and (created_by = auth.uid() or private.is_owner(workspace_id))
);

revoke all on function private.is_owner, private.log_card_deleted from public, anon;
grant execute on function private.is_owner, private.log_card_deleted to authenticated;
