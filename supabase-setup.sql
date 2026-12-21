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
