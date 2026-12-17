# Find OP and END

A Seanime plugin about openings and endings.

## Features
- **OP / ED button.** An **OP / ED** button on every anime page, in the same style as Sequel Alert's button. Its menu lists all openings and endings of the anime, always labelled OP 1, OP 2, ED 1, ED 2... Each row shows the song, the artist, the episodes it is used in, and a link (click the row) that opens a video of the song. It is the AnimeThemes video when there is one, otherwise the first YouTube result that looks like the song (full episodes are skipped); until that is found, or when nothing fits, the link searches YouTube instead. The menu has no settings; those are in the tray.
- **Skip times.** When you play an episode and Seanime has no opening or ending to skip, the plugin looks the times up on AniSkip and, if AniSkip has none, on Open Anime Timestamps (jonbarrow/open-anime-timestamps), and gives them to the player so the skip button appears. Chapters already in the file are kept. Seanime only builds chapter marks from skip times when the file has no chapters of its own.
- **Songs database.** A page in the sidebar ("Songs database") with every anime you have watched or opened: its songs (OP 1, ED 1...) and, per episode, the OP / ED times, where they came from and who contributed them ("contributed by <name>"). Anime are collapsible, there is a search box, and each anime can be removed. It is filled automatically: songs when a list loads, times when you play an episode (from the file's chapters, Seanime's own skip data, AniSkip or Open Anime Timestamps). When every other source has nothing for an episode, the times saved here are used, unless the saved video length differs by more than 6 seconds. Everything is stored on your computer; sharing between users is not built yet.
- **More song sources.** AnimeThemes is also asked by AniList id and by searching the title and alternative titles, and anitousen uses the alternative titles too. Video links are looked up on YouTube and on Piped at the same time; when none can be reached the menu says so.
- **Tray icon.** The same list, the two switches (show the OP / ED button, fill in missing skip times) and the name shown as "contributed by" (empty = your AniList name).

## Requirements
- Seanime 3.x with plugins enabled.
- The anime must have a MyAnimeList id on AniList (most do).

## Permissions
- **Playback**: to see which episode is playing and to set the skip times.
- **Storage**: to remember the song lists for a week, your settings and the Songs database.
- **Database**: only to read your AniList username for the "contributed by" name.
- **AniList**: to read the MyAnimeList id of the anime page you are on.
- **Network**: `api.aniskip.com` (skip times), `api.jikan.moe` (songs from MyAnimeList) and `api.animethemes.moe`, `myanimelist.net` and `anitousen.com` (backups for the songs), `www.youtube.com`, `pipedapi.kavin.rocks` and `api.piped.private.coffee` (to find the video of each song) and `raw.githubusercontent.com` (the Open Anime Timestamps file). Nothing else.
- **Unsafe: page script.** A small script runs on the page so the button and its menu react on the first click, like Sequel Alert's.

## Install
In Seanime open **Extensions**, choose **Add extension** and paste:

`https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/find-op-and-end.json`

Then grant the permissions and reload with Ctrl+R.

## Changelog
- **2.0.1** - Fixed the Songs database sidebar icon showing as text.
- **2.0.0** - New Songs database page (songs and per-episode skip times saved locally with "contributed by", used as the last fallback for skip times). More song sources (AnimeThemes by AniList id and by title, alternative titles). Video links also use Piped, and the menu shows why a link could not be found. New permission scope: Database (username only). Reload and grant the permissions again.
- **1.5.0** - Much faster song lists: plain and browser-like connections are tried at the same time, the first source that answers wins, and anitousen only starts a few seconds later. Each song now opens a video of the song (AnimeThemes video, or the first YouTube result that looks like the song, skipping full episodes) instead of a search page.
- **1.4.0** - Skip times: Open Anime Timestamps is used when AniSkip has none (its opening end is assumed to be 90 seconds after it starts, because the data has no end time). Songs: anitousen.com is the last backup, found by searching the anime's title.
- **1.3.1** - Songs also come from the MyAnimeList page itself when Jikan and AnimeThemes can't be reached, and the first source that answers with songs wins instead of waiting for all of them.
- **1.3.0** - The menu no longer has options (they are only in the tray). Songs: Jikan and AnimeThemes are asked at the same time, and when the plugin's own connection fails the page makes the request itself, which fixes "took too long" errors on connections where the plugin is blocked.
- **1.2.0** - The OP / ED button now looks and works like Sequel Alert's (a menu on the anime page) and can be hidden. Songs now fall back to AnimeThemes when Jikan fails, requests try a plain connection first and end with an error instead of loading forever, and the skip-time lookup no longer waits forever for the player.
- **1.1.0** - New icon. The tray now has two switches: show the OP / ED button on anime pages, and fill in missing skip times. Requests that never answer now end with an error message instead of "Loading..." forever. The tray says when AniSkip has no skip times for the episode.
- **1.0.0** - First version: AniSkip skip times when missing, and the OP / ED list with songs and YouTube links.

## More plugins by Naluks
See https://github.com/Naluks
