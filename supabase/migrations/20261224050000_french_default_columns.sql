-- A workspace created from a French page gets its four default columns in French. The web app
-- sends the page's language as the insert's Accept-Language header (`createWorkspace`), which
-- PostgREST exposes in `request.headers`; a caller with no header, or not through PostgREST, gets
-- the English names.
-- Neither set marks a ready or done column, as before.
create or replace function private.setup_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  french boolean := lower(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'accept-language', ''))
    like 'fr%';
begin
  insert into public.memberships (workspace_id, user_id, role) values (new.id, new.created_by, 'owner');
  if french then
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'À faire', 0), (new.id, 'En cours', 1), (new.id, 'En revue', 2), (new.id, 'Terminé', 3);
  else
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'Backlog', 0), (new.id, 'In progress', 1), (new.id, 'Review', 2), (new.id, 'Done', 3);
  end if;
  return new;
end $$;
