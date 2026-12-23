-- Acceptance criteria: checklist items of kind `criterion`, with evidence on a met one; order, caps
-- and completion per kind. A move into the done column with an unmet criterion is refused to an MCP
-- client unless forced, and `card.moved` records the unmet count from any caller.

create type public.checklist_kind as enum ('task', 'criterion');

alter table public.checklist_items
  add column kind public.checklist_kind not null default 'task',
  add column evidence_note text,
  add column evidence_url text,
  add constraint checklist_items_evidence_note_length check (length(evidence_note) between 1 and 500),
  add constraint checklist_items_evidence_note_not_blank check (evidence_note ~ '\S'),
  add constraint checklist_items_evidence_url check (evidence_url ~ '^https://\S+$' and length(evidence_url) <= 2048),
  add constraint checklist_items_evidence_on_criteria
    check (kind = 'criterion' or (evidence_note is null and evidence_url is null)),
  add constraint checklist_items_evidence_when_met
    check (done_at is not null or (evidence_note is null and evidence_url is null));

drop index public.checklist_items_card;
create index checklist_items_card on public.checklist_items (card_id, kind, position);

-- Text less the white space around it (spaces, tabs, line breaks), as JavaScript's `trim` gives it.
create function private.trimmed(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(t, '^\s+|\s+$', '', 'g')
$$;

-- As in `20261223040000_checklists.sql`, with the cap and the last place counted per kind: at
-- most 100 tasks and 20 criteria per card, under the card's row lock.
create or replace function private.guard_checklist_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  new.done_at := case when new.done_at is not null then now() end;
  -- A criterion is matched by its text (`private.set_criteria`), so it is kept trimmed.
  if new.kind = 'criterion' then
    new.body := private.trimmed(new.body);
  end if;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id for no key update;
  if new.workspace_id is null then
    raise exception 'that card does not exist';
  end if;
  if new.kind = 'criterion'
     and (select count(*) from public.checklist_items i where i.card_id = new.card_id and i.kind = 'criterion') >= 20 then
    raise exception 'a card holds at most 20 acceptance criteria';
  end if;
  if new.kind = 'task'
     and (select count(*) from public.checklist_items i where i.card_id = new.card_id and i.kind = 'task') >= 100 then
    raise exception 'a card holds at most 100 checklist items';
  end if;
  if new.position is null then
    select coalesce(max(i.position) + 1, 0) into new.position
    from public.checklist_items i where i.card_id = new.card_id and i.kind = new.kind;
  end if;
  return new;
end $$;

-- As before, with `kind` fixed, evidence cleared when a met criterion is unticked (on that change
-- only, so evidence sent to an unmet one meets `checklist_items_evidence_when_met`), and the
-- evidence in the comparison that recognises the quiet null of an account deletion.
create or replace function private.guard_checklist_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.card_id <> old.card_id or new.workspace_id <> old.workspace_id
     or new.kind <> old.kind
     or new.created_at <> old.created_at or new.client_id is distinct from old.client_id
     or new.client_name is distinct from old.client_name
     or (new.created_by is distinct from old.created_by
         and (new.created_by is not null
              or exists (select 1 from public.profiles p where p.id = old.created_by))) then
    raise exception 'a checklist item changes its text, done mark, evidence and place only';
  end if;
  if new.kind = 'criterion' then
    new.body := private.trimmed(new.body);
  end if;
  if old.done_at is not null and new.done_at is null then
    -- Evidence sent with the untick is refused rather than dropped; the evidence kept is cleared.
    if new.kind = 'criterion' and (
         (new.evidence_note is not null and new.evidence_note is distinct from old.evidence_note)
         or (new.evidence_url is not null and new.evidence_url is distinct from old.evidence_url)) then
      raise exception 'tick the criterion to give its evidence';
    end if;
    new.evidence_note := null;
    new.evidence_url := null;
  end if;
  if new.kind = 'criterion' and new.done_at is null
     and (new.evidence_note is not null or new.evidence_url is not null) then
    raise exception 'tick the criterion to give its evidence';
  end if;
  new.done_at := case when new.done_at is null then null else coalesce(old.done_at, now()) end;
  if private.renumbering()
     or (new.created_by is null and old.created_by is not null and new.body = old.body
         and new.done_at is not distinct from old.done_at and new.position = old.position
         and new.evidence_note is not distinct from old.evidence_note
         and new.evidence_url is not distinct from old.evidence_url) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

-- As in `20261223060000_checklist_done_by_removal.sql`, with `kind` in every row's data, the
-- completion counted within the item's kind, the evidence on a criterion's tick, and
-- `checklist.evidence_changed` when a met criterion's evidence changes without its tick.
create or replace function private.log_checklist_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i public.checklist_items := case when tg_op = 'DELETE' then old else new end;
  total integer;
  open_items integer;
  facts jsonb;
  evidence jsonb;
begin
  if not exists (select 1 from public.workspaces w where w.id = i.workspace_id)
     or not exists (select 1 from public.cards c where c.id = i.card_id) then
    return i;
  end if;
  if tg_op <> 'UPDATE' or (new.done_at is null) <> (old.done_at is null) then
    perform pg_advisory_xact_lock(hashtextextended('punaise.checklist:' || i.card_id::text, 0));
  end if;
  if tg_op = 'INSERT' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_added',
      jsonb_build_object('item_id', i.id, 'body', i.body, 'kind', i.kind));
  elsif tg_op = 'DELETE' then
    facts := jsonb_build_object('item_id', i.id, 'body', i.body, 'kind', i.kind);
    if old.done_at is null then
      select count(*), count(*) filter (where k.done_at is null) into total, open_items
      from public.checklist_items k where k.card_id = i.card_id and k.kind = i.kind;
      if total > 0 and open_items = 0 then
        facts := facts || jsonb_build_object('completes', true, 'done', total, 'total', total);
      end if;
    end if;
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_removed', facts);
  else
    if new.body <> old.body then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_edited',
        jsonb_build_object('item_id', i.id, 'from', old.body, 'to', new.body, 'kind', i.kind));
    end if;
    if (new.done_at is null) <> (old.done_at is null) then
      facts := jsonb_build_object('item_id', i.id, 'body', new.body, 'kind', i.kind);
      if new.done_at is not null then
        facts := facts || jsonb_strip_nulls(jsonb_build_object(
          'evidence_note', new.evidence_note, 'evidence_url', new.evidence_url));
        select count(*), count(*) filter (where k.done_at is null) into total, open_items
        from public.checklist_items k where k.card_id = i.card_id and k.kind = i.kind;
        if open_items = 0 then
          facts := facts || jsonb_build_object('completes', true, 'done', total, 'total', total);
        end if;
      end if;
      perform private.log(i.workspace_id, i.card_id,
        case when new.done_at is null then 'checklist.item_unchecked' else 'checklist.item_checked' end, facts);
    elsif new.done_at is not null
          and (new.evidence_note is distinct from old.evidence_note or new.evidence_url is distinct from old.evidence_url) then
      evidence := jsonb_build_object('note', old.evidence_note, 'url', old.evidence_url);
      perform private.log(i.workspace_id, i.card_id, 'checklist.evidence_changed', jsonb_build_object(
        'item_id', i.id, 'body', new.body, 'kind', i.kind, 'from', evidence,
        'to', jsonb_build_object('note', new.evidence_note, 'url', new.evidence_url)));
    end if;
    if new.position <> old.position and not private.renumbering() then
      perform private.log(i.workspace_id, i.card_id, 'checklist.item_moved',
        jsonb_build_object('item_id', i.id, 'kind', i.kind));
    end if;
  end if;
  return i;
end $$;

-- Tasks in `done` and `total`, as before; criteria in the two columns at the end. Restated as
-- security invoker: `create or replace view` replaces the options, and without it the view would
-- run as its owner and skip RLS.
create or replace view public.checklist_progress with (security_invoker = true) as
  select i.card_id, i.workspace_id,
         count(*) filter (where i.kind = 'task' and i.done_at is not null)::int as done,
         count(*) filter (where i.kind = 'task')::int as total,
         count(*) filter (where i.kind = 'criterion' and i.done_at is not null)::int as criteria_met,
         count(*) filter (where i.kind = 'criterion')::int as criteria_total
  from public.checklist_items i
  group by i.card_id, i.workspace_id;

-- The renumber and the slot, as before, within one kind of the card's items. Every item of the card
-- is still locked, so one lock order covers both kinds.
drop function private.checklist_slot(uuid, uuid, uuid, uuid);
drop function private.renumber_checklist(uuid);

create function private.renumber_checklist(target uuid, k public.checklist_kind) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
begin
  select c.workspace_id into ws from public.cards c where c.id = target;
  if ws is null or not private.can(ws, 'manage_cards') then
    raise exception 'you may not change this card''s checklist';
  end if;
  perform 1 from public.checklist_items i where i.card_id = target order by i.id for no key update;
  perform set_config('punaise.renumbering', 'on', true);
  update public.checklist_items c set position = r.base + r.rank
  from (
    select x.id, min(x.position) over () as base,
           row_number() over (order by x.position, x.id) - 1 as rank
    from public.checklist_items x where x.card_id = target and x.kind = k
  ) r
  where c.id = r.id and c.position <> r.base + r.rank;
  perform set_config('punaise.renumbering', 'off', true);
end $$;

create function private.checklist_slot(target uuid, k public.checklist_kind, moving uuid, above uuid, below uuid)
returns double precision
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
begin
  perform 1 from public.cards c where c.id = target for no key update;
  perform 1 from public.checklist_items i where i.card_id = target order by i.id for no key update;
  if (above is not null and not exists (select 1 from public.checklist_items i where i.id = above and i.card_id = target))
     or (below is not null and not exists (select 1 from public.checklist_items i where i.id = below and i.card_id = target)) then
    raise exception 'that checklist item is not on this card';
  end if;
  if (above is not null and not exists (select 1 from public.checklist_items i where i.id = above and i.kind = k))
     or (below is not null and not exists (select 1 from public.checklist_items i where i.id = below and i.kind = k)) then
    raise exception 'that checklist item is not in this list';
  end if;
  if moving is not null and (above = moving or below = moving) then
    raise exception 'a checklist item is not its own neighbour';
  end if;
  for attempt in 1..2 loop
    lo := null;
    hi := null;
    if above is not null then
      select i.position into lo from public.checklist_items i where i.id = above;
    end if;
    if below is not null then
      select i.position into hi from public.checklist_items i where i.id = below;
    end if;
    if above is not null and below is null then
      select min(i.position) into hi from public.checklist_items i
      where i.card_id = target and i.kind = k and i.id is distinct from moving and i.id <> above
        and (i.position, i.id) > (select a.position, a.id from public.checklist_items a where a.id = above);
    elsif below is not null and above is null then
      select max(i.position) into lo from public.checklist_items i
      where i.card_id = target and i.kind = k and i.id is distinct from moving and i.id <> below
        and (i.position, i.id) < (select b.position, b.id from public.checklist_items b where b.id = below);
    elsif above is null and below is null then
      select max(i.position) into lo from public.checklist_items i
      where i.card_id = target and i.kind = k and i.id is distinct from moving;
    elsif exists (
      select 1 from public.checklist_items i
      where i.card_id = target and i.kind = k and i.id is distinct from moving and i.id not in (above, below)
        and (i.position, i.id) > (select a.position, a.id from public.checklist_items a where a.id = above)
        and (i.position, i.id) < (select b.position, b.id from public.checklist_items b where b.id = below)
    ) or (select (a.position, a.id) >= (b.position, b.id) from public.checklist_items a, public.checklist_items b
          where a.id = above and b.id = below) then
      raise exception 'those checklist items are not next to each other';
    end if;
    pos := case
      when hi is null then coalesce(lo + 1, 0)
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_checklist(target, k);
  end loop;
  return pos;
end $$;

-- A new item of `kind` after `after`, or last among its kind. Dropped first: a second signature
-- beside the old one would make PostgREST's call ambiguous.
drop function public.add_checklist_item(uuid, text, uuid);
create function public.add_checklist_item(card uuid, body text, after uuid default null,
                                          kind public.checklist_kind default 'task')
returns setof public.checklist_items
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.cards c where c.id = card) then
    raise exception 'that card does not exist, or you may not read it';
  end if;
  return query
    insert into public.checklist_items (card_id, workspace_id, body, kind, position)
    select c.id, c.workspace_id, add_checklist_item.body, add_checklist_item.kind,
           private.checklist_slot(c.id, add_checklist_item.kind, null, after, null)
    from public.cards c where c.id = card
    returning *;
end $$;

-- As before, among the moved item's own kind.
create or replace function public.move_checklist_item_between(moved uuid, above uuid default null, below uuid default null)
returns setof public.checklist_items
language plpgsql security invoker set search_path = '' as $$
declare
  target uuid;
  k public.checklist_kind;
  pos double precision;
begin
  select i.card_id, i.kind into target, k from public.checklist_items i where i.id = moved;
  if target is null then
    return;
  end if;
  if above is null and below is null then
    -- The first item is read under the card's lock, so an item added first meanwhile is seen.
    perform 1 from public.cards c where c.id = target for no key update;
    select i.id into below from public.checklist_items i
    where i.card_id = target and i.kind = k and i.id <> moved order by i.position, i.id limit 1;
    if below is null then
      return query select * from public.checklist_items i where i.id = moved;
      return;
    end if;
  end if;
  pos := private.checklist_slot(target, k, moved, above, below);
  return query update public.checklist_items i set position = pos where i.id = moved returning i.*;
end $$;

-- Makes a card's criteria the list `wanted`, in its order: a criterion whose text is in the list
-- keeps its id, tick and evidence (of duplicates, the first by position); the others go; new texts
-- are added. The card's row is locked before any item write, the order every checklist insert
-- takes (card row, then `punaise.checklist:`). Positions are written quietly and only when the
-- order changes, and `item_moved` is logged for each kept criterion whose order among the kept ones
-- changed, so restating the list writes nothing.
create function private.set_criteria(target uuid, wanted text[]) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  ws uuid;
  texts text[];
  kept uuid[];
  moved uuid[];
  item uuid;
begin
  select c.workspace_id into ws from public.cards c where c.id = target;
  if ws is null then
    raise exception 'that card does not exist, or you may not read it';
  end if;
  if not private.can(ws, 'manage_cards') then
    raise exception 'you may not manage cards in this workspace';
  end if;
  if array_position(coalesce(wanted, '{}'), null) is not null then
    raise exception 'an acceptance criterion needs text';
  end if;
  select coalesce(array_agg(private.trimmed(w.t) order by w.at), '{}') into texts
  from unnest(coalesce(wanted, '{}')) with ordinality as w (t, at);
  if (select count(distinct t) from unnest(texts) t) <> cardinality(texts) then
    raise exception 'each acceptance criterion appears once';
  end if;
  if cardinality(texts) > 20 then
    raise exception 'a card holds at most 20 acceptance criteria';
  end if;
  -- The card's row, then its items in id order, before any write: the order `checklist_slot` takes,
  -- and ahead of the `punaise.checklist:` lock the item triggers take, which a tick takes after its
  -- item's row.
  perform 1 from public.cards c where c.id = target for no key update;
  perform 1 from public.checklist_items i where i.card_id = target order by i.id for no key update;

  -- Kept: the first criterion by position for each wanted text. Moved: a kept one whose rank among
  -- the kept ones differs between their order now and the list's.
  select coalesce(array_agg(f.id), '{}'),
         coalesce(array_agg(f.id order by f.after_rank) filter (where f.before_rank <> f.after_rank), '{}')
  into kept, moved
  from (
    select d.id, row_number() over (order by d.position, d.id) as before_rank,
           row_number() over (order by d.at) as after_rank
    from (
      select distinct on (i.body) i.id, i.position, w.at
      from public.checklist_items i
      join unnest(texts) with ordinality as w (t, at) on w.t = i.body
      where i.card_id = target and i.kind = 'criterion'
      order by i.body, i.position, i.id
    ) d
  ) f;

  delete from public.checklist_items i
  where i.card_id = target and i.kind = 'criterion' and i.id <> all (kept);

  insert into public.checklist_items (card_id, workspace_id, body, kind, position)
  select target, ws, w.t, 'criterion', null
  from unnest(texts) with ordinality as w (t, at)
  where not exists (
    select 1 from public.checklist_items i where i.card_id = target and i.kind = 'criterion' and i.body = w.t)
  order by w.at;

  if exists (
    select 1
    from (
      select i.body, row_number() over (order by i.position, i.id) as now_at
      from public.checklist_items i where i.card_id = target and i.kind = 'criterion'
    ) n
    join unnest(texts) with ordinality as w (t, at) on w.t = n.body
    where n.now_at <> w.at
  ) then
    perform set_config('punaise.renumbering', 'on', true);
    update public.checklist_items i set position = w.at
    from unnest(texts) with ordinality as w (t, at)
    where i.card_id = target and i.kind = 'criterion' and i.body = w.t and i.position <> w.at;
    perform set_config('punaise.renumbering', 'off', true);
  end if;
  foreach item in array moved loop
    perform private.log(ws, target, 'checklist.item_moved', jsonb_build_object('item_id', item, 'kind', 'criterion'));
  end loop;
end $$;

-- `update_card` gains `criteria`: null leaves them alone, a list sets them (`private.set_criteria`).
-- Card management is checked first when it is given, since under RLS a refused delete removes
-- nothing quietly while an insert raises. Dropped first, so no second signature stays beside it.
drop function public.update_card(uuid, jsonb, uuid[], uuid[]);
create function public.update_card(
  card uuid,
  fields jsonb default '{}',
  add_labels uuid[] default '{}',
  remove_labels uuid[] default '{}',
  criteria text[] default null
) returns setof public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  changed uuid;
  unknown text;
  ws uuid;
begin
  select k into unknown from jsonb_object_keys(coalesce(fields, '{}')) k
  where k not in ('title', 'description', 'priority', 'due_on', 'assignee_id', 'blocked', 'blocked_reason',
                  'milestone_id')
  limit 1;
  if unknown is not null then
    raise exception 'a card has no field %', unknown;
  end if;
  if criteria is not null then
    select c.workspace_id into ws from public.cards c where c.id = update_card.card;
    if ws is null then
      return;
    end if;
    if not private.can(ws, 'manage_cards') then
      raise exception 'you may not manage cards in this workspace';
    end if;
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
      blocked_reason = case when fields ? 'blocked_reason' then fields ->> 'blocked_reason' else c.blocked_reason end,
      milestone_id = case when fields ? 'milestone_id' then (fields ->> 'milestone_id')::uuid else c.milestone_id end
    where c.id = update_card.card
    returning c.id into changed;
    if changed is null then
      return;
    end if;
  end if;
  if coalesce(cardinality(add_labels), 0) + coalesce(cardinality(remove_labels), 0) > 0 then
    perform public.set_card_labels(update_card.card, add_labels, remove_labels);
  end if;
  if criteria is not null then
    perform private.set_criteria(update_card.card, criteria);
  end if;
  return query select * from public.cards c where c.id = update_card.card;
end $$;

-- `create_card` gains the card's criteria, written after its checklist under the same policy.
drop function public.create_card(uuid, text, text, uuid, public.card_priority, date, uuid, boolean, text, uuid[], text[], uuid);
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
  criteria text[] default '{}'
) returns public.cards
language plpgsql volatile security invoker set search_path = '' as $$
declare
  target uuid := col;
  card public.cards;
begin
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
  insert into public.cards (workspace_id, column_id, title, description, priority, due_on, assignee_id,
                            blocked_at, blocked_reason, milestone_id)
  values (ws, target, title, coalesce(description, ''), coalesce(priority, 'none'), due_on, assignee,
          case when blocked or blocked_reason is not null then now() end, blocked_reason, milestone)
  returning * into card;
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

create function private.forcing_done() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('punaise.force_done', true), '')::uuid
$$;

-- As in `20261223090000_milestones.sql`, plus the done check: a move into the workspace's done
-- column takes the card's checklist lock and counts its unmet criteria; an MCP client is refused
-- unless `move_card_between` forces this card. Code holding `punaise.checklist:<card>` takes
-- nothing stronger than key share on that card, and the card's row is held here already, so the
-- lock joins no cycle.
create or replace function private.guard_card_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quiet public.cards;
  unmet integer;
  total integer;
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
  if new.column_id is distinct from old.column_id and old.column_id is not null
     and exists (select 1 from public.columns c where c.id = new.column_id and c.done) then
    perform pg_advisory_xact_lock(hashtextextended('punaise.checklist:' || new.id::text, 0));
    select count(*) filter (where i.done_at is null), count(*) into unmet, total
    from public.checklist_items i where i.card_id = new.id and i.kind = 'criterion';
    if unmet > 0 and private.request_client() is not null and private.forcing_done() is distinct from new.id then
      raise exception '% of % acceptance criteria are unmet; tick them with evidence, or move the card with force to override',
        unmet, total;
    end if;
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
  if new.milestone_id is distinct from old.milestone_id and new.milestone_id is not null
     and private.milestone_closed(new.milestone_id) then
    raise exception 'that milestone is closed';
  end if;
  quiet := new;
  quiet.created_by := old.created_by;
  quiet.assignee_id := old.assignee_id;
  quiet.milestone_id := old.milestone_id;
  quiet.updated_at := old.updated_at;
  if private.renumbering() or private.deleting_column() = old.column_id then
    new.updated_at := old.updated_at;
  elsif quiet is not distinct from old
        and (new.created_by is distinct from old.created_by or new.assignee_id is distinct from old.assignee_id
             or new.milestone_id is distinct from old.milestone_id)
        and (new.created_by is not distinct from old.created_by or new.created_by is null)
        and (new.assignee_id is not distinct from old.assignee_id or (
          new.assignee_id is null and not exists (select 1 from public.profiles p where p.id = old.assignee_id)
        ))
        and (new.milestone_id is not distinct from old.milestone_id or (
          new.milestone_id is null and not exists (select 1 from public.milestones m where m.id = old.milestone_id)
        )) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end $$;

-- As in `20261223090000_milestones.sql`, plus `criteria_unmet` and `criteria_total` on a
-- `card.moved` into the done column while any criterion is unmet: the record of the override.
create or replace function private.log_card() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  facts jsonb;
  unmet integer;
  total integer;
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
  if new.milestone_id is distinct from old.milestone_id and (
    new.milestone_id is not null or exists (select 1 from public.milestones m where m.id = old.milestone_id)
  ) then
    perform private.log(new.workspace_id, new.id, 'card.milestone_set', jsonb_build_object(
      'from', old.milestone_id, 'to', new.milestone_id,
      'name', (select m.name from public.milestones m where m.id = coalesce(new.milestone_id, old.milestone_id))));
  end if;
  if new.column_id is null then
    return new;
  end if;
  if old.column_id is not null and new.column_id <> old.column_id then
    facts := jsonb_build_object('from', old.column_id, 'to', new.column_id);
    if exists (select 1 from public.columns c where c.id = new.column_id and c.done) then
      select count(*) filter (where i.done_at is null), count(*) into unmet, total
      from public.checklist_items i where i.card_id = new.id and i.kind = 'criterion';
      if unmet > 0 then
        facts := facts || jsonb_build_object('criteria_unmet', unmet, 'criteria_total', total);
      end if;
    end if;
    perform private.log(new.workspace_id, new.id, 'card.moved', facts);
  elsif old.column_id is null then
    null;
  elsif new.title <> old.title or new.description <> old.description then
    perform private.log(new.workspace_id, new.id, 'card.edited', '{}');
  elsif new.position <> old.position and not private.renumbering() then
    perform private.log(new.workspace_id, new.id, 'card.reordered', '{}');
  end if;
  return new;
end $$;

-- As in `20261223140000_card_dependencies.sql`, plus `force`: a move of this card into the done
-- column with unmet criteria passes for an MCP client, through the transaction-local
-- `punaise.force_done`, which nothing a client can call sets otherwise and which is reset after.
drop function public.move_card_between(uuid, uuid, uuid, uuid);
create function public.move_card_between(moved uuid, target uuid, above uuid default null, below uuid default null,
                                         force boolean default false)
returns setof public.cards
language plpgsql security invoker set search_path = '' as $$
declare
  lo double precision;
  hi double precision;
  pos double precision;
  now_s double precision := extract(epoch from clock_timestamp());
begin
  -- The moved card and the column's cards are locked together in id order, the order the renumber
  -- locks in too, so two moves that cross between the same columns wait for each other instead of
  -- deadlocking.
  perform 1 from public.cards k
  where k.id = moved or (k.column_id = target and k.archived_at is null)
  order by k.id for no key update;
  for attempt in 1..2 loop
    select k.position into lo from public.cards k
    where k.id = above and k.column_id = target and k.archived_at is null and k.id <> moved;
    select k.position into hi from public.cards k
    where k.id = below and k.column_id = target and k.archived_at is null and k.id <> moved;
    pos := case
      when hi is null then greatest(now_s, coalesce(lo + 1, now_s))
      when lo is null then hi - 1
      else (lo + hi) / 2
    end;
    exit when lo is null or hi is null or (lo < pos and pos < hi);
    perform private.renumber_column(target);
  end loop;
  if force then
    perform set_config('punaise.force_done', moved::text, true);
  end if;
  return query
    update public.cards c set column_id = target, position = pos where c.id = moved returning c.*;
  perform set_config('punaise.force_done', '', true);
end $$;

revoke all on function private.trimmed, private.renumber_checklist, private.checklist_slot, private.set_criteria,
  private.forcing_done from public, anon;
grant execute on function private.trimmed, private.renumber_checklist, private.checklist_slot, private.set_criteria,
  private.forcing_done to authenticated;
revoke all on function public.add_checklist_item, public.update_card, public.create_card,
  public.move_card_between from public, anon;
grant execute on function public.add_checklist_item, public.update_card, public.create_card,
  public.move_card_between to authenticated;
