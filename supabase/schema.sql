-- LUPIVERSE database schema (v1.2, complete).
-- Run in Supabase: SQL Editor -> New query -> paste -> Run. Safe to re-run.
-- No seed/fake games: Control or the bot API adds real games.
create extension if not exists pgcrypto;

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text not null default 'Games',
  platform text default 'Android',
  genre text default '',
  developer text default '',
  cover_url text default '',
  screenshots jsonb not null default '[]'::jsonb,
  description text default '',
  instructions text default '',
  version text default '',
  size text default '',
  rating numeric(2,1) default 4.5,
  downloads_count bigint not null default 0,
  views_count bigint not null default 0,
  direct_link text default '',
  trailer_url text default '',
  featured boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.games enable row level security;

drop policy if exists "games_public_select" on public.games;
create policy "games_public_select" on public.games
  for select using (true);

drop policy if exists "games_auth_insert" on public.games;
create policy "games_auth_insert" on public.games
  for insert to authenticated with check (true);
drop policy if exists "games_admin_insert" on public.games;
create policy "games_admin_insert" on public.games
  for insert to authenticated with check (true);

drop policy if exists "games_admin_update" on public.games;
create policy "games_admin_update" on public.games
  for update to authenticated using (true) with check (true);

drop policy if exists "games_admin_delete" on public.games;
create policy "games_admin_delete" on public.games
  for delete to authenticated using (true);

create extension if not exists pgcrypto;

-- Real viewers counter -------------------------------------------------------
alter table public.games
  add column if not exists views_count bigint not null default 0;

create or replace function public.increment_views(p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.games set views_count = views_count + 1 where slug = p_slug;
$$;
grant execute on function public.increment_views(text) to anon, authenticated;

create or replace function public.increment_downloads(p_slug text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.games set downloads_count = downloads_count + 1 where slug = p_slug;
$$;
grant execute on function public.increment_downloads(text) to anon, authenticated;

-- Table privileges (RLS policies alone are not enough on current Supabase) ---
grant select on public.games to anon, authenticated;
grant insert, update, delete on public.games to authenticated;

-- Settings (share base link is editable in Control; default below) -----------
create table if not exists public.settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.settings enable row level security;
drop policy if exists "settings_public_select" on public.settings;
create policy "settings_public_select" on public.settings
  for select using (true);
drop policy if exists "settings_auth_insert" on public.settings;
create policy "settings_auth_insert" on public.settings
  for insert to authenticated with check (true);
drop policy if exists "settings_auth_update" on public.settings;
create policy "settings_auth_update" on public.settings
  for update to authenticated using (true) with check (true);
drop policy if exists "settings_auth_delete" on public.settings;
create policy "settings_auth_delete" on public.settings
  for delete to authenticated using (true);
grant select on public.settings to anon, authenticated;
grant insert, update, delete on public.settings to authenticated;

insert into public.settings (key, value)
values ('share_base_url', 'https://games.lupinverse.site')
on conflict (key) do nothing;

-- Bot API keys (only the SHA-256 hash is stored; plain key shown once) -------
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Bot key',
  key_hash text not null unique,
  key_prefix text not null default '',
  enabled boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.api_keys enable row level security;
drop policy if exists "api_keys_auth_all" on public.api_keys;
create policy "api_keys_auth_all" on public.api_keys
  for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.api_keys to authenticated;
-- anon gets NO direct access to api_keys; bots go through the RPCs below.

-- Bot: publish a game (AUTO-PUBLISH, no approval step) -----------------------
-- POST /rest/v1/rpc/bot_publish_game  {"p_api_key":"lupi_…","p_game":{…}}
create or replace function public.bot_publish_game(p_api_key text, p_game jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key public.api_keys%rowtype;
  v_slug text;
  v_id uuid;
begin
  if p_api_key is null or length(p_api_key) < 20 then
    raise exception 'invalid api key';
  end if;
  select * into v_key from public.api_keys
   where key_hash = encode(digest(p_api_key, 'sha256'), 'hex')
     and enabled = true;
  if not found then
    raise exception 'invalid api key';
  end if;
  if coalesce(trim(p_game->>'title'), '') = '' then
    raise exception 'title is required';
  end if;
  if coalesce(trim(p_game->>'direct_link'), '') = '' then
    raise exception 'direct_link is required';
  end if;
  v_slug := coalesce(
    nullif(trim(p_game->>'slug'), ''),
    trim(both '-' from regexp_replace(lower(p_game->>'title'), '[^a-z0-9]+', '-', 'g'))
  );
  insert into public.games (
    slug, title, category, platform, genre, developer, cover_url, screenshots,
    description, instructions, version, size, rating, direct_link, trailer_url, featured
  ) values (
    v_slug,
    trim(p_game->>'title'),
    coalesce(nullif(trim(p_game->>'category'), ''), 'Games'),
    coalesce(nullif(trim(p_game->>'platform'), ''), 'Android'),
    coalesce(p_game->>'genre', ''),
    coalesce(p_game->>'developer', ''),
    coalesce(p_game->>'cover_url', ''),
    case when jsonb_typeof(p_game->'screenshots') = 'array'
         then p_game->'screenshots' else '[]'::jsonb end,
    coalesce(p_game->>'description', ''),
    coalesce(p_game->>'instructions', ''),
    coalesce(p_game->>'version', ''),
    coalesce(p_game->>'size', ''),
    least(5, greatest(0, coalesce((p_game->>'rating')::numeric, 4.5))),
    trim(p_game->>'direct_link'),
    coalesce(p_game->>'trailer_url', ''),
    coalesce((p_game->>'featured')::boolean, false)
  )
  on conflict (slug) do update set
    title = excluded.title, category = excluded.category,
    platform = excluded.platform, genre = excluded.genre,
    developer = excluded.developer, cover_url = excluded.cover_url,
    screenshots = excluded.screenshots, description = excluded.description,
    instructions = excluded.instructions, version = excluded.version,
    size = excluded.size, rating = excluded.rating,
    direct_link = excluded.direct_link, trailer_url = excluded.trailer_url,
    featured = excluded.featured
  returning id into v_id;

  update public.api_keys set last_used_at = now() where id = v_key.id;
  return jsonb_build_object(
    'ok', true, 'published', true, 'id', v_id, 'slug', v_slug,
    'path', '/game/' || v_slug
  );
end;
$$;
grant execute on function public.bot_publish_game(text, jsonb) to anon, authenticated;

-- Bot: list games (check what is live / avoid duplicates) --------------------
create or replace function public.bot_list_games(p_api_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
  v_rows jsonb;
begin
  select exists (
    select 1 from public.api_keys
     where key_hash = encode(digest(coalesce(p_api_key, ''), 'sha256'), 'hex')
       and enabled = true
  ) into v_ok;
  if not v_ok then
    raise exception 'invalid api key';
  end if;
  select coalesce(jsonb_agg(to_jsonb(g) order by g.created_at desc), '[]'::jsonb)
    into v_rows
    from (select id, slug, title, category, version, size, rating,
                 downloads_count, views_count, featured, created_at
            from public.games) g;
  update public.api_keys set last_used_at = now()
   where key_hash = encode(digest(p_api_key, 'sha256'), 'hex');
  return v_rows;
end;
$$;
grant execute on function public.bot_list_games(text) to anon, authenticated;

-- Reports (user reports a problem with a game) -------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  game_slug text not null default '',
  game_title text not null default '',
  reason text not null default '',
  message text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
drop policy if exists "reports_public_insert" on public.reports;
create policy "reports_public_insert" on public.reports
  for insert to anon, authenticated with check (true);
drop policy if exists "reports_auth_select" on public.reports;
create policy "reports_auth_select" on public.reports
  for select to authenticated using (true);
drop policy if exists "reports_auth_update" on public.reports;
create policy "reports_auth_update" on public.reports
  for update to authenticated using (true) with check (true);
drop policy if exists "reports_auth_delete" on public.reports;
create policy "reports_auth_delete" on public.reports
  for delete to authenticated using (true);
grant insert on public.reports to anon, authenticated;
grant select, update, delete on public.reports to authenticated;

-- Comments per game (name remembered on the commenter's device) --------------
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  game_slug text not null,
  name text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.comments enable row level security;
drop policy if exists "comments_public_select" on public.comments;
create policy "comments_public_select" on public.comments
  for select using (true);
drop policy if exists "comments_public_insert" on public.comments;
create policy "comments_public_insert" on public.comments
  for insert to anon, authenticated with check (true);
drop policy if exists "comments_auth_delete" on public.comments;
create policy "comments_auth_delete" on public.comments
  for delete to authenticated using (true);
grant select, insert on public.comments to anon, authenticated;
grant delete on public.comments to authenticated;

-- Feature toggles (Control Settings; default ON) -----------------------------
insert into public.settings (key, value) values
  ('reports_enabled', 'true'),
  ('comments_enabled', 'true')
on conflict (key) do nothing;
