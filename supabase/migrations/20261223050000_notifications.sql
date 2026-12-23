-- Notifications, read from the activity log: each row carries the card's author and assignee as
-- they were when it was written, and a person's read state is one marker plus the items they
-- opened above it. Web only; an MCP client reads none of it.

-- Who the card concerned when the row was written. Typed columns rather than facts in `data`:
-- under RLS the planner keeps only leakproof conditions in an index scan, and uuid equality is
-- one while `->>` is not.
alter table public.activity
  add column card_creator uuid references public.profiles (id) on delete set null,
  add column card_assignee uuid references public.profiles (id) on delete set null;

-- Writes one row, naming the card's author and assignee. Every caller runs as an AFTER trigger,
-- so `private.log` reads the card as the change left it; a deleted card passes them itself.
create function private.log_with(ws uuid, card uuid, kind text, data jsonb, creator uuid, assignee uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  client uuid := private.request_client();
begin
  insert into public.activity (workspace_id, card_id, actor_id, client_id, client_name, kind, data,
                               card_creator, card_assignee)
  values (ws, card, auth.uid(), client,
          case when client is null then null else private.client_name(client) end, kind, data,
          creator, assignee);
end $$;

create or replace function private.log(ws uuid, card uuid, kind text, data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  creator uuid;
  assignee uuid;
begin
  select c.created_by, c.assignee_id into creator, assignee from public.cards c where c.id = card;
  perform private.log_with(ws, card, kind, data, creator, assignee);
end $$;

create or replace function private.log_card_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    perform private.log_with(old.workspace_id, null, 'card.deleted',
      jsonb_build_object('card_id', old.id, 'title', old.title), old.created_by, old.assignee_id);
  end if;
  return old;
end $$;

-- The checklist's log, as in `20261223040000_checklists.sql`, except that the tick which leaves
-- every item of the card done says so: `completes`, with the done and total counts. Adding,
-- ticking and unticking take turns per card, so a tick counts the list as the others left it;
-- one statement that ticks several items counts after all of them, and each says so.
create or replace function private.log_checklist_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i public.checklist_items := case when tg_op = 'DELETE' then old else new end;
  total integer;
  open_items integer;
  facts jsonb;
begin
  if not exists (select 1 from public.workspaces w where w.id = i.workspace_id)
     or not exists (select 1 from public.cards c where c.id = i.card_id) then
    return i;
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and (new.done_at is null) <> (old.done_at is null)) then
    perform pg_advisory_xact_lock(hashtextextended('punaise.checklist:' || i.card_id::text, 0));
  end if;
  if tg_op = 'INSERT' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_added', jsonb_build_object('item_id', i.id, 'body', i.body));
  elsif tg_op = 'DELETE' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_removed', jsonb_build_object('item_id', i.id, 'body', i.body));
  else
    if new.body <> old.body then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_edited',
        jsonb_build_object('item_id', i.id, 'from', old.body, 'to', new.body));
    end if;
    if (new.done_at is null) <> (old.done_at is null) then
      facts := jsonb_build_object('item_id', i.id, 'body', new.body);
      if new.done_at is not null then
        select count(*), count(*) filter (where k.done_at is null) into total, open_items
        from public.checklist_items k where k.card_id = i.card_id;
        if open_items = 0 then
          facts := facts || jsonb_build_object('completes', true, 'done', total, 'total', total);
        end if;
      end if;
      perform private.log(i.workspace_id, i.card_id,
        case when new.done_at is null then 'checklist.item_unchecked' else 'checklist.item_checked' end, facts);
    end if;
    if new.position <> old.position and not private.renumbering() then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_moved', jsonb_build_object('item_id', i.id));
    end if;
  end if;
  return i;
end $$;

-- Rows written before: the card as it is now, and an assignment's own new assignee while that
-- account still exists.
update public.activity a
set card_creator = c.created_by,
    card_assignee = case
      when a.kind <> 'card.assigned' then c.assignee_id
      else (select p.id from public.profiles p where p.id::text = a.data ->> 'to')
    end
from public.cards c
where c.id = a.card_id;

-- What notifies, by role. The assignee hears of the assignment and of a card pinned for them;
-- both hear of comments and handoffs, moves, blocks, due dates, priorities, archiving, deletion
-- and the tick that completes a checklist. Never of their own web action; their own MCP client
-- counts as someone else. The predicates are repeated word for word in private.notifications, so
-- the planner can prove each index applies; the indexes hold every tick, and that function keeps
-- the completing ones, a test on `data` that runs after the scan.
create index activity_for_assignee on public.activity (card_assignee, id desc)
where kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked', 'card.unblocked',
               'card.due_changed', 'card.priority_changed', 'card.archived', 'card.deleted',
               'checklist.item_checked')
  and (actor_id is distinct from card_assignee or client_id is not null);

create index activity_for_creator on public.activity (card_creator, id desc)
where kind in ('comment.added', 'card.moved', 'card.blocked', 'card.unblocked', 'card.due_changed',
               'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked')
  and (actor_id is distinct from card_creator or client_id is not null);

-- Everything at or below `read_up_to` is read. No row reads as 0.
create table public.notification_marks (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  read_up_to bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Items opened one by one above the marker; a mark-all removes those it now covers.
create table public.notification_reads (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  activity_id bigint not null references public.activity (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, activity_id)
);
create index notification_reads_activity on public.notification_reads (activity_id);

-- Everyone starts with the past read, so the deploy does not light up their history.
insert into public.notification_marks (user_id, read_up_to)
select p.id, coalesce((select max(a.id) from public.activity a), 0) from public.profiles p;

alter table public.notification_marks enable row level security;
alter table public.notification_reads enable row level security;

create policy "notification marks: your own on the web" on public.notification_marks for all to authenticated
using (user_id = auth.uid() and private.is_web())
with check (user_id = auth.uid() and private.is_web());
-- The activity row must be one the person can read: checked under their RLS before the foreign
-- key, which would otherwise say whether any workspace's row of that id exists.
create policy "notification reads: your own on the web" on public.notification_reads for all to authenticated
using (user_id = auth.uid() and private.is_web())
with check (
  user_id = auth.uid() and private.is_web()
  and exists (select 1 from public.activity a where a.id = activity_id)
);

create function private.read_up_to() returns bigint
language sql stable security invoker set search_path = '' as $$
  select coalesce((select m.read_up_to from public.notification_marks m where m.user_id = auth.uid()), 0)
$$;

-- The notifications of `me`, the caller, with ids strictly between `after` and `before`, newest
-- first, at most `lim`; `unread` drops the ones opened one by one, `card` keeps one card's.
-- Security invoker, so for a caller activity's read policy decides which workspaces count; a
-- security definer caller (the export) checks membership itself. The id comes in as
-- a parameter because `auth.uid()` is not leakproof: in the conditions, it would keep them out of
-- the index scan under RLS.
create function private.notifications(me uuid, after bigint, before bigint, lim integer, unread boolean, card uuid)
returns setof public.activity
language sql stable security invoker set search_path = '' as $$
  select n.* from (
    (select a.* from public.activity a
     where a.card_assignee = me
       and a.kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked',
                      'card.unblocked', 'card.due_changed', 'card.priority_changed', 'card.archived',
                      'card.deleted', 'checklist.item_checked')
       and (a.actor_id is distinct from a.card_assignee or a.client_id is not null)
       and (a.kind <> 'checklist.item_checked' or a.data ->> 'completes' = 'true')
       and a.id > after and a.id < before
       and (card is null or a.card_id = card)
       and not (unread and exists (
         select 1 from public.notification_reads r where r.user_id = me and r.activity_id = a.id))
     order by a.id desc limit lim)
    union all
    (select a.* from public.activity a
     where a.card_creator = me
       and a.card_assignee is distinct from me
       and a.kind in ('comment.added', 'card.moved', 'card.blocked', 'card.unblocked', 'card.due_changed',
                      'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked')
       and (a.actor_id is distinct from a.card_creator or a.client_id is not null)
       and (a.kind <> 'checklist.item_checked' or a.data ->> 'completes' = 'true')
       and a.id > after and a.id < before
       and (card is null or a.card_id = card)
       and not (unread and exists (
         select 1 from public.notification_reads r where r.user_id = me and r.activity_id = a.id))
     order by a.id desc limit lim)
  ) n
  order by n.id desc
  limit lim
$$;

create function private.must_be_web(what text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.is_web() then
    raise exception '% from the web app', what;
  end if;
end $$;

-- A page of the caller's notifications, newest first, before the id `before` (the first page
-- with none), each with what the panel shows: the workspace, the card's title (kept in a deleted
-- card's row), the actor, the column a move went to, and whether it is unread.
create function public.list_notifications(before bigint default null, lim integer default 30)
returns table (
  id bigint,
  workspace_id uuid,
  workspace_name text,
  card_id uuid,
  card_title text,
  actor_id uuid,
  actor_name text,
  actor_avatar text,
  client_id uuid,
  client_name text,
  kind text,
  data jsonb,
  column_name text,
  created_at timestamptz,
  unread boolean
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  marker bigint;
begin
  perform private.must_be_web('read your notifications');
  marker := private.read_up_to();
  return query
  select n.id, n.workspace_id, w.name, n.card_id, coalesce(c.title, n.data ->> 'title'),
         n.actor_id, p.display_name, p.avatar_url, n.client_id, n.client_name, n.kind, n.data,
         col.name, n.created_at,
         n.id > marker and not exists (
           select 1 from public.notification_reads r where r.user_id = auth.uid() and r.activity_id = n.id)
  from private.notifications(auth.uid(), 0, coalesce(before, 9223372036854775807), greatest(1, least(lim, 100)), false, null) n
  join public.workspaces w on w.id = n.workspace_id
  left join public.cards c on c.id = n.card_id
  left join public.profiles p on p.id = n.actor_id
  left join public.columns col on n.kind = 'card.moved' and col.id::text = n.data ->> 'to'
  order by n.id desc;
end $$;

-- How many are unread, counted up to 100: the bell shows "99+" past that.
create function public.unread_notification_count() returns integer
language plpgsql stable security invoker set search_path = '' as $$
begin
  perform private.must_be_web('read your notifications');
  return (select count(*)::integer
          from private.notifications(auth.uid(), private.read_up_to(), 9223372036854775807, 100, true, null));
end $$;

-- Opening a card reads every one of its notifications, those past the page the panel loaded too.
create function public.read_card_notifications(card uuid) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.must_be_web('read your notifications');
  insert into public.notification_reads (activity_id)
  select n.id from private.notifications(auth.uid(), private.read_up_to(), 9223372036854775807, 1000, true, card) n
  on conflict do nothing;
end $$;

-- Reads items one by one, a deleted card's, which no card can be opened for: only the caller's
-- own unread notifications among them.
create function public.read_notifications(items bigint[]) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.must_be_web('read your notifications');
  insert into public.notification_reads (activity_id)
  select n.id from unnest(items) x
  cross join lateral private.notifications(auth.uid(), greatest(private.read_up_to(), x - 1), x + 1, 1, true, null) n
  on conflict do nothing;
end $$;

-- Reads everything up to `up_to`, the newest id the panel has listed rather than the newest in
-- the log, so nothing the person never saw is marked. A row with a lower id that commits after
-- the list loaded is marked with the rest: ids are handed out before commit.
create function public.read_all_notifications(up_to bigint) returns void
language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.must_be_web('read your notifications');
  insert into public.notification_marks as m (user_id, read_up_to, updated_at)
  values (auth.uid(), up_to, now())
  on conflict (user_id) do update set read_up_to = greatest(m.read_up_to, excluded.read_up_to), updated_at = now();
  delete from public.notification_reads r
  where r.user_id = auth.uid() and r.activity_id <= (select m.read_up_to from public.notification_marks m
                                                      where m.user_id = auth.uid());
end $$;

-- The export adds the person's notifications, their marker and the items they opened.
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
    'card_links', coalesce(
      (select jsonb_agg(to_jsonb(l) order by l.created_at) from public.card_links l where l.created_by = me), '[]'
    ),
    'activity', coalesce(
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.activity a
       where a.actor_id = me
          or (a.kind = 'card.assigned' and (a.data ->> 'from' = me::text or a.data ->> 'to' = me::text))
          or (a.kind = 'owner.changed' and a.data ->> 'to' = me::text)), '[]'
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
    )
  );
end $$;

revoke all on function private.log_with, private.read_up_to, private.notifications, private.must_be_web
  from public, anon;
grant execute on function private.log_with, private.read_up_to, private.notifications, private.must_be_web
  to authenticated;
revoke all on function public.list_notifications, public.unread_notification_count, public.read_card_notifications,
  public.read_notifications, public.read_all_notifications from public, anon;
grant execute on function public.list_notifications, public.unread_notification_count, public.read_card_notifications,
  public.read_notifications, public.read_all_notifications to authenticated;
