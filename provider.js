
/**
 * Seanime manga source for MangaKakalot (https://www.mangakakalot.gg).
 *
 * The site lists series and chapters itself, but the chapter pages are served by
 * its sister site MangaGoku (https://www.mangagoku.com), so the images come from there.
 *
 * Ids used by Seanime:
 *   manga id    -> the series slug, e.g. "martial-peak"
 *   chapter id  -> "<series slug>$<chapter slug>", e.g. "martial-peak$chapter-12-5"
 */
class Provider {

    constructor() {
        this.api = "https://www.mangakakalot.gg"
        this.reader = "https://www.mangagoku.com"
        this.ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    }

    getSettings() {
        return {
            supportsMultiLanguage: false,
            supportsMultiScanlator: false,
        }
    }

    headers(referer) {
        return { "User-Agent": this.ua, "Referer": referer || this.api + "/" }
    }

    // ---------------------------------------------------------------- search
    async search(opts) {
        // the site searches /search/story/<words joined by underscores>
        const words = String(opts.query || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w)
        if (!words.length) return []
        // try the whole title first, then shorter beginnings of it (long light-novel style titles often fail)
        const tries = []
        const add = (n) => { const q = words.slice(0, n).join("_"); if (q && tries.indexOf(q) < 0) tries.push(q) }
        add(words.length); add(3)
        for (const q of tries) {
            const out = await this.searchOne(q)
            if (out === null) return [] // blocked or rate limited: do not hammer the site with more requests
            if (out.length) return out
        }
        return []
    }

    async searchOne(q) {
        try {
            const res = await fetch(this.api + "/search/story/" + q, { headers: this.headers() })
            if (!res.ok) {
                console.log("MangaKakalot: search '" + q + "' HTTP " + res.status)
                return (res.status === 403 || res.status === 429) ? null : []
            }
            const doc = LoadDoc(await res.text())
            const out = []
            const seen = {}
            doc(".panel_story_list .story_item").each((i, el) => {
                const a = el.find("h3.story_name a").first()
                const href = String(a.attr("href") || "")
                const m = href.match(/\/manga\/([^\/?#]+)/)
                if (!m || seen[m[1]]) return
                seen[m[1]] = true
                out.push({
                    id: m[1],
                    title: a.text().trim(),
                    // covers are named after the series slug
                    image: "https://img-r1.2xstorage.com/thumb/" + m[1] + ".webp",
                    imageHeaders: { "Referer": this.api + "/" },
                })
            })
            return out
        }
        catch (e) {
            console.log("MangaKakalot: search '" + q + "' error " + String(e && e.message ? e.message : e))
            return []
        }
    }

    // ---------------------------------------------------------------- chapters
    async findChapters(mangaId) {
        const slug = String(mangaId)
        const notes = []
        let rows = []

        // The site's own chapter endpoint: {"data":{"chapters":[...],"pagination":{"total","limit","offset","has_more"}}}
        try {
            let offset = 0
            for (let page = 0; page < 40; page++) {
                const res = await fetch(this.api + "/api/manga/" + slug + "/chapters?offset=" + offset, {
                    headers: Object.assign({ "Accept": "application/json" }, this.headers(this.api + "/manga/" + slug)),
                })
                if (!res.ok) {
                    notes.push("chapter list HTTP " + res.status)
                    break
                }
                const json = await res.json()
                const got = this.chaptersFromApi(json)
                const before = rows.length
                got.forEach((r) => { if (!rows.some((x) => x.slug === r.slug)) rows.push(r) })
                const pg = (json && json.data && json.data.pagination) || (json && json.pagination) || null
                if (!pg || !pg.has_more || rows.length === before) break
                offset += Number(pg.limit) || got.length || 50
            }
        }
        catch (e) {
            notes.push("chapter list error: " + String(e && e.message ? e.message : e))
        }

        // fall back to the chapter list written into the series page
        if (!rows.length) {
            try {
                const res = await fetch(this.api + "/manga/" + slug, { headers: this.headers() })
                if (res.ok) rows = this.chaptersFromPage(LoadDoc(await res.text()), slug)
                else notes.push("series page HTTP " + res.status)
            }
            catch (e) {
                notes.push("series page error: " + String(e && e.message ? e.message : e))
            }
        }

        if (!rows.length) throw new Error("MangaKakalot: no chapters found for '" + slug + "'" + (notes.length ? " (" + notes.join("; ") + ")" : ""))

        const byId = {}
        rows.forEach((r) => { if (!byId[r.slug]) byId[r.slug] = r })
        const list = Object.keys(byId).map((k) => byId[k])
        list.sort((a, b) => a.number - b.number)
        return list.map((r, i) => ({
            id: slug + "$" + r.slug,
            url: this.reader + "/manga/" + slug + "/" + r.slug,
            title: r.title,
            chapter: String(r.number),
            index: i,
            updatedAt: r.updatedAt || undefined,
        }))
    }

    chapterNumber(text) {
        const m = String(text || "").match(/chapter[\s_-]*(\d+(?:[.\-_]\d+)?)/i) || String(text || "").match(/(\d+(?:[.\-_]\d+)?)\s*$/)
        if (!m) return NaN
        return parseFloat(m[1].replace(/[-_]/g, "."))
    }

    chaptersFromPage(doc, slug) {
        const rows = []
        doc(".chapter-list .row").each((i, el) => {
            const a = el.find("a").first()
            const href = String(a.attr("href") || "")
            const m = href.match(/\/manga\/[^\/]+\/([^\/?#]+)/)
            if (!m) return
            const title = a.text().replace(/^\s*Read .*? (Chapter)/i, "$1").trim()
            const spans = el.find("span")
            let when = ""
            spans.each((j, s) => { if (/\d\d-\d\d \d\d:\d\d/.test(s.text())) when = s.text().trim() })
            const num = this.chapterNumber(m[1])
            rows.push({ slug: m[1], title: title || m[1], number: isNaN(num) ? rows.length : num, updatedAt: when })
        })
        return rows
    }

    // Reads the first list of chapter-like objects found anywhere in the response
    chaptersFromApi(json) {
        const pick = (o, keys) => {
            for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k]
            return ""
        }
        const find = (node, depth) => {
            if (depth > 5 || !node || typeof node !== "object") return null
            if (Array.isArray(node)) {
                if (node.length && typeof node[0] === "object" && node.some((o) => o && typeof o === "object" && (pick(o, ["chapter_slug", "chapterSlug", "slug", "chapter_url", "url", "link", "href"]) || pick(o, ["chapter_name", "chapterName", "name", "title"])))) return node
                for (const x of node) { const r = find(x, depth + 1); if (r) return r }
                return null
            }
            for (const k of Object.keys(node)) { const r = find(node[k], depth + 1); if (r) return r }
            return null
        }
        const arr = find(json, 0) || []
        const rows = []
        arr.forEach((o) => {
            let name = String(pick(o, ["chapter_name", "chapterName", "name", "title"]) || "")
            let slug = String(pick(o, ["chapter_slug", "chapterSlug", "slug", "chapter_url", "url", "link", "href"]) || "")
            if (slug.indexOf("/") > -1) slug = slug.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop()
            if (!slug && name) slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
            if (!slug) return
            if (!name) name = slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())
            const given = parseFloat(pick(o, ["chapter_num", "chapterNum", "number", "num"]))
            const num = this.chapterNumber(slug.replace(/^chapter-/, "chapter "))
            const n = !isNaN(given) ? given : (isNaN(num) ? this.chapterNumber(name) : num)
            rows.push({ slug: slug, title: name, number: isNaN(n) ? rows.length : n, updatedAt: String(pick(o, ["updated_at", "updatedAt", "created_at", "time", "date"]) || "") })
        })
        return rows
    }

    // ---------------------------------------------------------------- pages
    async findChapterPages(chapterId) {
        const parts = String(chapterId).split("$")
        const url = this.reader + "/manga/" + parts[0] + "/" + parts[1]
        try {
            const res = await fetch(url, { headers: this.headers(this.api + "/") })
            if (!res.ok) return []
            const html = await res.text()
            let urls = this.imagesFromPayload(html)
            if (!urls.length) {
                const doc = LoadDoc(html)
                doc("img").each((i, el) => {
                    const src = String(el.attr("data-src") || el.attr("src") || "")
                    if (/^https?:\/\/.+\/\d+\.(webp|jpg|jpeg|png)(\?.*)?$/i.test(src)) urls.push(src)
                })
            }
            return urls.map((u, i) => ({
                url: u,
                index: i,
                headers: { "Referer": this.reader + "/", "User-Agent": this.ua },
            }))
        }
        catch (e) {
            return []
        }
    }

    // The reader page carries the chapter's images as JSON inside its script data
    imagesFromPayload(html) {
        // matches both  "images":[...]  and the escaped  \"images\":[...]  form used inside script data
        const start = html.search(/\\?"images\\?":\s*\[/)
        if (start < 0) return []
        const end = html.indexOf("]", start)
        if (end < 0) return []
        const list = html.slice(start, end).match(/https?:[^"\\\s]+/g) || []
        return list.filter((u, i) => list.indexOf(u) === i)
    }
}
