-- A checklist is also finished by removing its last open item: that removal notifies the card's
-- author and assignee as the completing tick does. Removing items until none is left finishes
-- nothing.

-- As in `20261223050000_notifications.sql`, except that a removal takes the card's turn too, and
-- one that leaves a non-empty list all done says so: `completes`, with the done and total counts.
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
  if tg_op <> 'UPDATE' or (new.done_at is null) <> (old.done_at is null) then
    perform pg_advisory_xact_lock(hashtextextended('punaise.checklist:' || i.card_id::text, 0));
  end if;
  if tg_op = 'INSERT' then
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_added', jsonb_build_object('item_id', i.id, 'body', i.body));
  elsif tg_op = 'DELETE' then
    facts := jsonb_build_object('item_id', i.id, 'body', i.body);
    if old.done_at is null then
      select count(*), count(*) filter (where k.done_at is null) into total, open_items
      from public.checklist_items k where k.card_id = i.card_id;
      if total > 0 and open_items = 0 then
        facts := facts || jsonb_build_object('completes', true, 'done', total, 'total', total);
      end if;
    end if;
    perform private.log(i.workspace_id, i.card_id, 'checklist.item_removed', facts);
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

-- The indexes and the query also hold removals; only the completing ones notify, a test on `data`
-- that runs after the scan. The predicates stay word for word the same in both.
drop index public.activity_for_assignee;
drop index public.activity_for_creator;

create index activity_for_assignee on public.activity (card_assignee, id desc)
where kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked', 'card.unblocked',
               'card.due_changed', 'card.priority_changed', 'card.archived', 'card.deleted',
               'checklist.item_checked', 'checklist.item_removed')
  and (actor_id is distinct from card_assignee or client_id is not null);

create index activity_for_creator on public.activity (card_creator, id desc)
where kind in ('comment.added', 'card.moved', 'card.blocked', 'card.unblocked', 'card.due_changed',
               'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked',
               'checklist.item_removed')
  and (actor_id is distinct from card_creator or client_id is not null);

create or replace function private.notifications(me uuid, after bigint, before bigint, lim integer, unread boolean, card uuid)
returns setof public.activity
language sql stable security invoker set search_path = '' as $$
  select n.* from (
    (select a.* from public.activity a
     where a.card_assignee = me
       and a.kind in ('card.assigned', 'card.created', 'comment.added', 'card.moved', 'card.blocked',
                      'card.unblocked', 'card.due_changed', 'card.priority_changed', 'card.archived',
                      'card.deleted', 'checklist.item_checked', 'checklist.item_removed')
       and (a.actor_id is distinct from a.card_assignee or a.client_id is not null)
       and (a.kind not in ('checklist.item_checked', 'checklist.item_removed') or a.data ->> 'completes' = 'true')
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
                      'card.priority_changed', 'card.archived', 'card.deleted', 'checklist.item_checked',
                      'checklist.item_removed')
       and (a.actor_id is distinct from a.card_creator or a.client_id is not null)
       and (a.kind not in ('checklist.item_checked', 'checklist.item_removed') or a.data ->> 'completes' = 'true')
       and a.id > after and a.id < before
       and (card is null or a.card_id = card)
       and not (unread and exists (
         select 1 from public.notification_reads r where r.user_id = me and r.activity_id = a.id))
     order by a.id desc limit lim)
  ) n
  order by n.id desc
  limit lim
$$;
