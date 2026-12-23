-- The web's one-off conversion of labels named like milestones (`M1`, `Milestone 2`) into
-- milestones, in one transaction; each write logs as it would alone.

/** The number a label named like a milestone carries, or null: `M` or `Milestone`, then digits.
    ASCII spaces, tabs and digits only, as `src/domain/milestone-labels.ts` reads them. */
create function private.milestone_number(name text) returns integer
language sql immutable set search_path = '' as $$
  select (regexp_match(name, '^[ \t]*(?:m|milestone)[ \t]*([0-9]{1,6})[ \t]*$', 'i'))[1]::integer
$$;

-- Locks the workspace row for a member; the table's update policy, which a security invoker lock
-- would apply, lets only the owner lock it.
create function private.lock_workspace(ws uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_member(ws) then
    perform 1 from public.workspaces w where w.id = ws for no key update;
  end if;
end $$;

-- Creates a milestone per label, named as the label, in numeric order (then by name); puts each
-- card carrying any of them, live or archived, in the lowest-numbered one; then deletes the labels
-- when asked. Refused on an MCP token, in a workspace that has milestones, and for a label that is
-- not the workspace's or not named like a milestone. Grants are the tables' own: board management
-- for the milestones and labels, card management for the cards.
create function public.convert_labels_to_milestones(ws uuid, labels uuid[], delete_labels boolean default false)
returns setof public.milestones
language plpgsql security invoker set search_path = '' as $$
declare
  wanted uuid[] := array(select distinct u from unnest(labels) u where u is not null);
  ordered uuid[];
  made uuid[] := '{}';
  one uuid;
begin
  if not private.is_web() then
    raise exception 'converting labels to milestones is done on the web';
  end if;
  if cardinality(wanted) = 0 then
    raise exception 'pick at least one label to convert';
  end if;
  perform private.lock_workspace(ws);
  if exists (select 1 from public.milestones m where m.workspace_id = ws) then
    raise exception 'this workspace already has milestones';
  end if;
  if (select count(*) from public.labels x where x.id = any (wanted) and x.workspace_id = ws) <> cardinality(wanted) then
    raise exception 'that label is not in this workspace';
  end if;
  if exists (select 1 from public.labels x where x.id = any (wanted) and private.milestone_number(x.name) is null) then
    raise exception 'only labels named like M1 or Milestone 1 convert';
  end if;

  -- The milestones made, in the labels' order: made[i] is the one for ordered[i].
  ordered := array(
    select x.id from public.labels x where x.id = any (wanted)
    order by private.milestone_number(x.name), lower(x.name) collate "C", x.id
  );
  for i in 1..cardinality(ordered) loop
    select m.id into one from public.create_milestone(
      ws, (select x.name from public.labels x where x.id = ordered[i]), null, null) m;
    made := made || one;
  end loop;

  update public.cards c set milestone_id = pick.milestone_id
  from (
    select distinct on (cl.card_id) cl.card_id, made[array_position(ordered, cl.label_id)] as milestone_id
    from public.card_labels cl
    where cl.workspace_id = ws and cl.label_id = any (ordered)
    order by cl.card_id, array_position(ordered, cl.label_id)
  ) pick
  where c.id = pick.card_id;

  if delete_labels then
    delete from public.labels x where x.id = any (wanted);
  end if;

  return query
    select m.* from public.milestones m where m.id = any (made) order by array_position(made, m.id);
end $$;

revoke all on function private.milestone_number, private.lock_workspace from public, anon;
grant execute on function private.milestone_number, private.lock_workspace to authenticated;
revoke all on function public.convert_labels_to_milestones from public, anon;
grant execute on function public.convert_labels_to_milestones to authenticated;
