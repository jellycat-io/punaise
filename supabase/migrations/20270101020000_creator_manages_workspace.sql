-- As before, and a client may also manage the workspace it opened: it chose the name and the
-- repository, so it can correct them. `report_usage` stays the person's choice, workspace by
-- workspace. Workspaces already opened keep the grants they have.
create or replace function private.setup_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  french boolean := lower(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'accept-language', ''))
    like 'fr%';
begin
  insert into public.memberships (workspace_id, user_id, role) values (new.id, new.created_by, 'owner');
  if new.client_id is not null then
    insert into public.mcp_grants (user_id, client_id, client_name, workspace_id, actions)
    values (new.created_by, new.client_id, '', new.id, '{read,create,comment,claim,manage_cards,manage_board,manage_workspace}');
  end if;
  if french then
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'À faire', 0), (new.id, 'En cours', 1), (new.id, 'En revue', 2), (new.id, 'Terminé', 3);
  else
    insert into public.columns (workspace_id, name, position)
    values (new.id, 'Backlog', 0), (new.id, 'In progress', 1), (new.id, 'Review', 2), (new.id, 'Done', 3);
  end if;
  return new;
end $$;
