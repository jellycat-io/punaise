-- Retry-safe additions: each creating function takes the new row's id from the caller. A retry
-- with the same id returns the caller's own row and adds nothing, not even an activity row.

-- Columns gain their author, stamped from the token like every other author column, and set null
-- when the account goes. Columns made before this have none.
alter table public.columns
  add column created_by uuid default auth.uid() references public.profiles (id) on delete set null;

create or replace function private.guard_column_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.done := false;
  new.ready := false;
  new.created_by := auth.uid();
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select count(*) from public.columns c where c.workspace_id = new.workspace_id) >= 20 then
    raise exception 'a workspace holds at most 20 columns';
  end if;
  return new;
end $$;

-- The account export lists the columns a person made, as it lists their labels and milestones.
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
    'checklist_items', coalesce(
      (select jsonb_agg(to_jsonb(i) order by i.created_at, i.id) from public.checklist_items i where i.created_by = me), '[]'
    ),
    'columns', coalesce(
      (select jsonb_agg(to_jsonb(c) order by c.workspace_id, c.position, c.id) from public.columns c where c.created_by = me),
      '[]'
    ),
    'milestones', coalesce(
      (select jsonb_agg(to_jsonb(m) order by m.created_at, m.id) from public.milestones m where m.created_by = me), '[]'
    ),
    'claims', coalesce(
      (select jsonb_agg(to_jsonb(k) order by k.claimed_at, k.id) from public.card_claims k where k.user_id = me), '[]'
    ),
    'dependencies', coalesce(
      (select jsonb_agg(to_jsonb(d) order by d.created_at, d.card_id, d.blocker_id)
       from public.card_dependencies d where d.created_by = me), '[]'
    ),
    'card_links', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.card_links l where l.created_by = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a
       where a.actor_id = me
          or (a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text))
          or (a.kind = 'owner.changed' and a.data ->> 'to' = me::text)
          or (a.kind = 'card.claim_released' and a.data -> 'holder' ->> 'user_id' = me::text)
          or (a.kind = 'card.claim_taken_over' and a.data -> 'from' ->> 'user_id' = me::text)), '[]'
    ),
    -- The activity rows that notify the person, every one, in the workspaces they still belong to:
    -- the export runs as the owner, so activity's read policy does not apply here.
    'notifications', coalesce(
      (select jsonb_agg(to_jsonb(n) order by n.id)
       from private.notifications(auth.uid(), 0, 9223372036854775807, 2147483647, false, null) n
       where private.is_member(n.workspace_id)), '[]'
    ),
    'notification_marks', coalesce(
      (select jsonb_agg(to_jsonb(m)) from public.notification_marks m where m.user_id = me), '[]'
    ),
    'notification_reads', coalesce(
      (select jsonb_agg(to_jsonb(r) order by r.activity_id) from public.notification_reads r where r.user_id = me), '[]'
    ),
    'mcp_grants', coalesce(
      (select jsonb_agg(to_jsonb(g) order by g.created_at) from public.mcp_grants g where g.user_id = me), '[]'
    ),
    'grant_audit', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.grant_audit a where a.user_id = me), '[]'
    ),
    'client_use', coalesce(
      (select jsonb_agg(to_jsonb(u) order by u.last_used_at desc) from public.client_use u where u.user_id = me), '[]'
    ),
    'github_installations_linked', coalesce(
      (select jsonb_agg(jsonb_build_object(
         'workspace_id', l.workspace_id, 'installation_id', l.installation_id, 'account', i.account_login,
         'created_at', l.created_at,
         'repositories', coalesce((
           select jsonb_agg(jsonb_build_object('id', r.repo_id, 'owner', n.owner, 'name', n.repo) order by r.repo_id)
           from public.workspace_github_repos r
           left join public.github_installation_repos n on n.installation_id = r.installation_id and n.repo_id = r.repo_id
           where r.workspace_id = l.workspace_id and r.installation_id = l.installation_id), '[]'))
         order by l.created_at)
       from public.workspace_github_installations l join public.github_installations i on i.id = l.installation_id
       where l.linked_by = me), '[]'
    )
  );
end $$;


-- The one refusal for an id that is taken by a row the caller did not make or may not read: it
-- says nothing about that row. Only a primary key violation comes here; any other is re-raised.
create function private.refuse_taken_id(constraint_name text, primary_key text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if constraint_name is distinct from primary_key then
    return;
  end if;
  raise exception 'that id is already in use' using errcode = '23505';
end $$;

-- `create_card` gains `id`. With it, the caller's own card of that id in `ws` is returned as it
-- stands, with nothing written.
drop function public.create_card(uuid, text, text, uuid, public.card_priority, date, uuid, boolean, text, uuid[], text[], uuid, text[]);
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
  labels uuid[] default '{}',
  checklist text[] default '{}',
  milestone uuid default null,
  criteria text[] default '{}',
  id uuid default null
) returns public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  target uuid := col;
  card public.cards;
  taken text;
begin
  if create_card.id is not null then
    select * into card from public.cards c
    where c.id = create_card.id and c.workspace_id = ws and c.created_by = auth.uid();
    if found then
      return card;
    end if;
  end if;
  if array_position(coalesce(create_card.criteria, '{}'), null) is not null then
    raise exception 'an acceptance criterion needs text';
  end if;
  if (select count(distinct private.trimmed(t)) from unnest(coalesce(create_card.criteria, '{}')) t)
     <> coalesce(cardinality(create_card.criteria), 0) then
    raise exception 'each acceptance criterion appears once';
  end if;
  if target is null then
    select c.id into target from public.columns c where c.workspace_id = ws order by c.position, c.id limit 1;
    if target is null then
      raise exception 'this workspace has no column, or you may not read it';
    end if;
  end if;
  begin
    insert into public.cards (id, workspace_id, column_id, title, description, priority, due_on, assignee_id,
                              blocked_at, blocked_reason, milestone_id)
    values (coalesce(create_card.id, gen_random_uuid()), ws, target, title, coalesce(description, ''),
            coalesce(priority, 'none'), due_on, assignee,
            case when blocked or blocked_reason is not null then now() end, blocked_reason, milestone)
    returning * into card;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    -- Two retries at once: the other one made it.
    select * into card from public.cards c
    where c.id = create_card.id and c.workspace_id = ws and c.created_by = auth.uid();
    if found then
      return card;
    end if;
    perform private.refuse_taken_id(taken, 'cards_pkey');
    raise;
  end;
  insert into public.card_labels (card_id, label_id)
  select card.id, l from unnest(coalesce(create_card.labels, '{}')) with ordinality as chosen (l, at)
  group by l order by min(at);
  insert into public.checklist_items (card_id, body, position)
  select card.id, item, at from unnest(coalesce(create_card.checklist, '{}')) with ordinality as given (item, at);
  insert into public.checklist_items (card_id, body, kind, position)
  select card.id, private.trimmed(item), 'criterion', at
  from unnest(coalesce(create_card.criteria, '{}')) with ordinality as given (item, at);
  return card;
end $$;

-- `add_comment` gains `id`, and becomes plpgsql to look for the caller's own comment first.
drop function public.add_comment(uuid, text, text, jsonb);
create function public.add_comment(card uuid, body text, kind text default 'note', data jsonb default '{}',
                                   id uuid default null)
returns setof public.comments
language plpgsql security invoker set search_path = '' as $$
declare
  taken text;
begin
  if add_comment.id is not null then
    return query select * from public.comments m
      where m.id = add_comment.id and m.card_id = add_comment.card and m.author_id = auth.uid();
    if found then
      return;
    end if;
  end if;
  begin
    return query
      insert into public.comments (id, card_id, workspace_id, body, kind, data)
      select coalesce(add_comment.id, gen_random_uuid()), c.id, c.workspace_id, add_comment.body,
             add_comment.kind, add_comment.data
      from public.cards c where c.id = add_comment.card
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.comments m
      where m.id = add_comment.id and m.card_id = add_comment.card and m.author_id = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'comments_pkey');
    raise;
  end;
end $$;

-- `add_checklist_item` gains `id`.
drop function public.add_checklist_item(uuid, text, uuid, public.checklist_kind);
create function public.add_checklist_item(card uuid, body text, after uuid default null,
                                          kind public.checklist_kind default 'task', id uuid default null)
returns setof public.checklist_items
language plpgsql security invoker set search_path = '' as $$
declare
  taken text;
begin
  if add_checklist_item.id is not null then
    return query select * from public.checklist_items i
      where i.id = add_checklist_item.id and i.card_id = add_checklist_item.card and i.created_by = auth.uid();
    if found then
      return;
    end if;
  end if;
  if not exists (select 1 from public.cards c where c.id = add_checklist_item.card) then
    raise exception 'that card does not exist, or you may not read it';
  end if;
  begin
    return query
      insert into public.checklist_items (id, card_id, workspace_id, body, kind, position)
      select coalesce(add_checklist_item.id, gen_random_uuid()), c.id, c.workspace_id, add_checklist_item.body,
             add_checklist_item.kind,
             private.checklist_slot(c.id, add_checklist_item.kind, null, add_checklist_item.after, null)
      from public.cards c where c.id = add_checklist_item.card
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.checklist_items i
      where i.id = add_checklist_item.id and i.card_id = add_checklist_item.card and i.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'checklist_items_pkey');
    raise;
  end;
end $$;

-- `create_column` gains `id`.
drop function public.create_column(uuid, text, uuid);
create function public.create_column(ws uuid, name text, after uuid default null, id uuid default null)
returns setof public.columns
language plpgsql security invoker set search_path = '' as $$
declare
  following uuid;
  taken text;
begin
  if create_column.id is not null then
    return query select * from public.columns c
      where c.id = create_column.id and c.workspace_id = ws and c.created_by = auth.uid();
    if found then
      return;
    end if;
  end if;
  perform 1 from public.columns c where c.workspace_id = ws order by c.id for no key update;
  if after is not null then
    if not exists (select 1 from public.columns a where a.id = after and a.workspace_id = ws) then
      raise exception 'that column is not in this workspace';
    end if;
    select c.id into following from public.columns c
    where c.workspace_id = ws
      and c.position > (select a.position from public.columns a where a.id = after and a.workspace_id = ws)
    order by c.position, c.id limit 1;
  end if;
  begin
    return query
      insert into public.columns (id, workspace_id, name, position)
      values (coalesce(create_column.id, gen_random_uuid()), ws, create_column.name,
              private.column_slot(ws, null, after, following))
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.columns c
      where c.id = create_column.id and c.workspace_id = ws and c.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'columns_pkey');
    raise;
  end;
end $$;

-- `create_milestone` gains `id`.
drop function public.create_milestone(uuid, text, date, uuid);
create function public.create_milestone(ws uuid, name text, due_on date default null, after uuid default null,
                                        id uuid default null)
returns setof public.milestones
language plpgsql security invoker set search_path = '' as $$
declare
  following uuid;
  taken text;
begin
  if create_milestone.id is not null then
    return query select * from public.milestones m
      where m.id = create_milestone.id and m.workspace_id = ws and m.created_by = auth.uid();
    if found then
      return;
    end if;
  end if;
  perform 1 from public.milestones m where m.workspace_id = ws order by m.id for no key update;
  if after is not null then
    if not exists (select 1 from public.milestones a where a.id = after and a.workspace_id = ws) then
      raise exception 'that milestone is not in this workspace';
    end if;
    select m.id into following from public.milestones m
    where m.workspace_id = ws
      and m.position > (select a.position from public.milestones a where a.id = after and a.workspace_id = ws)
    order by m.position, m.id limit 1;
  end if;
  begin
    return query
      insert into public.milestones (id, workspace_id, name, due_on, position)
      values (coalesce(create_milestone.id, gen_random_uuid()), ws, create_milestone.name, create_milestone.due_on,
              private.milestone_slot(ws, null, after, following))
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.milestones m
      where m.id = create_milestone.id and m.workspace_id = ws and m.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'milestones_pkey');
    raise;
  end;
end $$;

-- A new workspace, through a function so a retry is checked in Postgres like the others. The
-- insert policy still holds (the web only), and the default columns are still named from the
-- request's Accept-Language.
create function public.create_workspace(name text, repository text default null, id uuid default null)
returns setof public.workspaces
language plpgsql security invoker set search_path = '' as $$
declare
  taken text;
begin
  if create_workspace.id is not null then
    return query select * from public.workspaces w
      where w.id = create_workspace.id and w.created_by = auth.uid();
    if found then
      return;
    end if;
  end if;
  begin
    return query
      insert into public.workspaces (id, name, repository)
      values (coalesce(create_workspace.id, gen_random_uuid()), create_workspace.name, create_workspace.repository)
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.workspaces w
      where w.id = create_workspace.id and w.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'workspaces_pkey');
    raise;
  end;
end $$;

-- A new label in the workspace's palette, through a function for the same reason.
create function public.create_label(ws uuid, name text, color public.label_color, id uuid default null)
returns setof public.labels
language plpgsql security invoker set search_path = '' as $$
declare
  taken text;
begin
  if create_label.id is not null then
    return query select * from public.labels l
      where l.id = create_label.id and l.workspace_id = ws and l.created_by = auth.uid();
    if found then
      return;
    end if;
  end if;
  begin
    return query
      insert into public.labels (id, workspace_id, name, color)
      values (coalesce(create_label.id, gen_random_uuid()), ws, create_label.name, create_label.color)
      returning *;
  exception when unique_violation then
    get stacked diagnostics taken = constraint_name;
    return query select * from public.labels l
      where l.id = create_label.id and l.workspace_id = ws and l.created_by = auth.uid();
    if found then
      return;
    end if;
    perform private.refuse_taken_id(taken, 'labels_pkey');
    raise;
  end;
end $$;

revoke all on function private.refuse_taken_id from public, anon;
grant execute on function private.refuse_taken_id to authenticated;
revoke all on function public.create_card, public.add_comment, public.add_checklist_item, public.create_column,
  public.create_milestone, public.create_workspace, public.create_label from public, anon;
grant execute on function public.create_card, public.add_comment, public.add_checklist_item, public.create_column,
  public.create_milestone, public.create_workspace, public.create_label to authenticated;
