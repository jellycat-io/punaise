-- A person's own data: exporting it and deleting the account (GDPR articles 15, 17 and 20).
-- Both run on the web session only, so an MCP client, limited to its grants, can neither
-- read everything nor delete the user.

-- Authorship outlives the author: when an account goes, what it wrote in a workspace shared
-- with others stays, attributed to no one. The constraint names stay those the board's
-- queries embed (src/db/board.ts).
alter table public.workspaces
  alter column created_by drop not null,
  drop constraint workspaces_created_by_fkey,
  add constraint workspaces_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;
alter table public.cards
  alter column created_by drop not null,
  drop constraint cards_created_by_fkey,
  add constraint cards_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;
alter table public.comments
  alter column author_id drop not null,
  drop constraint comments_author_id_fkey,
  add constraint comments_author_id_fkey
    foreign key (author_id) references public.profiles (id) on delete set null;
alter table public.activity
  drop constraint activity_actor_id_fkey,
  add constraint activity_actor_id_fkey
    foreign key (actor_id) references public.profiles (id) on delete set null;

-- The same bound as a comment body, which the MCP tool already applies.
alter table public.cards
  add constraint cards_description_length check (length(description) <= 20000);

-- As before, a card keeps its workspace and its author; the one change an author may undergo
-- is the null that the deletion of that author's profile writes, which is no edit of the card
-- and so leaves `updated_at` alone.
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

-- Everything Punaise's database holds about the caller, as one JSON document: the account with
-- its sign-in identities and sessions, the profile, memberships, and every card, comment,
-- activity row and grant they are the author of. Other people's comments are theirs and stay
-- out; the providers' own logs are outside the database (docs/privacy.md).
create function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if not private.is_web() then
    raise exception 'export your data from the web app';
  end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (
      select jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'metadata', u.raw_user_meta_data,
        'identities', coalesce((
          select jsonb_agg(jsonb_build_object(
            'provider', i.provider, 'data', i.identity_data, 'created_at', i.created_at,
            'last_sign_in_at', i.last_sign_in_at
          ) order by i.created_at)
          from auth.identities i where i.user_id = u.id
        ), '[]'),
        'sessions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'created_at', s.created_at, 'updated_at', s.updated_at, 'ip', s.ip, 'user_agent', s.user_agent
          ) order by s.created_at)
          from auth.sessions s where s.user_id = u.id
        ), '[]')
      )
      from auth.users u where u.id = me
    ),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspace_id', m.workspace_id, 'workspace', w.name, 'role', m.role, 'since', m.created_at
      ) order by m.created_at)
      from public.memberships m join public.workspaces w on w.id = m.workspace_id
      where m.user_id = me
    ), '[]'),
    'cards_created', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.created_at) from public.cards c where c.created_by = me), '[]'
    ),
    'comments', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.created_at) from public.comments c where c.author_id = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a where a.actor_id = me), '[]'
    ),
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    )
  );
end $$;

-- Deletes the caller's account. A workspace no one else belongs to goes with all its cards,
-- comments and activity. In a workspace shared with others the person's cards and comments
-- stay, attributed to no one, ownership passes to the longest-standing other member if the
-- person owned it, and the activity log records both. Deleting the auth user then ends every
-- session and takes the profile, memberships, MCP grants and Auth's audit rows with it.
create function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  heir record;
begin
  if not private.is_web() then
    raise exception 'delete your account from the web app';
  end if;

  delete from public.workspaces w
  where exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id = me)
    and not exists (select 1 from public.memberships m where m.workspace_id = w.id and m.user_id <> me);

  for heir in
    select distinct on (other.workspace_id) other.workspace_id, other.user_id
    from public.memberships mine
    join public.memberships other on other.workspace_id = mine.workspace_id and other.user_id <> me
    where mine.user_id = me and mine.role = 'owner'
    order by other.workspace_id, other.created_at, other.user_id
  loop
    update public.memberships m set role = 'owner'
    where m.workspace_id = heir.workspace_id and m.user_id = heir.user_id;
    perform private.log(heir.workspace_id, null, 'owner.changed', jsonb_build_object('to', heir.user_id));
  end loop;

  -- Logged as the person, whose actor id the deletion below then sets to null.
  perform private.log(m.workspace_id, null, 'member.deleted', '{}')
  from public.memberships m where m.user_id = me;

  -- Auth's audit trail names the person by email, as the actor or, for an admin's change, in
  -- its traits; it has no foreign key to cascade through.
  delete from auth.audit_log_entries a
  where a.payload ->> 'actor_id' = me::text or a.payload -> 'traits' ->> 'user_id' = me::text;
  delete from auth.users u where u.id = me;
end $$;

revoke all on function public.export_my_data from public, anon;
grant execute on function public.export_my_data to authenticated;
revoke all on function public.delete_my_account from public, anon;
grant execute on function public.delete_my_account to authenticated;
