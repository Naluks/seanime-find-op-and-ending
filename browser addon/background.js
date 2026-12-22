// Runs by itself when an AniList or MyAnimeList anime page is open: finds the songs and adds them to the community database.
import { getSettings, fromUrl, animeById, lookup, songCount } from "./lib.js"
const chrome = globalThis.browser || globalThis.chrome // Firefox calls it "browser" (promises); Chrome and Brave use "chrome"

const handled = {}

async function check(tabId, url) {
    const info = fromUrl(url)
    if (!info) {
        delete handled[tabId]
        try { await chrome.action.setBadgeText({ tabId: tabId, text: "" }) } catch (e) {}
        return
    }
    const key = (info.anilist || "") + "/" + (info.mal || "")
    if (handled[tabId] === key) return
    handled[tabId] = key
    const settings = await getSettings()
    if (!settings.autoPage) return
    try {
        const media = await animeById(info.anilist, info.mal)
        if (!media) return
        const r = await lookup(media, settings, false)
        const n = songCount(r.data)
        await chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: "#6152df" })
        await chrome.action.setBadgeText({ tabId: tabId, text: n ? String(n) : "" })
    }
    catch (e) {
        delete handled[tabId]
    }
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url || change.status === "complete") check(tabId, change.url || tab.url).catch(() => {})
})
chrome.tabs.onRemoved.addListener((tabId) => { delete handled[tabId] })
