-- No account ever holds a password. Supabase Auth refuses OAuth client tokens at /auth/v1/user, so
-- only a web session can set one; this trigger is the layer that does not depend on that check or
-- on the plan offering the password-verification hook: a password never stored opens no session.

create function private.drop_password() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.encrypted_password := null;
  return new;
end $$;

-- Every update, not only those naming the column: a column list would pin encrypted_password and
-- block an Auth migration that alters it, and setting null again costs nothing.
create trigger drop_password before insert or update on auth.users
for each row execute function private.drop_password();

-- A password set before the trigger existed opens nothing either.
update auth.users set encrypted_password = null where encrypted_password is not null;

revoke execute on function private.drop_password from public, anon, authenticated;
