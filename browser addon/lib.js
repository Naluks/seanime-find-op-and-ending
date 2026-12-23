// Seanime Songs: shared code of the browser add-on (popup + background).
// The song reading (MyAnimeList, AnisongDB, majority vote) is the same code as the Find Anime Songs plugin for Seanime.
const chrome = globalThis.browser || globalThis.chrome // Firefox calls it "browser" (promises); Chrome and Brave use "chrome"

export const SB_URL = "https://ycqkuszusmaivnjydocw.supabase.co"
export const SB_KEY = "sb_publishable_qgKsIERc3IlS_i7fPerRdQ_Tn9JgsP2" // the public key: safe to ship, it can only do what the database rules allow
export const VERSION = "1.4.0"

export const clean = (s) => String(s === undefined || s === null ? "" : s)

export const DEFAULTS = {
    dbFirst: true,     // look in the community database before the song sites
    alsoSites: false,  // also search the song sites when the database already has the songs
    anisongdb: true,
    mal: true,
    autoSend: true,    // add songs found on the sites to the community database
    autoPage: true,    // search by itself when an AniList / MyAnimeList anime page is open
    keepAnime: true,   // put the anime name in a song's YouTube search
    name: "",          // the name on songs you send (empty = a random one)
    aliases: "",       // your own short names, one per line: "tensura = Tensei shitara Slime Datta Ken"
    recognizer: "audd", // "audd" or "acr": the service that names the song you listen to
    auddToken: "",      // your own AudD token (kept only in this browser)
    acrHost: "", acrKey: "", acrSecret: "", // your own ACRCloud project (kept only in this browser)
    listenSeconds: 10,
    showEps: false,     // show which episodes a song plays in
    hideEdSame: false,  // hide an ending that is the same song as an opening
    titleLang: "english", // how an anime's name is shown: "english", "romaji" or "native" (Japanese letters)
    searchMode: "anime",  // what the search box looks for: "anime", "song", "artist" or "both" (song or artist)
}

// ------------------------------------------------------------ storage
export async function load(key, fallback) {
    try {
        const o = await chrome.storage.local.get(key)
        return o && o[key] !== undefined ? o[key] : fallback
    }
    catch (e) { return fallback }
}
export async function save(key, value) {
    try { await chrome.storage.local.set({ [key]: value }) } catch (e) {}
}
export async function getSettings() {
    return Object.assign({}, DEFAULTS, await load("settings", {}))
}
export async function setSettings(patch) {
    const s = Object.assign(await getSettings(), patch)
    await save("settings", s)
    return s
}
const rid = () => Math.random().toString(36).slice(2, 8)
export async function whoAmI() {
    const s = await getSettings()
    if (clean(s.name).trim()) return clean(s.name).trim().slice(0, 40)
    let id = await load("who", "")
    if (!id) { id = "addon-" + rid(); await save("who", id) }
    return id
}
async function reporterId() {
    let id = await load("reporter", "")
    if (!id) { id = "r-" + rid() + rid(); await save("reporter", id) }
    return id
}

// ------------------------------------------------------------ network
export async function fx(url, opts, ms) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), ms || 15000)
    try {
        return await fetch(url, Object.assign({}, opts || {}, { signal: ctl.signal }))
    }
    catch (e) {
        throw new Error(e && e.name === "AbortError" ? "too slow" : clean(e && e.message))
    }
    finally { clearTimeout(timer) }
}
async function getText(url, what) {
    const res = await fx(url, {}, 15000)
    if (!res.ok) throw new Error(what + " HTTP " + res.status)
    return res.text()
}
export async function postJson(url, body, what) {
    const res = await fx(url, { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify(body) }, 15000)
    if (!res.ok) throw new Error(what + " HTTP " + res.status)
    return res.json()
}
const sbHeaders = (extra) => Object.assign({ "apikey": SB_KEY }, extra || {})
export async function sbGet(path, what) {
    const res = await fx(SB_URL + "/rest/v1/" + path, { headers: sbHeaders({ "Accept": "application/json" }) }, 15000)
    if (!res.ok) { const e = new Error(what + " HTTP " + res.status); e.status = res.status; throw e }
    return res.json()
}
export async function sbPost(table, rows, conflict, merge) {
    const res = await fx(SB_URL + "/rest/v1/" + table + "?on_conflict=" + conflict, {
        method: "POST",
        headers: sbHeaders({ "Content-Type": "application/json", "Prefer": (merge ? "resolution=merge-duplicates" : "resolution=ignore-duplicates") + ",return=minimal" }),
        body: JSON.stringify(rows),
    }, 20000)
    if (!res.ok) { const e = new Error("HTTP " + res.status + " " + clean(await res.text()).slice(0, 140)); e.status = res.status; throw e }
}

// ------------------------------------------------------------ the song reading code of the plugin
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

function anisongdbQueries(names) {
    const out = []
    ;(names || []).forEach((n) => {
        const base = clean(n)
        const cut = base.replace(/\b(\d+(st|nd|rd|th)\s+season|season\s*\d+|the\s+final\s+season|final\s+season|part\s*\d+(\s*(&|and|-)\s*\d+)?|cour\s*\d+|\d+(st|nd|rd|th)\s+cour)\b/gi, " ").replace(/\s+/g, " ").trim()
        ;[cut, base].forEach((x) => { if (x && x.length > 2 && out.indexOf(x) < 0) out.push(x) })
    })
    return out
}

function songKey(t) {
    const k = clean(t.title).toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9\u00c0-\uffff]+/g, "")
    return k || ("#" + clean(t.label))
}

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


const songCount = (d) => (d ? d.op.length + d.ed.length : 0)
export { songCount, songKey }

// ------------------------------------------------------------ names, abbreviations, search
// a name for matching: lower case, no punctuation (Japanese letters are kept)
export const norm = (t) => clean(t).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ").replace(/\s+/g, " ").trim()
const STOP = { no: 1, wa: 1, ga: 1, to: 1, ni: 1, de: 1, wo: 1, o: 1, the: 1, of: 1, a: 1, an: 1, in: 1, and: 1, na: 1, e: 1, mo: 1, ka: 1, ha: 1 }

// short names made from a title: the initials ("Tensei shitara Slime Datta Ken" -> "tsdk"), also without small words
export function abbreviations(names) {
    const out = []
    const add = (x) => { if (x && x.length >= 2 && x.length <= 10 && out.indexOf(x) < 0) out.push(x) }
    ;(names || []).forEach((n0) => {
        // "4th Season", "Part 2", "Cour 2" are not part of a short name
        const n = clean(n0).replace(/\b(\d+(st|nd|rd|th)\s+season|season\s*\d+|the\s+final\s+season|final\s+season|part\s*\d+|cour\s*\d+|\d+(st|nd|rd|th)\s+cour)\b/gi, " ")
        const w = norm(n).split(" ").filter(Boolean)
        if (w.length < 2 || !/^[a-z0-9 ]+$/.test(norm(n))) return
        add(w.map((x) => x[0]).join(""))
        add(w.filter((x) => !STOP[x]).map((x) => x[0]).join(""))
    })
    return out
}
export const namesOf = (m) => {
    const t = (m && m.title) || {}
    return [t.english, t.romaji, t.native].concat((m && m.synonyms) || []).map(clean).map((x) => x.trim()).filter((x, i, a) => x && a.indexOf(x) === i)
}
// the name to show: english, romaji (Japanese in our letters) or native (Japanese letters)
export const displayTitle = (m, lang) => {
    const t = (m && m.title) || {}
    const pick = lang === "romaji" ? [t.romaji, t.english, t.native] : lang === "native" ? [t.native, t.romaji, t.english] : [t.english, t.romaji, t.native]
    return clean(pick.filter(Boolean)[0] || "Anime " + (m && m.id))
}
export const titleOf = (m) => {
    const t = (m && m.title) || {}
    return clean(t.english || t.romaji || t.native || "Anime " + (m && m.id))
}
// everything a search can match for one anime
export const searchText = (m) => {
    const n = namesOf(m)
    return n.map(norm).concat(abbreviations(n)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join("|")
}

// the user's own short names: "tensura = Tensei shitara Slime Datta Ken"
export function parseAliases(text) {
    const map = {}
    clean(text).split(/\r?\n/).forEach((line) => {
        const i = line.indexOf("=")
        if (i < 1) return
        const k = norm(line.slice(0, i)), v = line.slice(i + 1).trim()
        if (k && v) map[k] = v
    })
    return map
}

const ANILIST = "https://graphql.anilist.co"
const MEDIA_FIELDS = "id idMal title{romaji english native} synonyms format seasonYear coverImage{medium}"
async function anilist(query, variables) {
    const res = await fx(ANILIST, { method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify({ query: query, variables: variables }) }, 15000)
    if (!res.ok) throw new Error("AniList HTTP " + res.status)
    const j = await res.json()
    if (j.errors && j.errors.length) throw new Error("AniList: " + clean(j.errors[0].message))
    return j.data
}
const slim = (m) => ({ id: m.id, idMal: m.idMal || 0, title: m.title || {}, synonyms: m.synonyms || [], format: m.format || "", year: m.seasonYear || 0, cover: (m.coverImage && m.coverImage.medium) || "" })

export async function animeById(id, malId) {
    const q = "query($id:Int,$mal:Int){Media(id:$id,idMal:$mal,type:ANIME){" + MEDIA_FIELDS + "}}"
    const d = await anilist(q, id ? { id: Number(id) } : { mal: Number(malId) })
    return d && d.Media ? slim(d.Media) : null
}
async function anilistSearch(text) {
    const q = "query($s:String){Page(perPage:8){media(search:$s,type:ANIME,sort:SEARCH_MATCH){" + MEDIA_FIELDS + "}}}"
    const d = await anilist(q, { s: text })
    return ((d && d.Page && d.Page.media) || []).map(slim)
}

// the names of every anime this add-on has seen, kept on this computer
async function nameIndex() { return load("names", {}) }
export async function remember(m) {
    if (!m || !m.id) return
    const idx = await nameIndex()
    idx[m.id] = Object.assign({}, m, { st: searchText(m) })
    const keys = Object.keys(idx)
    if (keys.length > 3000) delete idx[keys[0]]
    await save("names", idx)
}
// one row for the community database, so anime can be found there by any of its names
export async function shareNames(m) {
    try {
        const t = m.title || {}
        await sbPost("anime_names", [{ anilist_id: m.id, mal_id: m.idMal || null, romaji: clean(t.romaji).slice(0, 200), english: clean(t.english).slice(0, 200), native: clean(t.native).slice(0, 200), search_text: searchText(m).slice(0, 1500), year: m.year || null }], "anilist_id", false)
    }
    catch (e) {}
}
function fromRow(r) {
    return { id: Number(r.anilist_id), idMal: Number(r.mal_id) || 0, title: { romaji: r.romaji || "", english: r.english || "", native: r.native || "" }, synonyms: [], format: "", year: r.year || 0, cover: "" }
}

// Find an anime by any of its names: Japanese, English, a short name. Order: this computer, the community database, AniList.
export async function searchAnime(text, settings) {
    const raw = clean(text).trim()
    if (!raw) return []
    const aliases = parseAliases(settings && settings.aliases)
    const q = norm(raw)
    const queries = [raw]
    if (aliases[q]) queries.unshift(aliases[q])
    const out = []
    const seen = {}
    const push = (m, from) => { if (m && m.id && !seen[m.id]) { seen[m.id] = 1; out.push(Object.assign({ from: from }, m)) } }
    for (const query of queries) {
        const nq = norm(query)
        if (!nq) continue
        const idx = await nameIndex()
        const local = Object.keys(idx).map((k) => idx[k]).filter((m) => ("|" + m.st + "|").indexOf(nq) >= 0)
        // exact name matches first
        local.sort((a, b) => (("|" + a.st + "|").indexOf("|" + nq + "|") >= 0 ? 0 : 1) - (("|" + b.st + "|").indexOf("|" + nq + "|") >= 0 ? 0 : 1))
        local.slice(0, 6).forEach((m) => push(m, "this computer"))
        if (settings && settings.dbFirst && out.length < 4) {
            try {
                const rows = await sbGet("anime_names?select=*&search_text=ilike." + encodeURIComponent("*" + nq.replace(/[*%]/g, "") + "*") + "&limit=8", "Community names")
                rows.forEach((r) => push(fromRow(r), "community database"))
            }
            catch (e) {}
        }
        if (out.length < 3) {
            try { (await anilistSearch(query)).forEach((m) => { push(m, "AniList"); remember(m); shareNames(m) }) }
            catch (e) { if (!out.length) throw e }
        }
    }
    return out.slice(0, 8)
}

// ------------------------------------------------------------ what page am I on?
// A page address can already say which anime it is (AniList / MyAnimeList); other sites only give a title.
export function fromUrl(url) {
    const u = clean(url)
    let m = u.match(/^https?:\/\/(?:www\.)?anilist\.co\/anime\/(\d+)/i)
    if (m) return { anilist: Number(m[1]) }
    m = u.match(/^https?:\/\/(?:www\.)?myanimelist\.net\/anime\/(\d+)/i)
    if (m) return { mal: Number(m[1]) }
    return null
}
// the anime name out of a page title such as "Watch Tensura Season 4 Episode 3 English Subbed - SiteName"
export function titleFromPage(title) {
    let t = clean(title).replace(/\s+/g, " ").trim()
    const parts = t.split(/\s+[|\u2013\u2014\u00b7]\s+|\s+-\s+/).map((x) => x.trim()).filter(Boolean)
    const strip = (x) => x
        .replace(/^(watch|stream|read|anime)\s+/i, "")
        .replace(/\b(episode|ep\.?|eps?)\s*\d+(\s*-\s*\d+)?\b.*$/i, "")
        .replace(/\b(english\s+)?(subbed|dubbed|sub|dub)\b.*$/i, "")
        .replace(/\b(online|for free|free|hd|full|1080p|720p)\b.*$/i, "")
        .replace(/\(\s*(tv|ova|ona|movie)\s*\)/ig, "")
        .replace(/\s+/g, " ").trim()
    const out = []
    parts.forEach((p) => { const s = strip(p); if (s.length >= 2 && out.indexOf(s) < 0) out.push(s) })
    return out.slice(0, 3)
}

// ------------------------------------------------------------ the songs
export async function fromMalPage(malId) {
    const html = await getText("https://myanimelist.net/anime/" + malId, "MyAnimeList")
    const a = parseMalPage(html), b = parseMalText(html), c = parseMalSpans(html)
    let best = a
    ;[b, c].forEach((x) => { if (songCount(x) > songCount(best)) best = x })
    const tidy = (t) => clean(t).replace(/&nbsp;?|\u00a0/gi, " ").replace(/\s+/g, " ").replace(/\s+Edit$/i, "").trim()
    ;["op", "ed"].forEach((k) => { best[k] = best[k].map((t) => Object.assign({}, t, { title: tidy(t.title), artist: tidy(t.artist) })) })
    return best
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
        mine.forEach((r) => {
            if (r.isDub) return
            const m = clean(r.songType).match(/^(opening|ending)\s*(\d+)?/i)
            if (!m || !clean(r.songName).trim()) return
            out[m[1].toLowerCase() === "opening" ? "op" : "ed"].push({ n: Number(m[2]) || 99, title: clean(r.songName).trim(), artist: clean(r.songArtist).trim(), ranges: [] })
        })
        ;["op", "ed"].forEach((k) => {
            out[k].sort((a, b) => a.n - b.n)
            out[k] = out[k].map((t, i) => ({ label: (k === "op" ? "OP " : "ED ") + (i + 1), title: t.title, artist: t.artist, ranges: [] }))
        })
        return out
    }
    throw new Error("AnisongDB has no entry for " + (tried.join(" / ") || "this anime"))
}

// the community database: every contributor's list is kept apart and a song stays when most lists have it
async function legacyShared(id) {
    const rows = await sbGet("songs?select=themes&anilist_id=eq." + id + "&limit=1", "Community songs")
    const t = rows && rows[0] && rows[0].themes
    if (t && ((t.op && t.op.length) || (t.ed && t.ed.length))) return { op: t.op || [], ed: t.ed || [] }
    return null
}
export async function communitySongs(anilistId) {
    const id = Number(anilistId)
    let rows
    try { rows = await sbGet("song_lists?select=themes,by_name&anilist_id=eq." + id + "&limit=50", "Community songs") }
    catch (e) { return legacyShared(id).catch(() => null) }
    if (!rows || !rows.length) return legacyShared(id).catch(() => null)
    let reports = []
    try { reports = await sbGet("song_reports?select=song_key,reporter&anilist_id=eq." + id + "&limit=1000", "Song reports") } catch (e) {}
    const merged = consensusSongs(rows, reports)
    if (!merged) return null
    // songs the database owner has hidden (the table song_hidden) never show
    let hidden = {}
    try { (await sbGet("song_hidden?select=song_key&anilist_id=eq." + id + "&limit=500", "Hidden songs")).forEach((r) => { hidden[clean(r.song_key)] = 1 }) } catch (e) {}
    ;["op", "ed"].forEach((k) => { merged[k] = merged[k].filter((t) => !hidden[songKey(t)]) })
    return songCount(merged) ? merged : null
}

const SITES = [
    { key: "db", name: "Community database" },
    { key: "anisongdb", name: "AnisongDB" },
    { key: "mal", name: "MyAnimeList" },
]
export const SITE_NAME = { db: "Community database", anisongdb: "AnisongDB", mal: "MyAnimeList" }

function withTimeout(p, ms) {
    return new Promise((resolve) => {
        const t = setTimeout(() => resolve({ err: "too slow" }), ms)
        p.then((v) => { clearTimeout(t); resolve({ v: v }) }, (e) => { clearTimeout(t); resolve({ err: clean(e && e.message).slice(0, 90) }) })
    })
}

// Songs of one anime. Result: { op, ed, bySite, report:[{name,state}], from:"db"|"sites", fresh }
// force = ignore what was saved on this computer
export async function getSongs(media, settings, force) {
    const key = "songs-" + media.id
    const cacheMs = 24 * 3600 * 1000
    if (!force) {
        const hit = await load(key, null)
        if (hit && Date.now() - hit.at < cacheMs && hit.sig === sourcesSig(settings)) return Object.assign({}, hit.data, { cached: true })
    }
    const report = []
    const bySite = {}
    let from = "sites"
    {
        const r = await withTimeout(communitySongs(media.id), 10000)
        if (r.v) {
            bySite.db = { op: dedupeSongs(r.v.op, "OP ", SITE_NAME.db), ed: dedupeSongs(r.v.ed, "ED ", SITE_NAME.db) }
            report.push({ name: SITE_NAME.db, state: songCount(r.v) + " songs" })
        }
        else report.push({ name: SITE_NAME.db, state: r.err ? "failed: " + r.err : "nothing listed" })
    }
    const haveDb = !!bySite.db
    const askSites = !(settings.dbFirst && haveDb && !settings.alsoSites && !force)
    const sentToSites = {}
    if (askSites) {
        const names = namesOf(media)
        const jobs = []
        if (settings.anisongdb) jobs.push({ key: "anisongdb", run: () => fromAnisongDb(names, media.id, media.idMal) })
        if (settings.mal && media.idMal) jobs.push({ key: "mal", run: () => fromMalPage(media.idMal) })
        else if (settings.mal) report.push({ name: SITE_NAME.mal, state: "no MyAnimeList id on AniList" })
        const got = await Promise.all(jobs.map((j) => withTimeout(j.run(), 12000)))
        got.forEach((g, i) => {
            const k = jobs[i].key
            if (g.v && songCount(g.v)) {
                bySite[k] = { op: dedupeSongs(g.v.op, "OP ", SITE_NAME[k]), ed: dedupeSongs(g.v.ed, "ED ", SITE_NAME[k]) }
                sentToSites[k] = 1
                report.push({ name: SITE_NAME[k], state: songCount(g.v) + " songs" })
            }
            else report.push({ name: SITE_NAME[k], state: g.err ? "failed: " + g.err : "nothing listed" })
        })
    }
    ;[!settings.anisongdb ? "anisongdb" : "", !settings.mal ? "mal" : ""].filter(Boolean).forEach((k) => report.push({ name: SITE_NAME[k], state: "off" }))
    // the fullest list wins; with equal lists the earlier one (database, AnisongDB, MyAnimeList) wins
    let win = ""
    SITES.forEach((s) => { const b = bySite[s.key]; if (b && (!win || songCount(b) > songCount(bySite[win]))) win = s.key })
    if (haveDb && settings.dbFirst && !force && !settings.alsoSites) win = "db"
    if (!win) return { op: [], ed: [], bySite: {}, report: report, from: "none" }
    from = win === "db" ? "db" : "sites"
    const data = { op: bySite[win].op, ed: bySite[win].ed, bySite: bySite, report: report, from: from, win: win, found: Object.keys(sentToSites) }
    await save(key, { at: Date.now(), sig: sourcesSig(settings), data: data })
    return data
}
const sourcesSig = (s) => [s.dbFirst ? 1 : 0, s.alsoSites ? 1 : 0, s.anisongdb ? 1 : 0, s.mal ? 1 : 0].join("")

// what the person sees: hidden songs removed, numbered again from 1, optionally from one site only
export async function viewPrefs() { return load("view", {}) }
// text MyAnimeList adds after an artist ("(eps 4,6,8) More Videos Episode Videos ...") is removed; the artist stays whole and the episodes go to ranges
export function cleanSong(t) {
    let a = clean(t.artist).replace(/&nbsp;?|\u00a0/gi, " ").replace(/\s+/g, " ").trim()
    let eps = ""
    const m = a.match(/\(\s*eps?\b[^)]*\)?/i)
    if (m) { eps = m[0]; a = a.slice(0, m.index) }
    a = a.replace(/\s+(more videos|episode videos)\b[\s\S]*$/i, "").replace(/(\s+episode\s+\d+)+\s*$/i, "").replace(/\s+Edit$/i, "").trim()
    const out = Object.assign({}, t, { artist: a })
    if ((!out.ranges || !out.ranges.length) && eps) out.ranges = parseRange(eps.replace(/[()]/g, ""))
    return out
}
export function epsText(t) {
    return t.ranges && t.ranges.length ? "eps " + t.ranges.map((r) => (r[0] === r[1] ? r[0] : r[0] + "-" + r[1])).join(", ") : ""
}

// what the person sees: hidden songs removed, numbered again from 1, optionally from one site only.
// opts.edSame: leave out an ending that is the same song as an opening.
export function shown(data, pv, opts) {
    pv = pv || {}
    opts = opts || {}
    if (!data) return { op: [], ed: [], hidden: 0, pick: "", sites: [] }
    const base0 = pv.pick && data.bySite && data.bySite[pv.pick] ? data.bySite[pv.pick] : data
    const base = { op: base0.op.map(cleanSong), ed: base0.ed.map(cleanSong) }
    // songs you added by hand are put after the others
    const man = opts.manual || { op: [], ed: [] }
    ;["op", "ed"].forEach((k) => {
        const have = {}
        base[k].forEach((t) => { have[songKey(t)] = 1 })
        ;(man[k] || []).forEach((t) => { const key = songKey(t); if (!have[key]) { have[key] = 1; base[k].push(Object.assign({}, t, { src: "added by you" })) } })
    })
    if (opts.edSame) {
        const ops = {}
        base.op.forEach((t) => { ops[songKey(t)] = 1 })
        base.ed = base.ed.filter((t) => { const k = songKey(t); return k.charAt(0) === "#" || !ops[k] })
    }
    const hide = {}
    ;(pv.hide || []).forEach((k) => { hide[k] = 1 })
    let hidden = 0
    const keep = (l) => l.filter((t) => { if (hide[songKey(t)]) { hidden++; return false } return true })
    const number = (l, p) => keep(l).map((t, i) => Object.assign({}, t, { label: p + (i + 1) }))
    const sites = SITES.map((s) => s.key).filter((k) => data.bySite && data.bySite[k])
    return { op: number(base.op, "OP "), ed: number(base.ed, "ED "), hidden: hidden, pick: base0 === data ? "" : pv.pick, sites: sites }
}
export async function setPref(id, patch) {
    const all = await viewPrefs()
    all[id] = Object.assign({ hide: [], pick: "" }, all[id] || {}, patch)
    await save("view", all)
    return all[id]
}

// ------------------------------------------------------------ songs added by hand
export async function manualSongs(id) {
    const m = await load("manual-" + id, null)
    return { op: (m && m.op) || [], ed: (m && m.ed) || [] }
}
// false when the song is already there
export async function addManual(media, kind, song) {
    const m = await manualSongs(media.id)
    const list = m[kind]
    const key = songKey(song)
    if (list.some((t) => songKey(t) === key)) return false
    list.push({ label: (kind === "op" ? "OP " : "ED ") + (list.length + 1), title: clean(song.title).slice(0, 200), artist: clean(song.artist).slice(0, 200), link: /^https?:\/\//i.test(clean(song.link)) ? clean(song.link) : "", ranges: Array.isArray(song.ranges) ? song.ranges : [] })
    await save("manual-" + media.id, m)
    return true
}
export const epRanges = (text) => parseRange(text)
// checking a song on YouTube: the title has the song and the artist, or the title has the song and the channel is the artist
const normSong = (t) => clean(t).toLowerCase().replace(/[\s\-_.,:;!?'"`()\[\]{}\/\\|&~*+=<>@#$%^\u00b7\u30fb\u3000\u2019\u201c\u201d]+/g, "")
const songForms = (t) => {
    const a = normSong(t), b = normSong(clean(t).replace(/[(\[\uff08][^)\]\uff09]*[)\]\uff09]/g, ""))
    return (b && b !== a ? [a, b] : [a]).filter((x) => x.length >= 2)
}
const artistForms = (t) => clean(t).split(/\s*(?:feat\.?|ft\.?|featuring|,|&|\u00d7|\bx\b|\bwith\b|\/)\s*/i).map(normSong).filter((x) => x.length >= 2)
export function songMatch(song, artist, title, channel) {
    const nt = normSong(title), nc = normSong(channel)
    if (!songForms(song).some((f) => nt.indexOf(f) > -1)) return false
    return artistForms(artist).some((f) => nt.indexOf(f) > -1 || nc.indexOf(f) > -1)
}
export function ytItems(html) {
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
                const txt = (x) => (x && (x.simpleText || (x.runs || []).map((r) => r.text).join(""))) || ""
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
// the results for "<song> <artist>", the ones that really are the song first; throws when YouTube cannot be read
export async function findOnYoutube(song, artist) {
    const res = await fx("https://www.youtube.com/results?hl=en&search_query=" + encodeURIComponent(clean(song) + " " + clean(artist)), { credentials: "omit" }, 12000)
    if (!res.ok) throw new Error("YouTube HTTP " + res.status)
    const items = ytItems(await res.text()).slice(0, 12).map((x) => ({ title: x.title, channel: x.channel, url: "https://www.youtube.com/watch?v=" + x.id, ok: songMatch(song, artist, x.title, x.channel) }))
    items.sort((a, b) => (b.ok ? 1 : 0) - (a.ok ? 1 : 0))
    return items.slice(0, 8)
}

// a YouTube link for a song: the saved video when there is one, else a search "<anime> <song> - <artist>"
export function songLink(t, animeName, keepAnime) {
    if (/^https?:\/\//i.test(clean(t.link))) return clean(t.link)
    const q = [keepAnime ? clean(animeName) : "", clean(t.title)].filter(Boolean).join(" ") + (clean(t.artist) ? " - " + clean(t.artist) : "")
    return "https://www.youtube.com/results?search_query=" + encodeURIComponent(q)
}

// ------------------------------------------------------------ sending to the community database
const plain = (l) => l.map((t) => ({ label: clean(t.label), title: clean(t.title), artist: clean(t.artist), link: clean(t.link), ranges: Array.isArray(t.ranges) ? t.ranges : [] }))
// your own list for one anime (sent again whenever it changes, it replaces your older list; other people's lists are never touched)
export async function sendMine(media, data, settings) {
    const pv = (await viewPrefs())[media.id] || {}
    const man = await manualSongs(media.id)
    // a list taken from the community database is not yours: only what you added by hand is sent then
    const own = data && data.from !== "db" ? data : { op: [], ed: [], bySite: {} }
    const list = shown(own, Object.assign({}, pv, { pick: own === data ? (pv.pick || data.win) : "" }), { manual: man })
    if (!songCount(list)) return "nothing to send"
    const themes = { op: plain(list.op), ed: plain(list.ed) }
    if (JSON.stringify(themes).length > 19000) return "list too long"
    const sig = JSON.stringify([themes.op.map(songKey), themes.ed.map(songKey)])
    const sent = await load("sent", {})
    if (sent[media.id] === sig) return "already sent"
    const row = { anilist_id: media.id, mal_id: media.idMal || null, title: titleOf(media).slice(0, 200), themes: themes, by_name: (await whoAmI()).slice(0, 40) }
    try { await sbPost("song_lists", [row], "anilist_id,by_name", true) }
    catch (e) {
        if (e.status === 404) { await sbPost("songs", [row], "anilist_id", false) }
        else if (e.status === 401 || e.status === 403) throw new Error("the database refused the update: run the newest supabase-setup.sql in Supabase")
        else throw e
    }
    sent[media.id] = sig
    await save("sent", sent)
    shareNames(media)
    return "sent"
}
// "this song is wrong": three different people hide it for everybody (the database does the counting)
export async function reportSong(media, t) {
    const row = { anilist_id: media.id, song_key: songKey(t).slice(0, 190), reporter: await reporterId(), title: clean(t.title).slice(0, 200), artist: clean(t.artist).slice(0, 200) }
    try { await sbPost("song_reports", [row], "anilist_id,song_key,reporter", false) }
    catch (e) {
        if (e.status === 400) { await sbPost("song_reports", [{ anilist_id: row.anilist_id, song_key: row.song_key, reporter: row.reporter }], "anilist_id,song_key,reporter", false) }
        else throw e
    }
}

// everything for an anime that was picked: remember its names, find the songs, send them
export async function lookup(media, settings, force) {
    await remember(media)
    const data = await getSongs(media, settings, force)
    let sent = ""
    if (settings.autoSend && data.from === "sites" && songCount(data)) {
        try { sent = await sendMine(media, data, settings) } catch (e) { sent = "could not send: " + clean(e.message).slice(0, 120) }
    }
    return { data: data, sent: sent }
}


// ------------------------------------------------------------ episodes: which song plays when, and where to skip
// the episode number a page talks about: "Episode 5", "Ep. 5", "?ep=5", "/episode/5", "-episode-5"; 0 when none is found
export function episodeFromText() {
    for (let i = 0; i < arguments.length; i++) {
        const t = clean(arguments[i])
        if (!t) continue
        const m = t.match(/[?&](?:ep|episode)=(\d{1,4})\b/i) || t.match(/\bepisode[\s_\/-]*(\d{1,4})\b/i) || t.match(/\bep\.?[\s_-]*(\d{1,4})\b/i)
        if (m && Number(m[1]) > 0) return Number(m[1])
    }
    return 0
}
export const inRanges = (t, ep) => ep > 0 && (t.ranges || []).some((r) => ep >= r[0] && ep <= r[1])
export const clock = (sec) => { const x = Math.round(Number(sec) || 0); return Math.floor(x / 60) + ":" + ("0" + (x % 60)).slice(-2) }

const skipCache = {}
// opening and ending times of one episode: AniSkip first, then what people sent to the community database
export async function skipTimes(media, ep) {
    const key = media.id + ":" + ep
    if (skipCache[key]) return skipCache[key]
    const out = { op: null, ed: null, from: {} }
    if (Number(media.idMal) > 0) {
        try {
            const res = await fx("https://api.aniskip.com/v2/skip-times/" + Number(media.idMal) + "/" + ep + "?types=op&types=ed&episodeLength=0", { headers: { "Accept": "application/json" } }, 12000)
            if (res.ok) {
                const json = await res.json()
                ;((json && json.results) || []).forEach((x) => {
                    const iv = x && x.interval
                    if (!iv || !(Number(iv.endTime) > Number(iv.startTime))) return
                    const kind = /ed$/.test(clean(x.skipType)) ? "ed" : /op$/.test(clean(x.skipType)) ? "op" : ""
                    if (kind && !out[kind]) { out[kind] = { startTime: Number(iv.startTime), endTime: Number(iv.endTime) }; out.from[kind] = "AniSkip" }
                })
            }
        }
        catch (e) {}
    }
    if (!out.op || !out.ed) {
        try {
            const rows = await sbGet("skip_times?select=kind,start_time,end_time&anilist_id=eq." + Number(media.id) + "&episode=eq." + ep + "&limit=200", "Community skip times")
            ;["op", "ed"].forEach((kind) => {
                if (out[kind]) return
                const votes = {}
                ;(rows || []).filter((r) => r.kind === kind && Number(r.end_time) > Number(r.start_time)).forEach((r) => {
                    const k = Math.round(r.start_time) + "-" + Math.round(r.end_time)
                    votes[k] = votes[k] || { n: 0, startTime: Number(r.start_time), endTime: Number(r.end_time) }
                    votes[k].n++
                })
                let best = null
                Object.keys(votes).forEach((k) => { if (!best || votes[k].n > best.n) best = votes[k] })
                if (best) { out[kind] = { startTime: best.startTime, endTime: best.endTime }; out.from[kind] = "community database" }
            })
        }
        catch (e) {}
    }
    skipCache[key] = out
    return out
}
