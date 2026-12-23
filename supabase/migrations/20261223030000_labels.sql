-- Labels: a palette per workspace, under board management, and a card's labels, under card
-- management, or under `create` for the card the same transaction pinned. Caps: 50 labels per
-- workspace, 10 per card, counted under a lock on the workspace or the card. Every change is
-- logged; a label taken off a card because the label or the card went is not.

create type public.label_color as enum ('gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink');

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  color public.label_color not null default 'gray',
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  constraint labels_name_length check (length(name) between 1 and 30),
  constraint labels_name_not_blank check (name ~ '\S')
);
create unique index labels_name_unique on public.labels (workspace_id, lower(name));

create table public.card_labels (
  card_id uuid not null references public.cards (id) on delete cascade,
  label_id uuid not null references public.labels (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  primary key (card_id, label_id)
);
create index card_labels_label on public.card_labels (label_id);

-- Whether `card` was pinned by the caller in this transaction: its stamped `created_at` is the
-- transaction's start and its author is the caller. Neither can be forged: the insert guard stamps
-- both and the update guard pins `created_at`.
create function private.created_here(card uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cards c where c.id = card and c.created_at = now() and c.created_by = auth.uid()
  )
$$;

-- Stamped from the token, never the body; at most 50 per workspace.
create function private.guard_label_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select count(*) from public.labels l where l.workspace_id = new.workspace_id) >= 50 then
    raise exception 'a workspace holds at most 50 labels';
  end if;
  return new;
end $$;

create trigger labels_guard_insert before insert on public.labels
for each row execute function private.guard_label_insert();

-- A label changes its name and colour only, save the null an account deletion writes into its
-- author (the author's profile is gone by then).
create function private.guard_label_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.workspace_id <> old.workspace_id
     or new.created_at <> old.created_at or new.client_id is distinct from old.client_id
     or new.client_name is distinct from old.client_name
     or (new.created_by is distinct from old.created_by
         and (new.created_by is not null
              or exists (select 1 from public.profiles p where p.id = old.created_by))) then
    raise exception 'a label changes its name and colour only';
  end if;
  return new;
end $$;

create trigger labels_guard before update on public.labels
for each row execute function private.guard_label_update();

create function private.log_label() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log(new.workspace_id, null, 'label.created',
      jsonb_build_object('label_id', new.id, 'name', new.name, 'color', new.color));
    return new;
  end if;
  if new.name <> old.name or new.color <> old.color then
    perform private.log(new.workspace_id, null, 'label.changed', jsonb_build_object(
      'label_id', new.id,
      'from', jsonb_build_object('name', old.name, 'color', old.color),
      'to', jsonb_build_object('name', new.name, 'color', new.color)));
  end if;
  return new;
end $$;

create trigger labels_log after insert or update on public.labels
for each row execute function private.log_label();

-- Logged before the delete, while its cards still carry it; a workspace's own delete is not.
create function private.log_label_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    perform private.log(old.workspace_id, null, 'label.deleted', jsonb_build_object(
      'label_id', old.id, 'name', old.name,
      'cards', (select count(*) from public.card_labels k where k.label_id = old.id)));
  end if;
  return old;
end $$;

create trigger labels_log_delete before delete on public.labels
for each row execute function private.log_label_deleted();

-- Stamped like a link; the label is the card's workspace's, and a card carries at most 10.
create function private.guard_card_label_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id for no key update;
  if new.workspace_id is null then
    raise exception 'that card does not exist';
  end if;
  if not exists (select 1 from public.labels l where l.id = new.label_id and l.workspace_id = new.workspace_id) then
    raise exception 'that label is not in this card''s workspace';
  end if;
  if (select count(*) from public.card_labels k where k.card_id = new.card_id) >= 10 then
    raise exception 'a card carries at most 10 labels';
  end if;
  return new;
end $$;

create trigger card_labels_guard_insert before insert on public.card_labels
for each row execute function private.guard_card_label_insert();

create function private.log_card_label() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k public.card_labels := case when tg_op = 'INSERT' then new else old end;
  label public.labels;
begin
  if not exists (select 1 from public.workspaces w where w.id = k.workspace_id) then
    return k;
  end if;
  select * into label from public.labels l where l.id = k.label_id;
  if label.id is null or not exists (select 1 from public.cards c where c.id = k.card_id) then
    return k;
  end if;
  perform private.log(k.workspace_id, k.card_id,
    case when tg_op = 'INSERT' then 'card.label_added' else 'card.label_removed' end,
    jsonb_build_object('label_id', label.id, 'name', label.name));
  return k;
end $$;

create trigger card_labels_log after insert or delete on public.card_labels
for each row execute function private.log_card_label();

alter table public.labels enable row level security;
alter table public.card_labels enable row level security;

create policy "labels: read" on public.labels for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "labels: create" on public.labels for insert to authenticated
with check (private.can(workspace_id, 'manage_board'));
create policy "labels: change" on public.labels for update to authenticated
using (private.can(workspace_id, 'manage_board'));
create policy "labels: delete" on public.labels for delete to authenticated
using (private.can(workspace_id, 'manage_board'));

create policy "card labels: read" on public.card_labels for select to authenticated
using (private.can(workspace_id, 'read'));
-- Card management, or `create` for the card this transaction pinned (`public.create_card`).
create policy "card labels: add" on public.card_labels for insert to authenticated
with check (
  private.can(workspace_id, 'manage_cards')
  or (private.can(workspace_id, 'create') and private.created_here(card_id))
);
create policy "card labels: remove" on public.card_labels for delete to authenticated
using (private.can(workspace_id, 'manage_cards'));

-- Puts labels on a card and takes others off, in one transaction, as the caller (the policies
-- above apply). A label already there, or not there to take off, is left as it is; a label in
-- both lists is put on. Returns the labels the card carries after.
create function public.set_card_labels(card uuid, add uuid[] default '{}', remove uuid[] default '{}')
returns setof public.card_labels
language plpgsql volatile security invoker set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.cards c where c.id = card;
  if ws is null then
    raise exception 'that card does not exist, or you may not read it';
  end if;
  -- As the policies, said once: otherwise a removal the caller may not make would do nothing quietly.
  if not (private.can(ws, 'manage_cards') or (private.can(ws, 'create') and private.created_here(card))) then
    raise exception 'you may not change this card''s labels';
  end if;
  delete from public.card_labels k
  where k.card_id = card and k.label_id = any (coalesce(remove, '{}')) and not k.label_id = any (coalesce(add, '{}'));
  insert into public.card_labels (card_id, label_id, workspace_id)
  select card, l, ws from unnest(coalesce(add, '{}')) with ordinality as chosen (l, at)
  group by l order by min(at)
  on conflict (card_id, label_id) do nothing;
  return query select * from public.card_labels k where k.card_id = card order by k.created_at, k.label_id;
end $$;

-- One write path for a card's own fields and its labels, from the web and from MCP: one
-- transaction, as the caller, so the fields and the labels land together or not at all. The
-- fields go through the card policies and guards, the labels through `set_card_labels`. Only the
-- keys `fields` names change (null clears); `blocked` is a boolean, stamped by the guard. Nothing
-- is returned when the card is not the caller's to change.
create function public.update_card(
  card uuid,
  fields jsonb default '{}',
  add_labels uuid[] default '{}',
  remove_labels uuid[] default '{}'
) returns setof public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  changed uuid;
  unknown text;
begin
  select k into unknown from jsonb_object_keys(coalesce(fields, '{}')) k
  where k not in ('title', 'description', 'priority', 'due_on', 'assignee_id', 'blocked', 'blocked_reason')
  limit 1;
  if unknown is not null then
    raise exception 'a card has no field %', unknown;
  end if;
  if coalesce(fields, '{}') <> '{}' then
    update public.cards c set
      title = case when fields ? 'title' then fields ->> 'title' else c.title end,
      description = case when fields ? 'description' then fields ->> 'description' else c.description end,
      priority = case when fields ? 'priority' then (fields ->> 'priority')::public.card_priority else c.priority end,
      due_on = case when fields ? 'due_on' then (fields ->> 'due_on')::date else c.due_on end,
      assignee_id = case when fields ? 'assignee_id' then (fields ->> 'assignee_id')::uuid else c.assignee_id end,
      blocked_at = case
        when not fields ? 'blocked' then c.blocked_at
        when (fields ->> 'blocked')::boolean then now()
      end,
      blocked_reason = case when fields ? 'blocked_reason' then fields ->> 'blocked_reason' else c.blocked_reason end
    where c.id = update_card.card
    returning c.id into changed;
    if changed is null then
      return;
    end if;
  end if;
  if coalesce(cardinality(add_labels), 0) + coalesce(cardinality(remove_labels), 0) > 0 then
    perform public.set_card_labels(update_card.card, add_labels, remove_labels);
  end if;
  return query select * from public.cards c where c.id = update_card.card;
end $$;

-- `create_card` gains the card's labels, written in its transaction under the policy above.
drop function public.create_card(uuid, text, text, uuid, public.card_priority, date, uuid, boolean, text);
create function public.create_card(
  ws uuid,
  title text,
  description text default '',
  col uuid default null,
  priority public.card_priority default 'none',
  due_on date default null,
  assignee uuid default null,
  blocked boolean default false,
  blocked_reason text default null,
  labels uuid[] default '{}'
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
  insert into public.card_labels (card_id, label_id)
  select card.id, l from unnest(coalesce(create_card.labels, '{}')) with ordinality as chosen (l, at)
  group by l order by min(at);
  return card;
end $$;

-- The export adds the labels the person created and the labels they put on cards.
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
    'labels', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.labels l where l.created_by = me), '[]'
    ),
    'card_labels', coalesce(
      (select jsonb_agg(to_jsonb(k) order by k.created_at) from public.card_labels k where k.created_by = me), '[]'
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

revoke all on function private.created_here, private.guard_label_insert, private.guard_label_update,
  private.log_label, private.log_label_deleted, private.guard_card_label_insert, private.log_card_label
  from public, anon;
grant execute on function private.created_here, private.guard_label_insert, private.guard_label_update,
  private.log_label, private.log_label_deleted, private.guard_card_label_insert, private.log_card_label
  to authenticated;
revoke all on function public.create_card, public.set_card_labels, public.update_card from public, anon;
grant execute on function public.create_card, public.set_card_labels, public.update_card to authenticated;
