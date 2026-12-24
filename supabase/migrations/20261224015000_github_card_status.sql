-- Every pull request link with its status, null where none is kept, and whether its workspace
-- covers the repository, so the card can say a link has no live status; `card_archived` lets the
-- board read its live cards' statuses alone.
create or replace view public.card_link_status with (security_invoker = true) as
select l.id as link_id, l.card_id, l.workspace_id, s.state, s.checks, s.checks_passed, s.checks_failed,
       s.checks_running, s.fetched_at, (r.repo_id is not null) as covered,
       (c.archived_at is not null) as card_archived
from public.card_links l
join public.cards c on c.id = l.card_id
left join lateral (select private.link_repo(l.workspace_id, l.owner, l.repo) as repo_id) r on true
left join public.github_pr_status s on s.repo_id = r.repo_id and s.number = l.ref::bigint
where l.kind = 'pr';

revoke all on public.card_link_status from anon, authenticated;
grant select on public.card_link_status to authenticated;
