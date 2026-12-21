# Seanime Songs (browser add-on)

**Website: https://naluks.github.io/seanime-find-op-and-ending/** | **Plugin: [Find OP and END](https://github.com/Naluks/seanime-find-op-and-ending)**

A browser extension for **Chrome, Brave and Edge** (Manifest V3). Open an anime page and click its icon: it shows the **openings and endings** of that anime with a **YouTube link** for each song, and **adds the songs it finds to the community database** that the Find OP and END plugin for Seanime uses.

## Features

- **Detects the anime by itself** on AniList and MyAnimeList pages (from the page address). On any other site, including watching sites, it guesses the anime from the page title and shows the possible anime at the top, so you can pick the right one.
- **Anime to search** is always shown first, with a **search box** for a manual search. You can search by **Japanese**, **English** or a **short name** (TenSura, SnK, ...). Short names come from the AniList synonyms, from the initials of the titles, and from **your own list** (Settings, one `short = full name` per line).
- **Your community database first.** If it already has the songs, the add-on shows them straight away and does not ask the other sites. Songs it does not have are searched on **AnisongDB** and **MyAnimeList** (the same reading code as the plugin) and **added to the database automatically**.
- **Songs from:** when several sources answered, pick the one you trust (Best, Community database, AnisongDB, MyAnimeList).
- **Hide** a song for yourself (the rest renumbers). **Report wrong** sends a report: when 3 different people report a song, it is hidden for everybody. Hidden songs are listed in the `song_hidden` table of the database, where you can delete a row to bring a song back.
- **Automatic on AniList and MyAnimeList pages:** the number on the icon is how many songs were found.
- Settings from the plugin that apply here: which sites to search, community database first, send automatically, keep the anime name in the YouTube search, your name on sent songs.

## Install (Chrome, Brave, Edge)

1. Download this repository (green **Code** button, **Download ZIP**) and unzip it, or download just the `browser addon` folder.
2. Open `brave://extensions` (Chrome: `chrome://extensions`, Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `browser addon` folder.
5. Pin the extension (puzzle icon) so its icon is always visible.

After an update, press the reload arrow on the extension's card.

## One-time database setup

Run the newest [`supabase-setup.sql`](../supabase-setup.sql) once in Supabase (SQL Editor). It adds:

- `anime_names`: every anime's names, so the add-on can search the database by Japanese, English and short names.
- `song_hidden`: songs 3 people reported land here by themselves. **Delete a row to bring a song back** (its reports go with it).
- `purge_song(anilist_id, song_key)`: run it in the SQL editor to remove a wrong song for good from every saved list.
- permission for a contributor to update their own song list (so a list you fixed replaces your older one).

Without the setup the add-on still works, but names are not searchable in the database, and fixed lists are not updated.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Remembers settings, hidden songs and the anime names and songs it already found. |
| `activeTab` and `scripting` | When you open the popup on a site that is not AniList or MyAnimeList, it reads that page's title to guess the anime. Only the page you opened it on, only when you open it. |
| `anilist.co`, `graphql.anilist.co` | Reads the anime's names and ids; detects AniList anime pages. |
| `myanimelist.net` | Reads the song list of the anime page; detects MyAnimeList anime pages. |
| `anisongdb.com` | Song source. |
| Supabase address | The community database. The key inside is the public one: it can only do what the database rules allow. |

## Good to know

- Only the songs, the AniList id and your add-on name are sent. Nothing about you or what you watch.
- The AnisongDB and MyAnimeList readers are the ones from the plugin; the add-on was tested with the sites' answers copied by hand, not with the live sites.
