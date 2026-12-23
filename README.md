# Find Anime Songs

**🌐 Website: https://naluks.github.io/seanime-find-op-and-ending/**  
**🧩 Browser add-on (Chrome / Brave / Edge / Firefox): [browser addon](https://github.com/Naluks/seanime-find-op-and-ending/tree/main/browser%20addon)**

> Every opening and ending of an anime, with songs, videos and skip times.

Find Anime Songs (formerly *Find OP and END*) adds an **OP / ED** button to every anime page with the songs of the anime, fills in missing opening and ending skip times while you watch, and keeps what it finds in a **Songs database** page of its own.

| | |
| --- | --- |
| **ID** | `find-op-and-end` |
| **Author** | Naluks |
| **Language** | Multi-language, written in JavaScript |
| **Manifest URL** | `https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/find-op-and-end.json` |
| **Website** | https://naluks.github.io/seanime-find-op-and-ending/ |

## Features

### On the anime page
- An **OP / ED** button, in the same style as Sequel Alert's, opens a menu of every opening and ending, always labelled OP 1, OP 2, ED 1, ED 2... Each row shows the song, the artist, the episodes it is used in and a link that opens a video of the song (the AnimeThemes video, or the first YouTube / Piped result that looks like the song; full episodes are skipped). When no video is found the link searches YouTube and the menu says why.

- Songs come from two sites, AnisongDB and MyAnimeList (each can be switched off in the tray); the fullest list wins. Each song shows which site it came from, and has a small **Hide** button: a hidden song stays hidden for that anime (a "Show the hidden songs" row at the bottom brings them back). When two or more sites gave songs, a "Songs from" row at the bottom switches between the fullest list (automatic) and one single site, remembered per anime. Hidden songs and the site choice also decide what goes into the Songs database and what is shared.
- The menu is drawn on top of the page, fully opaque, and scrolls when the list is long. It only closes when you click outside it or press the button again.

### While you watch
- When Seanime has no opening or ending to skip, the plugin looks the times up on AniSkip, then Open Anime Timestamps, then your own Songs database, and gives them to the player so the skip button appears. Chapters already in the file are kept.

### Marking OP / ED yourself
- **Hotkey:** press **O** at the start and again at the end of the opening, **U** for the ending (changeable). Shift+O / Shift+U instead arms the mark: click the player's seek bar where it starts, then where it ends.
- **Typed times:** the player Preferences has a "Find Anime Songs" tab with start/end boxes (`1:23`, `83` or `h:mm:ss`) and "Now" buttons. Each box also has a **Chapter name** field (default *Opening* / *Ending*, with a *Default* button) that labels the saved time.

### Video chapter names (player Preferences, "Find Anime Songs" tab)
The opening and ending are read from the chapters inside the video file. At the bottom of the tab:
- **Opening names / Ending names / Names to ignore:** comma-separated; a chapter counts when its name contains one of them as a whole word, in any case. Your names are used before the built-in ones. Each field has a **Default** button (Opening, OP / Ending, ED / Recap, Preview, Next Episode, Eyecatch). What you type is saved and kept.
- **Also use the built-in names:** OP, Opening, ED, Ending, Intro, Credits, Outro and words in Japanese, Portuguese, Spanish, German and Russian.
- **Chapters of this episode:** a dropdown with every chapter of the video, with its timestamps and what it counts as. Buttons: **Add as opening**, **Add as ending**, **Ignore**. A button is greyed out when the name is already in that list. If the name is in another list, you are asked first: ignoring it removes it from that list and puts it in the ignore list (the same goes for moving it between opening and ending).
- **More than one chapter:** when an episode has several matching chapters (a second opening, an ending in two parts under different names), each is kept as its own skip window. The one closest to a normal 1:30 is the main opening / ending (that is the one the website shows); the others are saved apart and the player gets them one after another, so the **Skip button shows up for each** when you reach it. They are sent to the community database in their own table and loaded back for everybody who uses the plugin, but they are not shown on the website. Run the newest `supabase-setup.sql` once so that table exists.
- **Persist:** with "Keep my marks for the next episodes" on, your marks are reused on episodes that have no other times. Off, they apply to that episode only. Marks saved for an episode always win over AniSkip.

### Community sharing
Open **Songs database** in the sidebar and expand **Community sharing**. Everything is off except "use community times", and nothing is sent until you choose.
- **Send my data** (any mix): after every episode (when it ends or the player is closed), when you finish the last episode of an anime, when Seanime starts, once a day while it is open, or the **Send now** button. Seanime has no "app closing" event, so closing the player and "when Seanime starts" cover that.
- **Download:** the **Download now** button, or automatically when Seanime starts. Community times are only used when nothing else (chapters, AniSkip, Open Anime Timestamps, your own database) has them, so they never replace better data. If several people sent different times for an episode, the most common ones win. When no site lists an anime's songs, the songs another user shared are used.
- **What is sent:** the anime's AniList id and title, episode number, OP / ED start and end, video length, where the times came from, the name you set in the tray (or your AniList name) and the song lists you saved. Times that came from AniSkip are not sent. Nothing else leaves your computer.
- **Song lists, majority and reports:** every contributor's song list for an anime is kept separately (table `song_lists`, created with `supabase-setup.sql`). When the community songs are used, a song stays when most of the lists have it, and a song that 3 different people marked as wrong on the website is left out. The website shows the same combined list, with a **Report wrong** button on each song. Until `supabase-setup.sql` has been run in Supabase, the plugin keeps using the old single-list table and the website shows no Report buttons.
- The data lives in a free Supabase database. The plugin holds only its public key, which can add entries and read them, but not change or delete anything.

### Add songs and back up
- Every anime on the Songs database page has **Open in Seanime** and **AniList** links.
- On the Songs database page, **Add a song by hand** adds a song no site lists to any anime (also with the *Add a song here* button under each anime). Type the song and the **artist (required)**, press **Search YouTube for this song** and pick the video: results with a tick have the song title and the artist in the video title, or the song title in the title and the artist as the channel. A song that cannot be verified (nothing matched, or YouTube could not be read) is only added after you press **Add anyway**. The video link is filled in from the result you pick.
- **Backup** (bottom of the tray) exports every saved anime, song and skip time to a file in Downloads / Find OP and END, and imports it again on another computer. Nothing you already have is replaced. If a file cannot be saved, the backup text appears in the tray to copy.

### Song sources
- Each anime menu has a **Songs from** row: *Best* (the fullest list), *Community database*, *AnisongDB* or *MyAnimeList*. Your choice is remembered per anime.

### Songs database page
- A sidebar page listing every anime you have watched or opened: its songs and, per episode, the OP / ED times, where they came from and "contributed by <name>". The per-episode skip times fold away. Searchable, with a remove button per anime. Stored on your computer; sharing is optional, see above.
- The search box finds an anime by its name in any language (English, romaji, Japanese, synonyms), by an abbreviation, or by song or artist.

### Cleaning up wrong songs
- On the **Songs database** page every song has a **Remove** link (and every anime a **Remove from database** button). A removed song is also hidden for that anime in the OP / ED menu and is not shared.
- On the Songs database page, **Search every saved anime's songs again** refreshes all saved lists, and in the Community sharing box **Send everything again** sends the whole database again (use it after emptying the online tables).
- The tray has a switch **Tidy the Songs database when the plugin starts** (on by default: repeated songs merged, songs without a title dropped) and a **Tidy the Songs database now** button.
- Hiding a song in the OP / ED menu numbers what is left again from 1.

### Tray icon
- **Songs** and **Errors** buttons open and close the song list and the error details. A switch makes the OP / ED button two buttons, OP and ED; a submenu then lets you switch either one off.
- The same list and the per-site report (plus what the MyAnimeList page contained, for tracking down a wrong list) ("Sites: AnisongDB 5 songs, MyAnimeList 4 songs"), switches to show the OP / ED button and to fill in missing skip times, and the name used for "contributed by" (empty = your AniList name).

## Requirements

- **Seanime 3.x** with plugin support.
- An anime with a **MyAnimeList id** on AniList (most have one).

## Recommended companions

- [Sequel Alert](https://github.com/Naluks/seanime-sequel-alert): the same button style on the anime page.

## Installation

1. In Seanime, open **Extensions**.
2. Click **Add extension** and paste this manifest URL:

   ```
   https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/find-op-and-end.json
   ```

3. Click **Find**, then **Install**.
4. Open the plugin's permission prompt and **grant every permission** it lists.
5. Reload the page (**Ctrl+R**) so the plugin starts.

**Updating:** if a new version is not picked up, remove the plugin, add it again with the same URL, reload and grant the permissions again.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `playback` | Sees which episode is playing and sets the skip times. |
| `storage` | Remembers song lists for a week, your settings and the Songs database. |
| `anilist` | Reads the MyAnimeList id of the anime you are on. |
| `database` | Reads your AniList username for "contributed by". |
| `system` | Only for the backup: writes and reads one file in your Downloads folder, inside a folder called `Find OP and END`. Nothing else on your computer is touched. |
| Network | `api.aniskip.com`, `myanimelist.net`, `anisongdb.com` (songs and skip times), `www.youtube.com`, `pipedapi.kavin.rocks`, `api.piped.private.coffee` (song videos), `raw.githubusercontent.com` (Open Anime Timestamps file), `ycqkuszusmaivnjydocw.supabase.co` (the community database, only used with the sharing options). Nothing else. |
| `dom-script-manipulation` (unsafe flag) | Runs a small script on the page so the button and its menu react on the first click. |

## How to use it

1. Open an anime page and press **OP / ED**.
2. Play an episode: missing skip times are filled in automatically and saved.
3. Open **Songs database** in the sidebar to browse everything saved.

## Good to know

- Sources can be blocked on some networks; the plugin tries several in parallel and the first with songs wins.
- Saved times are only used when the stored video length is within 6 seconds of the current one.
- Torrent chapters cannot be copied between sources: Seanime gives plugins no access to them.

## Browser add-on

The same songs and the same community database, in your browser: the [**browser addon**](https://github.com/Naluks/seanime-find-op-and-ending/tree/main/browser%20addon) folder holds an extension for Chrome, Brave and Edge. Open an anime page on AniList, MyAnimeList or any other site and it shows the openings and endings with YouTube links, and adds what it finds to the database. A **What song is this?** button listens to the tab and tells you the anime and OP/ED. See that folder's README to install it.

> Older designs are saved in the `backups` folder: the add-on's first design, the website's first design (the one the site uses), and a minimal website design that was tried.

## Changelog
- **2.19.0** - **Add a song by hand**: the artist is now required, and a **Search YouTube for this song** button lists results to pick from; the song is verified when a video has the song and the artist in its title (or the artist as the channel), otherwise a warning and an **Add anyway** button. (YouTube is read through the plugin's existing `www.youtube.com` permission; if it cannot be read the song can still be added.) **Fix:** the confirmation when moving a chapter name between lists is now shown inside the Preferences panel instead of a pop-up, so you can keep selecting chapters afterwards.
- **2.18.0** - **Chapter names moved to the player Preferences** ("Find Anime Songs" tab; the tray fields are gone). Typed names are kept; each field has a **Default** button. New **Chapters of this episode** dropdown with timestamps and **Add as opening / Add as ending / Ignore** buttons (greyed out when the name is already listed, with a confirmation when it would move from another list). **Several chapters per episode** are kept as separate skip windows and the Skip button appears for each in turn; the main one is the chapter closest to 1:30. Extra chapters are sent to a new `skip_parts` table (run the newest `supabase-setup.sql`) and loaded by the plugin only, so the website still shows normal-length openings and endings. The Opening and Ending boxes got a **Chapter name** field (default Opening / Ending).
- **2.17.0** - **Renamed to Find Anime Songs.** Only the name changed: the plugin ID (`find-op-and-end`), the repository address and the backup folder name in Downloads (*Find OP and END*) stay the same, so updates, saved data and older backups keep working. **Choose which video chapter names are caught**: new *Video chapter names* fields in the tray (opening names, ending names, names to ignore, and a switch for the built-in names). Names are separated by commas and matched as whole words. Names you type win over the built-in ones, and chapters with a different name never get mixed in: for example a chapter "end" followed by a chapter "credits" gives only the "end" part when "end" is your ending name.
- **2.16.0** - **Backup moved to the bottom of the tray** (Export backup / Import backup / paste text; the file goes to your Downloads folder, in a folder called *Find OP and END*; this needs the new *system* permission, so reload and allow it). The Songs database page has **links on each anime**: *Open in Seanime* and *AniList*. The *Remove* links are lined up in a column so they no longer jump around. **All community options are on by default** (an older saved setting is switched on once). **Better video chapter detection**: more names (Opening, OP1, Intro, Ending, ED, Credits, Outro, plus Japanese, Portuguese, Spanish, German, Russian), a chapter without an end now lasts until the next one or the end of the video (a last-chapter ending used to be read as empty, so AniSkip was never asked), chapters like "OP part 1" and "OP part 2" are joined, markers shorter than 10 seconds are ignored, and a clear "OP" or "ED" beats an "Intro" or "Credits".
- **2.15.0** - New on the Songs database page: **Add a song by hand** (paste the AniList link, pick opening or ending, title, artist, optional video link and episodes; it is kept, shown in the anime's menu, and sent with your songs) and **Backup** (Export to a file, Import from a file or pasted text; nothing you already have is replaced, and times from other people are not sent again under your name).
- **2.14.0** - The menu's "Songs from" line is now a row of buttons like the browser add-on: **Best**, **Community database**, **AnisongDB** and **MyAnimeList**. Pressing one that was not asked yet looks it up right then. A list taken from the community database is not saved or sent again as your own.
- **2.13.0** - The search box on the Songs database page now finds an anime by its English, romaji or Japanese name, its AniList synonyms, and abbreviations made from the title (for example "tensura" or "sao"), as well as by anime, song or artist. Accents and spacing are ignored.
- **2.12.0** - The community database is asked first for songs (switch: Songs database page, Community sharing, "Look for songs in the community database first"); the song sites are only asked when it has none. Text MyAnimeList adds after an artist ("(eps 4,6,8) More Videos Episode Videos...") is removed without cutting the artist name. New tray options: **Show which episodes each song plays in**, and **Hide an ending that is the same song as an opening** (an opening used again as ED 1 in the first episode).
- **2.11.3** - Remove on the Songs database page now takes exactly the song you click, by its label too. Before, when an opening and an ending were the same song, removing the ending removed the opening.
- **2.11.2** - Remove on the Songs database page now removes only the copy you clicked (a repeated song keeps its other copy). A song list you changed is sent again and replaces your old list in the community database (before, it was marked as sent and never updated). Run the newest `supabase-setup.sql` once in Supabase so lists can be updated.
- **2.11.1** - Extra clean-up of MyAnimeList names: a leftover `&nbsp` or the page's "Edit" link can no longer end up in a title or artist. Re-sending to the community database cannot create duplicates (the database ignores rows it already has).
- **2.11.0** - Tray: the song list and the error details (sites report, MyAnimeList page text) sit behind two buttons, Songs and Errors, that open and close; a switch for two separate buttons, OP and ED (each opens only its own list), with a small submenu to switch either button off; the `&nbsp` MyAnimeList sometimes puts in names is removed. Songs database page: **Send everything again** (forgets what was already sent, for when the online tables were emptied) and **Search every saved anime's songs again** (replaces the saved lists with fresh results, one anime at a time).
- **2.10.0** - Only two song sites are left, AnisongDB and MyAnimeList; Jikan, AnimeThemes, anitousen and anison.online were removed (their network permissions too, and the "leave out songs only one site lists" switch, which needs 3 sites). Fixed the MyAnimeList reading: its page writes `&nbsp;` between the number and the title, which made the first opening and ending vanish and left a stray "Edit" after the last opening; both are handled now (confirmed against the page text shown in the tray).
- **2.9.2** - Songs found by an older version are searched again, so AnisongDB and the other fixes apply to anime you had already opened (the saved lists were kept for 7 days).
- **2.9.1** - MyAnimeList reading: a stray "Edit" label can no longer cut the song list short, `#1:` style numbering is understood, and the tray shows a piece of the MyAnimeList page code so a wrong list can be looked into.
- **2.9.0** - New song source AnisongDB (anisongdb.com), asked first, with its own switch in the tray. It finds the anime by name but picks the right one by its AniList / MAL id, and its songs come numbered (Opening 1, Ending 2...); inserts and dubbed repeats are left out. Song sites now get 9 seconds to answer.
- **2.8.0** - Remove link on every song of the Songs database page; two clean-up switches in the tray (tidy the database on start, leave out songs only one site lists) and a "tidy now" button; several people's song lists are compared and the majority wins, and the website has a Report wrong button (run `supabase-setup.sql` once); hiding a song numbers the rest again from 1; a third way of reading the MyAnimeList page and a note in the tray of what each way found.
- **2.7.0** - Hide button on each song and a "Songs from" choice per anime (fullest list or one site), each song says which site it came from. The per-site report moved from the menu to the tray. Menu fixes: it was closing by itself because the plugin's own background messages counted as clicks outside the menu (this was the real cause); it is now drawn on the page, fully opaque, above everything, and the app redrawing the button row can no longer close it.
- **2.6.4** - The OP / ED menu is drawn above the episode cards (it was hidden behind them when it opened downwards), stays open until you close it even when the app redraws the button row underneath (before, it could close by itself and need several clicks), and keeps its scroll position while the song list updates.
- **2.6.3** - A song listed twice in the same list (OP or ED) now shows once, with its episode ranges joined, and the OP / ED numbers are counted again. Songs are compared by title only, ignoring case, punctuation and anything in brackets such as "(TV Size)". Songs saved earlier are searched again so the clean-up applies.
- **2.6.2** - The OP / ED menu always fits on screen: it opens above or below the button, whichever has more room, and scrolls inside when the list is long (10-15+ songs), so no song is cut off at the top of the window. Second attempt at the red "index out of range" error: every `try / finally` in the plugin's background code (drawing the button, handling page clicks, setup, link look-ups, sharing) was rewritten without `finally`, which is the pattern the script engine is most likely to trip on.
- **2.6.1** - Attempted fix for the red "index out of range" error when switching song sites in the tray: the five site switches are now written out one by one instead of in a loop, and the sites report uses a plain helper. Not reproduced here, so please tell me if it still appears.
- **2.6.0** - Choose which song sites are searched: a switch for each of MyAnimeList, Jikan, AnimeThemes, anitousen and anison.online in the tray. The tray and the OP / ED menu now show a report per site (how many songs it returned, or why it failed or was too slow), and "Search this anime's songs again" in the tray ignores the saved copy. The MyAnimeList page reader now keeps the fuller of its two readings of the page.
- **2.5.0** - New song source anison.online. Every song source is now asked at the same time, in this order: MyAnimeList, Jikan, AnimeThemes, anitousen, anison.online. The fullest list wins; on a tie the earlier source wins. Titles are searched in English, romaji and Japanese, and also without "Part 1 & 2" wording. The menu lists the sources that had no answer. Needs the new anison.online permission (re-grant after updating).
- **2.4.0** - The YouTube search for a song is now `<anime> <song> - <artist>`, using a short name for the anime when AniList lists one (e.g. "Tensura 4"). New tray switch "Keep the anime name in a song's YouTube search" (on by default); off searches only `<song> - <artist>`. Applies to the OP / ED menu, the video look-up and the Songs database page.
- **2.3.3** - Fixed the "panic in async job" crash when opening the OP / ED menu: the community-songs fallback and the fuller-list check were rewritten without the code pattern that crashed Seanime's script engine. The fuller-list check now asks both Jikan and the MyAnimeList page, and the menu says when one of them could not be reached.
- **2.3.2** - Fixed the crash on the OP / ED button that came with 2.3.1. Song lists are complete again: after the first source answers, the MyAnimeList page is checked once more and used when it lists more songs (some sources only knew part of a show, e.g. Tensura Season 4). While you watch, the songs and their video links are looked up quietly in the background a few seconds after the episode starts, one request at a time, so playback is not affected.
- **2.3.1** - Complete song lists (replaced by 2.3.2, which fixes a crash in this version).
- **2.3.0** - Community sharing through a free Supabase database: send your skip times and songs (after every episode, after finishing an anime, at start, daily or by button), download everyone's, and use them when nothing else finds times or songs. Needs the new network permission to be granted.
- **2.2.0** - Manual OP / ED marks (hotkeys, seek-bar clicks, typed times), a player Preferences tab for them with a keep-for-next-episodes option, and a collapsible per-episode list on the Songs database page. Skip times no longer require a MAL id for your own marks.
- **2.1.0** - The Songs database page now links every song to YouTube: the video itself when it was found, otherwise a YouTube search for the song. Links open in your browser.
- **2.0.2** - The MyAnimeList page is now also read as plain text when its layout isn't the expected one. This fixes anime whose songs are on MyAnimeList but showed "No openings or endings are listed" (checked against the Tensei Slime 4th Season and Dawang Raoming 3 pages).

- **2.0.1** - Fixed the Songs database sidebar icon showing as text.
- **2.0.0** - Songs database page (saved locally, with "contributed by", used as the last fallback for skip times). More song sources (AnimeThemes by AniList id and title, alternative titles). Video links also use Piped. New permission: Database (username only). Reload and grant the permissions again.
- **1.5.0** - Faster song lists; each song opens a video instead of a search page.
- **1.4.0** - Open Anime Timestamps as a skip-time backup; anitousen.com as the last song backup.
- **1.3.0 - 1.3.1** - Menu options moved to the tray; more song fallbacks.
- **1.2.0** - OP / ED button in Sequel Alert's style.
- **1.0.0** - First version.

## More plugins by Naluks

See https://github.com/Naluks

---
Made by [Naluks](https://github.com/Naluks). Found a bug or have an idea? [Open an issue](https://github.com/Naluks/seanime-find-op-and-ending/issues).
