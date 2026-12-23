/// <reference path="./plugin.d.ts" />
/// <reference path="./system.d.ts" />
/// <reference path="./app.d.ts" />
/// <reference path="./core.d.ts" />

// Find Anime Songs for Seanime
// 1. An "OP / ED" button on the anime page (same style as Sequel Alert's button) with a menu that lists every opening and
//    ending of the anime: OP 1, OP 2, ED 1... with song, artist and a YouTube link.
// 2. When the episode you play has no skip times, they are looked up on AniSkip and given to the player.

function init() {
    $ui.register((ctx) => {
        const SIDE_ICON = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 18V5l12-2v13\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/></svg>"
        const ICON = "https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/icon.png"
        const ANISKIP = "https://api.aniskip.com/v2/skip-times/"
        const ROW = "[data-anime-meta-section-buttons-row]"
        const BAR = "[data-fop-bar]"
        const BRIDGE = "[data-fop-bridge]"

        // ------------------------------------------------------------ helpers
        const clean = (s) => String(s === undefined || s === null ? "" : s)
        const esc = (t) => clean(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
        const mmss = (sec) => {
            const s = Math.max(0, Math.round(Number(sec) || 0))
            return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
        }
        const titleOf = (media) => {
            const t = (media && media.title) || {}
            return clean(t.english || t.romaji || t.userPreferred || t.native || "This anime")
        }
        const namesOf = (media) => {
            const t = (media && media.title) || {}
            return [t.english, t.romaji, t.userPreferred, t.native].concat((media && media.synonyms) || []).map(clean).filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 12)
        }
        const readStore = (key, fallback) => {
            try {
                const v = $storage.get(key)
                return v === undefined || v === null ? fallback : JSON.parse(JSON.stringify(v))
            }
            catch (e) { return fallback }
        }
        const writeStore = (key, value) => { try { $storage.set(key, value) } catch (e) {} }

        const saved = readStore("settings", null) || {}
        // chapter names that are filled in the first time (and by the "Default" buttons in the player Preferences)
        const CH_DEF = { op: "Opening, OP", ed: "Ending, ED", ignore: "Recap, Preview, Next Episode, Eyecatch" }
        const chFresh = !saved.chDefV && !clean(saved.chOp) && !clean(saved.chEd) && !clean(saved.chIgnore)
        const settings = {
            button: saved.button !== false, // the OP / ED button on anime pages
            skip: saved.skip !== false,     // fill in missing skip times
            name: clean(saved.name),        // the name shown as "contributed by"
            persist: saved.persist !== false, // keep hand-made marks for the next episodes of the anime
            keyOp: clean(saved.keyOp) || "o",  // hotkey that marks the opening
            keyEd: clean(saved.keyEd) || "u",  // hotkey that marks the ending
            split: saved.split === true, // two buttons, OP and ED, instead of one
            showOp: saved.showOp !== false,
            showEd: saved.showEd !== false,
            cleanStart: saved.cleanStart !== false, // tidy the Songs database (duplicates, empty titles) when the plugin starts
            keepAnime: saved.keepAnime !== false, // put the anime name in the YouTube search for a song
            showEps: saved.showEps === true,      // show which episodes a song plays in
            hideEdSame: saved.hideEdSame === true, // hide an ending that is the same song as an opening
            src: Object.assign({ anisongdb: true, mal: true }, saved.src || {}), // song sites that are searched
            chDefV: 1,
            chOp: chFresh ? CH_DEF.op : clean(saved.chOp),     // extra chapter names that mean an opening (comma separated)
            chEd: chFresh ? CH_DEF.ed : clean(saved.chEd),     // extra chapter names that mean an ending
            chIgnore: chFresh ? CH_DEF.ignore : clean(saved.chIgnore), // chapter names that are never an opening or an ending
            chBuiltin: saved.chBuiltin !== false, // also use the built-in chapter names
            nameOp: clean(saved.nameOp).slice(0, 40), // name of the opening you mark by hand ("" = Opening)
            nameEd: clean(saved.nameEd).slice(0, 40), // name of the ending you mark by hand ("" = Ending)
        }
        const saveSettings = () => writeStore("settings", settings)
        // per anime: songs you hid, and which single site's list to use ("" = the fullest list)
        const viewPrefs = readStore("viewprefs", null) || {}
        const saveView = () => writeStore("viewprefs", viewPrefs)
        // songs added by hand (or imported from a backup): kept apart so a new search of the song sites never drops them
        const manual = readStore("mysongs", null) || {}
        const saveManual = () => writeStore("mysongs", manual)
        const SITE_ORDER = ["anisongdb", "mal"]
        const SITE_LABEL = { db: "Community database", anisongdb: "AnisongDB", mal: "MyAnimeList" }
        const PICK_ORDER = ["db", "anisongdb", "mal"] // the "Songs from" buttons, after "Best"
        // true when the list on screen is the user's own search (not just the community's list), so it may be saved and shared
        const isMine = (id, s) => { const pv = viewPrefs[id] || {}; return pv.pick ? pv.pick !== "db" : !(s && s.data && s.data.fromDb) }
        function reportText(report) {
            let text = ""
            for (let i = 0; i < report.length; i++) text += (i ? " · " : "") + report[i].name + " " + report[i].state
            return text
        }

        // a request that never answers must end with an error, never wait forever
        const timed = (promise, ms, what) => new Promise((resolve, reject) => {
            let done = false
            ctx.setTimeout(() => { if (!done) { done = true; reject(new Error(what + " took too long (over " + Math.round(ms / 1000) + "s)")) } }, ms)
            Promise.resolve(promise).then((v) => { if (!done) { done = true; resolve(v) } }, (e) => { if (!done) { done = true; reject(e) } })
        })
        // the page can be busy: never wait long for it, and treat a timeout as "no answer"
        const TIMEOUT = { timeout: true }
        const soft = (promise, ms) => new Promise((resolve) => {
            let done = false
            ctx.setTimeout(() => { if (!done) { done = true; resolve(TIMEOUT) } }, ms)
            Promise.resolve(promise).then((v) => { if (!done) { done = true; resolve(v) } }, () => { if (!done) { done = true; resolve(null) } })
        })

        // The page itself can fetch too (a different network path than the plugin's): used when the plugin's requests fail
        const pending = {}
        let reqId = 0
        let pageQueue = Promise.resolve()
        function pageFetch(url, what) {
            // one at a time: the bridge carries a single request
            const run = pageQueue.then(() => pageFetchNow(url, what))
            pageQueue = run.then(() => {}, () => {})
            return run
        }
        async function pageFetchNow(url, what) {
            const bridge = await soft(ctx.dom.queryOne(BRIDGE), 3000)
            if (!bridge || bridge === TIMEOUT) throw new Error(what + ": the page is not ready")
            const id = ++reqId
            const answer = new Promise((resolve) => { pending[id] = resolve })
            bridge.setAttribute("data-req", JSON.stringify({ id: id, url: url }))
            return timed(answer, 12000, what + " (page)").then((r) => {
                delete pending[id]
                if (r.status === 404) return { missing: true, json: null }
                if (r.status < 200 || r.status >= 300) throw new Error(what + " HTTP " + r.status + (r.status === 0 ? " " + r.body : ""))
                return { missing: false, json: JSON.parse(r.body) }
            }, (err) => { delete pending[id]; throw err })
        }

        // the first of several attempts that succeeds (all of them started at once)
        function firstOk(tasks) {
            return new Promise((resolve, reject) => {
                let left = tasks.length
                let last = null
                tasks.forEach((t) => t.then(resolve, (e) => { last = e; left--; if (left === 0) reject(last) }))
            })
        }
        // plain and browser-like connections are tried at the same time; the page itself is the last resort
        async function getJson(url, what) {
            const one = (plain) => timed(ctx.fetch(url, { noCloudflareBypass: plain, timeout: 7, headers: { "Accept": "application/json" } }), 8000, what).then((res) => {
                if (res.status === 404) return { missing: true, json: null }
                if (!res.ok) throw new Error(what + " HTTP " + res.status)
                return { missing: false, json: res.json() }
            })
            try { return await firstOk([one(true), one(false)]) }
            catch (e) {
                try { return await pageFetch(url, what) }
                catch (e2) { throw new Error(clean(e && e.message) + " / " + clean(e2 && e2.message)) }
            }
        }
        // the same for a text page
        async function getText(url, what, headers) {
            const one = (plain) => timed(ctx.fetch(url, { noCloudflareBypass: plain, timeout: 8, headers: headers || {} }), 9000, what).then((res) => {
                if (!res.ok) throw new Error(what + " HTTP " + res.status)
                return res.text()
            })
            return firstOk([one(true), one(false)])
        }

        // ------------------------------------------------------------ AniSkip
        const skipCache = {}
        async function aniskip(malId, episode) {
            const key = malId + ":" + episode
            if (skipCache[key]) return skipCache[key]
            const out = { op: [], ed: [] }
            const r = await getJson(ANISKIP + malId + "/" + episode + "?types=op&types=ed&episodeLength=0", "AniSkip")
            const json = r.json
            ;((json && json.results) || []).forEach((x) => {
                const iv = x && x.interval
                if (!iv || !(Number(iv.endTime) > Number(iv.startTime))) return
                const kind = clean(x.skipType)
                const entry = { startTime: Number(iv.startTime), endTime: Number(iv.endTime) }
                if (kind === "op" || kind === "mixed-op") out.op.push(entry)
                else if (kind === "ed" || kind === "mixed-ed") out.ed.push(entry)
            })
            skipCache[key] = out
            return out
        }

        // ------------------------------------------------------------ the songs
        function parseRange(text) {
            const ranges = []
            clean(text).replace(/eps?\.?/ig, "").split(",").forEach((part) => {
                const m = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/)
                if (m) ranges.push([Number(m[1]), Number(m[2] || m[1])])
            })
            return ranges
        }
        function parseTheme(raw, index, kind) {
            const s = clean(raw).trim()
            const m = s.match(/^(?:#?(\d+)\s*:\s*)?"(.*)"\s*(?:by\s+(.*?))?\s*(?:\(\s*(eps?[^)]*)\))?\s*$/i)
            const label = (kind === "op" ? "OP " : "ED ") + (index + 1)
            if (!m) return { label: label, title: s, artist: "", ranges: [] }
            return { label: label, title: clean(m[2]).trim(), artist: clean(m[3]).trim(), ranges: parseRange(m[4]) }
        }
        // The MyAnimeList page itself
        const decode = (t) => clean(t).replace(/&amp;(?=nbsp)/g, "&").replace(/&nbsp;?|\u00a0/gi, " ").replace(/&quot;/g, "\"").replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/ig, (m, n) => String.fromCharCode(parseInt(n, 16)))
        function parseMalPage(html) {
            const out = { op: [], ed: [] }
            const chunks = clean(html).split("theme-songs")
            for (let i = 1; i < chunks.length; i++) {
                const chunk = chunks[i]
                const head = chunk.slice(0, 160).toLowerCase()
                const kind = head.indexOf("ending") > -1 ? "ed" : head.indexOf("openi") > -1 || head.indexOf("opnen") > -1 ? "op" : ""
                if (!kind) continue
                const start = chunk.search(/<table/i)
                if (start < 0) continue
                const end = chunk.indexOf("</table>")
                const block = end > start ? chunk.slice(start, end) : chunk.slice(start, start + 6000)
                const rows = block.split(/<\/tr>/i)
                rows.forEach((row) => {
                    const cell = row.split(/<td/i)[1] // the first cell holds the song, the others hold buttons
                    if (!cell) return
                    const text = decode(cell.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]*>/g, " ").replace(/^[^>]*>/, "")).replace(/&nbsp;|\u00a0/gi, " ").replace(/\s+/g, " ").trim()
                    const m = text.match(/(?:#?\d+\s*:\s*)?".+"/)
                    if (!m) return
                    const line = text.slice(text.indexOf(m[0]))
                    out[kind].push(parseTheme(line, out[kind].length, kind))
                })
            }
            return out
        }
        // Same list read from the page's plain text, for when the markup is not what parseMalPage expects
        function parseMalText(html) {
            const out = { op: [], ed: [] }
            const text = decode(clean(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/&nbsp;|\u00a0/gi, " ").replace(/\s+/g, " ")
            const oi = text.search(/Opening Theme/i)
            const ei = text.search(/Ending Theme/i)
            if (oi < 0 && ei < 0) return out
            const seg = (from, to) => {
                if (from < 0) return ""
                let end = to > from ? to : from + 3500
                const stop = text.slice(from + 14).search(/\b(Reviews|Recommendations|Statistics|Characters|Staff|Episodes|Related Anime|Streaming|Information)\b/)
                if (stop > -1 && from + 14 + stop < end) end = from + 14 + stop
                return text.slice(from + 13, end)
            }
            const parse = (segment, kind) => {
                segment = segment.replace(/\s+Edit\s*$/i, "")
                const re = /(?:#?\d+\s*:\s*)?"[^"]+"(?:\s*by\s+[^"]*?)?(?=\s+#?\d+\s*:\s*"|\s+"[^"]+"\s*by\s|$)/g
                let m
                while ((m = re.exec(segment)) !== null) {
                    const line = m[0].replace(/^#?\d+\s*:\s*/, "").trim()
                    if (line.length > 3) out[kind].push(parseTheme(line, out[kind].length, kind))
                    if (re.lastIndex === m.index) re.lastIndex++
                }
            }
            parse(seg(oi, ei > oi ? ei : -1), "op")
            parse(seg(ei, -1), "ed")
            return out
        }
        // third reading of the MAL page: the song title / artist spans, each put under the nearest "Opening" or "Ending" heading before it
        function parseMalSpans(html) {
            const out = { op: [], ed: [] }
            const src = clean(html)
            const marks = []
            const mre = /(opnening|opening theme|ending theme|class="[^"]*\bending\b)/gi
            let mm
            while ((mm = mre.exec(src)) !== null) marks.push({ at: mm.index, kind: /ending/i.test(mm[1]) ? "ed" : "op" })
            const re = /theme-song-title[^>]*>([\s\S]*?)<\/span>(?:\s*<span[^>]*theme-song-artist[^>]*>([\s\S]*?)<\/span>)?/gi
            let m
            while ((m = re.exec(src)) !== null) {
                let kind = ""
                marks.forEach((k) => { if (k.at < m.index) kind = k.kind })
                if (!kind) continue
                const title = decode(m[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().replace(/^"|"$/g, "")
                const artist = decode(clean(m[2]).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().replace(/^by\s+/i, "")
                if (title) out[kind].push({ label: (kind === "op" ? "OP " : "ED ") + (out[kind].length + 1), title: title, artist: artist, ranges: [] })
            }
            return out
        }
        async function fromMalPage(malId) {
            const html = await getText("https://myanimelist.net/anime/" + malId, "MyAnimeList")
            const a = parseMalPage(html), b = parseMalText(html), c = parseMalSpans(html)
            let best = a
            ;[b, c].forEach((x) => { if (songCount(x) > songCount(best)) best = x })
            // what each reading found, kept so a wrong list can be looked into (shown in the tray)
            try {
                const plain = decode(clean(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ")
                const at = plain.search(/Opening Theme/i)
                writeStore("maldebug", { id: malId, at: Date.now(), page: html.length, found: [songCount(a), songCount(b), songCount(c)], near: at < 0 ? "no 'Opening Theme' text on the page" : plain.slice(at, at + 420), raw: html.slice(Math.max(0, html.search(/theme-songs/) - 40), Math.max(0, html.search(/theme-songs/) - 40) + 1100) })
            }
            catch (e) {}
            // last tidy-up of the words MAL puts around names: leftover "&nbsp" and the page's "Edit" link
            const tidy = (t) => clean(t).replace(/&nbsp;?|\u00a0/gi, " ").replace(/\s+/g, " ").replace(/\s+Edit$/i, "").trim()
            ;["op", "ed"].forEach((k) => { best[k] = best[k].map((t) => cleanSong(Object.assign({}, t, { title: tidy(t.title), artist: tidy(t.artist) }))) })
            return best
        }
        const words = (t) => clean(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w)
        // anisongdb.com: one POST finds songs by anime name; every row says which AniList and MAL id it belongs to, so the right anime is picked by id.
        // The request is the same one the website sends. Song types look like "Opening 1" / "Ending 2" / "Insert Song" (inserts are left out).
        function postJson(url, body, what) {
            const one = (plain) => timed(ctx.fetch(url, { method: "POST", noCloudflareBypass: plain, timeout: 15, headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify(body) }), 17000, what).then((res) => {
                if (!res.ok) throw new Error(what + " HTTP " + res.status)
                return res.json()
            })
            return firstOk([one(true), one(false)])
        }
        function anisongdbQueries(names) {
            const out = []
            ;(names || []).forEach((n) => {
                const base = clean(n)
                const cut = base.replace(/\b(\d+(st|nd|rd|th)\s+season|season\s*\d+|the\s+final\s+season|final\s+season|part\s*\d+(\s*(&|and|-)\s*\d+)?|cour\s*\d+|\d+(st|nd|rd|th)\s+cour)\b/gi, " ").replace(/\s+/g, " ").trim()
                ;[cut, base].forEach((x) => { if (x && x.length > 2 && out.indexOf(x) < 0) out.push(x) })
            })
            return out
        }
        async function fromAnisongDb(names, anilistId, malId) {
            const tried = []
            for (const q of anisongdbQueries(names).slice(0, 4)) {
                tried.push(q)
                const f = { search: q, partial_match: true }
                const rows = await postJson("https://anisongdb.com/api/search_request", {
                    filters: { song_types: ["opening", "ending"] }, and_logic: false, ignore_duplicate: false,
                    anime_search_filter: f, artist_search_filter: f, composer_search_filter: f, song_name_search_filter: f,
                }, "AnisongDB")
                const mine = (Array.isArray(rows) ? rows : []).filter((r) => {
                    const l = (r && r.linked_ids) || {}
                    return (anilistId && Number(l.anilist) === Number(anilistId)) || (malId && Number(l.myanimelist) === Number(malId))
                })
                if (!mine.length) continue
                const out = { op: [], ed: [] }
                const add = (kind, r, n) => out[kind].push({ n: n, title: clean(r.songName).trim(), artist: clean(r.songArtist).trim(), ranges: [] })
                mine.forEach((r) => {
                    if (r.isDub) return
                    const m = clean(r.songType).match(/^(opening|ending)\s*(\d+)?/i)
                    if (!m || !clean(r.songName).trim()) return
                    add(m[1].toLowerCase() === "opening" ? "op" : "ed", r, Number(m[2]) || 99)
                })
                ;["op", "ed"].forEach((k) => {
                    out[k].sort((a, b) => a.n - b.n)
                    out[k] = out[k].map((t, i) => ({ label: (k === "op" ? "OP " : "ED ") + (i + 1), title: t.title, artist: t.artist, ranges: [] }))
                })
                return out
            }
            throw new Error("AnisongDB has no entry for " + (tried.join(" / ") || "this anime"))
        }
        // ------------------------------------------------------------ a direct video of each song
        // The first YouTube result that looks like the song (not a full episode)
        const normTitle = (t) => clean(t).replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ")
        // the short name of an anime (an abbreviation such as "Tensura" when AniList lists one), else its title
        function shortName(names, title) {
            const ok = (names || []).filter((n) => /^[A-Za-z0-9][A-Za-z0-9 :!?'.&-]*$/.test(n) && n.length >= 3 && n.length <= 14)
            ok.sort((a, b) => a.length - b.length)
            return ok[0] || clean(title)
        }
        // lower case, letters and digits only (accents dropped); Japanese letters are kept
        const normName = (t) => clean(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff]+/g, " ").trim()
        // initials of a title ("That Time I Got Reincarnated as a Slime" -> "ttigras", also without small words); season markers are cut first
        function abbreviations(name) {
            const base = normName(name).replace(/\b(season|part|cour|the final|2nd|3rd|[0-9]+(st|nd|rd|th)) .*$/, "").replace(/\b(season|part|cour)\b.*$/, "").trim()
            const w = base.split(" ").filter((x) => x && /^[a-z0-9]+$/.test(x))
            if (w.length < 2) return []
            const stop = { a: 1, an: 1, the: 1, of: 1, to: 1, in: 1, on: 1, no: 1, wa: 1, ga: 1, wo: 1, and: 1, as: 1, i: 1, my: 1 }
            const all = w.map((x) => x.charAt(0)).join("")
            const some = w.filter((x) => !stop[x]).map((x) => x.charAt(0)).join("")
            return [all, some].filter((x, i, a) => x.length >= 2 && a.indexOf(x) === i)
        }
        // everything a saved anime can be found by: its names in every language plus abbreviations
        function searchText(names, title, short) {
            const all = [title, short].concat(names || []).filter((x) => x)
            const out = []
            all.forEach((n) => { const k = normName(n); if (k && out.indexOf(k) < 0) out.push(k); abbreviations(n).forEach((ab) => { if (out.indexOf(ab) < 0) out.push(ab) }) })
            return out.join("|")
        }
        // names of the anime on the user's AniList (read once from the collection Seanime already holds)
        function collectionNames() {
            const map = {}
            try {
                const lists = ($anilist.getAnimeCollection(false).MediaListCollection || {}).lists || []
                lists.forEach((l) => (l.entries || []).forEach((e) => { if (e.media) map[e.media.id] = namesOf(e.media) }))
            }
            catch (e) {}
            return map
        }
        // what is typed into YouTube: "<anime> <song> - <artist>" (without the anime when that option is off)
        function ytQuery(song, artist, anime) {
            return [settings.keepAnime ? clean(anime) : "", clean(song)].filter(Boolean).join(" ") + (clean(artist) ? " - " + clean(artist) : "")
        }
        const cjkOf = (t) => (clean(t).match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g) || []).join("")
        const secs = (t) => clean(t).split(":").map(Number).reduce((a, x) => a * 60 + x, 0)
        const jsonText = (t) => { try { return JSON.parse('"' + t + '"') } catch (e) { return t } }
        function candidatesFromHtml(html) {
            const out = []
            clean(html).split('"videoRenderer":{').slice(1, 20).forEach((chunk) => {
                const id = (chunk.match(/"videoId":"([\w-]{11})"/) || [])[1]
                const title = jsonText((chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || "")
                const len = (chunk.match(/"lengthText":\{[\s\S]*?"simpleText":"([\d:]+)"/) || [])[1]
                if (id && title && len) out.push({ id: id, title: title, d: secs(len) })
            })
            return out
        }
        function candidatesFromPiped(json) {
            const out = []
            ;((json && json.items) || []).forEach((it) => {
                const m = clean(it && it.url).match(/v=([\w-]{11})/)
                if (m && (!it.type || it.type === "stream")) out.push({ id: m[1], title: clean(it.title), d: Number(it.duration) || 0 })
            })
            return out
        }
        function pickBest(cands, theme) {
            const wantWords = words(normTitle(theme.title))
            const cjk = cjkOf(theme.title)
            const artistWords = words(normTitle(theme.artist))
            let best = null
            cands.forEach((c) => {
                if (c.d < 45 || c.d > 420) return // songs are short; full episodes are not
                if (/(^|[^a-z])(ep|eps|episode|episodes)([^a-z]|$)|full episode|\u7b2c\s*\d+\s*[\u96c6\u8bdd\u8a71]/i.test(c.title)) return
                const tw = words(c.title)
                let hit = wantWords.length ? wantWords.filter((w) => tw.indexOf(w) > -1).length / wantWords.length : 0
                if (cjk && c.title.indexOf(cjk) > -1) hit = Math.max(hit, 1)
                const ah = artistWords.length ? artistWords.filter((w) => tw.indexOf(w) > -1).length / artistWords.length : 0
                const score = hit + ah * 0.4
                if (hit >= 0.5 && (!best || score > best.score)) best = { id: c.id, score: score }
            })
            return best ? "https://www.youtube.com/watch?v=" + best.id : ""
        }
        // the first of several searches that finds a fitting video; "" when none does, an error when none could be asked
        function firstVideo(tasks) {
            return new Promise((resolve, reject) => {
                let left = tasks.length
                let done = false
                let answered = false
                const problems = []
                tasks.forEach((t) => t.then((url) => {
                    answered = true
                    if (url && !done) { done = true; resolve(url) }
                }, (e) => { problems.push(clean(e && e.message)) }).then(() => {
                    left--
                    if (left === 0 && !done) { done = true; if (answered) resolve(""); else reject(new Error(problems.join(" | "))) }
                }))
            })
        }
        async function youtubeFind(theme, anime) {
            const key = "yt-" + (settings.keepAnime ? "a-" : "n-") + words(theme.title + " " + theme.artist + " " + (settings.keepAnime ? anime : "")).join("-").slice(0, 90)
            const saved = readStore(key, null)
            if (saved && saved.at && Date.now() - saved.at < 30 * 24 * 3600 * 1000 && saved.url) return saved.url
            const q = ytQuery(normTitle(theme.title).trim() || theme.title, normTitle(theme.artist).trim(), anime)
            const enc = encodeURIComponent(q)
            const url = await firstVideo([
                getText("https://www.youtube.com/results?search_query=" + enc + "&sp=EgIQAQ%3D%3D", "YouTube", { "Accept-Language": "en-US,en;q=0.9", "Cookie": "SOCS=CAI; CONSENT=YES+1" }).then((h) => pickBest(candidatesFromHtml(h), theme)),
                getJson("https://pipedapi.kavin.rocks/search?q=" + enc + "&filter=videos", "Piped").then((r) => pickBest(candidatesFromPiped(r.json), theme)),
                getJson("https://api.piped.private.coffee/search?q=" + enc + "&filter=videos", "Piped 2").then((r) => pickBest(candidatesFromPiped(r.json), theme)),
            ])
            if (url) writeStore(key, { at: Date.now(), url: url })
            return url
        }
        const themeCache = {}
        async function themes(malId, names, anilistId) {
            if (themeCache[malId]) return themeCache[malId]
            const saved = readStore("themes7-" + malId, null)
            if (saved && saved.at && Date.now() - saved.at < 7 * 24 * 3600 * 1000) {
                themeCache[malId] = saved.data
                return saved.data
            }
            // every ticked source is asked at the same time, in this order: AnisongDB, MyAnimeList.
            // The fullest list wins; when two lists are equally full the earlier source in that order wins.
            const all = [
                { key: "anisongdb", name: "AnisongDB", run: () => fromAnisongDb(names, anilistId, malId) },
                { key: "mal", name: "MyAnimeList", run: () => fromMalPage(malId) },
            ]
            const active = all.filter((x) => settings.src[x.key])
            if (!active.length) throw new Error("every song site is switched off in the tray")
            const got = await collectAll(active.map((x) => x.run()), 9000, active.map((x) => x.name))
            const bySite = {}
            got.out.forEach((x, i) => {
                if (!x || !songCount(x)) return
                bySite[active[i].key] = { op: dedupeSongs(x.op, "OP ", active[i].name), ed: dedupeSongs(x.ed, "ED ", active[i].name) }
            })
            let winKey = ""
            active.forEach((x) => { const b = bySite[x.key]; if (b && (!winKey || songCount(b) > songCount(bySite[winKey]))) winKey = x.key })
            const report = got.report.concat(all.filter((x) => !settings.src[x.key]).map((x) => ({ name: x.name, state: "off" })))
            if (!winKey) {
                const empty = got.out.filter((x) => x)[0]
                if (empty) return { op: [], ed: [], report: report }
                throw new Error(got.notes.filter((x) => x).join(" | ") || "no answer")
            }
            const best = bySite[winKey]
            const result = { op: best.op, ed: best.ed, bySite: bySite, full: true, report: report }
            themeCache[malId] = result
            writeStore("themes7-" + malId, { at: Date.now(), data: result })
            return result
        }
        // a song's identity: its title without case, punctuation and bracketed parts like "(TV Size)"
        function songKey(t) {
            const k = clean(t.title).toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9\u00c0-\uffff]+/g, "")
            return k || ("#" + clean(t.label))
        }
        // MyAnimeList puts extra text after the artist ("(eps 4,6,8) More Videos Episode Videos Episode 11 ..."): the artist is kept, the episodes go to ranges
        function cleanSong(t) {
            let a = clean(t.artist).replace(/&nbsp;?|\u00a0/gi, " ").replace(/\s+/g, " ").trim()
            let eps = ""
            const m = a.match(/\(\s*eps?\b[^)]*\)?/i)
            if (m) { eps = m[0]; a = a.slice(0, m.index) }
            a = a.replace(/\s+(more videos|episode videos)\b[\s\S]*$/i, "").replace(/(\s+episode\s+\d+)+\s*$/i, "").replace(/\s+Edit$/i, "").trim()
            const out = Object.assign({}, t, { artist: a })
            if ((!out.ranges || !out.ranges.length) && eps) out.ranges = parseRange(eps.replace(/[()]/g, ""))
            return out
        }
        // the same song listed twice (a site repeating it, or one song used for several stretches of episodes) shows once; labels are numbered again
        function dedupeSongs(list, prefix, src, keepLabels) {
            const out = []
            const seenAt = {}
            for (let i = 0; i < list.length; i++) {
                const t = list[i]
                const key = songKey(t)
                if (key.charAt(0) !== "#" && seenAt[key] !== undefined) {
                    const first = out[seenAt[key]]
                    if (!first.artist && t.artist) first.artist = t.artist
                    if (!first.link && t.link) first.link = t.link
                    first.ranges = (first.ranges || []).concat(t.ranges || [])
                }
                else {
                    if (key.charAt(0) !== "#") seenAt[key] = out.length
                    out.push(Object.assign({}, t))
                }
            }
            out.forEach((t, i) => { if (!keepLabels) t.label = prefix + (i + 1); if (src) t.src = src })
            return out
        }
        // Plain promise chains around themes() (no try / catch inside async code): kept simple on purpose.
        function shown(id, s) {
            const d = s && s.data
            if (!d) return { op: [], ed: [], hidden: 0, pick: "", sites: [] }
            const pv = viewPrefs[id] || {}
            const base0 = pv.pick && d.bySite && d.bySite[pv.pick] ? d.bySite[pv.pick] : d
            const base = { op: base0.op.map(cleanSong), ed: base0.ed.map(cleanSong) }
            const mine = manual[id]
            if (mine) {
                ;["op", "ed"].forEach((k) => {
                    const have = {}
                    base[k].forEach((t) => { have[songKey(t)] = 1 })
                    ;(mine[k] || []).forEach((t) => { const key = songKey(t); if (!have[key]) { have[key] = 1; base[k].push(Object.assign({}, t, { src: "Added by hand" })) } })
                })
            }
            if (settings.hideEdSame) {
                const ops = {}
                base.op.forEach((t) => { ops[songKey(t)] = 1 })
                base.ed = base.ed.filter((t) => { const k = songKey(t); return k.charAt(0) === "#" || !ops[k] })
            }
            const hide = {}
            ;(pv.hide || []).forEach((k) => { hide[k] = 1 })
            let hidden = 0
            const keep = (l) => l.filter((t) => { if (hide[songKey(t)]) { hidden++; return false } return true })
            const sites = d.bySite ? PICK_ORDER.filter((k) => d.bySite[k]) : []
            // what is left is numbered again from 1 (OP 1, OP 2, ... ED 1, ED 2, ...)
            const number = (l, prefix) => keep(l).map((t, i) => Object.assign({}, t, { label: prefix + (i + 1) }))
            return { op: number(base.op, "OP "), ed: number(base.ed, "ED "), hidden: hidden, pick: base0 === d ? "" : pv.pick, sites: sites }
        }
        const songCount = (d) => (d ? d.op.length + d.ed.length : 0)
        const timeoutAfter = (ms) => new Promise((resolve) => ctx.setTimeout(() => resolve(null), ms))
        // asks every source; the answers are in the order of the sources (null when one failed or was too slow), with a note for each problem
        function collectAll(tasks, ms, names) {
            const out = tasks.map(() => null)
            const notes = []
            const report = names.map((n) => ({ name: n, state: "too slow" }))
            const waits = tasks.map((t, i) => t.then((v) => {
                out[i] = v
                report[i] = { name: names[i], state: songCount(v) ? songCount(v) + " songs" : "nothing listed" }
            }, (e) => {
                const msg = clean(e && e.message).slice(0, 90)
                notes.push(names[i] + ": " + msg)
                report[i] = { name: names[i], state: "failed: " + msg }
            }))
            return Promise.race([Promise.all(waits), timeoutAfter(ms)]).then(() => ({ out: out.slice(), notes: notes.slice(), report: report.map((r) => ({ name: r.name, state: r.state })) }))
        }
        function sharedOr(anilistId, fallback) {
            if (!share.useShared || !anilistId) return fallback()
            return sharedSongs(anilistId).then((sg) => sg || fallback(), () => fallback())
        }
        // the community database answers first when it has the songs; the song sites are asked only when it has none
        // one list for the "Songs from" buttons: the community database, AnisongDB or MyAnimeList; null when it has nothing
        function loadSite(s, id, site) {
            if (site === "db") {
                return sharedSongs(Number(id)).then((sg) => (sg && songCount(sg) ? { op: dedupeSongs(sg.op, "OP ", "Community database"), ed: dedupeSongs(sg.ed, "ED ", "Community database") } : null), () => null)
            }
            if (!settings.src[site]) return Promise.resolve(null)
            return themes(s.malId, s.names || [s.title], Number(id)).then((res) => (res && res.bySite && res.bySite[site]) || null, () => null)
        }
        function themesFull(malId, names, anilistId) {
            if (share.dbFirst && anilistId) {
                return sharedSongs(anilistId).then((sg) => sg, () => null).then((sg) => {
                    if (!sg || !songCount(sg)) return themesFromSites(malId, names, anilistId)
                    const db = { op: dedupeSongs(sg.op, "OP ", "Community database"), ed: dedupeSongs(sg.ed, "ED ", "Community database") }
                    return { op: db.op, ed: db.ed, bySite: { db: db }, full: true, fromDb: true, report: [{ name: "Community database", state: songCount(db) + " songs" }] }
                })
            }
            return themesFromSites(malId, names, anilistId)
        }
        function themesFromSites(malId, names, anilistId) {
            return themes(malId, names, anilistId).then(
                (data) => (songCount(data) ? data : sharedOr(anilistId, () => data)),
                (err) => sharedOr(anilistId, () => Promise.reject(err))
            )
        }

        // ------------------------------------------------------------ what we know about each anime
        const states = {} // anime id -> { malId, title, status: loading|ready|error|nomal, error, data, skip, episode }
        const cur = ctx.state({ id: 0, episode: 0, rev: 0 })
        const bump = () => { const c = cur.get(); cur.set({ id: c.id, episode: c.episode, rev: c.rev + 1 }) }

        // the media of an anime page: from your list first (cheap), then asked from AniList once
        const mediaMemo = {}
        function mediaFor(id) {
            if (id in mediaMemo) return mediaMemo[id]
            let found = null
            try {
                const collection = $anilist.getAnimeCollection(false)
                const lists = (collection && collection.MediaListCollection && collection.MediaListCollection.lists) || []
                for (let i = 0; i < lists.length && !found; i++) {
                    const entries = lists[i].entries || []
                    for (let j = 0; j < entries.length; j++) {
                        if (entries[j].media && entries[j].media.id === id) { found = entries[j].media; break }
                    }
                }
            }
            catch (e) {}
            if (!found) {
                try { found = $anilist.getAnime(id) } catch (e) { found = null }
            }
            mediaMemo[id] = found
            return found
        }
        function ensure(id, media, episode) {
            let s = states[id]
            if (!s) s = states[id] = { malId: 0, title: "", status: "loading", error: "", data: null, skip: null, episode: 0 }
            if (media) {
                s.malId = Number(media.idMal) || s.malId
                s.title = titleOf(media)
                s.names = namesOf(media)
            }
            if (episode) s.episode = Number(episode) || 0
            if (!s.malId) {
                const m = mediaFor(id)
                if (m) { s.malId = Number(m.idMal) || 0; s.title = titleOf(m); s.names = namesOf(m) }
            }
            if (!s.malId) { s.status = "nomal"; return s }
            if (s.status === "nomal") s.status = "loading"
            if (s.status === "loading" && !s.started) fetchAll(id)
            return s
        }
        async function fetchAll(id) {
            const s = states[id]
            s.started = Date.now()
            s.status = "loading"
            try {
                const data = await themesFull(s.malId, s.names || [s.title], id)
                s.data = data
                s.status = "ready"
                // a list that came from the community database is not saved (and sent) again as your own
                if (!data.fromDb) { try { dbSaveThemes({ id: Number(id), idMal: s.malId, title: { userPreferred: s.title }, short: shortName(s.names, s.title), names: s.names }, shown(Number(id), s)) } catch (e) {} }
                s.error = ""
            }
            catch (e) {
                s.status = "error"
                s.error = String(e && e.message ? e.message : e)
                console.log("Find Anime Songs: could not load the songs for " + s.malId + ": " + s.error)
            }
            if (s.episode > 0) {
                try { s.skip = await aniskip(s.malId, s.episode) } catch (e) { s.skip = null }
            }
            s.started = 0
            bump()
            scheduleBar(0, true)
            if (s.data) resolveLinks(s)
        }
        let linkRunning = false
        async function resolveLinks(s) {
            if (linkRunning) return
            linkRunning = true
            try {
                const k0 = Object.keys(states).find((x) => states[x] === s)
                const v0 = shown(Number(k0) || 0, s)
                const all = [].concat(v0.op, v0.ed)
                for (const t of all) {
                    if (t.link || t.tried) continue
                    t.tried = true
                    await new Promise((r) => ctx.setTimeout(r, 1500)) // a pause between look-ups: gentle on the network while you watch
                    try { t.link = await youtubeFind(t, shortName(s.names, s.title)) }
                    catch (e) { s.linkProblem = clean(e && e.message); console.log("Find Anime Songs: no video for " + t.title + ": " + s.linkProblem); bump(); scheduleBar(0, true) }
                    if (t.link) { bump(); scheduleBar(0, true) }
                }
            }
            catch (e) { console.log("Find Anime Songs: link look-up stopped: " + clean(e && e.message)) }
            linkRunning = false
            try {
                const k = Object.keys(states).find((x) => states[x] === s)
                if (k && isMine(Number(k), s)) dbSaveThemes({ id: Number(k), idMal: s.malId, title: { userPreferred: s.title } }, shown(Number(k), s))
            }
            catch (e) {}
        }

        // ------------------------------------------------------------ Open Anime Timestamps (backup for AniSkip)
        // One big JSON file on GitHub keyed by AniDB id. Only the entries of the anime asked for are kept (for a week).
        const OAT = "https://raw.githubusercontent.com/jonbarrow/open-anime-timestamps/master/timestamps.json"
        let oatLoading = null
        async function oatText() {
            const res = await timed(ctx.fetch(OAT, { noCloudflareBypass: true, timeout: 40 }), 45000, "Open Anime Timestamps")
            if (!res.ok) throw new Error("Open Anime Timestamps HTTP " + res.status)
            return res.text()
        }
        async function oatEntries(anidb) {
            const key = "oat-" + anidb
            const saved = readStore(key, null)
            if (saved && saved.at && Date.now() - saved.at < 7 * 24 * 3600 * 1000) return saved.list
            if (!oatLoading) oatLoading = oatText().then((t) => { oatLoading = null; return t }, (e) => { oatLoading = null; throw e })
            const text = await oatLoading
            let list = []
            for (const head of ['"' + anidb + '":[', '"' + anidb + '": [']) {
                const at = text.indexOf(head)
                if (at < 0) continue
                const from = at + head.length - 1
                let depth = 0
                let i = from
                for (; i < text.length; i++) {
                    const c = text.charAt(i)
                    if (c === "[") depth++
                    else if (c === "]") { depth--; if (depth === 0) { i++; break } }
                }
                try { list = JSON.parse(text.slice(from, i)) } catch (e) { list = [] }
                break
            }
            writeStore(key, { at: Date.now(), list: list })
            return list
        }
        const OAT_RANK = { open_anime_timestamps: 0, anime_skip: 1, bettervrv: 2 }
        async function anidbOf(mediaId) {
            try {
                const m = await soft(ctx.anime.getAnimeMetadata("anilist", mediaId), 6000)
                return (m && m !== TIMEOUT && m.mappings && Number(m.mappings.anidbId)) || 0
            }
            catch (e) { return 0 }
        }
        // returns { op, ed } as skip intervals (either can be null)
        async function oatTimes(mediaId, epNum, duration) {
            const out = { op: null, ed: null }
            const anidb = await anidbOf(mediaId)
            if (!anidb) return out
            const list = (await oatEntries(anidb)).filter((x) => Number(x.episode_number) === epNum)
                .sort((a, b) => (OAT_RANK[a.source] === undefined ? 9 : OAT_RANK[a.source]) - (OAT_RANK[b.source] === undefined ? 9 : OAT_RANK[b.source]))
            const pick = (field) => { const f = list.find((x) => Number(x[field]) >= 0); return f ? f : null }
            const o = pick("opening_start")
            if (o) {
                const start = Number(o.opening_start)
                out.op = { startTime: start, endTime: start + 90 }
            }
            const e = pick("ending_start")
            if (e) {
                const start = Number(e.ending_start)
                const preview = Number(e.preview_start)
                const end = preview > start ? preview : (duration > start ? duration : start + 90)
                out.ed = { startTime: start, endTime: end }
            }
            return out
        }

        // ------------------------------------------------------------ skip times for the player
        // chapter names that mean an opening / an ending, in several languages. "Strong" words are tried before "weak" ones (an "Intro" chapter is
        // often a cold open, a "Credits" chapter often follows the real ending).
        const OP_STRONG = /(^|[^a-z])(op|opening|ncop|abertura|apertura|vorspann|ouverture|sigla iniziale)([^a-z]|$)|\u30aa\u30fc\u30d7\u30cb\u30f3\u30b0|\u7247\u982d|\u7247\u5934|\u5f00\u573a|\u043e\u043f\u0435\u043d\u0438\u043d\u0433/i
        const OP_WEAK = /(^|[^a-z])(intro|opening credits|title sequence)([^a-z]|$)/i
        const ED_STRONG = /(^|[^a-z])(ed|ending|nced|closing|encerramento|cierre|abspann|nachspann|sigla finale)([^a-z]|$)|\u30a8\u30f3\u30c7\u30a3\u30f3\u30b0|\u7247\u5c3e|\u044d\u043d\u0434\u0438\u043d\u0433/i
        const ED_WEAK = /(^|[^a-z])(outro|credits|end credits|staff roll|cr[e\u00e9]ditos|generique)([^a-z]|$)|\u30b9\u30bf\u30c3\u30d5\u30ed\u30fc\u30eb|\u0442\u0438\u0442\u0440\u044b/i
        // ------------------------------------------------------------ the songs database (local, kept in plugin storage)
        // { anime: { "<anilistId>": { title, malId, themes: {op:[], ed:[]}, episodes: { "<ep>": { op, ed } }, updated } } }
        // an op / ed entry is { startTime, endTime, source, by, at, duration }
        const dbState = ctx.state(0)
        const dbRead = () => { const d = readStore("db", null); return d && d.anime ? d : { anime: {} } }
        const dbWrite = (d) => { writeStore("db", d); dbState.set(dbState.get() + 1) }
        // searches the songs of every saved anime again, one after the other, and replaces the saved lists
        let refreshing = false
        function refreshAll() {
            if (refreshing) return
            const d = dbRead()
            const ids = Object.keys(d.anime).filter((id) => Number(d.anime[id].malId) > 0)
            if (!ids.length) { shareMsg("No saved anime to search again."); pushPage(); return }
            refreshing = true
            let i = 0, done = 0, failed = 0
            const step = () => {
                if (i >= ids.length) { refreshing = false; shareMsg("Searched the songs again for " + done + " anime" + (failed ? " (" + failed + " found nothing or failed)" : "") + "."); pushPage(); return }
                const id = ids[i++]
                const a = dbRead().anime[id] || {}
                shareMsg("Searching the songs again: " + i + " of " + ids.length + " (" + clean(a.title).slice(0, 60) + ")")
                pushPage()
                const malId = Number(a.malId)
                delete themeCache[malId]
                writeStore("themes7-" + malId, null)
                themes(malId, [a.title, a.short].filter((x) => x), Number(id)).then((res) => {
                    if (res && songCount(res)) { dbSaveThemes({ id: Number(id), idMal: malId, title: { userPreferred: a.title }, short: a.short }, shown(Number(id), { data: res })); done++ }
                    else failed++
                    ctx.setTimeout(step, 1500)
                }, () => { failed++; ctx.setTimeout(step, 1500) })
            }
            step()
        }
        // tidies what is already saved: the same song twice becomes one, songs without a title go; labels are kept as they are
        function cleanDatabase() {
            const d = dbRead()
            let changed = 0
            Object.keys(d.anime).forEach((id) => {
                const th = d.anime[id].themes
                if (!th) return
                ;[["op", "OP "], ["ed", "ED "]].forEach((p) => {
                    const before = th[p[0]] || []
                    const after = dedupeSongs(before.filter((t) => clean(t.title).trim()).map(cleanSong), p[1], "", true)
                    if (after.length !== before.length) changed += before.length - after.length
                    th[p[0]] = after
                })
            })
            if (changed) dbWrite(d)
            return changed
        }
        const contributor = () => {
            if (settings.name) return settings.name
            try { const n = clean($database.anilist.getUsername()); if (n) return n } catch (e) {}
            return "anonymous"
        }
        const sameTimes = (a, b) => a && b && Math.abs(a.startTime - b.startTime) < 1 && Math.abs(a.endTime - b.endTime) < 1
        function dbEntry(d, media) {
            const k = String(media.id)
            if (!d.anime[k]) d.anime[k] = { title: titleOf(media), malId: Number(media.idMal) || 0, themes: { op: [], ed: [] }, episodes: {}, updated: 0 }
            return d.anime[k]
        }
        function dbSaveThemes(media, data) {
            if (!media || !data || (!data.op.length && !data.ed.length)) return
            const d = dbRead()
            const e = dbEntry(d, media)
            const slim = (l) => l.map((t) => ({ label: t.label, title: t.title, artist: t.artist, link: t.link || "", ranges: t.ranges || [] }))
            e.themes = { op: slim(data.op), ed: slim(data.ed) }
            if (media.short) e.short = clean(media.short)
            if (media.names && media.names.length) e.names = media.names.slice(0, 12)
            e.updated = Date.now()
            dbWrite(d)
        }
        // keeps what a source found for one episode; never overwrites a time already stored
        function dbSaveTimes(media, epNum, op, ed, source, duration, force, names) {
            if (!media || !(epNum > 0) || (!op && !ed)) return
            const d = dbRead()
            const e = dbEntry(d, media)
            const rec = e.episodes[String(epNum)] || {}
            let changed = false
            const stamp = (t, k) => { const x = { startTime: Math.round(t.startTime * 10) / 10, endTime: Math.round(t.endTime * 10) / 10, source: source, by: contributor(), at: Date.now(), duration: duration > 60 ? Math.round(duration) : 0 }; if (names && names[k]) x.name = clean(names[k]).slice(0, 40); return x }
            if (op && (force || !rec.op)) { rec.op = stamp(op, "op"); changed = true }
            if (ed && (force || !rec.ed)) { rec.ed = stamp(ed, "ed"); changed = true }
            if (!changed) return
            e.episodes[String(epNum)] = rec
            e.updated = Date.now()
            dbWrite(d)
        }
        // the other opening / ending chapters of an episode (a second opening, a long ending in two parts, ...), kept apart from the main one
        function dbSaveParts(media, epNum, parts, duration) {
            if (!media || !(epNum > 0)) return
            const d = dbRead()
            const e = dbEntry(d, media)
            const rec = e.episodes[String(epNum)] || {}
            const keep = (rec.parts || []).filter((p) => p && p.source !== "Video chapters")
            const add = (parts || []).map((p) => ({ kind: p.kind, name: clean(p.name).slice(0, 60), startTime: Math.round(p.startTime * 10) / 10, endTime: Math.round(p.endTime * 10) / 10, source: "Video chapters", by: contributor(), at: Date.now(), duration: duration > 60 ? Math.round(duration) : 0 }))
            const same = JSON.stringify(keep.concat(add).map((p) => [p.kind, p.startTime, p.endTime, p.source])) === JSON.stringify((rec.parts || []).map((p) => [p.kind, p.startTime, p.endTime, p.source]))
            if (same) return
            const next = keep.concat(add)
            if (next.length) rec.parts = next; else delete rec.parts
            if (!rec.op && !rec.ed && !rec.parts) return
            e.episodes[String(epNum)] = rec
            e.updated = Date.now()
            dbWrite(d)
        }
        // times for an episode from the database; skipped when the stored video length is far off from this one
        function dbTimes(media, epNum, duration) {
            const e = dbRead().anime[String(media.id)]
            const rec = e && e.episodes[String(epNum)]
            if (!rec) return null
            const ok = (t) => t && !(t.duration > 60 && duration > 60 && Math.abs(t.duration - duration) > 6)
            return { op: ok(rec.op) ? rec.op : null, ed: ok(rec.ed) ? rec.ed : null }
        }

        // a list typed in the tray ("end, credits 2") as one pattern that matches a chapter name containing any of them as whole words
        const listPattern = (text) => {
            const parts = clean(text).split(/[,;\n]+/).map((x) => clean(x).trim()).filter((x) => x)
            if (!parts.length) return null
            const esc = parts.map((x) => x.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&").replace(/\s+/g, "\\s+"))
            try { return new RegExp("(^|[^a-z0-9])(" + esc.join("|") + ")([^a-z0-9]|$)", "i") } catch (e) { return null }
        }
        // the name of a chapter without its numbers and "part" words, so "OP part 1" and "OP part 2" are the same chapter name
        const chapterBase = (t) => clean(t).toLowerCase().replace(/\b(part|pt|cour)\b/g, " ").replace(/[0-9]+/g, " ").replace(/[^a-z\u0080-\uffff]+/g, " ").trim()
        // opening / ending of an episode from the chapters of the video file (null when there is none or it is too short to be one).
        // Every chapter is judged by its own name: a chapter named by you counts first, then the clear built-in names (OP, Opening, ED, Ending),
        // then the weak ones (Intro, Credits, Outro). A chapter whose name fits both kinds, or that is on your ignore list, is never used.
        const chapterKinds = (chapters, duration, opts) => {
            const o = opts || {}
            const total = Number(duration) > 60 ? Number(duration) : 0
            const list = (chapters || []).filter((c) => c && isFinite(Number(c.start)) && clean(c.text) !== "")
            const ignoreRe = listPattern(o.ignore)
            const myOp = listPattern(o.op), myEd = listPattern(o.ed)
            const builtin = o.builtin !== false
            const spans = list.map((c, i) => {
                const start = Number(c.start)
                let end = Number(c.end)
                const next = Number(list[i + 1] && list[i + 1].start)
                // a chapter without an end lasts until the next one; the last one lasts until the end of the video
                if (!(end > start)) end = next > start ? next : (total > start ? total : 0)
                if (total && end > total) end = total
                const t = clean(c.text)
                const x = { t: t, start: start, end: end, kind: "", rank: 0 }
                if (ignoreRe && ignoreRe.test(t)) return x
                const mineOp = !!(myOp && myOp.test(t)), mineEd = !!(myEd && myEd.test(t))
                if (mineOp !== mineEd) { x.kind = mineOp ? "op" : "ed"; x.rank = 3; return x }
                if (mineOp && mineEd) return x
                if (!builtin) return x
                const sOp = OP_STRONG.test(t), sEd = ED_STRONG.test(t), wOp = OP_WEAK.test(t), wEd = ED_WEAK.test(t)
                if ((sOp || wOp) && (sEd || wEd)) {
                    if (sOp !== sEd) { x.kind = sOp ? "op" : "ed"; x.rank = 2 }
                    return x
                }
                if (sOp || sEd) { x.kind = sOp ? "op" : "ed"; x.rank = 2 }
                else if (wOp || wEd) { x.kind = wOp ? "op" : "ed"; x.rank = 1 }
                return x
            })
            const find = (kind, maxLen) => {
                const hits = spans.filter((x) => x.kind === kind)
                const best = hits.reduce((m, x) => Math.max(m, x.rank), 0)
                if (!best) return null
                // only chapters of the best kind of name are used, and only parts with the same name are joined ("OP part 1" + "OP part 2");
                // a chapter with another name (an "End" or "Credits" after the ending) never changes the ending
                const out = []
                hits.filter((x) => x.rank === best).forEach((x) => {
                    const last = out[out.length - 1]
                    if (last && chapterBase(last.t) === chapterBase(x.t) && x.start - last.end <= 2 && x.start >= last.start) last.end = Math.max(last.end, x.end)
                    else out.push({ t: x.t, start: x.start, end: x.end })
                })
                // every chapter that can be an opening / ending, the one closest to a normal length (about 1:30) first
                const hits2 = out.filter((x) => x.end - x.start >= 10 && (!maxLen || x.end - x.start <= maxLen))
                    .map((x) => ({ name: x.t, startTime: x.start, endTime: x.end }))
                const best2 = hits2.slice().sort((a, b) => Math.abs((a.endTime - a.startTime) - 90) - Math.abs((b.endTime - b.startTime) - 90) || a.startTime - b.startTime)[0]
                return best2 ? { first: best2, all: hits2 } : null
            }
            const fo = find("op", 480), fe = find("ed", 0)
            const iv = (f) => f ? { startTime: f.first.startTime, endTime: f.first.endTime } : null
            return {
                op: iv(fo), ed: iv(fe),
                opAll: fo ? fo.all : [], edAll: fe ? fe.all : [],
                // every chapter with what it counts as, for the chapter list in the player Preferences
                chapters: spans.map((x) => ({ name: x.t, start: x.start, end: x.end, kind: x.kind, ignored: !!(ignoreRe && ignoreRe.test(x.t)) })),
            }
        }
        const chapterOptions = () => ({ op: settings.chOp, ed: settings.chEd, ignore: settings.chIgnore, builtin: settings.chBuiltin })
        let lastRun = ""
        // ------------------------------------------------------------ several openings / endings in one episode
        // epWin lists every opening and ending window of the episode that is playing; while it plays, the one the playhead is in
        // (or the next one) is given to the player, so the Skip button shows up for each of them in turn.
        let epWin = null
        const winSig = (x) => x ? Math.round(x.startTime) + "-" + Math.round(x.endTime) : ""
        function addWindow(kind, iv) {
            if (!epWin || !iv || !(Number(iv.endTime) > Number(iv.startTime)) || !(Number(iv.startTime) >= 0)) return
            if (epWin[kind].some((x) => Math.abs(x.startTime - iv.startTime) <= 2 && Math.abs(x.endTime - iv.endTime) <= 2)) return
            epWin[kind].push({ startTime: Number(iv.startTime), endTime: Number(iv.endTime) })
        }
        function stepWindows(t) {
            try {
                if (!epWin || !(t >= 0) || (epWin.op.length < 2 && epWin.ed.length < 2)) return
                const pick = (list) => {
                    if (!list.length) return null
                    const L = list.slice().sort((a, b) => a.startTime - b.startTime)
                    return L.find((x) => t >= x.startTime - 1 && t < x.endTime) || L.find((x) => x.startTime > t) || L[L.length - 1]
                }
                const op = pick(epWin.op), ed = pick(epWin.ed)
                if (winSig(op) === epWin.cur.op && winSig(ed) === epWin.cur.ed) return
                epWin.cur = { op: winSig(op), ed: winSig(ed) }
                ctx.videoCore.setSkipData({ op: op ? { interval: { startTime: op.startTime, endTime: op.endTime } } : null, ed: ed ? { interval: { startTime: ed.startTime, endTime: ed.endTime } } : null })
            }
            catch (e) {}
        }
        // ------------------------------------------------------------ marks made by hand
        // marks: the start / end being picked in the episode that is playing
        let marks = { op: { s: null, e: null }, ed: { s: null, e: null } }
        let curInfo = null // { media, epNum, dur, title }
        let fmMsg = ""
        let manualNow = {} // intervals applied by hand to the episode that is loading
        let lastFm = ""
        const KIND_NAME = { op: "Opening", ed: "Ending" }

        function parseTime(v) {
            const t = clean(v).trim()
            if (!t) return NaN
            if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
            const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/)
            if (!m) return NaN
            return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3])
        }
        function say(text) {
            fmMsg = text
            try { ctx.videoCore.showMessage(text, 3500) } catch (e) {}
            pushFm()
        }
        async function applySkip(kind, interval) {
            let cur = null
            const got = await soft(ctx.videoCore.getSkipData(), 3000)
            if (got && got !== TIMEOUT) cur = got
            const next = { op: (cur && cur.op) || null, ed: (cur && cur.ed) || null }
            next[kind] = { interval: interval }
            ctx.videoCore.setSkipData(next)
        }
        function manualOf(media) {
            const e = media && dbRead().anime[String(media.id)]
            return (e && e.manual) || {}
        }
        function saveManualDefault(media, kind, iv) {
            const d = dbRead()
            const e = dbEntry(d, media)
            e.manual = e.manual || {}
            e.manual[kind] = { startTime: iv.startTime, endTime: iv.endTime, by: contributor(), at: Date.now() }
            dbWrite(d)
        }
        function commitMark(kind, s, e) {
            if (!curInfo) return say("Play an episode first.")
            const iv = { startTime: Math.round(s * 10) / 10, endTime: Math.round(e * 10) / 10 }
            applySkip(kind, iv).catch(() => {})
            const nm = {}; nm[kind] = settings[kind === "op" ? "nameOp" : "nameEd"] || KIND_NAME[kind]
            dbSaveTimes(curInfo.media, curInfo.epNum, kind === "op" ? iv : null, kind === "ed" ? iv : null, "Manual", curInfo.dur, true, nm)
            if (settings.persist) saveManualDefault(curInfo.media, kind, iv)
            marks[kind] = { s: null, e: null }
            manualNow = Object.assign({}, manualNow); manualNow[kind] = iv
            say(KIND_NAME[kind] + " saved: " + mmss(iv.startTime) + " - " + mmss(iv.endTime) + (settings.persist ? " (kept for the next episodes)" : ""))
        }
        // one press / click = one point: the first is the start, the second is the end
        function markPoint(kind, t) {
            if (!curInfo) return say("Play an episode first.")
            if (!(t >= 0)) return
            const m = marks[kind]
            if (m.s === null || m.e !== null) { marks[kind] = { s: t, e: null }; return say(KIND_NAME[kind] + " start " + mmss(t) + ". Mark the end next.") }
            if (t <= m.s + 1) { marks[kind] = { s: t, e: null }; return say(KIND_NAME[kind] + " start moved to " + mmss(t) + ". Mark the end next.") }
            commitMark(kind, m.s, t)
        }
        function manualInput(p) {
            if (!curInfo) return say("Play an episode first.")
            if (p.opN !== undefined) settings.nameOp = clean(p.opN).trim().slice(0, 40)
            if (p.edN !== undefined) settings.nameEd = clean(p.edN).trim().slice(0, 40)
            saveSettings()
            let done = 0
            for (const kind of ["op", "ed"]) {
                const a = clean(p[kind + "S"]).trim(), b = clean(p[kind + "E"]).trim()
                if (!a && !b) continue
                const s = parseTime(a), e = parseTime(b)
                if (!(s >= 0) || !(e >= 0)) return say(KIND_NAME[kind] + ": type the times like 1:23 or 83.")
                if (e <= s) return say(KIND_NAME[kind] + ": the end must be after the start.")
                commitMark(kind, s, e)
                done++
            }
            if (!done) say("Type a start and an end first.")
        }
        function clearMarks() {
            marks = { op: { s: null, e: null }, ed: { s: null, e: null } }
            if (curInfo) {
                const d = dbRead()
                const e = d.anime[String(curInfo.media.id)]
                if (e) {
                    const rec = e.episodes[String(curInfo.epNum)]
                    if (rec) {
                        if (rec.op && rec.op.source === "Manual") delete rec.op
                        if (rec.ed && rec.ed.source === "Manual") delete rec.ed
                        if (!rec.op && !rec.ed) delete e.episodes[String(curInfo.epNum)]
                    }
                    delete e.manual
                    dbWrite(d)
                }
            }
            say("Marks cleared. Reopen the episode to load the other sources again.")
        }
        // marks saved by hand for this very episode are applied first
        async function applyManualEpisode(info) {
            const media = info && info.media
            const ep = info && info.episode
            if (!media || !ep) return {}
            const epNum = Number(ep.progressNumber || ep.episodeNumber)
            const e = dbRead().anime[String(media.id)]
            const rec = e && e.episodes[String(epNum)]
            const out = {}
            if (!rec) return out
            for (const kind of ["op", "ed"]) {
                if (rec[kind] && rec[kind].source === "Manual") {
                    out[kind] = { startTime: rec[kind].startTime, endTime: rec[kind].endTime }
                }
            }
            if (out.op || out.ed) {
                let cur = null
                const got = await soft(ctx.videoCore.getSkipData(), 3000)
                if (got && got !== TIMEOUT) cur = got
                ctx.videoCore.setSkipData({
                    op: out.op ? { interval: out.op } : (cur && cur.op) || null,
                    ed: out.ed ? { interval: out.ed } : (cur && cur.ed) || null,
                })
            }
            return out
        }

        function fmSnapshot() {
            const media = curInfo && curInfo.media
            const e = media && dbRead().anime[String(media.id)]
            const rec = (e && curInfo && e.episodes[String(curInfo.epNum)]) || {}
            const iv = (x) => x ? { s: x.startTime, e: x.endTime, n: x.name || "" } : null
            const man = (e && e.manual) || {}
            const ck = curInfo ? chapterKinds(curInfo.rawCh, curInfo.dur, chapterOptions()) : null
            return JSON.stringify({
                ch: { op: settings.chOp, ed: settings.chEd, ignore: settings.chIgnore, builtin: settings.chBuiltin },
                chd: CH_DEF,
                names: { op: settings.nameOp, ed: settings.nameEd },
                chapters: ck ? ck.chapters.slice(0, 80).map((c) => ({ n: c.name, s: c.start, e: c.end, k: c.kind, i: c.ignored })) : [],
                epKey: curInfo ? media.id + ":" + curInfo.epNum : "",
                title: curInfo ? curInfo.title : "",
                ep: curInfo ? curInfo.epNum : 0,
                persist: settings.persist,
                keyOp: settings.keyOp,
                keyEd: settings.keyEd,
                marks: marks,
                saved: { op: iv(rec.op), ed: iv(rec.ed) },
                def: { op: iv(man.op), ed: iv(man.ed) },
                msg: fmMsg,
            })
        }
        async function pushFm() {
            try {
                const json = fmSnapshot()
                if (json === lastFm) return
                const el = await soft(ctx.dom.queryOne(BRIDGE), 3000)
                if (!el || el === TIMEOUT) return
                el.setAttribute("data-fm", json)
                lastFm = json
            }
            catch (e) {}
        }
        ctx.setInterval(() => { pushFm() }, 2000)

        async function fillSkipData(info) {
            if (!info || !settings.skip) return
            const media = info.media
            const ep = info.episode
            if (!media || !ep) return
            const epNum = Number(ep.progressNumber || ep.episodeNumber)
            if (!(epNum > 0)) return
            const runKey = info.id + ":" + media.id + ":" + epNum
            if (runKey === lastRun) return
            lastRun = runKey

            const have = chapterKinds(info.mkvMetadata && info.mkvMetadata.chapters, info.mkvMetadata && info.mkvMetadata.duration, chapterOptions())
            let current = undefined
            const got = await soft(ctx.videoCore.getSkipData(), 3000)
            if (got && got !== TIMEOUT) current = got
            const man0 = manualNow
            const hasOp = !!have.op || !!(current && current.op) || !!man0.op
            const hasEd = !!have.ed || !!(current && current.ed) || !!man0.ed
            const dur0 = Number(info.mkvMetadata && info.mkvMetadata.duration) || 0
            // every opening / ending window of this episode: the video's chapters, the extra ones saved earlier, and the community's
            epWin = { op: [], ed: [], cur: { op: "", ed: "" } }
            try {
                ;["op", "ed"].forEach((k) => {
                    ;(have[k + "All"] || []).forEach((x) => addWindow(k, x))
                    if (current && current[k] && current[k].interval) addWindow(k, current[k].interval)
                    if (man0[k]) addWindow(k, man0[k])
                })
                const rec0 = (dbRead().anime[String(media.id)] || { episodes: {} }).episodes[String(epNum)] || {}
                const durOk = (p) => !(p.duration > 60 && dur0 > 60 && Math.abs(p.duration - dur0) > 6)
                ;(rec0.parts || []).forEach((p) => { if (p && durOk(p)) addWindow(p.kind === "ed" ? "ed" : "op", p) })
                if (share.useShared) { const sp = sharedParts(media, epNum, dur0); sp.op.forEach((x) => addWindow("op", x)); sp.ed.forEach((x) => addWindow("ed", x)) }
                const pk = have.opAll.filter((x) => !have.op || x.startTime !== have.op.startTime).map((x) => ({ kind: "op", name: x.name, startTime: x.startTime, endTime: x.endTime }))
                    .concat(have.edAll.filter((x) => !have.ed || x.startTime !== have.ed.startTime).map((x) => ({ kind: "ed", name: x.name, startTime: x.startTime, endTime: x.endTime })))
                dbSaveParts(media, epNum, pk, dur0)
            } catch (e) { console.log("Find Anime Songs: extra chapters: " + String(e && e.message ? e.message : e)) }
            // what the file or Seanime already knows goes in the database
            try {
                const known = (kind) => have[kind] ? { t: have[kind], src: "Video chapters" } : current && current[kind] && current[kind].interval ? { t: current[kind].interval, src: "Seanime" } : null
                const kOp = known("op"), kEd = known("ed")
                dbSaveTimes(media, epNum, kOp && kOp.t, kEd && kEd.t, (kOp || kEd).src, dur0)
            } catch (e) {}
            if (hasOp && hasEd) return

            let found = { op: [], ed: [] }
            try { if (media.idMal) found = await aniskip(media.idMal, epNum) }
            catch (e) { console.log("Find Anime Songs: AniSkip failed: " + String(e && e.message ? e.message : e)) }
            let op = !hasOp && found.op.length ? found.op[0] : null
            let ed = !hasEd && found.ed.length ? found.ed[0] : null
            let from = "AniSkip"
            let usedShared = false
            if ((!hasOp && !op) || (!hasEd && !ed)) {
                // AniSkip has nothing for this episode: try Open Anime Timestamps
                try {
                    const dur = Number(info.mkvMetadata && info.mkvMetadata.duration) || 0
                    const alt = await oatTimes(media.id, Number(ep.aniDBEpisode) || epNum, dur > 60 && dur < 20000 ? dur : 0)
                    if (!hasOp && !op && alt.op) { op = alt.op; from = "Open Anime Timestamps" }
                    if (!hasEd && !ed && alt.ed) { ed = alt.ed; from = from === "AniSkip" && found.op.length ? "AniSkip and Open Anime Timestamps" : "Open Anime Timestamps" }
                }
                catch (e) { console.log("Find Anime Songs: Open Anime Timestamps failed: " + String(e && e.message ? e.message : e)) }
            }
            if (op || ed) { try { dbSaveTimes(media, epNum, op, ed, from, dur0) } catch (e) {} }
            if (!op && !ed) {
                // nothing online: use what was saved earlier
                try {
                    const mine = dbTimes(media, epNum, dur0)
                    if (mine) {
                        if (!hasOp && mine.op) op = mine.op
                        if (!hasEd && mine.ed) ed = mine.ed
                        if (op || ed) from = "Songs database"
                    }
                } catch (e) {}
            }
            // times other users shared (downloaded earlier; nothing is asked online here)
            if (share.useShared && ((!hasOp && !op) || (!hasEd && !ed))) {
                const sh = sharedTimes(media, epNum, dur0)
                if (sh && !hasOp && !op && sh.op) { op = sh.op; usedShared = true }
                if (sh && !hasEd && !ed && sh.ed) { ed = sh.ed; usedShared = true }
                if (usedShared && from === "AniSkip" && !found.op.length && !found.ed.length) from = "community database"
            }
            // marks made by hand in an earlier episode of this anime (when "keep my marks" is on)
            if (settings.persist && ((!hasOp && !op) || (!hasEd && !ed))) {
                try {
                    const man = manualOf(media)
                    let used = false
                    if (!hasOp && !op && man.op) { op = { startTime: man.op.startTime, endTime: man.op.endTime }; used = true }
                    if (!hasEd && !ed && man.ed) { ed = { startTime: man.ed.startTime, endTime: man.ed.endTime }; used = true }
                    if (used && !found.op.length && !found.ed.length) from = "your saved marks"
                }
                catch (e) {}
            }
            if (!op && !ed) {
                try { ctx.videoCore.showMessage("Find Anime Songs: no skip times found for this episode (AniSkip, Open Anime Timestamps and your Songs database)", 3500) } catch (e) {}
                return
            }
            try {
                if (op) addWindow("op", op)
                if (ed) addWindow("ed", ed)
            } catch (e) {}
            ctx.videoCore.setSkipData({
                op: op ? { interval: op } : man0.op ? { interval: man0.op } : (current && current.op) || (have.op ? { interval: have.op } : null),
                ed: ed ? { interval: ed } : man0.ed ? { interval: man0.ed } : (current && current.ed) || (have.ed ? { interval: have.ed } : null),
            })
            const parts = []
            if (from === "Songs database") { op = op && { startTime: op.startTime, endTime: op.endTime }; ed = ed && { startTime: ed.startTime, endTime: ed.endTime } }
            if (op) parts.push("OP " + mmss(op.startTime) + "-" + mmss(op.endTime))
            if (ed) parts.push("ED " + mmss(ed.startTime) + "-" + mmss(ed.endTime))
            try { ctx.videoCore.showMessage("Skip times found (" + from + "): " + parts.join(", "), 3000) } catch (e) {}
        }

        // ------------------------------------------------------------ the button on the anime page
        const page = ctx.state({ pathname: "/", id: 0 })
        const currentId = () => { const p = page.get(); return p.pathname === "/entry" ? p.id : 0 }

        const ICON_NOTE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'
        const CSS = "<style>"
            + "[data-fop-bar]{position:relative;display:inline-flex}[data-fop-bar] .fop-menu{display:none!important}"
            + ".fop-btn{display:inline-flex;align-items:center;gap:.45rem;height:2.5rem;padding:0 .9rem;border-radius:.5rem;cursor:pointer;user-select:none;font-weight:600;font-size:.9rem;color:#fff;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.12)}"
            + ".fop-btn:hover{background:rgba(255,255,255,.2)}.fop-btn.fop-dim{color:rgba(255,255,255,.5)}"
            + "[data-fop-host]{position:fixed;z-index:2147483000;width:23rem;max-width:92vw;overflow-y:auto;overflow-x:hidden;padding:.4rem;border-radius:.75rem;opacity:1;background:#0c0c10;border:1px solid rgba(255,255,255,.18);box-shadow:0 12px 40px rgba(0,0,0,.7);color:#fff;font:14px/1.4 Inter,system-ui,sans-serif}"
            + ".fop-row{display:flex;gap:.6rem;align-items:center;justify-content:space-between;padding:.55rem .6rem;border-radius:.5rem;cursor:pointer}"
            + ".fop-row:hover{background:rgba(255,255,255,.08)}.fop-row.fop-now{background:rgba(34,197,94,.14)}"
            + ".fop-t{font-weight:600;font-size:.9rem;color:#fff;line-height:1.25}"
            + ".fop-s{font-size:.75rem;color:rgba(255,255,255,.6);margin-top:.15rem}"
            + ".fop-tag{flex:none;font-size:.7rem;font-weight:700;padding:.15rem .5rem;border-radius:9999px;background:rgba(239,68,68,.3);color:#fca5a5}"
            + ".fop-tag.fop-e{background:rgba(97,82,223,.35);color:#c4b9ff}"
            + ".fop-yt{flex:none;font-size:.72rem;color:rgba(255,255,255,.55);text-decoration:underline}"
            + ".fop-hide{font-size:.68rem;color:rgba(255,255,255,.45);cursor:pointer;padding:0 .2rem}.fop-hide:hover{color:#fca5a5;text-decoration:underline}.fop-sep{height:1px;background:rgba(255,255,255,.1);margin:.3rem 0}"
            + ".fop-act{padding:.5rem .6rem;border-radius:.5rem;cursor:pointer;font-size:.8rem;color:rgba(255,255,255,.75)}.fop-act:hover{background:rgba(255,255,255,.08);color:#fff}"
            + ".fop-pick{display:flex;flex-wrap:wrap;gap:.3rem;align-items:center;padding:.4rem .6rem;font-size:.75rem;color:rgba(255,255,255,.6)}"
            + ".fop-chip{padding:.2rem .55rem;border:1px solid rgba(255,255,255,.25);border-radius:3px;cursor:pointer;color:rgba(255,255,255,.85)}.fop-chip:hover{background:rgba(255,255,255,.1)}.fop-chip.fop-on{border-color:#fff;color:#fff;background:rgba(255,255,255,.14);font-weight:600}.fop-chip.fop-none{opacity:.45}"
            + ".fop-warn{padding:.6rem;font-size:.78rem;color:#fbbf24}.fop-err{padding:.6rem;font-size:.78rem;color:#f87171}"
            + "</style>"

        const yt = (t, anime) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(ytQuery(t.title, t.artist, anime))
        const inRanges = (t, ep) => ep > 0 && (t.ranges || []).some((r) => ep >= r[0] && ep <= r[1])

        function barHtml(id) {
            const s = states[id] || { status: "loading", title: "" }
            const ep = s.episode || 0
            const makeBody = (kind) => {
            let body = ""
            if (s.status === "nomal") body = "<div class=\"fop-warn\">AniList has no MyAnimeList id for this anime, so its songs can't be looked up.</div>"
            else if (s.status === "loading") body = "<div class=\"fop-s\" style=\"padding:.6rem\">Loading the openings and endings...</div>"
            else if (s.status === "error") body = "<div class=\"fop-err\">Could not load the songs: " + esc(s.error) + "</div><div class=\"fop-act\" data-fop-act=\"retry\" data-fop-arg=\"" + id + "\">Try again</div>"
            else if (s.data) {
                const rows = []
                const one = (t) => {
                    const sub = [t.artist, (settings.showEps && t.ranges && t.ranges.length) ? "eps " + t.ranges.map((r) => r[0] === r[1] ? r[0] : r[0] + "-" + r[1]).join(", ") : "", t.src ? "from " + t.src : ""].filter((x) => x).join(" | ")
                    return "<div class=\"fop-row" + (inRanges(t, ep) ? " fop-now" : "") + "\" data-fop-act=\"yt\" data-fop-arg=\"" + esc(t.link || yt(t, shortName(s.names, s.title))) + "\" title=\"" + (t.link ? "Open the video" : "Search it on YouTube") + "\"><div><div class=\"fop-t\">" + esc(t.title || "Unknown title") + "</div>"
                        + (sub ? "<div class=\"fop-s\">" + esc(sub) + "</div>" : "") + "</div><div style=\"display:flex;flex-direction:column;align-items:flex-end;gap:.25rem\"><span class=\"fop-tag" + (t.label.indexOf("ED") === 0 ? " fop-e" : "") + "\">" + esc(t.label) + "</span><span class=\"fop-yt\">" + (t.link ? "Video" : "Search") + "</span><span class=\"fop-hide\" data-fop-act=\"hide\" data-fop-arg=\"" + id + "|" + esc(songKey(t)) + "\" title=\"Hide this song for this anime\">Hide</span></div></div>"
                }
                const v = shown(id, s)
                if (kind !== "ed") v.op.forEach((t) => rows.push(one(t)))
                if (kind !== "op") v.ed.forEach((t) => rows.push(one(t)))
                if (s.linkProblem && rows.length && !rows.some((r) => r.indexOf("Open the video") > -1)) rows.push("<div class=\"fop-s\" style=\"padding:.4rem .6rem\">Could not look the videos up (" + esc(s.linkProblem.slice(0, 160)) + "), so the rows open a YouTube search.</div>")
                body = rows.length ? rows.join("") : "<div class=\"fop-s\" style=\"padding:.6rem\">" + (v.hidden ? "Every song of this anime is hidden." : "No openings or endings are listed for this anime.") + "</div>"
                body += "<div class=\"fop-sep\"></div>"
                {
                    const have = (s.data && s.data.bySite) || {}
                    const chip = (key, label, on) => "<span class=\"fop-chip" + (on ? " fop-on" : "") + ((key && !have[key] && s.noSite && s.noSite[key]) ? " fop-none" : "") + "\" data-fop-act=\"pick\" data-fop-arg=\"" + id + "|" + key + "\" title=\"" + (key && !have[key] ? "Look it up" : "Show this list") + "\">" + label + "</span>"
                    body += "<div class=\"fop-pick\">Songs from:" + chip("", "Best", !v.pick) + PICK_ORDER.map((k) => chip(k, SITE_LABEL[k], v.pick === k)).join("") + "</div>"
                    if (s.pickNote) body += "<div class=\"fop-s\" style=\"padding:0 .6rem .4rem\">" + esc(s.pickNote) + "</div>"
                }
                if (v.hidden) body += "<div class=\"fop-act\" data-fop-act=\"unhide\" data-fop-arg=\"" + id + "\">Show the " + v.hidden + " hidden song" + (v.hidden === 1 ? "" : "s") + "</div>"
                if (s.skip && (s.skip.op.length || s.skip.ed.length)) {
                    const bits = []
                    if (kind !== "ed") s.skip.op.forEach((x) => bits.push("OP " + mmss(x.startTime) + "-" + mmss(x.endTime)))
                    if (kind !== "op") s.skip.ed.forEach((x) => bits.push("ED " + mmss(x.startTime) + "-" + mmss(x.endTime)))
                    body += "<div class=\"fop-s\" style=\"padding:.4rem .6rem\">Skip times for episode " + ep + ": " + esc(bits.join("   ")) + "</div>"
                }
            }
            return body
            }
            const dim = s.status === "nomal" || s.status === "error"
            const btn = (k, label, title) => "<div class=\"fop-btn" + (dim ? " fop-dim" : "") + "\" data-fop-act=\"menu\" data-fop-arg=\"" + k + "\" title=\"" + title + "\">" + ICON_NOTE + "<span>" + label + "</span></div>"
            const menu = (k) => "<div class=\"fop-menu\" data-kind=\"" + k + "\">" + makeBody(k) + "</div>"
            if (!settings.split) return CSS + btn("all", "OP / ED", "Openings and endings") + menu("all")
            // two buttons: one for the openings, one for the endings (each can be switched off in the tray)
            return CSS + (settings.showOp ? btn("op", "OP", "Openings") : "") + (settings.showEd ? btn("ed", "ED", "Endings") : "")
                + (settings.showOp ? menu("op") : "") + (settings.showEd ? menu("ed") : "")
        }

        let lastSig = ""
        let rendering = false
        let renderStarted = 0
        let renderAgain = false
        let rowTries = 0
        async function drawBarInner(id, force) {
            const row = await soft(ctx.dom.queryOne(ROW), 3000)
            if (row === TIMEOUT) return
            if (!row) {
                if (rowTries < 25) { rowTries++; ctx.setTimeout(() => scheduleBar(0, false), 600) }
                return
            }
            rowTries = 0
            let bar = await soft(ctx.dom.queryOne(BAR), 3000)
            if (bar === TIMEOUT) return
            if (!settings.button) {
                if (bar) { bar.remove(); lastSig = "" }
                return
            }
            ensure(id, null, 0)
            const html = barHtml(id)
            if (bar && !force && html === lastSig) return
            lastSig = html
            if (!bar) {
                bar = await ctx.dom.createElement("div")
                bar.setAttribute("data-fop-bar", "")
                row.append(bar)
            }
            bar.setInnerHTML(html)
        }
        async function drawBar(force) {
            const id = currentId()
            if (!id) return
            if (rendering && Date.now() - renderStarted > 5000) rendering = false
            if (rendering) { renderAgain = true; return }
            rendering = true
            renderStarted = Date.now()
            await drawBarInner(id, force).catch((e) => { console.warn("Find Anime Songs: could not draw the button", e) })
            rendering = false
            if (renderAgain) { renderAgain = false; ctx.setTimeout(() => drawBar(false), 150) }
        }
        let barTimer = null
        function scheduleBar(delay, force) {
            if (barTimer) return
            barTimer = ctx.setTimeout(() => { barTimer = null; drawBar(!!force) }, delay)
        }

        // ------------------------------------------------------------ the page script (clicks are handled in the page, instantly)
        function fopClient() {
            var VERSION = "9"
            if (window.__fopClient === VERSION) return
            if (typeof window.__fopDispose === "function") { try { window.__fopDispose() } catch (e) {} }
            window.__fopClient = VERSION
            var counter = 0
            function send(act, arg) {
                var b = document.querySelector("[data-fop-bridge]")
                if (!b) return
                counter++
                b.setAttribute("data-act", act)
                b.setAttribute("data-arg", String(arg || ""))
                b.setAttribute("data-seq", String(Date.now()) + "-" + counter)
                b.click()
            }
            // The menu is drawn on the page itself (not inside the app's button row), so the app redrawing that row can never
            // close it, nothing is drawn over it, and it is fully opaque. It stays open until you click outside it.
            var wantOpen = false
            var openKind = "all"
            var openHref = ""
            var host = null
            var lastHtml = ""
            var lastRect = null
            function closeMenus() {
                wantOpen = false
                if (host) host.style.display = "none"
            }
            function placeMenus() {
                if (!wantOpen) { if (host && host.style.display !== "none") host.style.display = "none"; return }
                if (location.href !== openHref) { closeMenus(); return }
                var bar = document.querySelector("[data-fop-bar]")
                if (!host || !host.isConnected) {
                    host = document.createElement("div")
                    host.setAttribute("data-fop-host", "")
                    document.body.appendChild(host)
                    lastHtml = ""
                }
                if (bar) {
                    var css = bar.querySelector("style")
                    if (css && !document.querySelector("style[data-fop-css]")) {
                        var st = document.createElement("style")
                        st.setAttribute("data-fop-css", "")
                        st.textContent = css.textContent
                        document.head.appendChild(st)
                    }
                    var m = bar.querySelector(".fop-menu[data-kind=\"" + openKind + "\"]")
                    if (m && m.innerHTML !== lastHtml) {
                        var keep = host.scrollTop
                        lastHtml = m.innerHTML
                        host.innerHTML = lastHtml
                        host.scrollTop = keep
                    }
                    var anchor = bar.querySelector("[data-fop-act=\"menu\"][data-fop-arg=\"" + openKind + "\"]") || bar
                    var r = anchor.getBoundingClientRect()
                    lastRect = { left: r.left, top: r.top, bottom: r.bottom }
                }
                if (!lastRect) return
                host.style.display = "block"
                var width = host.offsetWidth || 368
                var above = lastRect.top - 16
                var below = window.innerHeight - lastRect.bottom - 16
                var need = host.scrollHeight + 8
                var up = need <= above || above >= below
                var room = Math.max(120, Math.floor(up ? above : below))
                host.style.maxHeight = room + "px"
                host.style.left = Math.max(8, Math.min(lastRect.left, window.innerWidth - width - 8)) + "px"
                if (up) { host.style.top = "auto"; host.style.bottom = Math.round(window.innerHeight - lastRect.top + 8) + "px" }
                else { host.style.bottom = "auto"; host.style.top = Math.round(lastRect.bottom + 8) + "px" }
            }
            function onClick(e) {
                // the plugin's own messages are clicks on the hidden bridge: they must never count as "a click outside the menu"
                if (e.target && e.target.closest && e.target.closest("[data-fop-bridge]")) return
                var t = e.target && e.target.closest ? e.target.closest("[data-fop-act]") : null
                if (!t) {
                    if (!(e.target && e.target.closest && e.target.closest("[data-fop-bar],[data-fop-host]"))) closeMenus()
                    return
                }
                e.preventDefault()
                e.stopPropagation()
                var act = t.getAttribute("data-fop-act")
                var arg = t.getAttribute("data-fop-arg") || ""
                if (act === "menu") {
                    var kind = arg || "all"
                    if (wantOpen && openKind === kind) closeMenus()
                    else { wantOpen = true; openKind = kind; lastHtml = ""; lastRect = null; openHref = location.href; placeMenus() }
                    return
                }
                if (act === "yt") { window.open(arg, "_blank", "noopener"); return }
                send(act, arg)
            }
            document.addEventListener("click", onClick, true)
            // requests from the plugin that the page makes itself
            var lastReq = ""
            function poll() {
                var b = document.querySelector("[data-fop-bridge]")
                if (!b) return
                var r = b.getAttribute("data-req")
                if (!r || r === lastReq) return
                lastReq = r
                var q
                try { q = JSON.parse(r) } catch (e) { return }
                fetch(q.url, { headers: { "Accept": "application/json" } }).then(function (res) {
                    return res.text().then(function (t) { return { status: res.status, body: t } })
                }).catch(function (e) {
                    return { status: 0, body: String(e) }
                }).then(function (o) {
                    b.setAttribute("data-result", JSON.stringify({ id: q.id, status: o.status, body: o.body }))
                    send("fetched", q.id)
                })
            }
            // links the plugin wants opened (the Songs database page cannot open links itself)
            var lastOpen = ""
            function pollOpen() {
                var b = document.querySelector("[data-fop-bridge]")
                if (!b) return
                var u = b.getAttribute("data-open")
                if (!u || u === lastOpen) return
                lastOpen = u
                b.removeAttribute("data-open")
                if (/^https:\/\/www\.youtube\.com\//.test(u)) window.open(u, "_blank", "noopener")
                lastOpen = ""
            }
            // ---- marking by hand: hotkeys, the seek bar, and the Preferences tab
            var FM = null
            var fmRaw = ""
            var armed = ""
            var swallowUntil = 0
            var fmForm = { opS: "", opE: "", edS: "", edE: "", opN: "", edN: "", key: "" }
            var chForm = {}
            var chSel = 0
            var chAsk = null
            var fmStyle = document.createElement("style")
            fmStyle.textContent = "html[data-fop-armed] [data-vc-element=\"time-range\"]{outline:2px solid #f59e0b!important;outline-offset:3px;border-radius:.4rem;cursor:crosshair!important}"
            document.head.appendChild(fmStyle)
            function fmRead() {
                try {
                    var b = document.querySelector("[data-fop-bridge]")
                    var raw = b ? b.getAttribute("data-fm") || "" : ""
                    if (raw === fmRaw) return false
                    fmRaw = raw
                    FM = raw ? JSON.parse(raw) : null
                    if (FM && FM.ch) ["op", "ed", "ignore", "builtin"].forEach(function (k) { if (chForm[k] === FM.ch[k]) delete chForm[k] })
                    return true
                } catch (e) { return false }
            }
            function fmVideo() { return document.querySelector("video[data-vc-element=\"video\"]") }
            function fmMmss(x) { x = Math.round(x); return Math.floor(x / 60) + ":" + ("0" + (x % 60)).slice(-2) }
            function setArmed(k) {
                armed = k
                if (k) document.documentElement.setAttribute("data-fop-armed", k)
                else document.documentElement.removeAttribute("data-fop-armed")
            }
            function fmMark(kind, t) { send("mark", JSON.stringify({ kind: kind, t: Math.round(t * 10) / 10 })) }
            function fmKey(e) {
                try {
                    if (!FM || e.ctrlKey || e.altKey || e.metaKey) return
                    var t = e.target
                    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return
                    var k = String(e.key || "").toLowerCase()
                    var kind = k === FM.keyOp ? "op" : k === FM.keyEd ? "ed" : ""
                    if (!kind) return
                    var v = fmVideo()
                    if (!v) return
                    e.preventDefault()
                    e.stopPropagation()
                    if (e.repeat) return
                    if (e.shiftKey) { setArmed(armed === kind ? "" : kind); send("arm", armed || "off"); return }
                    setArmed("")
                    fmMark(kind, v.currentTime)
                } catch (er) {}
            }
            function fmPointer(e) {
                if (!armed && Date.now() > swallowUntil) return
                var tr = e.target && e.target.closest ? e.target.closest("[data-vc-element=\"time-range\"]") : null
                if (!tr) return
                e.preventDefault()
                e.stopPropagation()
                if (!armed || e.type !== "pointerdown") return
                var v = fmVideo()
                if (!v || !(v.duration > 0)) return
                var r = tr.getBoundingClientRect()
                var f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
                var kind = armed
                setArmed("")
                swallowUntil = Date.now() + 700
                send("arm", "off")
                fmMark(kind, f * v.duration)
            }
            document.addEventListener("keydown", fmKey, true)
            var PTR = ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]
            PTR.forEach(function (n) { document.addEventListener(n, fmPointer, true) })

            function fmEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] }) }
            var KEYS = ["o", "u", "l", "g", "y", "x", "c", "v", "t", "r", "w"]
            function fmIv(x) { return x ? fmMmss(x.s) + " - " + fmMmss(x.e) : "" }
            function chList(t) { return String(t || "").split(/[,;\n]+/).map(function (x) { return x.trim() }).filter(function (x) { return x }) }
            function chHas(t, name) { var n = String(name).toLowerCase(); return chList(t).some(function (x) { return x.toLowerCase() === n }) }
            function chVal(k) { return chForm[k] !== undefined ? chForm[k] : (FM && FM.ch ? FM.ch[k] : "") }
            function chSend() { send("chnames", JSON.stringify({ op: chVal("op"), ed: chVal("ed"), ignore: chVal("ignore"), builtin: chVal("builtin") !== false })) }
            // the name goes into one list and leaves the others
            function chMove(name, to) {
                ["op", "ed", "ignore"].forEach(function (k) {
                    var l = chList(chVal(k)).filter(function (x) { return x.toLowerCase() !== name.toLowerCase() })
                    if (k === to) l.push(name)
                    chForm[k] = l.join(", ")
                })
            }
            var CH_WORD = { op: "opening", ed: "ending", ignore: "ignore" }
            function chSection(box, btn, dim) {
                if (!FM.ch) return ""
                var card = "display:flex;flex-direction:column;gap:.5rem;padding:.7rem .9rem;border:1px solid rgba(255,255,255,.1);border-radius:.7rem;background:rgba(255,255,255,.03)"
                var h = "<div style=\"" + card + "\"><div style=\"font-weight:600;color:#e4e4e7\">Video chapter names</div>"
                h += "<div style=\"" + dim + "\">The opening and ending are read from the chapters inside the video file. A chapter counts when its name contains one of these names as a whole word (separate them with commas). Your names are used before the built-in ones.</div>"
                var rows = [["op", "Opening names"], ["ed", "Ending names"], ["ignore", "Names to ignore"]]
                rows.forEach(function (r) {
                    h += "<div style=\"display:flex;gap:.5rem;align-items:center;flex-wrap:wrap\"><span style=\"min-width:8.5rem\">" + r[1] + "</span><input type=\"text\" data-fm-ch=\"" + r[0] + "\" value=\"" + fmEsc(chVal(r[0])) + "\" style=\"" + box + "flex:1;min-width:12rem\"><button type=\"button\" data-fm-chdef=\"" + r[0] + "\" style=\"" + btn + "padding:.3rem .6rem\">Default</button></div>"
                })
                h += "<label style=\"display:flex;gap:.5rem;align-items:center;cursor:pointer\"><input type=\"checkbox\" data-fm-chbuilt" + (chVal("builtin") !== false ? " checked" : "") + "> Also use the built-in names (OP, Opening, ED, Ending, Intro, Credits and words in other languages)</label>"
                var cs = FM.chapters || []
                if (chSel >= cs.length) chSel = 0
                h += "<div style=\"font-weight:600;color:#e4e4e7;margin-top:.3rem\">Chapters of this episode</div>"
                if (!cs.length) h += "<div style=\"" + dim + "\">" + (FM.title ? "This video has no chapters." : "Play an episode, then open this tab to see its chapters.") + "</div>"
                else {
                    h += "<select data-fm-chsel style=\"" + box + "\">" + cs.map(function (c, i) { return "<option value=\"" + i + "\"" + (i === chSel ? " selected" : "") + ">" + fmMmss(c.s) + " - " + fmMmss(c.e) + "  " + fmEsc(c.n) + (c.i ? "  [ignored]" : c.k === "op" ? "  [opening]" : c.k === "ed" ? "  [ending]" : "") + "</option>" }).join("") + "</select>"
                    var nm = cs[chSel].n
                    var off = "opacity:.4;cursor:not-allowed;"
                    h += "<div style=\"display:flex;gap:.5rem;flex-wrap:wrap\">"
                    ;[["op", "Add as opening"], ["ed", "Add as ending"], ["ignore", "Ignore"]].forEach(function (b) {
                        var dis = chHas(chVal(b[0]), nm)
                        h += "<button type=\"button\" data-fm-chadd=\"" + b[0] + "\"" + (dis ? " disabled" : "") + " style=\"" + btn + "padding:.3rem .7rem;" + (dis ? off : "") + "\">" + b[1] + "</button>"
                    })
                    h += "</div>"
                    if (chAsk) h += "<div style=\"padding:.6rem .8rem;border:1px solid rgba(255,200,80,.5);border-radius:.6rem;background:rgba(255,200,80,.08)\">" + fmEsc(chAsk.msg) + "<div style=\"display:flex;gap:.5rem;margin-top:.5rem\"><button type=\"button\" data-fm-chyes style=\"" + btn + "padding:.3rem .7rem\">Continue</button><button type=\"button\" data-fm-chno style=\"" + btn + "padding:.3rem .7rem\">Cancel</button></div></div>"
                }
                return h + "</div>"
            }
            function fmDraw(p, force) {
                var changed = fmRead()
                if (!changed && !force) return
                if (!force && p.contains(document.activeElement) && (document.activeElement.tagName === "SELECT" || (document.activeElement.tagName === "INPUT" && document.activeElement.type === "text"))) return
                if (FM && fmForm.key !== FM.epKey) {
                    fmForm = { opS: FM.saved.op ? fmMmss(FM.saved.op.s) : "", opE: FM.saved.op ? fmMmss(FM.saved.op.e) : "", edS: FM.saved.ed ? fmMmss(FM.saved.ed.s) : "", edE: FM.saved.ed ? fmMmss(FM.saved.ed.e) : "", opN: (FM.saved.op && FM.saved.op.n) || (FM.names && FM.names.op) || "Opening", edN: (FM.saved.ed && FM.saved.ed.n) || (FM.names && FM.names.ed) || "Ending", key: FM.epKey }
                    chSel = 0
                }
                var box = "background:#000;color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:.5rem;padding:.4rem .6rem;font:inherit;"
                var btn = "padding:.4rem .9rem;border-radius:.6rem;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.06);color:#fff;font-weight:600;cursor:pointer;"
                var dim = "font-size:.78rem;color:#a1a1aa;"
                var h = "<div style=\"font-weight:600;color:#e4e4e7\">Find Anime Songs: mark the opening and ending</div>"
                if (!FM || !FM.title) h += "<div style=\"" + dim + "\">Play an episode, then open this tab.</div>"
                else h += "<div style=\"" + dim + "\">" + fmEsc(FM.title) + " - episode " + FM.ep + "</div>"
                h += "<label style=\"display:flex;gap:.6rem;align-items:flex-start;cursor:pointer\"><input type=\"checkbox\" data-fm-persist" + (FM && FM.persist ? " checked" : "") + " style=\"margin-top:.2rem\"><span><span style=\"font-weight:600;color:#e4e4e7\">Keep my marks for the next episodes</span><br><span style=\"" + dim + "\">On: the opening and ending you mark are used again in the other episodes of this anime when no source has times. Off: they are cleared at every episode.</span></span></label>"
                if (FM) {
                    function sel(name, cur) { return "<select data-fm-" + name + " style=\"" + box + "\">" + KEYS.map(function (k) { return "<option value=\"" + k + "\"" + (k === cur ? " selected" : "") + ">" + k.toUpperCase() + "</option>" }).join("") + "</select>" }
                    h += "<div style=\"display:flex;gap:1rem;flex-wrap:wrap;align-items:center\"><span>Opening key " + sel("keyop", FM.keyOp) + "</span><span>Ending key " + sel("keyed", FM.keyEd) + "</span></div>"
                    h += "<div style=\"" + dim + "\">In the player, press the key at the start of the opening and again at its end. Shift + the key instead lets you click on the seek bar where it starts, then where it ends.</div>"
                    ;["op", "ed"].forEach(function (k) {
                        var name = k === "op" ? "Opening" : "Ending"
                        if (FM.saved[k] && FM.saved[k].n) name = FM.saved[k].n
                        var m = FM.marks[k]
                        var st = FM.saved[k] ? "saved " + fmIv(FM.saved[k]) : m.s !== null ? "start at " + fmMmss(m.s) + ", waiting for the end" : "not marked"
                        var d = FM.def[k] ? " | kept for next episodes: " + fmIv(FM.def[k]) : ""
                        h += "<div style=\"display:flex;flex-direction:column;gap:.35rem;padding:.7rem .9rem;border:1px solid rgba(255,255,255,.1);border-radius:.7rem;background:rgba(255,255,255,.03)\"><div style=\"font-weight:600;color:#e4e4e7\">" + fmEsc(name) + " <span style=\"" + dim + "font-weight:400\">" + fmEsc(st + d) + "</span></div>"
                            + "<div style=\"display:flex;gap:.5rem;align-items:center;flex-wrap:wrap\">Start <input type=\"text\" data-fm-in=\"" + k + "S\" value=\"" + fmEsc(fmForm[k + "S"]) + "\" placeholder=\"1:23\" style=\"" + box + "width:5rem\"><button type=\"button\" data-fm-now=\"" + k + "S\" style=\"" + btn + "padding:.3rem .6rem\">Now</button>"
                            + " End <input type=\"text\" data-fm-in=\"" + k + "E\" value=\"" + fmEsc(fmForm[k + "E"]) + "\" placeholder=\"2:53\" style=\"" + box + "width:5rem\"><button type=\"button\" data-fm-now=\"" + k + "E\" style=\"" + btn + "padding:.3rem .6rem\">Now</button></div>"
                            + "<div style=\"display:flex;gap:.5rem;align-items:center;flex-wrap:wrap\">Chapter name <input type=\"text\" data-fm-in=\"" + k + "N\" value=\"" + fmEsc(fmForm[k + "N"]) + "\" placeholder=\"" + name + "\" style=\"" + box + "width:11rem\"><button type=\"button\" data-fm-namedef=\"" + k + "\" style=\"" + btn + "padding:.3rem .6rem\">Default</button></div></div>"
                    })
                    h += "<div style=\"display:flex;gap:.6rem;flex-wrap:wrap\"><button type=\"button\" data-fm-save style=\"" + btn + "background:#6152df\">Save for this episode</button><button type=\"button\" data-fm-clear style=\"" + btn + "\">Clear my marks</button></div>"
                    if (FM.msg) h += "<div style=\"font-size:.85rem;color:#4ade80\">" + fmEsc(FM.msg) + "</div>"
                    h += "<div style=\"" + dim + "\">Times are typed as minutes:seconds (1:23) or seconds (83).</div>"
                    h += chSection(box, btn, dim)
                }
                p.innerHTML = h
                function prefs() {
                    var c = p.querySelector("[data-fm-persist]"), a = p.querySelector("[data-fm-keyop]"), b = p.querySelector("[data-fm-keyed]")
                    send("pref", JSON.stringify({ persist: c ? c.checked : true, keyOp: a ? a.value : "o", keyEd: b ? b.value : "u", nameOp: fmForm.opN === "Opening" ? "" : fmForm.opN, nameEd: fmForm.edN === "Ending" ? "" : fmForm.edN }))
                }
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-persist],[data-fm-keyop],[data-fm-keyed]"), function (el) { el.addEventListener("change", prefs) })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-in]"), function (el) { el.addEventListener("input", function () { fmForm[el.getAttribute("data-fm-in")] = el.value }) })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-now]"), function (el) {
                    el.addEventListener("click", function () {
                        var v = fmVideo(), key = el.getAttribute("data-fm-now")
                        if (!v) return
                        fmForm[key] = fmMmss(v.currentTime)
                        var i = p.querySelector("[data-fm-in=\"" + key + "\"]")
                        if (i) i.value = fmForm[key]
                    })
                })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-ch]"), function (el) {
                    el.addEventListener("input", function () { chForm[el.getAttribute("data-fm-ch")] = el.value })
                    el.addEventListener("change", function () { chForm[el.getAttribute("data-fm-ch")] = el.value; chSend() })
                })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-chdef]"), function (el) {
                    el.addEventListener("click", function () { var k = el.getAttribute("data-fm-chdef"); chForm[k] = FM.chd[k]; send("chdefault", k); fmDraw(p, true) })
                })
                var cb = p.querySelector("[data-fm-chbuilt]")
                if (cb) cb.addEventListener("change", function () { chForm.builtin = cb.checked; chSend() })
                var cse = p.querySelector("[data-fm-chsel]")
                if (cse) cse.addEventListener("change", function () { chSel = Number(cse.value) || 0; chAsk = null; fmDraw(p, true) })
                var cyes = p.querySelector("[data-fm-chyes]"), cno = p.querySelector("[data-fm-chno]")
                if (cyes) cyes.addEventListener("click", function () { var a = chAsk; chAsk = null; if (a) { chMove(a.name, a.to); send("chadd", JSON.stringify({ name: a.name, to: a.to })) } fmDraw(p, true) })
                if (cno) cno.addEventListener("click", function () { chAsk = null; fmDraw(p, true) })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-chadd]"), function (el) {
                    el.addEventListener("click", function () {
                        var to = el.getAttribute("data-fm-chadd"), c = (FM.chapters || [])[chSel]
                        if (!c) return
                        var name = c.n, where = chHas(chVal("op"), name) ? "opening" : chHas(chVal("ed"), name) ? "ending" : chHas(chVal("ignore"), name) ? "ignore" : ""
                        if (where && where !== to) {
                            var msg = to === "ignore"
                                ? "\"" + name + "\" is already in the " + where + " names list. Ignoring it will remove it from that list and put it in the ignore list. Continue?"
                                : "\"" + name + "\" is already in the " + (where === "ignore" ? "ignore" : where + " names") + " list. Adding it as " + CH_WORD[to] + " will remove it from there. Continue?"
                            chAsk = { name: name, to: to, msg: msg }
                            fmDraw(p, true)
                            return
                        }
                        chMove(name, to)
                        send("chadd", JSON.stringify({ name: name, to: to }))
                        fmDraw(p, true)
                    })
                })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-namedef]"), function (el) {
                    el.addEventListener("click", function () {
                        var k = el.getAttribute("data-fm-namedef")
                        fmForm[k + "N"] = k === "op" ? "Opening" : "Ending"
                        prefs(); fmDraw(p, true)
                    })
                })
                Array.prototype.forEach.call(p.querySelectorAll("[data-fm-in$=\"N\"]"), function (el) { el.addEventListener("change", prefs) })
                var sv = p.querySelector("[data-fm-save]")
                if (sv) sv.addEventListener("click", function () { send("manual", JSON.stringify({ opS: fmForm.opS, opE: fmForm.opE, edS: fmForm.edS, edE: fmForm.edE, opN: fmForm.opN === "Opening" ? "" : fmForm.opN, edN: fmForm.edN === "Ending" ? "" : fmForm.edN })) })
                var cl = p.querySelector("[data-fm-clear]")
                if (cl) cl.addEventListener("click", function () { fmForm.key = ""; send("clearmarks", "") })
            }
            function fmPanel() {
                var p = document.createElement("div")
                p.setAttribute("data-fop-panel", "")
                p.style.cssText = "display:flex;flex-direction:column;gap:.7rem;margin-top:1rem;max-width:42rem"
                fmDraw(p, true)
                return p
            }
            function fmTabs() {
                try {
                    var list = document.querySelector("[role=dialog] [role=tablist]")
                    if (!list || list.textContent.indexOf("Keyboard Shortcuts") < 0 || list.querySelector("[data-fop-tab]")) return
                    var base = list.querySelector("[role=tab]:not([data-sub-tab]):not([data-ept-tab]):not([data-fop-tab])")
                    if (!base) return
                    var tab = base.cloneNode(true)
                    Array.prototype.slice.call(tab.attributes).forEach(function (a) { if (/^data-[a-z]+-tab$/.test(a.name)) tab.removeAttribute(a.name) })
                    tab.setAttribute("data-fop-tab", "")
                    tab.removeAttribute("id"); tab.removeAttribute("aria-controls")
                    tab.setAttribute("data-state", "inactive"); tab.setAttribute("aria-selected", "false")
                    tab.textContent = "Find Anime Songs"
                    list.appendChild(tab)
                    var hidden = null
                    function close() {
                        var pn = document.querySelector("[data-fop-panel]")
                        if (pn) pn.remove()
                        if (hidden) { hidden.style.display = ""; hidden = null }
                        tab.setAttribute("data-state", "inactive"); tab.setAttribute("aria-selected", "false")
                    }
                    list.addEventListener("mousedown", function (e) { if (!e.target.closest("[data-fop-tab]")) close() }, true)
                    tab.addEventListener("click", function (e) {
                        e.preventDefault(); e.stopPropagation()
                        if (document.querySelector("[data-fop-panel]")) return
                        Array.prototype.forEach.call(list.querySelectorAll("[role=tab]"), function (t) { if (t !== tab) { t.setAttribute("data-state", "inactive"); t.setAttribute("aria-selected", "false") } })
                        tab.setAttribute("data-state", "active"); tab.setAttribute("aria-selected", "true")
                        var curP = list.parentElement.querySelector("[role=tabpanel]:not([hidden])")
                        if (curP) { curP.style.display = "none"; hidden = curP }
                        fmRaw = ""
                        list.insertAdjacentElement("afterend", fmPanel())
                    })
                } catch (e) {}
            }
            var fmTabTimer = setInterval(fmTabs, 600)
            var fmDrawTimer = setInterval(function () { fmRead(); var p = document.querySelector("[data-fop-panel]"); if (p) fmDraw(p, false) }, 500)
            var fmReadTimer = setInterval(fmRead, 700)

            var pollTimer = setInterval(function () { poll(); pollOpen() }, 300)
            var openTimer = setInterval(placeMenus, 120)
            window.__fopDispose = function () { clearInterval(fmTabTimer); clearInterval(fmDrawTimer); clearInterval(fmReadTimer); document.removeEventListener("keydown", fmKey, true); PTR.forEach(function (n) { document.removeEventListener(n, fmPointer, true) }); fmStyle.remove(); setArmed(""); Array.prototype.forEach.call(document.querySelectorAll("[data-fop-tab],[data-fop-panel]"), function (x) { x.remove() }); clearInterval(pollTimer); clearInterval(openTimer); if (host) host.remove(); Array.prototype.forEach.call(document.querySelectorAll("style[data-fop-css]"), function (x) { x.remove() }); document.removeEventListener("click", onClick, true); window.__fopClient = null }
        }

        let setupRunning = false
        let setupStarted = 0
        async function setup() {
            if (setupRunning && Date.now() - setupStarted > 10000) setupRunning = false
            if (setupRunning) return
            setupRunning = true
            setupStarted = Date.now()
            try {
                const have = await soft(ctx.dom.queryOne(BRIDGE), 4000)
                if (!have) {
                const bridge = await ctx.dom.createElement("div")
                bridge.setAttribute("data-fop-bridge", "")
                bridge.setCssText("display:none")
                ctx.dom.asElement(bridge.id).addEventListener("click", () => {
                    bridgeClick().catch((e) => { console.warn("Find Anime Songs: could not handle a click", e) })
                })
                const script = await ctx.dom.createElement("script")
                script.setProperty("text", "(" + String(fopClient) + ")()")
                }
            }
            catch (e) { console.warn("Find Anime Songs: setup failed", e) }
            setupRunning = false
        }
        async function bridgeClick() {
            const el = await ctx.dom.queryOne(BRIDGE)
            if (!el) return
            const act = String(await el.getAttribute("data-act"))
            if (act === "fetched") {
                const r = JSON.parse(String(await el.getAttribute("data-result")))
                if (pending[r.id]) pending[r.id](r)
            }
            else handle(act, String(await el.getAttribute("data-arg")))
        }

        function handle(act, arg) {
            if (act === "mark") { try { const p = JSON.parse(arg); markPoint(p.kind === "ed" ? "ed" : "op", Number(p.t)) } catch (e) {} return }
            if (act === "arm") { if (arg === "op" || arg === "ed") say("Click the seek bar where the " + KIND_NAME[arg].toLowerCase() + " " + (marks[arg].s === null || marks[arg].e !== null ? "starts" : "ends") + ".") ; return }
            if (act === "manual") { try { manualInput(JSON.parse(arg)) } catch (e) {} return }
            if (act === "clearmarks") { clearMarks(); return }
            if (act === "chnames") {
                try {
                    const p = JSON.parse(arg)
                    settings.chOp = clean(p.op).slice(0, 400); settings.chEd = clean(p.ed).slice(0, 400); settings.chIgnore = clean(p.ignore).slice(0, 400)
                    settings.chBuiltin = !!p.builtin
                    saveSettings(); lastFm = ""; pushFm()
                } catch (e) {}
                return
            }
            if (act === "chdefault") {
                if (arg === "op") settings.chOp = CH_DEF.op
                else if (arg === "ed") settings.chEd = CH_DEF.ed
                else if (arg === "ignore") settings.chIgnore = CH_DEF.ignore
                else return
                saveSettings(); lastFm = ""; pushFm()
                return
            }
            if (act === "chadd") {
                try {
                    const p = JSON.parse(arg)
                    const name = clean(p.name).trim().slice(0, 80)
                    const field = { op: "chOp", ed: "chEd", ignore: "chIgnore" }
                    if (!name || !field[p.to]) return
                    const split = (t) => clean(t).split(/[,;\n]+/).map((x) => x.trim()).filter((x) => x)
                    const same = (a, b) => a.toLowerCase() === b.toLowerCase()
                    Object.keys(field).forEach((k) => {
                        let list = split(settings[field[k]])
                        if (k === p.to) { if (!list.some((x) => same(x, name))) list.push(name) }
                        else list = list.filter((x) => !same(x, name))
                        settings[field[k]] = list.join(", ")
                    })
                    saveSettings(); lastFm = ""; pushFm()
                } catch (e) {}
                return
            }
            if (act === "pref") {
                try {
                    const p = JSON.parse(arg)
                    settings.persist = !!p.persist
                    if (p.nameOp !== undefined) settings.nameOp = clean(p.nameOp).trim().slice(0, 40)
                    if (p.nameEd !== undefined) settings.nameEd = clean(p.nameEd).trim().slice(0, 40)
                    const ok = (k) => /^[a-z\[\]]$/.test(clean(k))
                    if (ok(p.keyOp)) settings.keyOp = p.keyOp
                    if (ok(p.keyEd)) settings.keyEd = p.keyEd
                    if (settings.keyOp === settings.keyEd) settings.keyEd = settings.keyOp === "u" ? "o" : "u"
                    saveSettings()
                    if (!settings.persist && curInfo) { const d = dbRead(); const e = d.anime[String(curInfo.media.id)]; if (e && e.manual) { delete e.manual; dbWrite(d) } }
                    lastFm = ""
                    pushFm()
                } catch (e) {}
                return
            }
            if (act === "hide" || act === "unhide" || act === "pick") {
                const cut = arg.indexOf("|")
                const id = Number(cut < 0 ? arg : arg.slice(0, cut))
                const s = states[id]
                if (!id || !s || !s.data) return
                const pv = viewPrefs[id] = viewPrefs[id] || { hide: [], pick: "" }
                pv.hide = pv.hide || []
                const finish = () => {
                    saveView()
                    try { if (isMine(id, s)) dbSaveThemes({ id: id, idMal: s.malId, title: { userPreferred: s.title }, short: shortName(s.names, s.title), names: s.names }, shown(id, s)) } catch (e) {}
                    resolveLinks(s)
                    bump()
                    scheduleBar(0, true)
                    pushPage()
                }
                if (act === "hide") { const key = arg.slice(cut + 1); if (key && pv.hide.indexOf(key) < 0) pv.hide.push(key) }
                else if (act === "unhide") pv.hide = []
                else {
                    const site = cut < 0 ? "" : arg.slice(cut + 1)
                    s.pickNote = ""
                    const tok = s.pickTok = (s.pickTok || 0) + 1 // a late answer for an older click must not change what was clicked since
                    if (site && !(s.data.bySite && s.data.bySite[site])) {
                        // not asked yet: look it up now, then show it
                        loadSite(s, id, site).then((list) => {
                            if (list) s.data.bySite = Object.assign({}, s.data.bySite, { [site]: list })
                            if (tok !== s.pickTok) { if (list) { bump(); scheduleBar(0, true) } return }
                            if (list) pv.pick = site
                            else { pv.pick = ""; s.noSite = Object.assign({}, s.noSite, { [site]: true }); s.pickNote = (SITE_LABEL[site] || site) + " has no songs for this anime" + (site !== "db" && !settings.src[site] ? " (it is switched off in the tray)" : "") + "." }
                            finish()
                        })
                        return
                    }
                    pv.pick = site
                }
                finish()
                return
            }
            if (act === "retry") {
                const id = Number(arg) || currentId()
                const s = states[id]
                if (s) { s.status = "loading"; s.error = ""; s.started = 0; themeCache[s.malId] = undefined; writeStore("themes7-" + s.malId, null); fetchAll(id); scheduleBar(0, true) }
            }
        }

        // ------------------------------------------------------------ tray: settings and the same list
        const tray = ctx.newTray({ iconUrl: ICON, withContent: true, width: "26rem", tooltipText: "Find Anime Songs" })
        const buttonRef = ctx.fieldRef(settings.button)
        const skipRef = ctx.fieldRef(settings.skip)
        ctx.registerEventHandler("fop-button", (event) => {
            settings.button = !!(event && event.value !== undefined ? event.value : buttonRef.current)
            saveSettings()
            lastSig = ""
            scheduleBar(0, true)
        })
        ctx.registerEventHandler("fop-skip", (event) => {
            settings.skip = !!(event && event.value !== undefined ? event.value : skipRef.current)
            saveSettings()
            scheduleBar(0, true)
        })
        const keepRef = ctx.fieldRef(settings.keepAnime)
        ctx.registerEventHandler("fop-keep", (event) => {
            settings.keepAnime = !!(event && event.value !== undefined ? event.value : keepRef.current)
            saveSettings()
            pushPage()
        })
        const epsRef = ctx.fieldRef(settings.showEps)
        ctx.registerEventHandler("fop-eps", (event) => {
            settings.showEps = !!(event && event.value !== undefined ? event.value : epsRef.current)
            saveSettings()
            scheduleBar(0, true)
        })
        const edSameRef = ctx.fieldRef(settings.hideEdSame)
        ctx.registerEventHandler("fop-edsame", (event) => {
            settings.hideEdSame = !!(event && event.value !== undefined ? event.value : edSameRef.current)
            saveSettings()
            scheduleBar(0, true)
        })
        const srcRef_anisongdb = ctx.fieldRef(settings.src.anisongdb)
        ctx.registerEventHandler("fop-src-anisongdb", (event) => {
            settings.src.anisongdb = !!(event && event.value !== undefined ? event.value : srcRef_anisongdb.current)
            saveSettings()
        })
        const srcRef_mal = ctx.fieldRef(settings.src.mal)
        ctx.registerEventHandler("fop-src-mal", (event) => {
            settings.src.mal = !!(event && event.value !== undefined ? event.value : srcRef_mal.current)
            saveSettings()
        })
        const cleanRef = ctx.fieldRef(settings.cleanStart)
        ctx.registerEventHandler("fop-clean", (event) => {
            settings.cleanStart = !!(event && event.value !== undefined ? event.value : cleanRef.current)
            saveSettings()
        })
        ctx.registerEventHandler("fop-cleannow", () => {
            let n = 0
            try { n = cleanDatabase() } catch (e) {}
            shareMsg(n ? "Cleaned up the database: " + n + " repeated or untitled songs removed." : "Nothing to clean up: no repeated or untitled songs in the database.")
        })
        ctx.registerEventHandler("fop-refetch", () => {
            const id = currentId()
            const s = states[id]
            if (s) { s.status = "loading"; s.error = ""; s.started = 0; themeCache[s.malId] = undefined; writeStore("themes7-" + s.malId, null); fetchAll(id); scheduleBar(0, true) }
        })
        const nameRef = ctx.fieldRef(settings.name)
        ctx.registerEventHandler("fop-name", (event) => {
            settings.name = clean(event && event.value !== undefined ? event.value : nameRef.current).trim().slice(0, 40)
            saveSettings()
        })
        // ---- backup (bottom of the tray): a file in Downloads / Find Anime Songs, or text to copy and paste
        const bkNameRef = ctx.fieldRef("find-op-and-end-backup.json")
        const bkTextRef = ctx.fieldRef("")
        let bkMsg = ""
        const BK_FOLDER = "Find OP and END"
        function bkPath() {
            const x = typeof $osExtra !== "undefined" ? $osExtra : typeof $osExtras !== "undefined" ? $osExtras : null
            if (!x) throw new Error("this version of Seanime gives plugins no Downloads folder")
            let name = clean(bkNameRef.current).replace(/[\\\/:*?"<>|]/g, "").trim() || "find-op-and-end-backup.json"
            if (!/\.json$/i.test(name)) name += ".json"
            const dir = $filepath.join(x.downloadDir(), BK_FOLDER)
            return { dir: dir, file: $filepath.join(dir, name) }
        }
        ctx.registerEventHandler("fop-bk-export", () => {
            const b = makeBackup()
            try {
                const p = bkPath()
                try { $os.mkdir(p.dir, 0o755) } catch (e) {}
                $os.writeFile(p.file, $toBytes(b.text), 0o644)
                bkMsg = "Saved " + b.count + " anime to " + p.file
            }
            catch (e) {
                bkTextRef.setValue(b.text)
                bkMsg = "Could not save a file (" + clean(e && e.message ? e.message : e).slice(0, 120) + "). The backup text is in the box below: copy all of it somewhere safe."
            }
            tray.update()
        })
        ctx.registerEventHandler("fop-bk-import", () => {
            try {
                const p = bkPath()
                bkMsg = mergeBackup($toString($os.readFile(p.file)))
            }
            catch (e) { bkMsg = "Could not read the file (" + clean(e && e.message ? e.message : e).slice(0, 120) + "). Put the backup file in the Downloads folder called " + BK_FOLDER + ", or paste its text in the box below." }
            afterBackupChange()
        })
        ctx.registerEventHandler("fop-bk-paste", () => {
            const t = clean(bkTextRef.current)
            if (!t.trim()) { bkMsg = "Paste the backup text in the box first."; tray.update(); return }
            bkMsg = mergeBackup(t)
            afterBackupChange()
        })
        function afterBackupChange() {
            try { saveManual() } catch (e) {}
            pushPage()
            tray.update()
        }
        // the Songs and Errors parts of the tray open and close with their buttons
        const trayOpen = { songs: false, errors: false }
        ctx.registerEventHandler("fop-tog-songs", () => { trayOpen.songs = !trayOpen.songs; bump() })
        ctx.registerEventHandler("fop-tog-errors", () => { trayOpen.errors = !trayOpen.errors; bump() })
        const splitRef = ctx.fieldRef(settings.split)
        const showOpRef = ctx.fieldRef(settings.showOp)
        const showEdRef = ctx.fieldRef(settings.showEd)
        ctx.registerEventHandler("fop-split", (event) => {
            settings.split = !!(event && event.value !== undefined ? event.value : splitRef.current)
            saveSettings()
            lastSig = ""
            scheduleBar(0, true)
            bump()
        })
        ctx.registerEventHandler("fop-showop", (event) => {
            settings.showOp = !!(event && event.value !== undefined ? event.value : showOpRef.current)
            saveSettings()
            lastSig = ""
            scheduleBar(0, true)
        })
        ctx.registerEventHandler("fop-showed", (event) => {
            settings.showEd = !!(event && event.value !== undefined ? event.value : showEdRef.current)
            saveSettings()
            lastSig = ""
            scheduleBar(0, true)
        })
        tray.render(() => {
            cur.get()
            const c = cur.get()
            const items = [tray.text("Find Anime Songs", { style: { fontWeight: "600", fontSize: "1rem" } })]
            const s = states[c.id || currentId()]
            const tv = s && s.data ? shown(c.id || currentId(), s) : null
            const songItems = []
            const errorItems = []
            if (s && s.title) {
                items.push(tray.text(s.title + (s.episode ? "  -  episode " + s.episode : ""), { style: { opacity: "0.8" } }))
                if (s.status === "nomal") items.push(tray.text("No MyAnimeList id on AniList for this anime.", { style: { color: "#f59e0b", fontSize: "0.8rem" } }))
                else if (s.status === "loading") items.push(tray.text("Loading...", { style: { opacity: "0.6" } }))
                if (s.status === "error") errorItems.push(tray.text("Could not load the songs: " + s.error, { style: { color: "#ef4444", fontSize: "0.8rem" } }))
                if (tv) {
                    ;[].concat(tv.op, tv.ed).forEach((t) => {
                        songItems.push(tray.flex([
                            tray.badge(t.label, { intent: inRanges(t, s.episode) ? "success" : "gray", size: "sm" }),
                            tray.text(t.title + (t.artist ? "  -  " + t.artist : ""), {}),
                        ], { gap: 2, style: { alignItems: "center", flexWrap: "wrap" } }))
                    })
                    if (!songItems.length) songItems.push(tray.text("No songs to show for this anime.", { style: { opacity: "0.6", fontSize: "0.8rem" } }))
                    if (s.data.report) errorItems.push(tray.text("Sites: " + reportText(s.data.report), { style: { fontSize: "0.75rem", opacity: "0.7" } }))
                    const md = readStore("maldebug", null)
                    if (md && md.found) errorItems.push(tray.text("MyAnimeList page " + md.id + ": " + md.page + " characters, readings found " + md.found.join(" / ") + " songs. Text there: " + clean(md.near).slice(0, 420), { style: { fontSize: "0.7rem", opacity: "0.6" } }))
                    if (md && md.raw) errorItems.push(tray.text("Page code there: " + clean(md.raw).replace(/\s+/g, " ").slice(0, 1000), { style: { fontSize: "0.65rem", opacity: "0.6", fontFamily: "monospace", wordBreak: "break-all" } }))
                }
            }
            else items.push(tray.text("Open an anime page and press the OP / ED button, or play an episode.", { style: { opacity: "0.6" } }))
            if (!errorItems.length) errorItems.push(tray.text("No errors for this anime.", { style: { opacity: "0.6", fontSize: "0.8rem" } }))
            const nSongs = tv ? tv.op.length + tv.ed.length : 0
            items.push(tray.flex([
                tray.button((trayOpen.songs ? "\u25be " : "\u25b8 ") + "Songs" + (nSongs ? " (" + nSongs + ")" : ""), { onClick: "fop-tog-songs", size: "sm" }),
                tray.button((trayOpen.errors ? "\u25be " : "\u25b8 ") + "Errors", { onClick: "fop-tog-errors", size: "sm" }),
            ], { gap: 2 }))
            if (trayOpen.songs) songItems.forEach((x) => items.push(x))
            if (trayOpen.errors) errorItems.forEach((x) => items.push(x))
            items.push(tray.div([], { style: { borderTop: "1px solid rgba(255,255,255,0.1)", marginTop: "0.25rem" } }))
            items.push(tray.text("Search the songs on these sites (turn off the ones that give wrong results):", { style: { fontSize: "0.8rem", opacity: "0.8" } }))
            items.push(tray.switch("AnisongDB", { fieldRef: srcRef_anisongdb, onChange: "fop-src-anisongdb", side: "right" }))
            items.push(tray.switch("MyAnimeList", { fieldRef: srcRef_mal, onChange: "fop-src-mal", side: "right" }))
            items.push(tray.button("Search this anime's songs again", { onClick: "fop-refetch", size: "sm" }))
            items.push(tray.switch("Tidy the Songs database when the plugin starts (merge repeated songs, drop songs without a title)", { fieldRef: cleanRef, onChange: "fop-clean", side: "right" }))
            items.push(tray.button("Tidy the Songs database now", { onClick: "fop-cleannow", size: "sm" }))
            items.push(tray.switch("Show the OP / ED button on anime pages", { fieldRef: buttonRef, onChange: "fop-button", side: "right" }))
            items.push(tray.switch("Two separate buttons, OP and ED, instead of one OP / ED button", { fieldRef: splitRef, onChange: "fop-split", side: "right" }))
            if (settings.split) items.push(tray.div([
                tray.switch("Show the OP button", { fieldRef: showOpRef, onChange: "fop-showop", side: "right" }),
                tray.switch("Show the ED button", { fieldRef: showEdRef, onChange: "fop-showed", side: "right" }),
            ], { style: { marginLeft: "1rem", paddingLeft: "0.75rem", borderLeft: "2px solid rgba(255,255,255,0.15)", display: "flex", flexDirection: "column", gap: "0.5rem" } }))
            items.push(tray.switch("Fill in missing skip times from AniSkip", { fieldRef: skipRef, onChange: "fop-skip", side: "right" }))
            items.push(tray.switch("Keep the anime name in a song's YouTube search", { fieldRef: keepRef, onChange: "fop-keep", side: "right" }))
            items.push(tray.switch("Show which episodes each song plays in", { fieldRef: epsRef, onChange: "fop-eps", side: "right" }))
            items.push(tray.switch("Hide an ending that is the same song as an opening", { fieldRef: edSameRef, onChange: "fop-edsame", side: "right" }))
            items.push(tray.input({ label: "Your name on Songs database entries (empty = your AniList name)", fieldRef: nameRef, onChange: "fop-name", placeholder: contributor() }))
            items.push(tray.text("Backup of the Songs database", { style: { fontWeight: "600", marginTop: "0.5rem" } }))
            items.push(tray.text("Saves every saved anime, song and skip time to a file in your Downloads folder, called " + BK_FOLDER + ". Import adds what the file holds; nothing you already have is replaced.", { style: { fontSize: "0.75rem", opacity: 0.7 } }))
            items.push(tray.input({ label: "Backup file name", fieldRef: bkNameRef }))
            items.push(tray.flex([
                tray.button("Export backup", { onClick: "fop-bk-export", size: "sm" }),
                tray.button("Import backup", { onClick: "fop-bk-import", size: "sm" }),
            ], { gap: 2 }))
            items.push(tray.input({ label: "Or paste backup text here (also where the text appears if a file cannot be saved)", fieldRef: bkTextRef }))
            items.push(tray.button("Import the pasted text", { onClick: "fop-bk-paste", size: "sm" }))
            if (bkMsg) items.push(tray.text(bkMsg, { style: { fontSize: "0.75rem", opacity: 0.85 } }))
            return tray.stack(items, { gap: 3 })
        })
        ctx.effect(() => { tray.update() }, [cur])

        // ------------------------------------------------------------ wiring
        let stops = []
        function observe() {
            stops.forEach((stop) => { try { stop() } catch (e) {} })
            stops = []
            try { stops.push(ctx.dom.observe(ROW, () => scheduleBar(120, false))[0]) }
            catch (e) { console.warn("Find Anime Songs: could not watch the page", e) }
        }
        ctx.screen.onNavigate((e) => {
            const id = e.pathname === "/entry" ? Number(e.searchParams && e.searchParams.id) || 0 : 0
            page.set({ pathname: e.pathname, id: id })
            if (id) {
                cur.set({ id: id, episode: (states[id] && states[id].episode) || 0, rev: cur.get().rev + 1 })
                lastSig = ""
                scheduleBar(300, true)
                ctx.setTimeout(() => scheduleBar(0, true), 1500)
            }
        })
        ctx.dom.onReady(async () => {
            await setup()
            observe()
            try {
                const s = ctx.screen.state().get()
                page.set({ pathname: s.pathname, id: s.pathname === "/entry" ? Number(s.searchParams && s.searchParams.id) || 0 : 0 })
            }
            catch (e) {}
            scheduleBar(300, true)
        })
        ctx.dom.onMainTabReady(async () => {
            await setup()
            rendering = false
            lastSig = ""
            observe()
            scheduleBar(300, true)
        })
        // heal by itself if the page lost the bridge or a request got stuck
        ctx.setInterval(async () => {
            try {
                if (rendering && Date.now() - renderStarted > 5000) rendering = false
                const b = await soft(ctx.dom.queryOne(BRIDGE), 4000)
                if (b !== TIMEOUT && !b) {
                    await setup()
                    observe()
                    lastSig = ""
                    if (currentId()) scheduleBar(200, true)
                }
                else if (currentId()) scheduleBar(0, false)
            }
            catch (e) {}
        }, 6000)

        // ------------------------------------------------------------ community database (Supabase)
        // Only the public (publishable) key is in here. The database rules let it read and add rows, never change or delete them.
        const SB_URL = "https://ycqkuszusmaivnjydocw.supabase.co"
        const SB_KEY = "sb_publishable_qgKsIERc3IlS_i7fPerRdQ_Tn9JgsP2"
        const sh0 = readStore("share", null) || {}
        // since 2.16.0 every community option is on by default; a copy saved by an older version is switched on once
        const fresh = sh0.defaultsV !== 2
        const on = (v) => (fresh ? true : !!v)
        const share = {
            defaultsV: 2,
            onEpisode: on(sh0.onEpisode),   // send after an episode ends or the player is closed
            onAnime: on(sh0.onAnime),       // send when the last episode of an anime is finished
            onStart: on(sh0.onStart),       // send when Seanime starts
            daily: on(sh0.daily),           // send once a day while Seanime is open
            useShared: fresh ? true : sh0.useShared !== false, // use community times when nothing else finds any
            pullStart: on(sh0.pullStart),   // download community data when Seanime starts
            dbFirst: fresh ? true : sh0.dbFirst !== false, // look for songs in the community database before the song sites
            lastSend: Number(sh0.lastSend) || 0,
            lastPull: clean(sh0.lastPull),
            lastPullParts: clean(sh0.lastPullParts),
            msg: clean(sh0.msg),
        }
        const saveShare = () => writeStore("share", share)
        if (fresh) saveShare()
        let sharing = false
        function shareMsg(text) {
            const n = new Date()
            const p = (x) => (x < 10 ? "0" : "") + x
            share.msg = text + "  (" + p(n.getHours()) + ":" + p(n.getMinutes()) + ")"
            saveShare()
            pushPage()
        }
        const sbHeaders = (extra) => Object.assign({ "apikey": SB_KEY }, extra || {})
        async function sbGet(path, what) {
            const res = await timed(ctx.fetch(SB_URL + "/rest/v1/" + path, { headers: sbHeaders({ "Accept": "application/json" }), timeout: 20, noCloudflareBypass: true }), 25000, what)
            if (!res.ok) throw new Error(what + " HTTP " + res.status + " " + clean(res.text()).slice(0, 120))
            return res.json()
        }
        async function sbPost(table, rows, conflict, merge) {
            const res = await timed(ctx.fetch(SB_URL + "/rest/v1/" + table + "?on_conflict=" + conflict, {
                method: "POST",
                headers: sbHeaders({ "Content-Type": "application/json", "Prefer": (merge ? "resolution=merge-duplicates" : "resolution=ignore-duplicates") + ",return=minimal" }),
                body: JSON.stringify(rows), timeout: 25, noCloudflareBypass: true,
            }), 30000, "Community database")
            if (!res.ok) { const e = new Error("HTTP " + res.status + " " + clean(res.text()).slice(0, 160)); e.status = res.status; throw e }
        }
        const sentKey = (id, ep, kind) => id + ":" + ep + ":" + kind
        // what a song list looks like to the database: when it changes (a song removed or added) the list is sent again
        const themesSig = (th) => JSON.stringify([((th && th.op) || []).map(songKey), ((th && th.ed) || []).map(songKey)])
        // what this computer has that was not sent yet (times found online by AniSkip are left out: everybody can get those)
        function collectUnsent() {
            const d = dbRead()
            const sent = readStore("sent", {}) || {}
            const rows = [], songs = [], marks2 = [], parts = [], partMarks = []
            Object.keys(d.anime).forEach((id) => {
                const a = d.anime[id]
                Object.keys(a.episodes || {}).forEach((n) => {
                    const r = a.episodes[n]
                    ;(r.parts || []).forEach((p) => {
                        if (!p || p.source === "AniSkip" || p.source === "Imported") return
                        if (!(p.startTime >= 0) || !(p.endTime > p.startTime) || p.endTime > 36000) return
                        const kind = p.kind === "ed" ? "ed" : "op"
                        const sig = p.startTime + "-" + p.endTime
                        const key = "p:" + id + ":" + n + ":" + kind + ":" + Math.round(p.startTime)
                        if (sent[key] === sig) return
                        parts.push({ anilist_id: Number(id), episode: Number(n), kind: kind, start_time: p.startTime, end_time: p.endTime, duration: p.duration > 0 ? p.duration : null, name: clean(p.name).slice(0, 60), by_name: contributor().slice(0, 40) })
                        partMarks.push([key, sig, parts.length - 1])
                    })
                    ;["op", "ed"].forEach((kind) => {
                        const t = r[kind]
                        if (!t || t.source === "AniSkip" || t.source === "Imported") return
                        if (!(t.startTime >= 0) || !(t.endTime > t.startTime) || t.endTime > 36000) return
                        const sig = t.startTime + "-" + t.endTime
                        const key = sentKey(id, n, kind)
                        if (sent[key] === sig) return
                        rows.push({ anilist_id: Number(id), episode: Number(n), kind: kind, start_time: t.startTime, end_time: t.endTime, duration: t.duration > 0 ? t.duration : null, source: clean(t.source).slice(0, 40), by_name: clean(t.by || "anonymous").slice(0, 40) || "anonymous", title: clean(a.title).slice(0, 200) })
                        marks2.push([key, sig, rows.length - 1])
                    })
                })
                const th = a.themes || { op: [], ed: [] }
                if ((th.op && th.op.length || th.ed && th.ed.length) && sent["songs:" + id] !== themesSig(th) && JSON.stringify(th).length < 19000) {
                    songs.push({ anilist_id: Number(id), mal_id: Number(a.malId) || null, title: clean(a.title).slice(0, 200), themes: { op: th.op || [], ed: th.ed || [] }, by_name: contributor().slice(0, 40) })
                }
            })
            return { rows: rows, songs: songs, marks: marks2, parts: parts, partMarks: partMarks }
        }
        async function sendBatches(table, rows, conflict, onDone, merge, markBad) {
            // all at once in pieces; when a piece is refused, one by one so a single bad row does not block the rest
            let ok = 0, bad = 0
            for (let i = 0; i < rows.length; i += 100) {
                const part = rows.slice(i, i + 100)
                try { await sbPost(table, part, conflict, merge); part.forEach((r) => onDone(r)); ok += part.length }
                catch (e) {
                    if (!(e.status >= 400 && e.status < 500)) throw e
                    for (const r of part) {
                        try { await sbPost(table, [r], conflict, merge); onDone(r); ok++ }
                        catch (e2) { if (e2.status >= 400 && e2.status < 500) { bad++; if (markBad !== false) onDone(r) } else throw e2 }
                    }
                }
            }
            return { ok: ok, bad: bad }
        }
        async function sendNow() {
            if (sharing) return
            sharing = true
            pushPage()
            try {
                const c = collectUnsent()
                if (!c.rows.length && !c.songs.length && !c.parts.length) { share.lastSend = Date.now(); shareMsg("Nothing new to send.") }
                else {
                const sent = readStore("sent", {}) || {}
                const sigOf = {}
                c.marks.forEach((m) => { sigOf[m[2]] = m })
                const idx = new Map()
                c.rows.forEach((r, i) => idx.set(r, i))
                const a = await sendBatches("skip_times", c.rows, "anilist_id,episode,kind,by_name", (r) => { const m = sigOf[idx.get(r)]; if (m) sent[m[0]] = m[1] })
                // the extra opening / ending chapters go to their own table (skip_parts); when it has not been created yet they simply wait
                let pOk = 0, pNote = ""
                if (c.parts.length) {
                    const hasParts = await sbGet("skip_parts?select=anilist_id&limit=1", "Community chapters").then(() => true, () => false)
                    if (!hasParts) pNote = " (" + c.parts.length + " extra chapters wait: run the newest supabase-setup.sql in Supabase)"
                    else {
                        const pm = {}, pidx = new Map()
                        c.partMarks.forEach((m) => { pm[m[2]] = m })
                        c.parts.forEach((r, i) => pidx.set(r, i))
                        const pr = await sendBatches("skip_parts", c.parts, "anilist_id,episode,kind,start_time,by_name", (r) => { const m = pm[pidx.get(r)]; if (m) sent[m[0]] = m[1] }, false, false)
                        pOk = pr.ok
                    }
                }
                // song lists go to song_lists (one list per contributor, so the majority can decide); the old songs table is used when song_lists has not been created yet
                let songTable = "song_lists", songConflict = "anilist_id,by_name"
                if (c.songs.length) {
                    const hasLists = await sbGet("song_lists?select=anilist_id&limit=1", "Community songs").then(() => true, (e) => !/HTTP 404/.test(clean(e && e.message)))
                    if (!hasLists) { songTable = "songs"; songConflict = "anilist_id" }
                }
                const b = await sendBatches(songTable, c.songs, songConflict, (r) => { sent["songs:" + r.anilist_id] = themesSig(r.themes) }, songTable === "song_lists", false)
                writeStore("sent", sent)
                share.lastSend = Date.now()
                shareMsg("Sent " + a.ok + " skip times" + (pOk ? ", " + pOk + " extra chapters" : "") + " and " + b.ok + " song lists" + pNote + (a.bad + b.bad ? " (" + (a.bad + b.bad) + " refused by the database" + (b.bad ? ": run the newest supabase-setup.sql in Supabase so changed song lists can be updated" : "") + ")" : "") + ".")
                }
            }
            catch (e) { shareMsg("Could not send: " + clean(e && e.message ? e.message : e).slice(0, 200)) }
            sharing = false
            pushPage()
        }
        // community times, kept as { anilistId: { episode: { op: [{s,e,d,b,at}], ed: [...] } } }
        async function pullNow() {
            if (sharing) return
            sharing = true
            pushPage()
            try {
                const store = readStore("shared", null) || {}
                let from = share.lastPull
                let added = 0
                for (let page = 0; page < 60; page++) {
                    const rows = await sbGet("skip_times?select=anilist_id,episode,kind,start_time,end_time,duration,by_name,created_at&order=created_at.asc&limit=1000" + (from ? "&created_at=gte." + encodeURIComponent(from) : ""), "Community database")
                    rows.forEach((r) => {
                        const id = String(r.anilist_id), ep = String(r.episode)
                        const k = r.kind === "ed" ? "ed" : "op"
                        store[id] = store[id] || {}
                        store[id][ep] = store[id][ep] || { op: [], ed: [] }
                        const list = store[id][ep][k]
                        const by = clean(r.by_name)
                        if (list.some((c) => c.b === by)) return
                        list.push({ s: Number(r.start_time), e: Number(r.end_time), d: Number(r.duration) || 0, b: by, at: Date.parse(r.created_at) || 0 })
                        added++
                    })
                    if (!rows.length) break
                    const last = clean(rows[rows.length - 1].created_at)
                    const same = last === from
                    from = last
                    if (rows.length < 1000 || same) break
                }
                writeStore("shared", store)
                // extra opening / ending chapters of other people (optional table)
                try {
                    const ps = readStore("sharedparts", null) || {}
                    let pf = share.lastPullParts
                    for (let page = 0; page < 20; page++) {
                        const rows = await sbGet("skip_parts?select=anilist_id,episode,kind,start_time,end_time,duration,by_name,created_at&order=created_at.asc&limit=1000" + (pf ? "&created_at=gte." + encodeURIComponent(pf) : ""), "Community chapters")
                        rows.forEach((r) => {
                            const id = String(r.anilist_id), ep = String(r.episode), k = r.kind === "ed" ? "ed" : "op"
                            ps[id] = ps[id] || {}
                            ps[id][ep] = ps[id][ep] || { op: [], ed: [] }
                            const list = ps[id][ep][k]
                            const by = clean(r.by_name), st = Number(r.start_time)
                            if (list.some((c) => c.b === by && Math.abs(c.s - st) <= 2)) return
                            list.push({ s: st, e: Number(r.end_time), d: Number(r.duration) || 0, b: by })
                        })
                        if (!rows.length) break
                        const last = clean(rows[rows.length - 1].created_at)
                        const same = last === pf
                        pf = last
                        if (rows.length < 1000 || same) break
                    }
                    writeStore("sharedparts", ps)
                    share.lastPullParts = pf
                } catch (e) {}
                share.lastPull = from
                let eps = 0
                Object.keys(store).forEach((id) => { eps += Object.keys(store[id]).length })
                shareMsg("Downloaded " + added + " new entries. The community database now has times for " + eps + " episodes.")
            }
            catch (e) { shareMsg("Could not download: " + clean(e && e.message ? e.message : e).slice(0, 200)) }
            sharing = false
            pushPage()
        }
        // the extra opening / ending chapters other people shared for one episode (several can exist; each is kept once)
        function sharedParts(media, epNum, dur) {
            const out = { op: [], ed: [] }
            try {
                const store = readStore("sharedparts", null)
                const e = store && store[String(media.id)] && store[String(media.id)][String(epNum)]
                if (!e) return out
                ;["op", "ed"].forEach((k) => {
                    ;(e[k] || []).filter((c) => !(c.d > 60 && dur > 60 && Math.abs(c.d - dur) > 6)).forEach((c) => {
                        if (out[k].length < 3 && !out[k].some((x) => Math.abs(x.startTime - c.s) <= 2 && Math.abs(x.endTime - c.e) <= 2)) out[k].push({ startTime: c.s, endTime: c.e })
                    })
                })
            }
            catch (err) {}
            return out
        }
        function pickShared(list, dur) {
            const ok = (list || []).filter((c) => !(c.d > 60 && dur > 60 && Math.abs(c.d - dur) > 6))
            if (!ok.length) return null
            const groups = []
            ok.forEach((c) => {
                const g = groups.find((x) => Math.abs(x.s - c.s) <= 2 && Math.abs(x.e - c.e) <= 2)
                if (g) { g.n++; g.at = Math.max(g.at, c.at) } else groups.push({ s: c.s, e: c.e, n: 1, at: c.at })
            })
            groups.sort((x, y) => y.n - x.n || y.at - x.at)
            return { startTime: groups[0].s, endTime: groups[0].e }
        }
        // the most agreed-on times of the community for one episode (an anime page in the cache, no network)
        function sharedTimes(media, epNum, dur) {
            try {
                const store = readStore("shared", null)
                const e = store && store[String(media.id)] && store[String(media.id)][String(epNum)]
                if (!e) return null
                return { op: pickShared(e.op, dur), ed: pickShared(e.ed, dur) }
            }
            catch (err) { return null }
        }
        // the songs of one anime that somebody else shared (used only when every other source found nothing).
        // Several people can share a list for the same anime: a song is kept when most of the lists have it, and a song reported
        // as wrong by 3 different people on the website is left out.
        function legacySharedSongs(id) {
            return sbGet("songs?select=themes&anilist_id=eq." + id + "&limit=1", "Community songs").then((rows) => {
                const t = rows && rows[0] && rows[0].themes
                if (t && ((t.op && t.op.length) || (t.ed && t.ed.length))) return { op: t.op || [], ed: t.ed || [] }
                return null
            })
        }
        function consensusSongs(rows, reports) {
            const who = {}
            ;(reports || []).forEach((r) => { const k = clean(r.song_key); who[k] = who[k] || {}; who[k][clean(r.reporter)] = 1 })
            const bad = {}
            Object.keys(who).forEach((k) => { if (Object.keys(who[k]).length >= 3) bad[k] = 1 })
            const need = Math.floor(rows.length / 2) + 1
            const out = { op: [], ed: [] }
            ;["op", "ed"].forEach((kind) => {
                const votes = {}, first = {}, order = []
                rows.forEach((r) => {
                    const list = r.themes && r.themes[kind]
                    if (!Array.isArray(list)) return
                    const seen = {}
                    list.forEach((t) => {
                        const key = songKey(t)
                        if (seen[key]) return
                        seen[key] = 1
                        votes[key] = (votes[key] || 0) + 1
                        if (!first[key]) { first[key] = t; order.push(key) }
                    })
                })
                order.forEach((key) => { if (votes[key] >= need && !bad[key]) out[kind].push(Object.assign({}, first[key])) })
            })
            if (out.op.length || out.ed.length) return out
            // no song has a majority: the fullest single list, without the reported songs
            let best = null
            rows.forEach((r) => {
                const t = r.themes || {}
                const op = (t.op || []).filter((x) => !bad[songKey(x)]), ed = (t.ed || []).filter((x) => !bad[songKey(x)])
                if (!best || op.length + ed.length > best.op.length + best.ed.length) best = { op: op, ed: ed }
            })
            return best && (best.op.length || best.ed.length) ? best : null
        }
        function sharedSongs(anilistId) {
            const id = Number(anilistId)
            return sbGet("song_lists?select=themes,by_name&anilist_id=eq." + id + "&limit=50", "Community songs").then(
                (rows) => {
                    if (!rows || !rows.length) return legacySharedSongs(id)
                    return sbGet("song_reports?select=song_key,reporter&anilist_id=eq." + id + "&limit=1000", "Song reports").then((rep) => consensusSongs(rows, rep), () => consensusSongs(rows, []))
                },
                () => legacySharedSongs(id)
            )
        }
        async function startupShare() {
            if (share.pullStart) await pullNow()
            if (share.onStart) await sendNow()
        }
        ctx.setTimeout(() => { startupShare().catch(() => {}) }, 20000)
        ctx.setTimeout(() => { if (settings.cleanStart) { try { cleanDatabase() } catch (e) {} } }, 8000)
        ctx.setInterval(() => { if (share.daily && Date.now() - share.lastSend > 24 * 3600 * 1000) sendNow().catch(() => {}) }, 30 * 60 * 1000)

        // ------------------------------------------------------------ the "Songs database" page
        const wv = ctx.newWebview({ slot: "screen", fullWidth: true, autoHeight: true, sidebar: { label: "Songs database", icon: SIDE_ICON } })
        function pageHtml() {
            return "<!doctype html><html><head><meta charset=\"utf-8\"><style>"
                + ":root{color-scheme:dark}html{overflow:hidden}*{box-sizing:border-box}body{margin:0;padding:1.25rem 1.5rem 3rem;background:transparent;color:#e4e4e7;font:14px/1.4 Inter,system-ui,sans-serif}"
                + "h1{font-size:1.6rem;margin:0 0 .25rem}.sub{color:#a1a1aa;margin-bottom:1rem}"
                + "input{width:100%;max-width:26rem;padding:.5rem .7rem;border-radius:.6rem;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;margin-bottom:1rem}"
                + "details{border:1px solid rgba(255,255,255,.08);border-radius:.7rem;background:rgba(255,255,255,.04);margin-bottom:.6rem;padding:.2rem .8rem}"
                + "details.eps{border:0;background:transparent;margin:.4rem 0 0;padding:0}summary.s2{font-size:.8rem;text-transform:uppercase;letter-spacing:.05em;color:#a1a1aa;padding:.3rem 0}summary.s2 small{font-weight:400}"
                + "summary{cursor:pointer;padding:.55rem 0;font-weight:600;display:flex;gap:.6rem;align-items:center}summary small{color:#a1a1aa;font-weight:400}"
                + "h3{font-size:.8rem;text-transform:uppercase;letter-spacing:.05em;color:#a1a1aa;margin:.7rem 0 .3rem}"
                + ".row{display:grid;grid-template-columns:3.4rem minmax(0,1fr) 9rem 11rem;gap:.6rem;align-items:center;padding:.25rem 0;border-top:1px solid rgba(255,255,255,.05);min-height:2rem}.row a{white-space:nowrap}summary .lk{margin-left:auto;display:flex;gap:.9rem;font-weight:400;font-size:.8rem}summary .nm{min-width:0}summary small,summary .lk a{white-space:nowrap}"
                + ".tag{min-width:3.2rem;box-sizing:border-box;text-align:center;padding:.1rem .5rem;border-radius:.4rem;background:#6152df;color:#fff;font-size:.75rem;font-weight:700}"
                + ".dim{color:#a1a1aa;font-size:.8rem}a{color:#8ab4ff}"
                + "input[type=checkbox]{width:auto;max-width:none;margin:0 .5rem 0 0;vertical-align:middle}label{display:block;padding:.15rem 0;cursor:pointer}#sh{margin-bottom:1rem}#sh h3{margin:.8rem 0 .2rem}#shmsg{margin-top:.5rem;min-height:1.2em}button:disabled{opacity:.5;cursor:default}"
                + "select,textarea{padding:.5rem .7rem;border-radius:.6rem;border:1px solid rgba(255,255,255,.12);background:#1f1f23;color:inherit;margin-bottom:.5rem;max-width:26rem;width:100%;font:inherit}textarea{height:5rem;font-size:.75rem}.frm{margin-top:.5rem}.frm input,.frm select,.frm textarea{display:block}.frm input[type=file]{display:none}#add,#bk{margin-bottom:.6rem}"
                + "button{padding:.3rem .7rem;border-radius:.5rem;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.06);color:inherit;cursor:pointer;margin:.5rem 0}"
                + "</style></head><body><h1>Songs database</h1><div class=\"sub\">Openings, endings and skip times saved while you watch. Stored on this computer.</div>"
                + "<details id=\"sh\"><summary>Community sharing <small>send and download skip times and songs</small></summary>"
                + "<div class=\"dim\">Share the skip times and songs you saved with everyone who uses this plugin, and use theirs when nothing else finds any. Your name (set in the tray) is shown with what you send. AniSkip times are not sent.</div>"
                + "<h3>Download</h3><label><input type=\"checkbox\" data-k=\"useShared\">Use community times when nothing else finds any</label>"
                + "<label><input type=\"checkbox\" data-k=\"dbFirst\">Look for songs in the community database first (the song sites are only asked when it has none)</label>"
                + "<label><input type=\"checkbox\" data-k=\"pullStart\">Download community data when Seanime starts</label>"
                + "<h3>Send my data</h3><label><input type=\"checkbox\" data-k=\"onEpisode\">After every episode (when it ends or the player is closed)</label>"
                + "<label><input type=\"checkbox\" data-k=\"onAnime\">When I finish the last episode of an anime</label>"
                + "<label><input type=\"checkbox\" data-k=\"onStart\">When Seanime starts</label>"
                + "<label><input type=\"checkbox\" data-k=\"daily\">Once a day while Seanime is open</label>"
                + "<button data-sh=\"send\">Send now</button> <button data-sh=\"pull\">Download now</button> <button data-sh=\"resend\" title=\"Forget what was already sent and send every saved skip time and song list again (for example after the online tables were emptied)\">Send everything again</button> <button data-sh=\"refreshall\" title=\"Search the songs of every saved anime again and replace the saved lists\">Search every saved anime's songs again</button><div id=\"shmsg\" class=\"dim\"></div></details>"
                + "<details id=\"add\"><summary>Add a song by hand <small>for a song no site lists</small></summary><div class=\"dim\">Paste the AniList link of the anime (or its number), type the song title and the artist, then search: the results are YouTube videos, and the ones marked with a tick have the song title and the artist in their title (or the artist as the channel). Pick one. The song is kept for that anime, shown in its menu, and sent with your other songs when you share.</div><div class=\"frm\"><input id=\"ad-a\" placeholder=\"AniList link or number, like https://anilist.co/anime/21\"><select id=\"ad-k\"><option value=\"op\">Opening</option><option value=\"ed\">Ending</option></select><input id=\"ad-t\" placeholder=\"Song title\"><input id=\"ad-r\" placeholder=\"Artist (required)\"><button id=\"ad-find\" type=\"button\">Search YouTube for this song</button><div id=\"ad-res\" class=\"dim\"></div><input id=\"ad-l\" placeholder=\"YouTube link (filled in when you pick a result)\"><input id=\"ad-e\" placeholder=\"Episodes it plays in, like 1-12 or 4,6,8 (optional)\"><button id=\"ad-go\">Add the song</button><button id=\"ad-force\" type=\"button\" style=\"display:none\">Add anyway (could not verify it)</button></div><div id=\"admsg\" class=\"dim\"></div></details>"
                + "<input id=\"q\" placeholder=\"Search anime (any language or abbreviation) or song\"><div id=\"out\"></div><script>"
                + "var D=null,S=null,open={},openEps={};"
                + "function drawShare(){if(!S)return;var c=document.querySelectorAll('#sh [data-k]');for(var i=0;i<c.length;i++){c[i].checked=!!S[c[i].getAttribute('data-k')];}var m=document.getElementById('shmsg');m.textContent=S.busy?'Working...':(S.msg||'');var b=document.querySelectorAll('#sh [data-sh]');for(var j=0;j<b.length;j++){b[j].disabled=!!S.busy;}}"
                + "document.getElementById('sh').addEventListener('change',function(e){var k=e.target.getAttribute('data-k');if(!k)return;var o={};o[k]=e.target.checked;window.webview.send('sdb:share',o);});"
                + "document.getElementById('sh').addEventListener('click',function(e){var b=e.target.closest('[data-sh]');if(b&&!b.disabled)window.webview.send('sdb:'+b.getAttribute('data-sh'),{});});"
                + "function esc(s){return String(s==null?'':s).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]})}"
                + "function mm(x){x=Math.round(x);return Math.floor(x/60)+':'+('0'+(x%60)).slice(-2)}"
                + "function when(t){return t?new Date(t).toLocaleDateString():''}"
                + "function draw(){var o=document.getElementById('out');if(!D||!D.length){o.innerHTML='<div class=\"dim\">Nothing saved yet. Play an episode or open an anime page and the songs and skip times are added here.</div>';return;}"
                + "var q=document.getElementById('q').value.toLowerCase();var h='';"
                + "D.forEach(function(a){var hay=(a.title+' '+a.themes.map(function(t){return t.title+' '+t.artist}).join(' ')).toLowerCase()+'|'+(a.find||'');var qn=q.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9\\u3040-\\u30ff\\u3400-\\u9fff]+/g,' ').trim();if(q&&hay.indexOf(q)<0&&!(qn&&hay.indexOf(qn)>-1))return;"
                + "h+='<details data-id=\"'+a.id+'\"'+(open[a.id]?' open':'')+'><summary><span class=\"nm\">'+esc(a.title)+'</span> <small>'+a.themes.length+' songs, '+a.eps.length+' episodes</small><span class=\"lk\"><a href=\"#\" data-entry=\"'+a.id+'\" title=\"Open this anime in Seanime\">Open in Seanime</a><a href=\"#\" data-yt=\"https://anilist.co/anime/'+a.id+'\" title=\"Open on AniList\">AniList</a></span></summary>';"
                + "if(a.themes.length){h+='<h3>Songs</h3>';a.themes.forEach(function(t){h+='<div class=\"row\"><span class=\"tag\">'+esc(t.label)+'</span><span>'+esc(t.title)+(t.artist?' <span class=\"dim\">- '+esc(t.artist)+'</span>':'')+'</span>'+'<a href=\"#\" data-yt=\"'+esc(t.link||(\'https://www.youtube.com/results?search_query=\'+encodeURIComponent((S&&S.keepAnime===false?\'\':(a.short||a.title)+\' \')+t.title+(t.artist?\' - \'+t.artist:\'\'))))+'\">'+(t.link?'YouTube video':'Search on YouTube')+'</a>'+'<a href=\"#\" class=\"dim\" data-rmsong=\"'+a.id+'|'+esc(t.label)+'|'+esc(t.key)+'\" title=\"Remove this song from the database\">Remove</a>'+'</div>';});}"
                + "if(a.eps.length){h+='<details class=\"eps\" data-eps=\"'+a.id+'\"'+(openEps[a.id]?' open':'')+'><summary class=\"s2\">Skip times per episode <small>('+a.eps.length+')</small></summary>';a.eps.forEach(function(e){var p=[];if(e.op)p.push('OP '+mm(e.op.startTime)+' - '+mm(e.op.endTime));if(e.ed)p.push('ED '+mm(e.ed.startTime)+' - '+mm(e.ed.endTime));"
                + "var src=(e.op||e.ed);h+='<div class=\"row\"><span class=\"tag\">Ep '+esc(e.n)+'</span><span>'+p.join('  |  ')+'</span><span class=\"dim\">'+esc(src.source)+' - contributed by '+esc(src.by)+' - '+when(src.at)+'</span></div>';});h+='</details>';}"
                + "h+='<button data-add=\"'+a.id+'\">Add a song here</button> <button data-rm=\"'+a.id+'\">Remove from database</button></details>';});"
                + "o.innerHTML=h||'<div class=\"dim\">No match.</div>';}"
                + "document.getElementById('out').addEventListener('toggle',function(e){var d=e.target;if(d.dataset&&d.dataset.id)open[d.dataset.id]=d.open;if(d.dataset&&d.dataset.eps)openEps[d.dataset.eps]=d.open;},true);"
                + "document.getElementById('out').addEventListener('click',function(e){var en=e.target.closest('[data-entry]');if(en){e.preventDefault();e.stopPropagation();window.webview.send('sdb:entry',{id:Number(en.getAttribute('data-entry'))});return;}var y=e.target.closest('[data-yt]');if(y){e.preventDefault();e.stopPropagation();window.webview.send('sdb:open',{url:y.getAttribute('data-yt')});return;}var r=e.target.closest('[data-rmsong]');if(r){e.preventDefault();if(r.dataset.sure==='1'){window.webview.send('sdb:rmsong',{v:r.getAttribute('data-rmsong')});}else{r.dataset.sure='1';r.textContent='Click again to remove';}return;}var ad=e.target.closest('[data-add]');if(ad){document.getElementById('ad-a').value=ad.getAttribute('data-add');var dd=document.getElementById('add');dd.open=true;dd.scrollIntoView();document.getElementById('ad-t').focus();return;}var b=e.target.closest('[data-rm]');if(b){if(b.dataset.sure==='1'){window.webview.send('sdb:remove',{id:Number(b.dataset.rm)});}else{b.dataset.sure='1';b.textContent='Click again to remove';}}});"
                + "document.getElementById('q').addEventListener('input',draw);"
                + "function gv(i){return document.getElementById(i).value}"
                + "var T=null,lastN=0,lastOk=0,lastFound=0;function resDraw(){var f=T&&T.found,box=document.getElementById('ad-res');if(!f){box.textContent='';return}var fk=f.n+f.state;if(fk===lastFound)return;lastFound=fk;box.innerHTML='';if(f.state==='busy'){box.textContent='Searching YouTube...';return}if(f.state==='fail'){box.textContent=f.note;return}if(!f.items.length){box.textContent=f.note;return}var nt=document.createElement('div');nt.textContent=f.note;box.appendChild(nt);f.items.forEach(function(it,i){var l=document.createElement('label');l.style.display='block';l.style.margin='.25rem 0';var r=document.createElement('input');r.type='radio';r.name='adr';r.style.cssText='width:auto;margin-right:.5rem';r.addEventListener('change',function(){document.getElementById('ad-l').value=it.url});l.appendChild(r);l.appendChild(document.createTextNode((it.ok?'\u2713 ':'\u00b7 ')+it.title+' \u2014 '+it.channel+(it.ok?'':' (does not match)')));box.appendChild(l)})}"
                + "function toolDraw(){if(!T)return;document.getElementById('admsg').textContent=T.add||'';document.getElementById('ad-force').style.display=T.need?'':'none';resDraw();if(T.okn&&T.okn!==lastOk){lastOk=T.okn;['ad-t','ad-r','ad-l','ad-e'].forEach(function(i){document.getElementById(i).value=''});}}"
                + "function addArgs(force){return {a:gv('ad-a'),k:gv('ad-k'),t:gv('ad-t'),r:gv('ad-r'),l:gv('ad-l'),e:gv('ad-e'),force:force}}document.getElementById('ad-go').addEventListener('click',function(){window.webview.send('sdb:addsong',addArgs(false));});document.getElementById('ad-force').addEventListener('click',function(){window.webview.send('sdb:addsong',addArgs(true));});document.getElementById('ad-find').addEventListener('click',function(){window.webview.send('sdb:findsong',{t:gv('ad-t'),r:gv('ad-r')});});"
                + "window.webview.on('sdb:data',function(d){D=d.list;S=d.share;T=d.tool;draw();drawShare();toolDraw();});window.webview.send('sdb:ready',{});"
                + "</script></body></html>"
        }
        wv.setContent(() => pageHtml())
        const pageState = ctx.state({ list: [], share: {}, tool: {} })
        wv.channel.sync("sdb:data", pageState)
        function pushPage() {
            const d = dbRead()
            const known = collectionNames()
            const list = Object.keys(d.anime).map((id) => {
                const a = d.anime[id]
                const eps = Object.keys(a.episodes).map((n) => ({ n: Number(n), op: a.episodes[n].op || null, ed: a.episodes[n].ed || null })).sort((x, y) => x.n - y.n)
                return { id: Number(id), title: a.title, short: a.short || a.title, themes: [].concat(a.themes.op || [], a.themes.ed || []).map((t) => Object.assign({}, t, { key: songKey(t) })), eps: eps, find: searchText(a.names || known[id], a.title, a.short), updated: a.updated || 0 }
            }).sort((x, y) => String(x.title).localeCompare(String(y.title)))
            pageState.set({ list: list, share: { onEpisode: share.onEpisode, onAnime: share.onAnime, onStart: share.onStart, daily: share.daily, useShared: share.useShared, dbFirst: share.dbFirst, pullStart: share.pullStart, keepAnime: settings.keepAnime, msg: share.msg, busy: sharing }, tool: { add: tool.add, okn: tool.okn, need: tool.need, found: tool.found } })
        }
        wv.channel.on("sdb:ready", () => pushPage())
        wv.channel.on("sdb:open", async (p) => {
            const url = clean(p && p.url)
            if (!/^https:\/\/www\.youtube\.com\//.test(url) && !/^https:\/\/anilist\.co\/anime\/\d+$/.test(url)) return
            const b = await soft(ctx.dom.queryOne(BRIDGE), 3000)
            if (b && b !== TIMEOUT) b.setAttribute("data-open", url)
        })
        wv.channel.on("sdb:entry", (p) => {
            const id = Number(p && p.id)
            if (id > 0) { try { ctx.screen.navigateTo("/entry", { id: String(id) }) } catch (e) {} }
        })
        wv.channel.on("sdb:share", (p) => {
            if (!p) return
            ;["onEpisode", "onAnime", "onStart", "daily", "useShared", "dbFirst", "pullStart"].forEach((k) => { if (typeof p[k] === "boolean") share[k] = p[k] })
            saveShare()
            pushPage()
            if (p.useShared === true && !share.lastPull) pullNow().catch(() => {})
        })
        wv.channel.on("sdb:send", () => { sendNow().catch(() => {}) })
        wv.channel.on("sdb:pull", () => { pullNow().catch(() => {}) })
        wv.channel.on("sdb:resend", () => { writeStore("sent", {}); sendNow().catch(() => {}) })
        wv.channel.on("sdb:refreshall", () => { refreshAll() })
        wv.channel.on("sdb:rmsong", (p) => {
            const v = clean(p && p.v)
            // "<anime id>|<label, like ED 1>|<song key>"
            const parts = v.split("|")
            const id = Number(parts[0])
            const label = parts.length >= 3 ? parts[1] : ""
            const key = parts.length >= 3 ? parts.slice(2).join("|") : parts.slice(1).join("|")
            if (parts.length < 2 || !id || !key) return
            const d = dbRead()
            const a = d.anime[String(id)]
            if (!a || !a.themes) return
            // remove only the copy that was clicked: a repeated song keeps its other copy
            // the label says which list (OP n or ED n): an opening and an ending can be the same song
            const kinds = /^ED/i.test(label) ? ["ed"] : /^OP/i.test(label) ? ["op"] : ["op", "ed"]
            let done = false
            ;["op", "ed"].forEach((k) => {
                const list = a.themes[k] || []
                if (!done && kinds.indexOf(k) >= 0) {
                    let at = list.findIndex((t) => songKey(t) === key && clean(t.label) === label)
                    if (at < 0) at = list.findIndex((t) => songKey(t) === key)
                    if (at >= 0) { list.splice(at, 1); done = true }
                }
                a.themes[k] = list
            })
            dbWrite(d)
            if (manual[id]) {
                ;["op", "ed"].forEach((k) => { if (kinds.indexOf(k) >= 0) manual[id][k] = (manual[id][k] || []).filter((t) => songKey(t) !== key) })
                saveManual()
            }
            const left = (a.themes.op || []).concat(a.themes.ed || []).some((t) => songKey(t) === key)
            if (!left) {
                const pv = viewPrefs[id] = viewPrefs[id] || { hide: [], pick: "" }
                pv.hide = pv.hide || []
                if (pv.hide.indexOf(key) < 0) pv.hide.push(key)
                saveView()
            }
            if (states[id]) { bump(); scheduleBar(0, true) }
        })
        // ---- add a song by hand, and the backup (export / import)
        const tool = { add: "", okn: 0, need: 0, found: null }
        const toolSay = (kind, text, ok) => { tool[kind] = text; if (ok) tool.okn++; pushPage() }
        // puts one song at the end of an opening or ending list of a saved anime (and into the hand-made store); false when it is already there
        function addSongTo(d, id, kind, song) {
            const e = d.anime[String(id)]
            const list = e.themes[kind] = e.themes[kind] || []
            const key = songKey(song)
            if (list.some((t) => songKey(t) === key)) return false
            const item = { label: (kind === "op" ? "OP " : "ED ") + (list.length + 1), title: clean(song.title).slice(0, 200), artist: clean(song.artist).slice(0, 200), link: /^https?:\/\//i.test(clean(song.link)) ? clean(song.link).slice(0, 300) : "", ranges: (song.ranges || []).slice(0, 40) }
            list.push(item)
            const m = manual[id] = manual[id] || { op: [], ed: [] }
            m[kind] = m[kind] || []
            if (!m[kind].some((t) => songKey(t) === key)) m[kind].push({ label: item.label, title: item.title, artist: item.artist, link: item.link, ranges: item.ranges })
            e.updated = Date.now()
            return true
        }
        // ---- checking a song on YouTube: the video title has the song and the artist, or the title has the song and the channel is the artist
        const normSong = (t) => clean(t).toLowerCase().replace(/[\s\-_.,:;!?'"`()\[\]{}\/\\|&~*+=<>@#$%^\u00b7\u30fb\u3000\u2019\u201c\u201d]+/g, "")
        const songForms = (t) => {
            const a = normSong(t), b = normSong(clean(t).replace(/[(\[\uff08][^)\]\uff09]*[)\]\uff09]/g, ""))
            return (b && b !== a ? [a, b] : [a]).filter((x) => x.length >= 2)
        }
        const artistForms = (t) => clean(t).split(/\s*(?:feat\.?|ft\.?|featuring|,|&|\u00d7|\bx\b|\bwith\b|\/)\s*/i).map(normSong).filter((x) => x.length >= 2)
        function songMatch(song, artist, title, channel) {
            const nt = normSong(title), nc = normSong(channel)
            if (!songForms(song).some((f) => nt.indexOf(f) > -1)) return false
            const ar = artistForms(artist)
            return ar.some((f) => nt.indexOf(f) > -1 || nc.indexOf(f) > -1)
        }
        function ytItems(html) {
            const out = []
            try {
                const i = html.indexOf("ytInitialData")
                if (i < 0) return out
                const a = html.indexOf("{", i), b = html.indexOf(";</script>", a)
                if (a < 0 || b < 0) return out
                const stack = [JSON.parse(html.slice(a, b))]
                let guard = 0
                while (stack.length && guard++ < 60000 && out.length < 30) {
                    const o = stack.pop()
                    if (!o || typeof o !== "object") continue
                    if (o.videoRenderer && o.videoRenderer.videoId) {
                        const v = o.videoRenderer
                        const txt = (x) => x && (x.simpleText || (x.runs || []).map((r) => r.text).join("")) || ""
                        out.push({ id: String(v.videoId), title: clean(txt(v.title)), channel: clean(txt(v.ownerText) || txt(v.longBylineText)) })
                        continue
                    }
                    if (Array.isArray(o)) { for (let k = o.length - 1; k >= 0; k--) stack.push(o[k]) }
                    else Object.keys(o).forEach((k) => stack.push(o[k]))
                }
            }
            catch (e) {}
            return out
        }
        const verifiedLinks = {}
        let foundN = 0
        wv.channel.on("sdb:findsong", async (p) => {
            p = p || {}
            const song = clean(p.t), artist = clean(p.r)
            if (!song) return toolSay("add", "Write the song title first.")
            if (!artist) return toolSay("add", "Write the artist first.")
            const n = ++foundN
            tool.found = { n: n, state: "busy", items: [], note: "" }; tool.need = 0; tool.add = ""; pushPage()
            try {
                const html = await getText("https://www.youtube.com/results?search_query=" + encodeURIComponent(song + " " + artist), "YouTube", { "Accept-Language": "en-US,en;q=0.8", "Cookie": "CONSENT=YES+1; SOCS=CAI", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" })
                if (n !== foundN) return
                const items = ytItems(html).slice(0, 12).map((x) => ({ title: x.title, channel: x.channel, url: "https://www.youtube.com/watch?v=" + x.id, ok: songMatch(song, artist, x.title, x.channel) }))
                if (!items.length) { tool.found = { n: n, state: "fail", items: [], note: "YouTube gave no results we could read, so the song could not be checked. You can still add it." }; tool.need = 1; return pushPage() }
                items.sort((a, b) => (b.ok ? 1 : 0) - (a.ok ? 1 : 0))
                const good = items.filter((x) => x.ok)
                good.forEach((x) => { verifiedLinks[x.url] = true })
                tool.found = { n: n, state: "done", items: items.slice(0, 8), note: good.length ? "Pick the video of the song:" : "No video has both the song and the artist in its title (or the artist as channel), so the song could not be verified. You can still pick a video or add it anyway:" }
                tool.need = good.length ? 0 : 1
            }
            catch (e) {
                if (n !== foundN) return
                tool.found = { n: n, state: "fail", items: [], note: "Could not search YouTube (" + String(e && e.message ? e.message : e).slice(0, 80) + "), so the song could not be checked. You can still add it." }
                tool.need = 1
            }
            pushPage()
        })
        wv.channel.on("sdb:addsong", (p) => {
            p = p || {}
            const raw = clean(p.a)
            const m = raw.match(/anime\/(\d+)/) || raw.match(/^(\d+)$/)
            const id = m ? Number(m[1]) : 0
            const title = clean(p.t)
            const kind = p.k === "ed" ? "ed" : "op"
            const link = clean(p.l)
            if (!id) return toolSay("add", "Paste the AniList link of the anime, or its number.")
            if (!title) return toolSay("add", "Write the song title.")
            if (!clean(p.r)) return toolSay("add", "Write the artist. It is needed.")
            if (link && !/^https?:\/\/\S+$/i.test(link)) return toolSay("add", "The video link must start with http:// or https://")
            if (!verifiedLinks[link] && !p.force) { tool.need = 1; return toolSay("add", "This song is not verified yet. Press \"Search YouTube for this song\" and pick a result with a tick, or press \"Add anyway\".") }
            tool.need = 0
            const d = dbRead()
            if (!d.anime[String(id)]) {
                const media = mediaFor(id)
                if (!media) return toolSay("add", "Could not find an anime with that number on AniList.")
                dbEntry(d, media)
            }
            const added = addSongTo(d, id, kind, { title: title, artist: clean(p.r), link: link, ranges: parseRange(p.e) })
            if (!added) return toolSay("add", "That song is already in the " + (kind === "op" ? "openings" : "endings") + " of " + d.anime[String(id)].title + ".")
            dbWrite(d)
            saveManual()
            if (states[id]) { bump(); scheduleBar(0, true) }
            toolSay("add", "Added \"" + title + "\" to " + d.anime[String(id)].title + ". It is sent with your songs when you share (Send now).", true)
        })
        // the backup (tray, bottom): every saved anime as text, and the text merged back in
        function makeBackup() {
            const d = dbRead()
            const out = {}
            Object.keys(d.anime).forEach((id) => { const a = Object.assign({}, d.anime[id]); delete a.manual; out[id] = a })
            return { text: JSON.stringify({ app: "find-op-and-end", version: 1, exported: new Date().toISOString(), anime: out }), count: Object.keys(out).length }
        }
        function mergeBackup(text) {
            let data = null
            try { data = JSON.parse(clean(text)) } catch (e) { data = null }
            if (!data || data.app !== "find-op-and-end" || !data.anime || typeof data.anime !== "object") return "That is not a backup made by this plugin."
            const d = dbRead()
            let newAnime = 0, songs = 0, times = 0
            Object.keys(data.anime).slice(0, 5000).forEach((id) => {
                const src = data.anime[id]
                const n = Number(id)
                if (!n || !src || typeof src !== "object") return
                if (!d.anime[String(n)]) { d.anime[String(n)] = { title: clean(src.title) || ("Anime " + n), malId: Number(src.malId) || 0, themes: { op: [], ed: [] }, episodes: {}, updated: 0 }; newAnime++ }
                const e = d.anime[String(n)]
                if (!e.short && src.short) e.short = clean(src.short)
                if (!(e.names && e.names.length) && Array.isArray(src.names)) e.names = src.names.map(clean).slice(0, 12)
                ;["op", "ed"].forEach((k) => { ((src.themes && src.themes[k]) || []).slice(0, 60).forEach((t) => { if (t && clean(t.title) && addSongTo(d, n, k, t)) songs++ }) })
                Object.keys(src.episodes || {}).slice(0, 2000).forEach((ep) => {
                    const r = src.episodes[ep] || {}
                    const mine = e.episodes[ep] = e.episodes[ep] || {}
                    ;["op", "ed"].forEach((k) => {
                        const t = r[k]
                        if (mine[k] || !t || !(t.startTime >= 0) || !(t.endTime > t.startTime) || t.endTime > 36000) return
                        // times from other people stay yours to use, but are not sent again under your name
                        mine[k] = Object.assign({}, t, t.by && t.by !== contributor() ? { source: "Imported" } : {})
                        times++
                    })
                    if (!mine.op && !mine.ed) delete e.episodes[ep]
                })
                e.updated = Date.now()
            })
            dbWrite(d)
            saveManual()
            return "Imported " + newAnime + " new anime, " + songs + " songs and " + times + " skip times. Nothing you already had was replaced."
        }
        wv.channel.on("sdb:remove", (p) => {
            const d = dbRead()
            delete d.anime[String(p && p.id)]
            dbWrite(d)
        })
        ctx.effect(() => { pushPage() }, [dbState])

        // ------------------------------------------------------------ playback
        // sending: when an episode ends or the player is closed, and when the last episode of an anime ends
        ctx.videoCore.addEventListener("video-status", (event) => { stepWindows(Number(event && event.currentTime)) })
        ctx.videoCore.addEventListener("video-seeked", (event) => { stepWindows(Number(event && event.currentTime)) })
        ctx.videoCore.addEventListener("video-completed", () => {
            if (share.onEpisode || (share.onAnime && curInfo && curInfo.total > 0 && curInfo.epNum >= curInfo.total)) sendNow().catch(() => {})
        })
        ctx.videoCore.addEventListener("video-terminated", () => { if (share.onEpisode) sendNow().catch(() => {}) })
        ctx.videoCore.addEventListener("video-loaded", (event) => {
            const info = event && event.state && event.state.playbackInfo
            if (!info || !info.media) return
            const ep = info.episode && (info.episode.progressNumber || info.episode.episodeNumber)
            // the songs (and their video links) are looked up quietly in the background a few seconds after the episode starts,
            // one request at a time, so the player is never competing with them while it starts buffering
            ctx.setTimeout(() => {
                try {
                    const s = ensure(info.media.id, info.media, ep)
                    if (ep && s.malId && !s.skip) aniskip(s.malId, Number(ep)).then((r) => { s.skip = r; bump() }, () => {})
                }
                catch (e) {}
            }, 6000)
            cur.set({ id: info.media.id, episode: Number(ep) || 0, rev: cur.get().rev + 1 })
            marks = { op: { s: null, e: null }, ed: { s: null, e: null } }
            fmMsg = ""
            curInfo = { media: info.media, total: Number(info.media.episodes) || 0, epNum: Number(ep) || 0, dur: Number(info.mkvMetadata && info.mkvMetadata.duration) || 0, title: titleOf(info.media), rawCh: (info.mkvMetadata && info.mkvMetadata.chapters) || [] }
            epWin = null
            // "clear every episode": hand-made marks are not carried over
            if (!settings.persist) { try { const d = dbRead(); const e = d.anime[String(info.media.id)]; if (e && e.manual) { delete e.manual; dbWrite(d) } } catch (e) {} }
            lastFm = ""
            pushFm()
            applyManualEpisode(info).catch(() => ({})).then((m) => { manualNow = m || {}; return fillSkipData(info) }).catch((e) => console.log("Find Anime Songs: " + String(e && e.message ? e.message : e)))
        })
    })
}
