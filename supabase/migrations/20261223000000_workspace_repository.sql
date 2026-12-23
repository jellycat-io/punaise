-- A workspace's GitHub repository, as `owner/name`: optional, set by a workspace owner on the web
-- (the insert and update policies already say who), checked here with GitHub's name rules as
-- `card_links` checks them. Setting, changing or clearing it leaves an activity row.

alter table public.workspaces add column repository text;

alter table public.workspaces add constraint workspaces_repository_valid check (
  repository is null or (
    repository ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$'
    and position('--' in split_part(repository, '/', 1)) = 0
    and split_part(repository, '/', 2) not in ('.', '..')
  )
);

-- One trigger function for both events: a new workspace that names a repository, and an update
-- that changes it. The rename keeps its own row (`workspace.renamed`).
create function private.log_workspace_repository() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  previous text := case when tg_op = 'UPDATE' then old.repository end;
begin
  if new.repository is distinct from previous then
    perform private.log(new.id, null, 'workspace.repository_changed',
      jsonb_build_object('from', previous, 'to', new.repository));
  end if;
  return new;
end $$;

create trigger workspaces_log_repository after insert or update of repository on public.workspaces
for each row execute function private.log_workspace_repository();

revoke all on function private.log_workspace_repository from public, anon;
grant execute on function private.log_workspace_repository to authenticated;
