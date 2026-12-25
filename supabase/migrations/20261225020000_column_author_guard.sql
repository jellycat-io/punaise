-- A column keeps its author: an update may not change `created_by`, except the set null that
-- follows the author's account being deleted, as for labels.
create or replace function private.guard_column_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.workspace_id <> old.workspace_id
     or (new.created_by is distinct from old.created_by
         and (new.created_by is not null
              or exists (select 1 from public.profiles p where p.id = old.created_by))) then
    raise exception 'a column stays in its workspace and keeps its author';
  end if;
  return new;
end $$;

revoke all on function private.guard_column_update from public, anon;
grant execute on function private.guard_column_update to authenticated;
