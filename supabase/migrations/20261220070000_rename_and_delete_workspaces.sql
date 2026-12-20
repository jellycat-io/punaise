-- Renaming and deleting a workspace: the web's own, by a workspace owner (docs/decisions.md). A
-- rename keeps the name checks and leaves an activity row; a delete takes everything in the
-- workspace with it through the foreign keys' cascades, and leaves no row, as there is no
-- workspace left to log in.

-- A workspace keeps its id, creator and creation time; only its name changes. The creator may
-- also become null, which is what deleting that person's profile writes.
create function private.guard_workspace_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id
     or (new.created_by is distinct from old.created_by and (
       new.created_by is not null
       or exists (select 1 from public.profiles p where p.id = old.created_by)
     )) then
    raise exception 'a workspace keeps its id and its creator';
  end if;
  new.created_at := old.created_at;
  return new;
end $$;

create trigger workspaces_guard before update on public.workspaces
for each row execute function private.guard_workspace_update();

create function private.log_workspace_renamed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.name <> old.name then
    perform private.log(new.id, null, 'workspace.renamed', jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  return new;
end $$;

create trigger workspaces_log after update on public.workspaces
for each row execute function private.log_workspace_renamed();

create policy "workspaces: rename on the web, by an owner" on public.workspaces for update to authenticated
using (private.is_web() and private.is_owner(id))
with check (private.is_web() and private.is_owner(id));

create policy "workspaces: delete on the web, by an owner" on public.workspaces for delete to authenticated
using (private.is_web() and private.is_owner(id));

revoke all on function private.guard_workspace_update, private.log_workspace_renamed from public, anon;
grant execute on function private.guard_workspace_update, private.log_workspace_renamed to authenticated;
