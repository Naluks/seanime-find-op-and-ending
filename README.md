# MangaKakalot - manga source for Seanime

Adds [mangakakalot.gg](https://www.mangakakalot.gg) as a manga source in [Seanime](https://seanime.app). It searches the site, lists the chapters of a series and loads the chapter images.

## Features

- Search by title (Seanime searches with the English and Romaji titles and picks the best match).
- Full chapter list, sorted from the first chapter, with upload dates when the site gives them.
- Chapter images are loaded from the site's reader (MangaGoku, the sister site that hosts the chapters) with the right referer so they are not blocked.

## Requirements

- Seanime with extension support. No permissions or settings are needed.

## Install

1. In Seanime open **Extensions**, then **Add extension**.
2. Paste the manifest URL: `https://raw.githubusercontent.com/Naluks/seanime-mangakakalot/main/mangakakalot.json`
3. Install it, then open any manga and choose **MangaKakalot** as the source.

## Good to know

- The site is behind Cloudflare. If it ever shows a challenge page to Seanime, search and chapters will come back empty. Nothing in this extension can get around that.
- The chapters of a series are read from the series page; if the page has no list, the extension asks the site's chapter endpoint instead.
- The extension only reads from the site. It never changes anything.

## Changelog

- **1.0.3** - Search sends at most 2 requests per title and stops at once if the site answers 403 or 429, so it no longer triggers the site's bot protection by sending many requests in a row.
- **1.0.2** - Search now retries with shorter beginnings of the title when the full title finds nothing (fixes "No search results found" for long titles such as Arifureta), and logs search failures.
- **1.0.1** - Fixed "No chapters found": chapters now come from the site's paginated chapter API (all pages), with the series page as a fallback. If both fail, the error now says which request failed.
- **1.0.0** - First version: search, chapters and pages.

## More plugins by Naluks

See [github.com/Naluks](https://github.com/Naluks?tab=repositories).
