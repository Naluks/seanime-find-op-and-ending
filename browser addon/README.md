# Seanime Songs (browser add-on)

**Website: https://naluks.github.io/seanime-find-op-and-ending/** | **Plugin: [Find Anime Songs](https://github.com/Naluks/seanime-find-op-and-ending)**

A browser extension for **Chrome, Brave and Edge** (Manifest V3), with a **Firefox** build. Open an anime page and click its icon: it shows the **openings and endings** of that anime with a **YouTube link** for each song, and **adds the songs it finds to the community database** that the Find Anime Songs plugin for Seanime uses.

**[⬇ Download the add-on (zip)](https://github.com/Naluks/seanime-find-op-and-ending/releases/latest/download/browser-addon.zip)** | [All releases](https://github.com/Naluks/seanime-find-op-and-ending/releases/latest)

**[⬇ Firefox build (zip)](https://github.com/Naluks/seanime-find-op-and-ending/releases/latest/download/browser-addon-firefox.zip)**

Extract the zip, then see *Install* below.

## Features

- **Detects the anime by itself** on AniList and MyAnimeList pages (from the page address). On any other site, including watching sites, it guesses the anime from the page title and shows the possible anime at the top, so you can pick the right one.
- **Anime to search** is always shown first, with a **search box** for a manual search. You can search by **Japanese**, **English** or a **short name** (TenSura, SnK, ...). Short names come from the AniList synonyms, from the initials of the titles, and from **your own list** (Settings, one `short = full name` per line).
- **Your community database first.** If it already has the songs, the add-on shows them straight away and does not ask the other sites. Songs it does not have are searched on **AnisongDB** and **MyAnimeList** (the same reading code as the plugin) and **added to the database automatically**.
- **Songs from:** when several sources answered, pick the one you trust (Best, Community database, AnisongDB, MyAnimeList).
- **Search by song, artist or both:** the select next to the search box. Results are grouped by anime; click one to open its songs. The anime's name above the songs links to its AniList page.
- **Options:** show which episodes each song plays in, hide an ending that is the same song as an opening (an anime that plays its opening at the end of episode 1), and show anime names in English, romaji or Japanese letters.
- Text MyAnimeList adds after an artist ("(eps 4,6,8) More Videos ...") is removed; the artist name is kept whole.
- **Hide** a song for yourself (the rest renumbers). **Report wrong** sends a report: when 3 different people report a song, it is hidden for everybody.
- **Automatic on AniList and MyAnimeList pages:** the number on the icon is how many songs were found.
- **Episode box:** type an episode number (it is filled in by itself when a watching site, or an AniList / MyAnimeList address, says "Episode 5"). The songs that play in that episode are highlighted, and the skip times of that episode are shown: **AniSkip** first, then what people sent to the community database. Songs only get highlighted where the source lists their episodes (many anime have no episode information; the add-on says so).
- **Add a song** button (before *What song is this?*): add a song of the open anime by hand, the same way as in the plugin. Type the song and the **artist (required)**, press *Search YouTube for this song* and pick a result: a tick means the song title and the artist are in the video title (or the artist is the channel). A song that cannot be verified is only added with *Add anyway*. Your songs are kept in this browser, shown after the others ("added by you"), and sent to the community database when sending is on in Settings (only the songs you added are sent when the list came from the database).
- **What song is this?** button: listens to the audio of the current tab for 10 seconds (5 to 20 in Settings), names the song with **AudD** or **ACRCloud**, then tells you the **anime and which OP or ED** it is. It looks in your community database first, then AnisongDB, then asks MyAnimeList to confirm the number (MyAnimeList has no song search, so it only confirms). Click the anime's name to open its song list. The tab keeps playing out loud while it listens; keep the add-on window open until it finishes.
- Settings from the plugin that apply here: which sites to search, community database first, send automatically, keep the anime name in the YouTube search, your name on sent songs.

## Install (Chrome, Brave, Edge)

1. Click **Download the add-on** at the top of this page and extract the zip.
2. Open `brave://extensions` (Chrome: `chrome://extensions`, Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the extracted `seanime-songs-addon` folder.
5. Pin the extension (puzzle icon) so its icon is always visible.

After an update, press the reload arrow on the extension's card.

## Install (Firefox)

1. Download the Firefox zip above and extract it.
2. In Firefox open `about:debugging`, choose **This Firefox**, then **Load Temporary Add-on** and pick `manifest.json` inside the extracted folder.
3. Click the add-on icon. Firefox asks for permission to read AniList, MyAnimeList, AnisongDB and the community database: press **Allow**.

Good to know: Firefox only keeps an unsigned add-on until it is closed, so repeat step 2 after a restart (Firefox Developer Edition and Nightly can keep it by turning `xpinstall.signatures.required` off). The **What song is this?** button is not in the Firefox build, because Firefox cannot listen to a tab's sound. Everything else is the same.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Remembers settings, hidden songs and the anime names and songs it already found. |
| `activeTab` and `scripting` | When you open the popup on a site that is not AniList or MyAnimeList, it reads that page's title to guess the anime. Only the page you opened it on, only when you open it. |
| `anilist.co`, `graphql.anilist.co` | Reads the anime's names and ids; detects AniList anime pages. |
| `myanimelist.net` | Reads the song list of the anime page; detects MyAnimeList anime pages. |
| `anisongdb.com` | Song source, and finding an anime by its song. |
| `www.youtube.com` | Only when you press *Search YouTube for this song* in *Add a song*: checks that the song exists. |
| `tabCapture` | Only when you press **What song is this?**: hears the current tab's audio for a few seconds. |
| `api.audd.io`, `*.acrcloud.com` | The song recognizers. Only the one you choose in Settings is used. |
| The community database address | Reads and adds songs in the shared database used by the Find Anime Songs plugin. |

## Song recognition keys

Each person uses their own key, so nothing secret is in this public code. In Settings pick the service and paste your key (it stays in this browser only):

- **AudD:** make an account at audd.io and copy the API token. The free tier is limited.
- **ACRCloud:** make a project (Audio & Video Recognition, with the Music database), then copy its host, access key and access secret.

## Good to know

- When you press **What song is this?**, a few seconds of the tab's audio are sent to the recognizer you chose, and nowhere else.
- Only the songs, the AniList id and your add-on name are sent. Nothing about you or what you watch.
- The AnisongDB and MyAnimeList readers are the ones from the plugin; the add-on was tested with the sites' answers copied by hand, not with the live sites. Song recognition was tested with a fake audio tone and fake recognizer answers; the real AudD and ACRCloud were not called.

## Changelog

- **1.4.0** - New **Add a song** button before *What song is this?*: add a song by hand with a required artist, a YouTube search to pick the video and verify the song, and an *Add anyway* option; saved in the browser and sent to the community database. New permission: `www.youtube.com`.

- **1.3.0** - Firefox build (manifest.firefox.json, built into its own zip). New episode box: highlights the songs that play in the episode and shows its skip times (AniSkip, then the community database); the episode is read from the page address or title.

- **1.2.0** - New calmer design (the old one is saved in `backups/addon-design-v1.1.0` in the repo). Search by song, artist or both. Anime name links to AniList. Names in English, romaji or Japanese letters. Options: show episodes, hide an ending that is the same song as an opening. Artist names no longer carry MyAnimeList's extra text.
- **1.1.0** - What song is this? button.
- **1.0.0** - First version.
