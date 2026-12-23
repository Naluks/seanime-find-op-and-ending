import {
    getSettings, setSettings, DEFAULTS, fromUrl, titleFromPage, animeById, searchAnime, lookup, getSongs, shown, viewPrefs, setPref,
    songLink, songCount, songKey, titleOf, displayTitle, cleanSong, epsText, reportSong, sendMine, SITE_NAME, remember, whoAmI, load, save,
    episodeFromText, inRanges, clock, skipTimes, manualSongs, addManual, epRanges, findOnYoutube,
} from "./lib.js"
import { recordTab, recognize, findAnime, searchSongs } from "./listen.js"
const chrome = globalThis.browser || globalThis.chrome // Firefox calls it "browser" (promises); Chrome and Brave use "chrome"

const $ = (id) => document.getElementById(id)
// building the page with text nodes only: song names come from the internet and are never put in as HTML
function h(tag, props, kids) {
    const e = document.createElement(tag)
    Object.keys(props || {}).forEach((k) => {
        if (k === "class") e.className = props[k]
        else if (k === "text") e.textContent = props[k]
        else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), props[k])
        else e.setAttribute(k, props[k])
    })
    ;(kids || []).forEach((c) => { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c) })
    return e
}

const nameOf = (m) => displayTitle(m, state.settings && state.settings.titleLang)
const state = { episode: 0, skip: null, settings: null, media: null, cands: [], data: null, sent: "", busy: false, msg: "", err: false, token: 0 }

function setStatus(text, err) {
    state.msg = text
    state.err = !!err
    const s = $("status")
    s.textContent = text
    s.className = "status" + (err ? " err" : "")
}

// ------------------------------------------------------------ the anime to search
function renderChips() {
    const box = $("chips")
    box.textContent = ""
    if (!state.cands.length) { box.appendChild(h("div", { class: "empty", text: "No anime detected on this page. Type a name below." })); return }
    state.cands.forEach((m) => {
        const t = m.title || {}
        const main = nameOf(m)
        const sub = [t.romaji && t.romaji !== main ? t.romaji : "", t.native && t.native !== main ? t.native : "", m.year ? String(m.year) : "", m.format].filter(Boolean).join(" | ")
        box.appendChild(h("div", { class: "chip" + (state.media && state.media.id === m.id ? " on" : ""), title: sub, onclick: () => choose(m, false) }, [main, sub ? h("small", { text: sub }) : null]))
    })
}

async function choose(m, force) {
    $("hits").hidden = true
    const mine = ++state.token
    state.media = m
    state.data = null
    state.sent = ""
    renderChips()
    renderLists()
    setStatus("Searching the songs of " + nameOf(m) + "...")
    try {
        const r = await lookup(m, state.settings, !!force)
        if (mine !== state.token) return
        state.data = r.data
        state.sent = r.sent
    }
    catch (e) {
        if (mine !== state.token) return
        setStatus("Could not search: " + e.message, true)
        return
    }
    renderAll()
}

function renderHits(text, groups) {
    const box = $("hits")
    box.textContent = ""
    box.hidden = false
    groups.forEach((g) => {
        const media = g.media ? { id: g.anilist, idMal: g.mal, title: g.media.title } : { id: g.anilist, idMal: g.mal, title: { english: g.name } }
        const nm = h("div", { class: "nm", text: (g.anilist || g.name) ? nameOf(media) : "MyAnimeList #" + g.mal, title: "Show the songs of this anime", onclick: async () => {
            $("hits").hidden = true
            let m = null
            try { m = g.anilist ? await animeById(g.anilist, 0) : await animeById(0, g.mal) } catch (e) {}
            if (!m) { setStatus("Could not open that anime.", true); return }
            state.cands = [m]; renderChips(); choose(m, false)
        } })
        const rows = g.songs.slice(0, 6).map((s) => h("div", { class: "s", text: s.label + "  " + s.title + (s.artist ? " - " + s.artist : "") + "  (" + s.source + ")" }))
        box.appendChild(h("div", { class: "hit" }, [nm].concat(rows)))
    })
}
async function search(text) {
    const mode = state.settings.searchMode || "anime"
    if (mode !== "anime") {
        const mine = ++state.token
        setStatus("Looking for songs matching \"" + text + "\"...")
        try {
            const groups = await searchSongs(text, mode, state.settings)
            if (mine !== state.token) return
            if (!groups.length) { $("hits").hidden = true; setStatus("No song found for \"" + text + "\".", true); return }
            setStatus(groups.length + " anime with a matching song. Click one to see all its songs.")
            renderHits(text, groups)
        }
        catch (e) { if (mine === state.token) setStatus("Search failed: " + e.message, true) }
        return
    }
    $("hits").hidden = true
    const mine = ++state.token
    setStatus("Looking for \"" + text + "\"...")
    try {
        const found = await searchAnime(text, state.settings)
        if (mine !== state.token) return
        if (!found.length) { state.cands = []; renderChips(); setStatus("No anime found for \"" + text + "\".", true); return }
        state.cands = found
        renderChips()
        await choose(found[0], false)
    }
    catch (e) { if (mine === state.token) setStatus("Search failed: " + e.message, true) }
}

// ------------------------------------------------------------ the song lists
async function reshow() {
    state.pv = (await viewPrefs())[state.media.id] || {}
    state.manual = await manualSongs(state.media.id)
}
function songCard(t, kind) {
    const anime = titleOf(state.media)
    const key = songKey(t)
    const acts = h("div", { class: "acts" }, [
        h("a", { href: songLink(t, anime, state.settings.keepAnime), target: "_blank", rel: "noopener", text: "YouTube" }),
        h("span", { class: "l", text: "Hide", onclick: () => hideSong(key) }),
        h("span", { class: "l bad", text: "Report wrong", title: "Three different people reporting a song hides it for everybody", onclick: () => report(t) }),
    ])
    return h("div", { class: "song" + (inRanges(t, state.episode) ? " now" : "") }, [
        h("div", { class: "top" }, [h("span", { class: "tag", text: t.label }), h("div", {}, [h("div", { class: "t", text: t.title }), t.artist ? h("div", { class: "a", text: t.artist }) : null])]),
        state.settings.showEps && epsText(t) ? h("div", { class: "eps acts", text: epsText(t) }) : null,
        t.src ? h("div", { class: "src acts", text: t.src }) : null,
        acts,
    ])
}
function renderLists() {
    const box = $("lists"), sites = $("sites"), foot = $("foot"), head = $("heading")
    box.textContent = ""; sites.textContent = ""; foot.textContent = ""
    head.hidden = !state.media
    head.textContent = ""
    if (state.media) head.appendChild(h("a", { href: "https://anilist.co/anime/" + state.media.id, target: "_blank", rel: "noopener", title: "Open on AniList", text: nameOf(state.media) }))
    if (!state.media || !state.data) return
    const pv = state.pv || {}
    const v = shown(state.data, pv, { edSame: state.settings.hideEdSame, manual: state.manual })
    ;[["op", "Opening"], ["ed", "Ending"]].forEach((p) => {
        const col = h("div", { class: "col" }, [h("h3", { text: p[1] + " (" + v[p[0]].length + ")" })])
        if (!v[p[0]].length) col.appendChild(h("div", { class: "empty", text: "None listed." }))
        v[p[0]].forEach((t) => col.appendChild(songCard(t, p[0])))
        box.appendChild(col)
    })
    renderEpisode(v)
    if (v.sites.length > 1) {
        sites.appendChild(h("span", { text: "Songs from:" }))
        sites.appendChild(h("button", { class: !v.pick ? "on" : "", text: "Best", onclick: () => pickSite("") }))
        v.sites.forEach((k) => sites.appendChild(h("button", { class: v.pick === k ? "on" : "", text: SITE_NAME[k], onclick: () => pickSite(k) })))
    }
    if (v.hidden) foot.appendChild(h("button", { text: "Show the " + v.hidden + " hidden song" + (v.hidden > 1 ? "s" : ""), onclick: unhideAll }))
    foot.appendChild(h("button", { text: "Search the song sites again", onclick: () => choose(state.media, true) }))
    const rep = (state.data.report || []).map((r) => r.name + ": " + r.state).join("  |  ")
    if (rep) foot.appendChild(h("div", { text: rep }))
}
// the episode line: which songs play in it, and its skip times
let skipTok = 0
function renderEpisode(v) {
    const bar = $("epbar"), info = $("epinfo")
    bar.hidden = !state.media
    info.textContent = ""
    if (!state.media || !(state.episode > 0)) return
    if (!v) v = shown(state.data, state.pv || {}, { edSame: state.settings.hideEdSame, manual: state.manual })
    const all = [].concat(v.op, v.ed)
    const now = all.filter((t) => inRanges(t, state.episode))
    const parts = []
    if (now.length) parts.push("Songs in this episode: " + now.map((t) => t.label + " " + t.title).join(", "))
    else if (all.length && !all.some((t) => t.ranges && t.ranges.length)) parts.push("This list does not say which episodes the songs play in.")
    else if (all.length) parts.push("No listed song is marked for this episode.")
    if (parts.length) info.appendChild(h("span", { text: parts.join("  ") }))
    const sk = state.skip
    if (sk === "loading") info.appendChild(h("span", { text: "Looking for skip times..." }))
    else if (sk) {
        const bits = []
        ;[["op", "OP"], ["ed", "ED"]].forEach((k) => { if (sk[k[0]]) bits.push(k[1] + " " + clock(sk[k[0]].startTime) + " - " + clock(sk[k[0]].endTime) + " (" + sk.from[k[0]] + ")") })
        info.appendChild(h("span", { class: "skips", text: bits.length ? "Skip times: " + bits.join("  |  ") : "No skip times found for this episode." }))
    }
}
async function refreshSkip() {
    const mine = ++skipTok
    state.skip = null
    if (!state.media || !(state.episode > 0)) { renderEpisode(); return }
    state.skip = "loading"
    renderEpisode()
    let r = null
    try { r = await skipTimes(state.media, state.episode) } catch (e) { r = null }
    if (mine !== skipTok) return
    state.skip = r
    renderEpisode()
}
function renderAll() {
    reshow().then(() => {
        renderChips()
        renderLists()
        refreshSkip()
        const n = songCount(state.data)
        if (!state.data || state.data.from === "none") setStatus("No songs found for " + nameOf(state.media) + ". Try another anime above, or search again.", true)
        else {
            const src = state.data.from === "db" ? "Found in the community database" : "Found on " + (state.data.win ? SITE_NAME[state.data.win] : "the song sites")
            const sent = state.sent === "sent" ? ". Added to the community database." : state.sent === "already sent" ? ". Already in the community database." : state.sent && state.sent !== "nothing to send" ? ". " + state.sent : ""
            setStatus(src + ": " + n + " songs" + (state.data.cached ? " (saved on this computer)" : "") + sent)
        }
    })
}

async function changed() {
    await reshow()
    renderLists()
    // a list that changed (a song hidden) replaces the one this add-on sent before
    if (state.data && state.data.from === "sites" && state.settings.autoSend) {
        try { await sendMine(state.media, state.data, state.settings) } catch (e) {}
    }
}
async function hideSong(key) {
    const pv = (await viewPrefs())[state.media.id] || { hide: [], pick: "" }
    const hide = (pv.hide || []).slice()
    if (hide.indexOf(key) < 0) hide.push(key)
    await setPref(state.media.id, { hide: hide })
    await changed()
}
async function unhideAll() { await setPref(state.media.id, { hide: [] }); await changed() }
async function pickSite(k) { await setPref(state.media.id, { pick: k }); await changed() }
async function report(t) {
    try {
        await reportSong(state.media, t)
        await hideSong(songKey(t))
        setStatus("Reported \"" + t.title + "\" and hidden it for you.")
    }
    catch (e) { setStatus("Could not report: " + e.message, true) }
}

// ------------------------------------------------------------ add a song by hand
let adding = false
const addForm = { found: null, need: false, verified: {}, msg: "", n: 0 }
function renderAdd() {
    const box = $("add")
    box.textContent = ""
    box.hidden = !adding
    if (!adding) return
    box.appendChild(h("h3", { text: "Add a song by hand" }))
    if (!state.media) { box.appendChild(h("div", { class: "empty", text: "Open an anime page or search an anime first, then add its song here." })); return }
    box.appendChild(h("div", { class: "dim", text: "For " + nameOf(state.media) + ". Type the song and the artist, search, and pick the video: the ones with a tick have the song title and the artist in their title (or the artist as the channel)." }))
    const kind = h("select", { id: "ad-k" }, [h("option", { value: "op", text: "Opening" }), h("option", { value: "ed", text: "Ending" })])
    const title = h("input", { id: "ad-t", type: "text", placeholder: "Song title" })
    const artist = h("input", { id: "ad-r", type: "text", placeholder: "Artist (required)" })
    const link = h("input", { id: "ad-l", type: "text", placeholder: "YouTube link (filled in when you pick a result)" })
    const eps = h("input", { id: "ad-e", type: "text", placeholder: "Episodes it plays in, like 1-12 or 4,6,8 (optional)" })
    const res = h("div", { id: "ad-res", class: "dim" })
    const msg = h("div", { id: "ad-msg", class: "dim", text: addForm.msg })
    const force = h("button", { type: "button", id: "ad-force", text: "Add anyway (could not verify it)" })
    force.hidden = !addForm.need
    const drawResults = () => {
        res.textContent = ""
        const f = addForm.found
        if (!f) return
        if (f.state === "busy") { res.textContent = "Searching YouTube..."; return }
        res.appendChild(h("div", { text: f.note }))
        f.items.forEach((it) => {
            const r = h("input", { type: "radio", name: "adr", onchange: () => { link.value = it.url } })
            res.appendChild(h("label", { class: "rs" }, [r, (it.ok ? "\u2713 " : "\u00b7 ") + it.title + " \u2014 " + it.channel + (it.ok ? "" : " (does not match)")]))
        })
    }
    const say = (t, bad) => { addForm.msg = t; msg.textContent = t; msg.className = bad ? "err" : "dim" }
    const find = async () => {
        const song = title.value.trim(), who = artist.value.trim()
        if (!song) return say("Write the song title first.", true)
        if (!who) return say("Write the artist first.", true)
        const n = ++addForm.n
        addForm.found = { state: "busy", items: [], note: "" }; addForm.need = false; force.hidden = true; say(""); drawResults()
        try {
            const items = await findOnYoutube(song, who)
            if (n !== addForm.n) return
            const good = items.filter((x) => x.ok)
            good.forEach((x) => { addForm.verified[x.url] = 1 })
            if (!items.length) { addForm.found = { state: "done", items: [], note: "YouTube gave no results we could read, so the song could not be checked. You can still add it." }; addForm.need = true }
            else {
                addForm.found = { state: "done", items: items, note: good.length ? "Pick the video of the song:" : "No video has both the song and the artist in its title (or the artist as channel), so the song could not be verified. You can still pick a video or add it anyway:" }
                addForm.need = !good.length
            }
        }
        catch (e) {
            if (n !== addForm.n) return
            addForm.found = { state: "done", items: [], note: "Could not search YouTube (" + String(e && e.message || e).slice(0, 80) + "), so the song could not be checked. You can still add it." }
            addForm.need = true
        }
        force.hidden = !addForm.need
        drawResults()
    }
    const add = async (forced) => {
        const song = title.value.trim(), who = artist.value.trim(), url = link.value.trim()
        if (!song) return say("Write the song title.", true)
        if (!who) return say("Write the artist. It is needed.", true)
        if (url && !/^https?:\/\/\S+$/i.test(url)) return say("The video link must start with http:// or https://", true)
        if (!addForm.verified[url] && !forced) { addForm.need = true; force.hidden = false; return say("This song is not verified yet. Press \"Search YouTube for this song\" and pick a result with a tick, or press \"Add anyway\".", true) }
        const k = kind.value
        let added = false
        try { added = await addManual(state.media, k, { title: song, artist: who, link: url, ranges: epRanges(eps.value) }) }
        catch (e) { return say("Could not save the song: " + e.message, true) }
        if (!added) return say("That song is already in the " + (k === "op" ? "openings" : "endings") + " of " + nameOf(state.media) + ".", true)
        let sent = ""
        if (state.settings.autoSend) {
            try { sent = await sendMine(state.media, state.data || { op: [], ed: [], bySite: {}, from: "none" }, state.settings) } catch (e) { sent = "could not send: " + e.message }
        }
        addForm.found = null; addForm.need = false; addForm.verified = {}
        await reshow(); renderLists()
        say("Added \"" + song + "\" to " + nameOf(state.media) + (sent === "sent" ? " and sent to the community database." : state.settings.autoSend ? ". (" + sent + ")" : ". Turn on sending in Settings to share it."))
        title.value = ""; artist.value = ""; link.value = ""; eps.value = ""; res.textContent = ""; force.hidden = true
    }
    const find2 = h("button", { type: "button", text: "Search YouTube for this song", onclick: find })
    force.addEventListener("click", () => add(true))
    box.appendChild(h("div", { class: "frm" }, [kind, title, artist, find2, res, link, eps, h("div", {}, [h("button", { type: "button", text: "Add the song", onclick: () => add(false) }), " ", force]), msg]))
    drawResults()
}

// ------------------------------------------------------------ what song is this?
let listening = false
function readyToListen(s) {
    if (s.recognizer === "acr") return !!(s.acrHost && s.acrKey && s.acrSecret)
    return !!s.auddToken
}
async function listen() {
    const box = $("listen")
    box.hidden = false
    if (listening) return
    const s = state.settings
    box.textContent = ""
    if (!readyToListen(s)) {
        box.appendChild(h("h3", { text: "What song is this?" }))
        box.appendChild(h("div", { class: "empty", text: "To name a song the add-on needs your own " + (s.recognizer === "acr" ? "ACRCloud project" : "AudD token") + ". Open Settings, paste it in the \"Song recognition\" box, then try again." }))
        box.appendChild(h("button", { text: "Open Settings", onclick: () => { box.hidden = true; if (!inSettings) toggleSettings() } }))
        return
    }
    listening = true
    const line = h("div", { class: "heard", text: "" })
    box.appendChild(h("h3", { text: "What song is this?" }))
    box.appendChild(line)
    const result = h("div", {})
    box.appendChild(result)
    const secs = Math.max(5, Math.min(20, Number(s.listenSeconds) || 10))
    try {
        line.textContent = "Starting to listen to this tab..."
        const wav = await recordTab(secs, (left) => { line.textContent = "Listening to this tab... " + left + " s (keep this window open)" })
        line.textContent = "Naming the song with " + (s.recognizer === "acr" ? "ACRCloud" : "AudD") + "..."
        const heard = await recognize(wav, s)
        if (!heard) { line.textContent = "The recognizer could not name this song. Try again when the music is clearer."; listening = false; return }
        line.textContent = "Heard: " + heard.title + (heard.artist ? " - " + heard.artist : "") + "  (" + heard.by + ")"
        result.appendChild(h("div", { class: "empty", text: "Looking for the anime..." }))
        const found = await findAnime(heard, s)
        result.textContent = ""
        if (!found.length) {
            result.appendChild(h("div", { class: "empty", text: "No anime found with this song in your database or AnisongDB. It may be from a game, a show not listed yet, or not anime music." }))
        }
        found.forEach((f) => {
            const t = f.media.title || {}
            const nm = h("div", { class: "nm", text: nameOf(f.media) + (f.media.year ? " (" + f.media.year + ")" : ""), title: "Show the songs of this anime", onclick: () => { state.cands = found.map((x) => x.media); renderChips(); choose(f.media, false) } })
            const hits = f.hits.map((x) => h("div", { class: "hit" }, [h("b", { text: x.label }), " (" + x.source + ")"]))
            result.appendChild(h("div", { class: "match" }, [nm].concat(hits)))
        })
    }
    catch (e) { line.textContent = "Could not listen: " + e.message }
    listening = false
}

// ------------------------------------------------------------ settings
const CHECKS = [
    ["dbFirst", "Look in the community database first", "Usually faster. When it already has the songs, the song sites are not asked."],
    ["alsoSites", "Also search the song sites when the database has the songs", "Compare the lists and choose the site with the \"Songs from\" buttons."],
    ["anisongdb", "Search AnisongDB", ""],
    ["mal", "Search MyAnimeList", ""],
    ["autoSend", "Add songs found on the sites to the community database", "Your list replaces your older list for that anime. Other people's lists are never changed."],
    ["autoPage", "Search by itself on AniList and MyAnimeList anime pages", "The number on the add-on icon is how many songs were found."],
    ["keepAnime", "Keep the anime name in a song's YouTube search", ""],
    ["showEps", "Show which episodes each song plays in", ""],
    ["hideEdSame", "Hide an ending that is the same song as an opening", "Many anime play the opening at the end of the first episode, and it is listed as ED 1."],
]
async function renderSettings() {
    const s = state.settings
    const box = $("settingsView")
    box.textContent = ""
    const set = h("div", { class: "set" }, [h("h3", { text: "Songs" })])
    CHECKS.forEach((c) => {
        const cb = h("input", { type: "checkbox" })
        cb.checked = !!s[c[0]]
        cb.addEventListener("change", async () => { state.settings = await setSettings({ [c[0]]: cb.checked }) })
        set.appendChild(h("label", {}, [cb, h("div", {}, [c[1], c[2] ? h("div", { class: "hint", text: c[2] }) : null])]))
    })
    const tl = h("select", {}, [h("option", { value: "english", text: "English" }), h("option", { value: "romaji", text: "Romaji (Japanese in our letters)" }), h("option", { value: "native", text: "Japanese letters" })])
    tl.value = s.titleLang || "english"
    tl.addEventListener("change", async () => { state.settings = await setSettings({ titleLang: tl.value }); renderChips(); renderLists() })
    set.appendChild(h("label", { class: "col" }, [h("div", { class: "hint", text: "Anime names are shown in" }), tl]))
    set.appendChild(h("h3", { text: "Song recognition (What song is this?)" }))
    const rec = h("select", {}, [h("option", { value: "audd", text: "AudD" }), h("option", { value: "acr", text: "ACRCloud" })])
    rec.value = s.recognizer === "acr" ? "acr" : "audd"
    const field = (key, label, ph) => {
        const i = h("input", { type: "text", placeholder: ph })
        i.value = s[key] || ""
        i.addEventListener("change", async () => { state.settings = await setSettings({ [key]: i.value.trim() }) })
        return h("label", { class: "col" }, [h("div", { class: "hint", text: label }), i])
    }
    const keys = h("div", {})
    const drawKeys = () => {
        keys.textContent = ""
        if (rec.value === "acr") { keys.appendChild(field("acrHost", "ACRCloud host (from your project, e.g. identify-eu-west-1.acrcloud.com)", "identify-eu-west-1.acrcloud.com")); keys.appendChild(field("acrKey", "ACRCloud access key", "")); keys.appendChild(field("acrSecret", "ACRCloud access secret", "")) }
        else keys.appendChild(field("auddToken", "AudD API token (free account at audd.io)", ""))
    }
    rec.addEventListener("change", async () => { state.settings = await setSettings({ recognizer: rec.value }); drawKeys() })
    drawKeys()
    set.appendChild(h("label", { class: "col" }, [h("div", { class: "hint", text: "Which service names the song. Each person uses their own key. The key stays in this browser only and is sent only to that service." }), rec]))
    set.appendChild(keys)
    const secsIn = h("input", { type: "text", placeholder: "10" })
    secsIn.value = String(s.listenSeconds || 10)
    secsIn.addEventListener("change", async () => { state.settings = await setSettings({ listenSeconds: Math.max(5, Math.min(20, Number(secsIn.value) || 10)) }) })
    set.appendChild(h("label", { class: "col" }, [h("div", { class: "hint", text: "Seconds to listen (5 to 20)" }), secsIn]))
    set.appendChild(h("h3", { text: "Your name" }))
    const name = h("input", { type: "text", placeholder: await whoAmI() })
    name.value = s.name || ""
    name.addEventListener("change", async () => { state.settings = await setSettings({ name: name.value.trim() }) })
    set.appendChild(h("label", { class: "col" }, [h("div", { class: "hint", text: "Shown on the songs you send (empty = a random name made for this add-on)." }), name]))
    set.appendChild(h("h3", { text: "My own short names" }))
    const al = h("textarea", { placeholder: "tensura = Tensei shitara Slime Datta Ken\nsao = Sword Art Online" })
    al.value = s.aliases || ""
    al.addEventListener("change", async () => { state.settings = await setSettings({ aliases: al.value }) })
    set.appendChild(h("label", { class: "col" }, [h("div", { class: "hint", text: "One per line: short name = full name. Short names made from the initials and the AniList synonyms already work by themselves." }), al]))
    set.appendChild(h("h3", { text: "Saved on this computer" }))
    set.appendChild(h("button", { text: "Forget the saved song results", onclick: async () => {
        const all = await chrome.storage.local.get(null)
        const keys = Object.keys(all).filter((k) => k.indexOf("songs-") === 0)
        await chrome.storage.local.remove(keys)
        await chrome.storage.local.remove("sent")
        setStatus("Saved results forgotten (" + keys.length + "). The next search asks the sources again.")
    } }))
    set.appendChild(h("div", { style: "height:.6rem" }))
    set.appendChild(h("button", { text: "Send every list again", onclick: async () => { await chrome.storage.local.remove("sent"); setStatus("Done: lists are sent again the next time you search them.") } }))
    box.appendChild(set)
}
let inSettings = false
function toggleSettings() {
    inSettings = !inSettings
    $("settingsView").hidden = !inSettings
    $("songsView").hidden = inSettings
    $("gear").textContent = inSettings ? "Back" : "Settings"
    if (inSettings) renderSettings()
    else { renderChips(); renderLists() }
}

// ------------------------------------------------------------ start
async function pageTitles(tab) {
    try {
        const res = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
                const og = document.querySelector("meta[property=\"og:title\"]")
                const h1 = document.querySelector("h1")
                return [og && og.content, h1 && h1.textContent, document.title]
            },
        })
        return (res && res[0] && res[0].result) || []
    }
    catch (e) { return [] }
}
async function start() {
    state.settings = await getSettings()
    $("gear").addEventListener("click", toggleSettings)
    // Firefox does not give an add-on access to websites when it is installed: ask once
    try {
        const origins = (chrome.runtime.getManifest().host_permissions || [])
        if (origins.length && !(await chrome.permissions.contains({ origins: origins }))) {
            $("perm").hidden = false
            $("permBtn").addEventListener("click", async () => { try { if (await chrome.permissions.request({ origins: origins })) location.reload() } catch (e) {} })
        }
    }
    catch (e) {}
    // listening to a tab's sound only exists in Chrome, Brave and Edge
    if (!chrome.tabCapture) $("listenBtn").hidden = true
    let epTimer = null
    $("ep").addEventListener("input", () => {
        clearTimeout(epTimer)
        epTimer = setTimeout(() => {
            const n = Math.floor(Number($("ep").value))
            state.episode = n > 0 && n < 10000 ? n : 0
            if (state.media && state.data) { renderLists(); refreshSkip() }
        }, 350)
    })
    const mode = $("mode")
    mode.value = state.settings.searchMode || "anime"
    mode.addEventListener("change", async () => {
        state.settings = await setSettings({ searchMode: mode.value })
        $("q").placeholder = mode.value === "anime" ? "Name in Japanese, English or short (TenSura)" : mode.value === "song" ? "Song name" : mode.value === "artist" ? "Artist name" : "Song or artist name"
    })
    mode.dispatchEvent(new Event("change"))
    $("listenBtn").addEventListener("click", () => { adding = false; renderAdd(); if (inSettings) toggleSettings(); listen() })
    $("addBtn").addEventListener("click", () => { if (inSettings) toggleSettings(); adding = !adding; if (adding) $("listen").hidden = true; renderAdd() })
    $("searchForm").addEventListener("submit", (e) => { e.preventDefault(); const q = $("q").value.trim(); if (q) search(q) })
    let tab = null
    try { tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0] } catch (e) {}
    const info = tab && fromUrl(tab.url)
    // watching sites say the episode in their address or title: use it
    if (tab) {
        const n = episodeFromText(tab.url, tab.title)
        if (n) { state.episode = n; $("ep").value = String(n) }
    }
    if (info) {
        setStatus("Reading the anime from this page...")
        try {
            const m = await animeById(info.anilist, info.mal)
            if (m) { state.cands = [m]; renderChips(); await choose(m, false); return }
        }
        catch (e) { setStatus("Could not read the anime from this page: " + e.message, true) }
    }
    if (tab && tab.id !== undefined && /^https?:/i.test(tab.url || "")) {
        const titles = []
        const raw = await pageTitles(tab)
        if (!state.episode) { const n = episodeFromText.apply(null, raw); if (n) { state.episode = n; $("ep").value = String(n) } }
        raw.forEach((t) => titleFromPage(t).forEach((x) => { if (titles.indexOf(x) < 0) titles.push(x) }))
        if (titles.length) {
            $("q").value = titles[0]
            setStatus("This page is not AniList or MyAnimeList: guessing the anime from its title. Pick the right one below.")
            await search(titles[0])
            return
        }
    }
    renderChips()
    setStatus("Open an anime page, or type an anime name below.")
    $("q").focus()
}
start().catch((e) => setStatus("Something went wrong: " + e.message, true))
