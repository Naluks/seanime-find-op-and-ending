# Find OP and END

A Seanime plugin about openings and endings.

## Features
- **Skip times.** When you play an episode and Seanime has no opening or ending to skip, the plugin looks the times up on AniSkip and gives them to the player, so the skip button appears. Chapters already in the file are kept.
- **Settings.** In the tray you can switch off the OP / ED button on anime pages, and the skip-time filling.
- **OP / ED list.** A tray (and an **OP / ED** button on every anime page) lists all openings and endings of the anime, always labelled OP 1, OP 2, ED 1, ED 2... Each one shows the song, the artist, the episodes it is used in, and a **YouTube** link that searches for it. The one used in the episode you are watching is highlighted in green, and the AniSkip times for that episode are shown above the list.

## Requirements
- Seanime 3.x with plugins enabled.
- The anime must have a MyAnimeList id on AniList (most do).

## Permissions
- **Playback**: to see which episode is playing and to set the skip times.
- **Storage**: to remember the song lists for a week, so they load instantly.
- **Network**: `api.aniskip.com` (skip times) and `api.jikan.moe` (songs from MyAnimeList). Nothing else.

## Install
In Seanime open **Extensions**, choose **Add extension** and paste:

`https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/find-op-and-end.json`

Then grant the permissions and reload with Ctrl+R.

## Changelog
- **1.1.0** - New icon. The tray now has two switches: show the OP / ED button on anime pages, and fill in missing skip times. Requests that never answer now end with an error message instead of "Loading..." forever. The tray says when AniSkip has no skip times for the episode.
- **1.0.0** - First version: AniSkip skip times when missing, and the OP / ED list with songs and YouTube links.

## More plugins by Naluks
See https://github.com/Naluks
