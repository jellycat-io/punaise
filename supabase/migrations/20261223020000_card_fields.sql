-- Card fields: blocked (with an optional reason), priority, due date and assignee. The guards
-- stamp the block from the clock and hold the assignee to a member of the card's workspace;
-- each change leaves its own activity row. `public.create_card` pins a card with its fields in
-- one transaction, and account deletion scrubs the person's id from assignment rows.

create type public.card_priority as enum ('none', 'low', 'medium', 'high', 'urgent');

alter table public.cards
  add column blocked_at timestamptz,
  add column blocked_reason text,
  add column priority public.card_priority not null default 'none',
  add column due_on date,
  add column assignee_id uuid references public.profiles (id) on delete set null,
  add constraint cards_blocked_reason_length check (length(blocked_reason) <= 500),
  add constraint cards_blocked_reason_not_blank check (blocked_reason ~ '\S'),
  add constraint cards_blocked_reason_needs_block check (blocked_reason is null or blocked_at is not null);

create index cards_assignee on public.cards (workspace_id, assignee_id);
create index cards_due on public.cards (workspace_id, due_on);

-- Whether `person` belongs to workspace `ws`, whatever the caller may read.
create function private.has_member(ws uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.workspace_id = ws and m.user_id = person)
$$;

-- A new card is never born archived; its block comes from the clock and its assignee is a member.
create or replace function private.guard_card_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.archived_at := null;
  if new.blocked_at is not null then
    new.blocked_at := now();
  end if;
  if not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this workspace';
  end if;
  if new.assignee_id is not null and not private.has_member(new.workspace_id, new.assignee_id) then
    raise exception 'a card''s assignee must be a member of its workspace';
  end if;
  return new;
end $$;

-- As before, plus the fields: a block keeps the time it started and an unblock clears its
-- reason (a reason on a card that stays unblocked meets the check instead); a new assignee is a
-- member. An update that only nulls a deleted person's author or
-- assignee id (the profiles' foreign keys) keeps `updated_at`.
create or replace function private.guard_card_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quiet public.cards;
begin
  if new.workspace_id <> old.workspace_id
     or (new.created_by is distinct from old.created_by and (
       new.created_by is not null
       or exists (select 1 from public.profiles p where p.id = old.created_by)
     )) then
    raise exception 'a card stays in its workspace and keeps its author';
  end if;
  if old.archived_at is not null and new.archived_at is null and private.request_client() is not null then
    raise exception 'an MCP client may archive a card, not restore it';
  end if;
  if new.archived_at is null and new.column_id is null then
    raise exception 'choose a column to restore this card to';
  end if;
  if new.column_id is null and old.column_id is not null
     and private.deleting_column() is distinct from old.column_id then
    raise exception 'a card keeps its column; archive it instead';
  end if;
  if new.archived_at is not null then
    new.archived_at := coalesce(old.archived_at, now());
  end if;
  new.created_at := old.created_at;
  if new.column_id is distinct from old.column_id and new.column_id is not null and not exists (
    select 1 from public.columns c where c.id = new.column_id and c.workspace_id = new.workspace_id
  ) then
    raise exception 'that column is not in this card''s workspace';
  end if;
  if new.blocked_at is null and old.blocked_at is not null then
    new.blocked_reason := null;
  elsif new.blocked_at is not null then
    new.blocked_at := coalesce(old.blocked_at, now());
  end if;
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null
     and not private.has_member(new.workspace_id, new.assignee_id) then
    raise exception 'a card''s assignee must be a member of its workspace';
  end if;
  quiet := new;
  quiet.created_by := old.created_by;
  quiet.assignee_id := old.assignee_id;
  quiet.updated_at := old.updated_at;
  if private.renumbering() or private.deleting_column() = old.column_id then
    new.updated_at := old.updated_at;
  elsif quiet is not distinct from old
        and (new.created_by is distinct from old.created_by or new.assignee_id is distinct from old.assignee_id)
        and (new.created_by is not distinct from old.created_by or new.created_by is null)
        and (new.assignee_id is not distinct from old.assignee_id or (
          new.assignee_id is null and not exists (select 1 from public.profiles p where p.id = old.assignee_id)
        )) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

-- As before, plus one row per field that changed. A deleted person's assignment going null is
-- the foreign key's work, not anyone's change, and leaves no row.
create or replace function private.log_card() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, new.id, 'card.created', jsonb_build_object('title', new.title));
    return new;
  end if;
  if new.archived_at is distinct from old.archived_at then
    perform private.log(new.workspace_id, new.id,
      case when new.archived_at is null then 'card.restored' else 'card.archived' end,
      case when new.archived_at is null and old.column_id is distinct from new.column_id
        then jsonb_build_object('column_id', new.column_id) else '{}'::jsonb end);
  end if;
  if old.blocked_at is null and new.blocked_at is not null then
    perform private.log(new.workspace_id, new.id, 'card.blocked', jsonb_build_object('reason', new.blocked_reason));
  elsif old.blocked_at is not null and new.blocked_at is null then
    perform private.log(new.workspace_id, new.id, 'card.unblocked', '{}');
  elsif new.blocked_reason is distinct from old.blocked_reason then
    perform private.log(new.workspace_id, new.id, 'card.block_reason_changed',
      jsonb_build_object('reason', new.blocked_reason));
  end if;
  if new.priority <> old.priority then
    perform private.log(new.workspace_id, new.id, 'card.priority_changed',
      jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.due_on is distinct from old.due_on then
    perform private.log(new.workspace_id, new.id, 'card.due_changed',
      jsonb_build_object('from', old.due_on, 'to', new.due_on));
  end if;
  if new.assignee_id is distinct from old.assignee_id and (
    new.assignee_id is not null or exists (select 1 from public.profiles p where p.id = old.assignee_id)
  ) then
    perform private.log(new.workspace_id, new.id, 'card.assigned',
      jsonb_build_object('from', old.assignee_id, 'to', new.assignee_id));
  end if;
  if new.column_id is null then
    return new;
  end if;
  if old.column_id is not null and new.column_id <> old.column_id then
    perform private.log(new.workspace_id, new.id, 'card.moved',
      jsonb_build_object('from', old.column_id, 'to', new.column_id));
  elsif old.column_id is null then
    null;
  elsif new.title <> old.title or new.description <> old.description then
    perform private.log(new.workspace_id, new.id, 'card.edited', '{}');
  elsif new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

-- Pins a card with its fields, in the workspace's first column unless one is named, under the
-- caller's own `create` grant (security invoker: the insert policy and guard apply). Giving a
-- reason blocks the card.
create function public.create_card(
  ws uuid,
  title text,
  description text default '',
  col uuid default null,
  priority public.card_priority default 'none',
  due_on date default null,
  assignee uuid default null,
  blocked boolean default false,
  blocked_reason text default null
) returns public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  target uuid := col;
  card public.cards;
begin
  if target is null then
    select c.id into target from public.columns c where c.workspace_id = ws order by c.position, c.id limit 1;
    if target is null then
      raise exception 'this workspace has no column, or you may not read it';
    end if;
  end if;
  insert into public.cards (workspace_id, column_id, title, description, priority, due_on, assignee_id,
                            blocked_at, blocked_reason)
  values (ws, target, title, coalesce(description, ''), coalesce(priority, 'none'), due_on, assignee,
          case when blocked or blocked_reason is not null then now() end, blocked_reason)
  returning * into card;
  return card;
end $$;

-- The export adds the cards assigned to the person; the rest is as before.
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
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a where a.actor_id = me), '[]'
    ),
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    )
  );
end $$;

-- As before, plus the assignment rows: they name the person by id in `from` and `to`, which
-- become null like the actor id does.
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
  )
  where a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text);

  -- Auth's audit trail names the person by email, as the actor or, for an admin's change, in
  -- its traits; it has no foreign key to cascade through.
  delete from auth.audit_log_entries a
  where a.payload ->> 'actor_id' = me::text or a.payload -> 'traits' ->> 'user_id' = me::text;
  delete from auth.users u where u.id = me;
end $$;

revoke all on function private.has_member from public, anon;
grant execute on function private.has_member to authenticated;
revoke all on function public.create_card from public, anon;
grant execute on function public.create_card to authenticated;
