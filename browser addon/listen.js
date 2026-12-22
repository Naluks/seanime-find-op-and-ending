// "What song is this?": listens to the audio of the current tab, names the song with the recognizer you set up
// (AudD or ACRCloud, each with your own key) and finds which anime it is from and which opening or ending it is.
import { clean, fx, sbGet, postJson, fromMalPage, animeById, titleOf, songKey, norm, SITE_NAME } from "./lib.js"
const chrome = globalThis.browser || globalThis.chrome // Firefox calls it "browser" (promises); Chrome and Brave use "chrome"

// ------------------------------------------------------------ listening
export function encodeWav(samples, rate) {
    const buf = new ArrayBuffer(44 + samples.length * 2)
    const v = new DataView(buf)
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
    w(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); w(8, "WAVE"); w(12, "fmt ")
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
    w(36, "data"); v.setUint32(40, samples.length * 2, true)
    for (let i = 0; i < samples.length; i++) {
        const x = Math.max(-1, Math.min(1, samples[i]))
        v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true)
    }
    return new Blob([buf], { type: "audio/wav" })
}
// mono samples at one rate -> another rate (averaging, so no harsh aliasing)
export function resample(input, from, to) {
    if (from === to) return input
    const ratio = from / to
    const n = Math.floor(input.length / ratio)
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) {
        const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.min(input.length, Math.floor((i + 1) * ratio)))
        let sum = 0
        for (let j = a; j < b; j++) sum += input[j]
        out[i] = sum / (b - a)
    }
    return out
}

// Records the audio of the current tab for `seconds` and returns a 16 kHz mono WAV. The tab keeps playing out loud.
// onTick(secondsLeft) is called every second.
export async function recordTab(seconds, onTick) {
    const stream = await new Promise((resolve, reject) => {
        chrome.tabCapture.capture({ audio: true, video: false }, (s) => {
            if (chrome.runtime.lastError || !s) reject(new Error(clean(chrome.runtime.lastError && chrome.runtime.lastError.message) || "could not hear this tab"))
            else resolve(s)
        })
    })
    const ac = new AudioContext()
    const src = ac.createMediaStreamSource(stream)
    src.connect(ac.destination) // capturing mutes the tab: play it again
    const proc = ac.createScriptProcessor(4096, 1, 1)
    const chunks = []
    proc.onaudioprocess = (e) => { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))) }
    src.connect(proc)
    proc.connect(ac.destination)
    for (let left = seconds; left > 0; left--) {
        if (onTick) onTick(left)
        await new Promise((r) => setTimeout(r, 1000))
    }
    proc.disconnect(); src.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    const rate = ac.sampleRate
    await ac.close()
    let total = 0
    chunks.forEach((c) => { total += c.length })
    const all = new Float32Array(total)
    let o = 0
    chunks.forEach((c) => { all.set(c, o); o += c.length })
    let peak = 0
    for (let i = 0; i < all.length; i += 50) peak = Math.max(peak, Math.abs(all[i]))
    if (peak < 0.002) throw new Error("this tab played no sound while listening")
    return encodeWav(resample(all, rate, 16000), 16000)
}

// ------------------------------------------------------------ the recognizers (you bring your own key)
export async function recognizeAudD(wav, token) {
    if (!clean(token).trim()) throw new Error("add your AudD token in Settings")
    const f = new FormData()
    f.append("api_token", clean(token).trim())
    f.append("file", wav, "listen.wav")
    const res = await fx("https://api.audd.io/", { method: "POST", body: f }, 30000)
    if (!res.ok) throw new Error("AudD HTTP " + res.status)
    const j = await res.json()
    if (j.status === "error") throw new Error("AudD: " + clean(j.error && j.error.error_message).slice(0, 140))
    if (!j.result || !j.result.title) return null
    return { title: clean(j.result.title), artist: clean(j.result.artist), by: "AudD" }
}

export async function acrSignature(secret, accessKey, timestamp) {
    const text = "POST\n/v1/identify\n" + accessKey + "\naudio\n1\n" + timestamp
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"])
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)))
    let bin = ""
    sig.forEach((b) => { bin += String.fromCharCode(b) })
    return btoa(bin)
}
export async function recognizeAcr(wav, host, accessKey, secret) {
    host = clean(host).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
    if (!host || !clean(accessKey).trim() || !clean(secret).trim()) throw new Error("add your ACRCloud host, access key and secret in Settings")
    const ts = String(Math.floor(Date.now() / 1000))
    const f = new FormData()
    f.append("access_key", clean(accessKey).trim())
    f.append("sample_bytes", String(wav.size))
    f.append("timestamp", ts)
    f.append("signature", await acrSignature(clean(secret).trim(), clean(accessKey).trim(), ts))
    f.append("data_type", "audio")
    f.append("signature_version", "1")
    f.append("sample", wav, "listen.wav")
    const res = await fx("https://" + host + "/v1/identify", { method: "POST", body: f }, 30000)
    if (!res.ok) throw new Error("ACRCloud HTTP " + res.status)
    const j = await res.json()
    const code = j.status && j.status.code
    if (code === 1001) return null
    if (code !== 0) throw new Error("ACRCloud: " + clean(j.status && j.status.msg).slice(0, 140) + " (code " + code + ")")
    const m = j.metadata && j.metadata.music && j.metadata.music[0]
    if (!m || !m.title) return null
    return { title: clean(m.title), artist: ((m.artists || []).map((a) => clean(a.name))).join(", "), by: "ACRCloud" }
}
export async function recognize(wav, settings) {
    return settings.recognizer === "acr"
        ? recognizeAcr(wav, settings.acrHost, settings.acrKey, settings.acrSecret)
        : recognizeAudD(wav, settings.auddToken)
}

// ------------------------------------------------------------ which anime is it, which opening or ending?
const bare = (t) => clean(t).replace(/[\(\[\uff08][^)\]\uff09]*[\)\]\uff09]/g, " ").replace(/\b(tv size|tv ver(sion)?|short ver(sion)?|full ver(sion)?|anime ver(sion)?)\b/ig, " ")
const sameSong = (a, b) => {
    const x = songKey({ title: bare(a) }), y = songKey({ title: bare(b) })
    if (!x || !y) return false
    if (x === y) return true
    return Math.min(x.length, y.length) >= 6 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)
}
const words = (t) => norm(t).split(" ").filter((w) => w.length > 1)
const artistScore = (heard, found) => {
    const a = words(heard), b = words(found)
    return a.length && b.length ? (a.filter((w) => b.indexOf(w) >= 0).length / a.length) : 0
}
const labelOf = (kind, n) => (kind === "op" ? "OP" : "ED") + (n ? " " + n : "")

async function fromDatabase(heard) {
    const chunk = norm(bare(heard.title)).slice(0, 30).trim()
    if (chunk.length < 2) return []
    let rows
    try { rows = await sbGet("song_lists?select=anilist_id,mal_id,title,themes&songs_text=ilike." + encodeURIComponent("*" + chunk.replace(/[*%,]/g, "") + "*") + "&limit=30", "Community songs") }
    catch (e) { return [] }
    const out = {}
    rows.forEach((r) => {
        ;["op", "ed"].forEach((k) => {
            ;((r.themes && r.themes[k]) || []).forEach((t) => {
                if (!sameSong(t.title, heard.title)) return
                const g = out[r.anilist_id] = out[r.anilist_id] || { anilist: Number(r.anilist_id), mal: Number(r.mal_id) || 0, name: clean(r.title), hits: [], score: 0 }
                if (!g.hits.some((h) => h.source === SITE_NAME.db && h.label === clean(t.label))) g.hits.push({ source: SITE_NAME.db, label: clean(t.label) || labelOf(k) })
                g.score = Math.max(g.score, artistScore(heard.artist, t.artist))
            })
        })
    })
    return Object.keys(out).map((k) => out[k])
}
async function fromAnisong(heard) {
    const f = { search: bare(heard.title).replace(/\s+/g, " ").trim(), partial_match: true }
    if (f.search.length < 2) return []
    let rows
    try {
        rows = await postJson("https://anisongdb.com/api/search_request", {
            filters: { song_types: ["opening", "ending"] }, and_logic: false, ignore_duplicate: false,
            anime_search_filter: f, artist_search_filter: f, composer_search_filter: f, song_name_search_filter: f,
        }, "AnisongDB")
    }
    catch (e) { return [] }
    const out = {}
    ;(Array.isArray(rows) ? rows : []).forEach((r) => {
        if (!r || r.isDub || !sameSong(r.songName, heard.title)) return
        const l = r.linked_ids || {}
        const id = Number(l.anilist) || 0, mal = Number(l.myanimelist) || 0
        if (!id && !mal) return
        const m = clean(r.songType).match(/^(opening|ending)\s*(\d+)?/i)
        if (!m) return
        const key = id ? "a" + id : "m" + mal
        const g = out[key] = out[key] || { anilist: id, mal: mal, name: clean(r.animeENName || r.animeJPName), hits: [], score: 0 }
        const label = labelOf(m[1].toLowerCase() === "opening" ? "op" : "ed", Number(m[2]) || 0)
        if (!g.hits.some((h) => h.source === SITE_NAME.anisongdb && h.label === label)) g.hits.push({ source: SITE_NAME.anisongdb, label: label })
        g.score = Math.max(g.score, artistScore(heard.artist, r.songArtist))
    })
    return Object.keys(out).map((k) => out[k])
}

// Looks the heard song up in your community database first, then AnisongDB, then asks MyAnimeList to confirm.
// Result: [{ media, hits:[{source,label}], score }], best first
export async function findAnime(heard, settings) {
    const groups = []
    const add = (list) => list.forEach((g) => {
        const same = groups.find((x) => (g.anilist && x.anilist === g.anilist) || (g.mal && x.mal && x.mal === g.mal))
        if (same) {
            g.hits.forEach((h) => { if (!same.hits.some((y) => y.source === h.source && y.label === h.label)) same.hits.push(h) })
            same.score = Math.max(same.score, g.score)
            same.anilist = same.anilist || g.anilist
            same.mal = same.mal || g.mal
        }
        else groups.push(g)
    })
    const [db, an] = await Promise.all([fromDatabase(heard), settings.anisongdb ? fromAnisong(heard) : Promise.resolve([])])
    add(db); add(an)
    groups.sort((a, b) => (b.hits.length + b.score) - (a.hits.length + a.score))
    const top = groups.slice(0, 4)
    const out = []
    for (const g of top) {
        let media = null
        try { media = await animeById(g.anilist, g.mal) } catch (e) {}
        if (!media) media = { id: g.anilist, idMal: g.mal, title: { english: g.name }, synonyms: [], format: "", year: 0, cover: "" }
        if (!media.id) continue
        // MyAnimeList has no song search, but its theme list for this anime can confirm the song and its number
        if (settings.mal && media.idMal) {
            try {
                const mal = await fromMalPage(media.idMal)
                ;["op", "ed"].forEach((k) => (mal[k] || []).forEach((t) => {
                    if (sameSong(t.title, heard.title)) g.hits.push({ source: SITE_NAME.mal, label: clean(t.label) || labelOf(k) })
                }))
            }
            catch (e) {}
        }
        out.push({ media: media, hits: g.hits, score: g.score })
    }
    return out
}

// ------------------------------------------------------------ search by song, artist or both
// mode: "song", "artist" or "both" (song or artist). Looks in the community database first, then AnisongDB.
// Result: [{ anilist, mal, name, songs:[{label,title,artist,source}] }] (one entry per anime)
export async function searchSongs(text, mode, settings) {
    const q = clean(text).trim()
    if (norm(q).length < 2) return []
    const nq = norm(q)
    const wantSong = mode !== "artist", wantArtist = mode !== "song"
    const matches = (title, artist) => (wantSong && norm(title).indexOf(nq) >= 0) || (wantArtist && norm(artist).indexOf(nq) >= 0)
    const groups = {}
    const add = (anilist, mal, name, s) => {
        const k = anilist ? "a" + anilist : "m" + mal
        const g = groups[k] = groups[k] || { anilist: anilist, mal: mal, name: name || "", songs: [] }
        if (!g.name && name) g.name = name
        if (!g.songs.some((x) => x.label === s.label && songKey(x) === songKey(s))) g.songs.push(s)
    }
    // 1. the community database (its saved lists are searched as text, then checked song by song)
    try {
        const rows = await sbGet("song_lists?select=anilist_id,mal_id,title,themes&songs_text=ilike." + encodeURIComponent("*" + nq.replace(/[*%,]/g, "") + "*") + "&limit=40", "Community songs")
        rows.forEach((r) => {
            ;["op", "ed"].forEach((k) => ((r.themes && r.themes[k]) || []).forEach((t) => {
                if (matches(t.title, t.artist)) add(Number(r.anilist_id), Number(r.mal_id) || 0, clean(r.title), { label: clean(t.label), title: clean(t.title), artist: clean(t.artist), source: SITE_NAME.db })
            }))
        })
    }
    catch (e) {}
    // 2. AnisongDB
    if (settings.anisongdb) {
        try {
            const f = { search: q, partial_match: true }
            const rows = await postJson("https://anisongdb.com/api/search_request", {
                filters: { song_types: ["opening", "ending"] }, and_logic: false, ignore_duplicate: false,
                anime_search_filter: f, artist_search_filter: f, composer_search_filter: f, song_name_search_filter: f,
            }, "AnisongDB")
            ;(Array.isArray(rows) ? rows : []).forEach((r) => {
                if (!r || r.isDub || !matches(r.songName, r.songArtist)) return
                const l = r.linked_ids || {}
                const id = Number(l.anilist) || 0, mal = Number(l.myanimelist) || 0
                const m = clean(r.songType).match(/^(opening|ending)\s*(\d+)?/i)
                if ((!id && !mal) || !m) return
                add(id, mal, clean(r.animeENName || r.animeJPName), { label: (m[1].toLowerCase() === "opening" ? "OP" : "ED") + (m[2] ? " " + m[2] : ""), title: clean(r.songName), artist: clean(r.songArtist), source: SITE_NAME.anisongdb })
            })
        }
        catch (e) {}
    }
    const out = Object.keys(groups).map((k) => groups[k]).sort((a, b) => b.songs.length - a.songs.length).slice(0, 25)
    // names for the anime that came without one: one AniList request for all of them
    const need = out.filter((g) => !g.name && g.anilist).map((g) => g.anilist)
    if (need.length) {
        try {
            const res = await fx("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: "query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){id title{romaji english native}}}}", variables: { ids: need } }) }, 15000)
            const j = await res.json()
            ;(((j.data || {}).Page || {}).media || []).forEach((m) => { const g = out.find((x) => x.anilist === m.id); if (g) g.media = m })
        }
        catch (e) {}
    }
    return out
}
