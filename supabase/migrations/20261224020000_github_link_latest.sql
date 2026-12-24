-- A linking replaces the person's earlier ones still waiting on GitHub: the linking cookie holds one
-- nonce, the newest, so none of those can come back, and an abandoned attempt never blocks the
-- next. A request GitHub has answered stays until it is used or expires, since the settings finish
-- it by its nonce alone. The flood limit on starts is the firewall's rule on `/github/start`.
create or replace function public.start_github_link(ws uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  nonce uuid;
begin
  if not private.is_web() then
    raise exception 'link the GitHub App from the web app';
  end if;
  if not private.is_owner(ws) then
    raise exception 'only a workspace owner links the GitHub App';
  end if;
  perform private.prune_link_requests();
  delete from private.github_link_requests r where r.user_id = auth.uid() and r.verified is null;
  insert into private.github_link_requests (workspace_id, user_id) values (ws, auth.uid())
  returning github_link_requests.nonce into nonce;
  return nonce;
end $$;
