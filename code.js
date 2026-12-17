/// <reference path="./plugin.d.ts" />
/// <reference path="./system.d.ts" />
/// <reference path="./app.d.ts" />
/// <reference path="./core.d.ts" />

// Find OP and END
// 1. When the episode you play has no opening / ending chapters, the skip times come from AniSkip.
// 2. A tray lists the openings and endings of an anime (OP 1, OP 2, ED 1...) with song, artist and a YouTube search link.

function init() {
    $ui.register((ctx) => {
        const ICON = "https://raw.githubusercontent.com/Naluks/seanime-find-op-and-ending/main/icon.png"
        const ANISKIP = "https://api.aniskip.com/v2/skip-times/"
        const JIKAN = "https://api.jikan.moe/v4/anime/"

        // ------------------------------------------------------------ helpers
        const clean = (s) => String(s === undefined || s === null ? "" : s)
        const mmss = (sec) => {
            const s = Math.max(0, Math.round(Number(sec) || 0))
            return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
        }
        const titleOf = (media) => {
            const t = (media && media.title) || {}
            return clean(t.english || t.romaji || t.userPreferred || t.native || "This anime")
        }
        const readStore = (key, fallback) => {
            try {
                const v = $storage.get(key)
                return v === undefined || v === null ? fallback : v
            }
            catch (e) { return fallback }
        }
        const writeStore = (key, value) => { try { $storage.set(key, value) } catch (e) {} }

        // settings (both on by default)
        const saved = readStore("settings", null) || {}
        const settings = {
            button: saved.button !== false, // OP / ED button on anime pages
            skip: saved.skip !== false,     // fill in missing skip times
        }
        const saveSettings = () => writeStore("settings", settings)

        // a request that never answers would leave the tray on "Loading..." forever
        const within = (promise, ms, what) => new Promise((resolve, reject) => {
            let done = false
            ctx.setTimeout(() => { if (!done) { done = true; reject(new Error(what + " took too long (over " + Math.round(ms / 1000) + "s)")) } }, ms)
            promise.then((v) => { if (!done) { done = true; resolve(v) } }, (e) => { if (!done) { done = true; reject(e) } })
        })

        // chapters that already mark an opening or an ending
        const OP_WORDS = /(^|[^a-z])(op|opening|intro|ncop)([^a-z]|$)/i
        const ED_WORDS = /(^|[^a-z])(ed|ending|outro|credits|nced)([^a-z]|$)/i
        // finds the opening / ending chapter and returns its interval in seconds
        const chapterKinds = (chapters) => {
            const list = chapters || []
            const out = { op: null, ed: null }
            list.forEach((c, i) => {
                const t = clean(c && c.text)
                const start = Number(c && c.start)
                let end = Number(c && c.end)
                if (!(end > start)) end = Number(list[i + 1] && list[i + 1].start)
                const interval = end > start ? { startTime: start, endTime: end } : { startTime: start, endTime: start }
                if (!out.op && OP_WORDS.test(t)) out.op = interval
                else if (!out.ed && ED_WORDS.test(t)) out.ed = interval
            })
            return out
        }

        // ------------------------------------------------------------ AniSkip
        const skipCache = {}
        async function aniskip(malId, episode) {
            const key = malId + ":" + episode
            if (skipCache[key]) return skipCache[key]
            const out = { op: [], ed: [] }
            try {
                const url = ANISKIP + malId + "/" + episode + "?types=op&types=ed&episodeLength=0"
                const res = await within(ctx.fetch(url), 10000, "AniSkip")
                if (res.ok) {
                    const json = res.json()
                    ;((json && json.results) || []).forEach((r) => {
                        const iv = r && r.interval
                        if (!iv || !(Number(iv.endTime) > Number(iv.startTime))) return
                        const kind = clean(r.skipType)
                        const entry = { startTime: Number(iv.startTime), endTime: Number(iv.endTime) }
                        if (kind === "op" || kind === "mixed-op") out.op.push(entry)
                        else if (kind === "ed" || kind === "mixed-ed") out.ed.push(entry)
                    })
                }
                else if (res.status !== 404) {
                    console.log("Find OP and END: AniSkip HTTP " + res.status)
                    return out // do not cache failures
                }
            }
            catch (e) {
                console.log("Find OP and END: AniSkip error " + String(e && e.message ? e.message : e))
                return out
            }
            skipCache[key] = out
            return out
        }

        // ------------------------------------------------------------ Jikan themes
        function parseRange(text) {
            // "1-13", "1, 3-5", "1-13, 15"  ->  [[1,13],[1,1],...]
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
        const themeCache = {}
        let themeError = ""
        async function themes(malId) {
            if (themeCache[malId]) return themeCache[malId]
            const saved = readStore("themes-" + malId, null)
            if (saved && saved.at && Date.now() - saved.at < 7 * 24 * 3600 * 1000) {
                themeCache[malId] = saved.data
                return saved.data
            }
            const res = await within(ctx.fetch(JIKAN + malId + "/themes"), 12000, "Jikan")
            if (!res.ok) throw new Error("Jikan HTTP " + res.status)
            const json = res.json()
            const d = (json && json.data) || {}
            const data = {
                op: (d.openings || []).map((x, i) => parseTheme(x, i, "op")),
                ed: (d.endings || []).map((x, i) => parseTheme(x, i, "ed")),
            }
            themeCache[malId] = data
            writeStore("themes-" + malId, { at: Date.now(), data: data })
            return data
        }

        // ------------------------------------------------------------ skip button
        let lastRun = ""
        async function fillSkipData(info) {
            if (!info || !settings.skip) return
            const media = info.media
            const ep = info.episode
            if (!media || !media.idMal || !ep) return
            const epNum = Number(ep.progressNumber || ep.episodeNumber)
            if (!(epNum > 0)) return
            const runKey = info.id + ":" + media.id + ":" + epNum
            if (runKey === lastRun) return
            lastRun = runKey

            const have = chapterKinds(info.mkvMetadata && info.mkvMetadata.chapters)
            let current = undefined
            try { current = await ctx.videoCore.getSkipData() } catch (e) {}
            const hasOp = !!have.op || !!(current && current.op)
            const hasEd = !!have.ed || !!(current && current.ed)
            if (hasOp && hasEd) return

            const found = await aniskip(media.idMal, epNum)
            const op = !hasOp && found.op.length ? found.op[0] : null
            const ed = !hasEd && found.ed.length ? found.ed[0] : null
            if (!op && !ed) return

            ctx.videoCore.setSkipData({
                op: op ? { interval: op } : (current && current.op) || (have.op ? { interval: have.op } : null),
                ed: ed ? { interval: ed } : (current && current.ed) || (have.ed ? { interval: have.ed } : null),
            })
            const parts = []
            if (op) parts.push("OP " + mmss(op.startTime) + "-" + mmss(op.endTime))
            if (ed) parts.push("ED " + mmss(ed.startTime) + "-" + mmss(ed.endTime))
            try { ctx.videoCore.showMessage("Skip times found: " + parts.join(", "), 3000) } catch (e) {}
        }

        // ------------------------------------------------------------ tray
        const tray = ctx.newTray({ iconUrl: ICON, withContent: true, width: "26rem" })
        const view = ctx.state({ id: 0, malId: 0, title: "", episode: 0, status: "idle", error: "", data: null, skip: null })

        function setMedia(media, episode) {
            if (!media) return
            const same = view.get().id === media.id
            view.set({
                id: media.id,
                malId: Number(media.idMal) || 0,
                title: titleOf(media),
                episode: Number(episode) || 0,
                status: media.idMal ? "loading" : "nomal",
                error: "",
                data: same ? view.get().data : null,
                skip: same ? view.get().skip : null,
            })
            if (media.idMal) load(media.id, Number(media.idMal), Number(episode) || 0)
        }
        async function load(id, malId, episode) {
            try {
                const data = await themes(malId)
                let skip = null
                try { skip = episode > 0 ? await aniskip(malId, episode) : null } catch (e) {}
                const cur = view.get()
                if (cur.id !== id) return
                view.set(Object.assign({}, cur, { status: "ready", data: data, skip: skip, error: "" }))
            }
            catch (e) {
                const cur = view.get()
                if (cur.id !== id) return
                view.set(Object.assign({}, cur, { status: "error", error: String(e && e.message ? e.message : e) }))
            }
        }

        const inRanges = (theme, ep) => ep > 0 && theme.ranges.some((r) => ep >= r[0] && ep <= r[1])
        const ytLink = (theme, anime) => "https://www.youtube.com/results?search_query=" + encodeURIComponent([anime, theme.title, theme.artist].filter((x) => x).join(" "))

        function themeBlock(theme, ep, anime) {
            const playing = inRanges(theme, ep)
            const sub = [theme.artist, theme.ranges.length ? "eps " + theme.ranges.map((r) => r[0] === r[1] ? r[0] : r[0] + "-" + r[1]).join(", ") : ""].filter((x) => x).join("  -  ")
            return tray.flex([
                tray.stack([
                    tray.flex([
                        tray.badge(theme.label, { intent: playing ? "success" : "gray", size: "sm" }),
                        tray.text(theme.title || "Unknown title", { style: { fontWeight: "600" } }),
                    ], { gap: 2, style: { alignItems: "center", flexWrap: "wrap" } }),
                    sub ? tray.text(sub, { style: { opacity: "0.6", fontSize: "0.75rem" } }) : tray.text("", {}),
                ], { gap: 1 }),
                tray.anchor({ text: "YouTube", href: ytLink(theme, view.get().title), target: "_blank" }),
            ], { gap: 3, style: { alignItems: "center", justifyContent: "space-between" } })
        }

        const buttonRef = ctx.fieldRef(settings.button)
        const skipRef = ctx.fieldRef(settings.skip)
        function withSettings(items) {
            items.push(tray.div([], { style: { borderTop: "1px solid rgba(255,255,255,0.1)", marginTop: "0.25rem" } }))
            items.push(tray.switch("Show the OP / ED button on anime pages", { fieldRef: buttonRef, onChange: "fop-button", side: "right" }))
            items.push(tray.switch("Fill in missing skip times from AniSkip", { fieldRef: skipRef, onChange: "fop-skip", side: "right" }))
            return tray.stack(items, { gap: 3 })
        }

        tray.render(() => {
            const v = view.get()
            const items = [tray.text("Openings and endings", { style: { fontWeight: "600", fontSize: "1rem" } })]
            if (!v.id) {
                items.push(tray.text("Play an episode, or press the OP/ED button on an anime page.", { style: { opacity: "0.6" } }))
                return withSettings(items)
            }
            items.push(tray.text(v.title + (v.episode ? "  -  episode " + v.episode : ""), { style: { opacity: "0.8" } }))
            if (v.status === "nomal") {
                items.push(tray.text("AniList has no MyAnimeList id for this anime, so its songs can't be looked up.", { style: { color: "#f59e0b", fontSize: "0.8rem" } }))
            }
            else if (v.status === "loading") {
                items.push(tray.text("Loading...", { style: { opacity: "0.6" } }))
            }
            else if (v.status === "error") {
                items.push(tray.text("Could not load the songs: " + v.error, { style: { color: "#ef4444", fontSize: "0.8rem" } }))
                items.push(tray.button("Try again", { onClick: "fop-retry", intent: "gray-subtle", size: "sm" }))
            }
            else if (v.data) {
                if (v.skip && (v.skip.op.length || v.skip.ed.length)) {
                    const bits = []
                    v.skip.op.forEach((x, i) => bits.push("OP " + mmss(x.startTime) + "-" + mmss(x.endTime)))
                    v.skip.ed.forEach((x, i) => bits.push("ED " + mmss(x.startTime) + "-" + mmss(x.endTime)))
                    items.push(tray.text("Skip times for this episode: " + bits.join("   "), { style: { opacity: "0.7", fontSize: "0.75rem" } }))
                }
                else if (v.skip && v.episode) {
                    items.push(tray.text("AniSkip has no skip times for episode " + v.episode + " of this anime, so no skip button can be added from it.", { style: { color: "#f59e0b", fontSize: "0.75rem" } }))
                }
                if (!v.data.op.length && !v.data.ed.length) items.push(tray.text("No openings or endings are listed for this anime.", { style: { opacity: "0.6" } }))
                v.data.op.forEach((t) => items.push(themeBlock(t, v.episode, v.title)))
                v.data.ed.forEach((t) => items.push(themeBlock(t, v.episode, v.title)))
            }
            return withSettings(items)
        })
        ctx.registerEventHandler("fop-retry", () => {
            const v = view.get()
            if (!v.malId) return
            view.set(Object.assign({}, v, { status: "loading", error: "" }))
            load(v.id, v.malId, v.episode)
        })
        ctx.effect(() => { tray.update() }, [view])

        // ------------------------------------------------------------ anime page button
        const button = ctx.action.newAnimePageButton({ label: "OP / ED", intent: "gray-subtle", tooltipText: "Show the openings and endings" })
        button.onClick((event) => {
            const cur = view.get()
            setMedia(event.media, cur.id === event.media.id ? cur.episode : 0)
            tray.open()
        })
        const applyButton = () => { if (settings.button) button.mount(); else button.unmount() }
        applyButton()

        ctx.registerEventHandler("fop-button", (event) => {
            settings.button = !!(event && event.value !== undefined ? event.value : buttonRef.current)
            saveSettings()
            applyButton()
        })
        ctx.registerEventHandler("fop-skip", (event) => {
            settings.skip = !!(event && event.value !== undefined ? event.value : skipRef.current)
            saveSettings()
        })

        // ------------------------------------------------------------ playback
        ctx.videoCore.addEventListener("video-loaded", (event) => {
            const info = event && event.state && event.state.playbackInfo
            if (!info) return
            setMedia(info.media, info.episode && (info.episode.progressNumber || info.episode.episodeNumber))
            fillSkipData(info).catch((e) => console.log("Find OP and END: " + String(e && e.message ? e.message : e)))
        })
    })
}
