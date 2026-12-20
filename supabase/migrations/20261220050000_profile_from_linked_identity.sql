-- A profile gets its provider name and avatar when a provider is linked later, not only when the
-- account is created. Linking GitHub to an account first opened by magic link inserts an
-- auth.identities row and merges the identity's data into auth.users.raw_user_meta_data
-- (auth v2.200.0, internal/api/external.go), so the update of that row is the event to follow.

-- Fills what the profile still lacks from the sign-in metadata: the avatar when there is none,
-- and the name when it is still the fallback handle_new_user gives an account with no provider
-- name (the email's local part, or 'someone'). A name or avatar the person set stays. A name
-- fallback from an email since changed is not recognised, so that name stays too.
create function private.fill_profile(user_id uuid, email text, meta jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  provider_name text := nullif(coalesce(meta ->> 'user_name', meta ->> 'full_name'), '');
  fallback text := coalesce(split_part(email, '@', 1), 'someone');
begin
  update public.profiles p set
    display_name = case
      when provider_name is not null and p.display_name in (fallback, 'someone', '') then provider_name
      else p.display_name
    end,
    avatar_url = coalesce(nullif(p.avatar_url, ''), nullif(meta ->> 'avatar_url', ''))
  where p.id = user_id
    and (
      (provider_name is not null and p.display_name in (fallback, 'someone', '') and p.display_name <> provider_name)
      or (nullif(p.avatar_url, '') is null and nullif(meta ->> 'avatar_url', '') is not null)
    );
end $$;

-- Only what the metadata did not hold before counts: Auth merges the identity's data again on
-- every later sign-in, and that must not put back an avatar or name the person cleared.
create function private.handle_user_metadata() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  before jsonb := coalesce(old.raw_user_meta_data, '{}');
  added jsonb := coalesce(new.raw_user_meta_data, '{}');
begin
  if new.raw_user_meta_data is not distinct from old.raw_user_meta_data then
    return new;
  end if;
  if before ? 'avatar_url' then
    added := added - 'avatar_url';
  end if;
  if before ? 'user_name' or before ? 'full_name' then
    added := added - 'user_name' - 'full_name';
  end if;
  perform private.fill_profile(new.id, new.email, added);
  return new;
end $$;

-- Every update, the column tested inside: a column list would pin raw_user_meta_data and block an
-- Auth migration that alters it (as drop_password does for encrypted_password).
create trigger on_auth_user_metadata after update on auth.users
for each row execute function private.handle_user_metadata();

-- Profiles whose provider was linked before this trigger existed. Running it again changes nothing.
select private.fill_profile(u.id, u.email, u.raw_user_meta_data) from auth.users u;

revoke execute on function private.fill_profile from public, anon, authenticated;
revoke execute on function private.handle_user_metadata from public, anon, authenticated;
