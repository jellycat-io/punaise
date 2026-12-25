-- As in `20261223150000_acceptance_criteria.sql`, with the done check's refusal in the singular
-- when one criterion is unmet.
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
    if unmet = 1 and private.request_client() is not null and private.forcing_done() is distinct from new.id then
      raise exception '1 of % acceptance criteria is unmet; tick it with evidence, or move the card with force to override',
        total;
    elsif unmet > 1 and private.request_client() is not null and private.forcing_done() is distinct from new.id then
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
