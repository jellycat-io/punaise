-- Fixes to the card fields, in their own migration since 20261223020000 has run in production.
-- The export adds the activity rows that name the person by id without being theirs: an
-- assignment someone else made, and the ownership they were handed. Deleting the account nulls
-- the person's id in `owner.changed` rows, as it already does in `card.assigned` ones, and marks
-- an assignment row it scrubs with `from_deleted` or `to_deleted`, so the sheet can tell a deleted
-- account's assignment from an unassignment.

-- As before, plus the rows that name the person in their data.
create or replace function public.export_my_data() returns jsonb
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
    'cards_assigned', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'workspace_id', c.workspace_id)
        order by c.created_at)
      from public.cards c where c.assignee_id = me
    ), '[]'),
    'comments', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.created_at) from public.comments c where c.author_id = me), '[]'
    ),
    'card_links', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.card_links l where l.created_by = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a
       where a.actor_id = me
          or (a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text))
          or (a.kind = 'owner.changed' and a.data ->> 'to' = me::text)), '[]'
    ),
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    )
  );
end $$;

-- As before, plus the `owner.changed` rows that hand the person a workspace, and the marks on
-- the assignment rows it scrubs.
create or replace function public.delete_my_account() returns void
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

  update public.activity a set data = a.data || jsonb_build_object(
    'from', case when a.data ->> 'from' = me::text then null else a.data -> 'from' end,
    'to', case when a.data ->> 'to' = me::text then null else a.data -> 'to' end
  ) || case when a.data ->> 'from' = me::text then '{"from_deleted": true}'::jsonb else '{}'::jsonb end
    || case when a.data ->> 'to' = me::text then '{"to_deleted": true}'::jsonb else '{}'::jsonb end
  where a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text);
  update public.activity a set data = a.data || jsonb_build_object('to', null)
  where a.kind = 'owner.changed' and a.data ->> 'to' = me::text;

  -- Auth's audit trail names the person by email, as the actor or, for an admin's change, in
  -- its traits; it has no foreign key to cascade through.
  delete from auth.audit_log_entries a
  where a.payload ->> 'actor_id' = me::text or a.payload -> 'traits' ->> 'user_id' = me::text;
  delete from auth.users u where u.id = me;
end $$;
