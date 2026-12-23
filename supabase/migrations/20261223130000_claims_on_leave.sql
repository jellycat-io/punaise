-- A membership that goes takes its person's claims there with it: live ones released as `left`,
-- expired ones logged as expired, notifying no one. A workspace's or an account's own deletion
-- logs nothing (private.log_claim_deleted skips a row whose workspace or profile is gone).

create function private.release_claims_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.card_claims k
             where k.workspace_id = old.workspace_id and k.user_id = old.user_id) then
    perform set_config('punaise.release_reason', 'left', true);
    delete from public.card_claims k where k.workspace_id = old.workspace_id and k.user_id = old.user_id;
    perform set_config('punaise.release_reason', '', true);
  end if;
  return old;
end $$;

create trigger memberships_release_claims after delete on public.memberships
for each row execute function private.release_claims_on_leave();

revoke all on function private.release_claims_on_leave from public, anon;
grant execute on function private.release_claims_on_leave to authenticated;
