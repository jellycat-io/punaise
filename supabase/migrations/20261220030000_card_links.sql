-- GitHub links on cards: an issue, pull request, branch or commit kept as its parts, with the
-- canonical URL rebuilt from them. The checks mirror src/domain/github-link.ts, so a direct insert
-- cannot store a link to another host. A link needs no GitHub permission (docs/auth.md).

-- `number` is the short `owner/repo#12` form, which does not say whether 12 is an issue or a PR.
create type public.link_kind as enum ('issue', 'pr', 'branch', 'commit', 'number');

-- Percent-encodes as JavaScript's encodeURIComponent does, keeping `/`: a branch's URL path.
-- Immutable because the database encoding (UTF8) is fixed for the database's life.
create function private.url_path(s text) returns text
language sql immutable strict parallel safe set search_path = '' as $$
  select coalesce(string_agg(
    case
      when b between 48 and 57 or b between 65 and 90 or b between 97 and 122
        or b in (33, 39, 40, 41, 42, 45, 46, 47, 95, 126) then chr(b)
      else '%' || upper(lpad(to_hex(b), 2, '0'))
    end, '' order by i), '')
  from (
    select i, get_byte(bytes, i) as b
    from (select pg_catalog.convert_to(s, 'UTF8') as bytes) x,
         generate_series(0, length(bytes) - 1) as i
  ) y
$$;

-- The one URL a link opens, as githubUrl() in src/domain/github-link.ts builds it.
create function private.github_url(kind public.link_kind, owner text, repo text, ref text) returns text
language sql immutable strict parallel safe set search_path = '' as $$
  select 'https://github.com/' || owner || '/' || repo || case kind
    when 'pr' then '/pull/' || ref
    when 'branch' then '/tree/' || private.url_path(ref)
    when 'commit' then '/commit/' || ref
    else '/issues/' || ref
  end
$$;

-- Git's ref-name rules (`git check-ref-format`), at most 255 characters.
create function private.is_branch(name text) returns boolean
language sql immutable strict parallel safe set search_path = '' as $$
  select length(name) between 1 and 255
    and name !~ '[[:cntrl:] ~^:?*[\\]'
    and position('..' in name) = 0
    and position('@{' in name) = 0
    and name <> '@'
    and name !~ '^/|/$|//'
    and name !~ '(^|/)\.'
    and name !~ '\.lock(/|$)'
    and name !~ '\.$'
$$;

create table public.card_links (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  owner text not null,
  repo text not null,
  kind public.link_kind not null,
  -- The issue or PR number as text, the branch name, or the lowercase commit sha.
  ref text not null,
  url text not null generated always as (private.github_url(kind, owner, repo, ref)) stored,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  client_id uuid,
  client_name text,
  created_at timestamptz not null default now(),
  constraint card_links_owner_valid
    check (owner ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$' and position('--' in owner) = 0),
  constraint card_links_repo_valid check (repo ~ '^[A-Za-z0-9._-]{1,100}$' and repo not in ('.', '..')),
  constraint card_links_ref_valid check (case kind
    when 'commit' then ref ~ '^[0-9a-f]{7,40}$'
    when 'branch' then private.is_branch(ref)
    else ref ~ '^[1-9][0-9]{0,9}$'
  end)
);
-- GitHub names are case-insensitive; branch names and refs are not.
create unique index card_links_unique on public.card_links (card_id, kind, lower(owner), lower(repo), ref);

-- Stamped like a comment: who, through which client, and the card's workspace, never from the body.
create function private.stamp_card_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.client_id := private.request_client();
  new.client_name := case when new.client_id is null then null else private.client_name(new.client_id) end;
  select c.workspace_id into new.workspace_id from public.cards c where c.id = new.card_id;
  return new;
end $$;

create trigger card_links_stamp before insert on public.card_links
for each row execute function private.stamp_card_link();

-- One write path for links, from the web and from MCP, as add_comment is for comments. It runs as
-- the caller, so the card must be visible and the link allowed by RLS; nothing is returned
-- otherwise.
create function public.add_card_link(card uuid, kind public.link_kind, owner text, repo text, ref text)
returns setof public.card_links
language sql security invoker set search_path = '' as $$
  insert into public.card_links (card_id, workspace_id, kind, owner, repo, ref)
  select c.id, c.workspace_id, add_card_link.kind, add_card_link.owner, add_card_link.repo, add_card_link.ref
  from public.cards c where c.id = add_card_link.card
  returning *
$$;

-- Every add and remove is logged with the link's parts, so the log still names a removed link.
-- A link deleted with its card or workspace is not logged: there is no card left to log on.
create function private.log_card_link() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  l public.card_links := case when tg_op = 'INSERT' then new else old end;
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.cards c where c.id = l.card_id) then
    return old;
  end if;
  perform private.log(l.workspace_id, l.card_id,
    case when tg_op = 'INSERT' then 'link.added' else 'link.removed' end,
    jsonb_build_object('link_id', l.id, 'kind', l.kind, 'owner', l.owner, 'repo', l.repo, 'ref', l.ref));
  return l;
end $$;

create trigger card_links_log after insert or delete on public.card_links
for each row execute function private.log_card_link();

-- Adding or removing a link is the `comment` grant: like a comment, it adds attributable text to
-- a card without editing it (docs/decisions.md). A client removes only the links it added itself
-- for this user: a client id names an app registration, which several people could share. The web
-- session removes any. No update policy: a link is replaced, never edited.
alter table public.card_links enable row level security;

create policy "card links: read" on public.card_links for select to authenticated
using (private.can(workspace_id, 'read'));
create policy "card links: add" on public.card_links for insert to authenticated
with check (private.can(workspace_id, 'comment'));
create policy "card links: remove" on public.card_links for delete to authenticated
using (
  private.can(workspace_id, 'comment')
  and (private.request_client() is null
       or (client_id = private.request_client() and created_by = auth.uid()))
);

revoke all on function private.url_path, private.github_url, private.is_branch,
  private.stamp_card_link, private.log_card_link from public, anon;
grant execute on function private.url_path, private.github_url, private.is_branch,
  private.stamp_card_link, private.log_card_link to authenticated;
revoke all on function public.add_card_link from public, anon;
grant execute on function public.add_card_link to authenticated;

-- The export now carries the links the person added; the rest is as before.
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
