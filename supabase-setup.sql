-- Run this once in the Supabase SQL editor (Project -> SQL Editor -> New query -> paste -> Run).
-- It adds the two tables behind "majority wins" for songs and "Report wrong" on the website.
-- Song lists can be updated (so a list you fixed replaces the old one).
-- Safe to run again: it only creates what is missing.

create table if not exists public.song_lists (
  anilist_id bigint not null,
  by_name    text   not null,
  mal_id     bigint,
  title      text,
  themes     jsonb  not null,
  created_at timestamptz not null default now(),
  primary key (anilist_id, by_name)
);

create table if not exists public.song_reports (
  anilist_id bigint not null,
  song_key   text   not null,
  reporter   text   not null,
  created_at timestamptz not null default now(),
  primary key (anilist_id, song_key, reporter)
);

alter table public.song_lists   enable row level security;
alter table public.song_reports enable row level security;

drop policy if exists "read song_lists"   on public.song_lists;
drop policy if exists "add song_lists"    on public.song_lists;
drop policy if exists "change song_lists" on public.song_lists;
drop policy if exists "read song_reports" on public.song_reports;
drop policy if exists "add song_reports"  on public.song_reports;

create policy "read song_lists"   on public.song_lists   for select to anon using (true);
create policy "add song_lists"    on public.song_lists   for insert to anon with check (jsonb_typeof(themes) = 'object' and length(themes::text) < 20000);
create policy "change song_lists" on public.song_lists for update to anon using (true) with check (jsonb_typeof(themes) = 'object' and length(themes::text) < 20000);
create policy "read song_reports" on public.song_reports for select to anon using (true);
create policy "add song_reports"  on public.song_reports for insert to anon with check (length(song_key) < 200 and length(reporter) < 80);

grant usage on schema public to anon;
grant select, insert, update on public.song_lists   to anon;
grant select, insert on public.song_reports to anon;

-- ------------------------------------------------------------------
-- Browser add-on: anime names (so anime can be found by Japanese, English and short names)
-- and a table of hidden songs that you can edit by hand.
-- ------------------------------------------------------------------

create table if not exists public.anime_names (
  anilist_id  bigint primary key,
  mal_id      bigint,
  romaji      text,
  english     text,
  native      text,
  search_text text not null,
  year        int,
  created_at  timestamptz not null default now()
);
alter table public.anime_names enable row level security;
drop policy if exists "read anime_names" on public.anime_names;
drop policy if exists "add anime_names"  on public.anime_names;
create policy "read anime_names" on public.anime_names for select to anon using (true);
create policy "add anime_names"  on public.anime_names for insert to anon with check (length(search_text) < 1600);
grant select, insert on public.anime_names to anon;

-- reports can now carry the song's name, so the hidden list below is readable
alter table public.song_reports add column if not exists title  text;
alter table public.song_reports add column if not exists artist text;

-- Songs that 3 different people reported land here by themselves.
-- Hidden songs are left out for everybody. To bring a song back: delete its row here (its reports are deleted with it).
-- To remove a wrong song for good, run:  select public.purge_song(<anilist_id>, '<song_key>');
create table if not exists public.song_hidden (
  anilist_id bigint not null,
  song_key   text   not null,
  title      text,
  artist     text,
  reports    int    not null default 0,
  created_at timestamptz not null default now(),
  primary key (anilist_id, song_key)
);
alter table public.song_hidden enable row level security;
drop policy if exists "read song_hidden" on public.song_hidden;
create policy "read song_hidden" on public.song_hidden for select to anon using (true);
grant select on public.song_hidden to anon;

create or replace function public.hide_reported() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(distinct reporter) into n from public.song_reports
    where anilist_id = new.anilist_id and song_key = new.song_key;
  if n >= 3 then
    insert into public.song_hidden (anilist_id, song_key, title, artist, reports)
    values (new.anilist_id, new.song_key,
            (select max(title)  from public.song_reports where anilist_id = new.anilist_id and song_key = new.song_key),
            (select max(artist) from public.song_reports where anilist_id = new.anilist_id and song_key = new.song_key), n)
    on conflict (anilist_id, song_key) do update
      set reports = excluded.reports,
          title   = coalesce(public.song_hidden.title,  excluded.title),
          artist  = coalesce(public.song_hidden.artist, excluded.artist);
  end if;
  return new;
end $$;
drop trigger if exists song_reports_hide on public.song_reports;
create trigger song_reports_hide after insert on public.song_reports
  for each row execute function public.hide_reported();

create or replace function public.unhide_song() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.song_reports where anilist_id = old.anilist_id and song_key = old.song_key;
  return old;
end $$;
drop trigger if exists song_hidden_delete on public.song_hidden;
create trigger song_hidden_delete after delete on public.song_hidden
  for each row execute function public.unhide_song();

-- Removes one song (by its key) from every saved list for an anime, and from the hidden list.
create or replace function public.purge_song(a bigint, k text) returns void
language plpgsql security definer set search_path = public as $$
declare
  keyexpr text := '[^a-z0-9\u00c0-\uffff]+';
begin
  update public.song_lists set themes = jsonb_build_object(
    'op', coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(themes->'op', '[]'::jsonb)) x
                    where regexp_replace(regexp_replace(lower(coalesce(x->>'title','')), '\([^)]*\)', '', 'g'), keyexpr, '', 'g') <> k), '[]'::jsonb),
    'ed', coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(themes->'ed', '[]'::jsonb)) x
                    where regexp_replace(regexp_replace(lower(coalesce(x->>'title','')), '\([^)]*\)', '', 'g'), keyexpr, '', 'g') <> k), '[]'::jsonb))
  where anilist_id = a;
  delete from public.song_hidden where anilist_id = a and song_key = k;
end $$;
revoke all on function public.purge_song(bigint, text) from public, anon;

-- ------------------------------------------------------------------
-- Browser add-on "What song is this?": find an anime by one of its songs.
-- A searchable text copy of every saved song list.
-- ------------------------------------------------------------------
alter table public.song_lists add column if not exists songs_text text generated always as (lower(themes::text)) stored;

-- ---------------------------------------------------------------------------
-- Extra opening / ending chapters (a second opening, an ending in two parts, ...).
-- The main opening and ending stay in skip_times (that is what the website shows); everything else goes here
-- and is only used by the plugin, one skip button per chapter.
create table if not exists public.skip_parts (
  anilist_id bigint not null,
  episode    numeric not null,
  kind       text   not null check (kind in ('op','ed')),
  start_time numeric not null,
  end_time   numeric not null,
  duration   numeric,
  name       text,
  by_name    text   not null,
  created_at timestamptz not null default now(),
  primary key (anilist_id, episode, kind, start_time, by_name)
);
alter table public.skip_parts enable row level security;
drop policy if exists "read skip_parts" on public.skip_parts;
drop policy if exists "add skip_parts"  on public.skip_parts;
create policy "read skip_parts" on public.skip_parts for select to anon using (true);
create policy "add skip_parts"  on public.skip_parts for insert to anon with check (end_time > start_time and end_time < 36000 and length(by_name) < 80);
create index if not exists skip_parts_created on public.skip_parts (created_at);
