"use strict";

// Build-time research tool: pin exact OSRS Wiki page revisions through the MediaWiki API.
// Why: a summarising page fetch can silently drop rows. The API returns the wikitext itself plus
// the revision id and timestamp, so every extracted fact can name the revision it came from and be
// re-checked. Polite use: one batched request at a time, a descriptive User-Agent, a pause between calls.
//   node scripts/wiki-fetch.cjs families minigames,bosses,raids   (page titles from the world index)
//   node scripts/wiki-fetch.cjs titles "Boss" "Minigames"
// Raw wikitext goes to ignored dist/wiki/; data/wiki-revisions.json (title, revid, timestamp, sha256) is committed.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const repo = path.resolve(__dirname, "..");
const RAW = path.join(repo, "dist/wiki");
const MANIFEST = path.join(repo, "data/wiki-revisions.json");
const API = "https://oldschool.runescape.wiki/api.php";
const UA = "LivingPlayerResearch/0.1 (private research tool; build-time only)";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fileOf = title => title.replace(/[^A-Za-z0-9._-]+/g, "_") + ".json";

async function fetchBatch(titles) {
    const url = `${API}?action=query&prop=revisions&rvprop=ids|timestamp|content&rvslots=main&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(titles.join("|"))}`;
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${titles.join(", ")}`);
    return res.json();
}

async function pin(titles) {
    fs.mkdirSync(RAW, { recursive: true });
    const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : { api: API, pages: {} };
    const missing = [];
    for (let i = 0; i < titles.length; i += 20) {
        const batch = titles.slice(i, i + 20);
        const body = await fetchBatch(batch);
        const from = new Map((body.query.normalized ?? []).map(n => [n.to, n.from]));
        const redirected = new Map((body.query.redirects ?? []).map(r => [r.to, r.from]));
        for (const page of body.query.pages) {
            const rev = page.revisions?.[0];
            const asked = redirected.get(page.title) ?? from.get(page.title) ?? page.title;
            if (page.missing || !rev) { missing.push(asked); continue; }
            const content = rev.slots.main.content;
            const sha256 = crypto.createHash("sha256").update(content).digest("hex");
            fs.writeFileSync(path.join(RAW, fileOf(page.title)), JSON.stringify({ title: page.title, revid: rev.revid, timestamp: rev.timestamp, sha256, content }));
            manifest.pages[page.title] = { revid: rev.revid, timestamp: rev.timestamp, sha256, ...(asked !== page.title ? { requestedAs: asked } : {}) };
        }
        await sleep(1500);
    }
    manifest.pages = Object.fromEntries(Object.entries(manifest.pages).sort((a, b) => a[0].localeCompare(b[0])));
    fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + "\n");
    return { pinned: titles.length - missing.length, missing };
}

function titlesFor(families) {
    const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
    return index.entries.filter(e => families.includes(e.family)).map(e => (e.wiki ? decodeURIComponent(e.wiki.split("/w/")[1].split("#")[0]).replace(/_/g, " ") : e.name));
}

module.exports = { pin, titlesFor, fileOf, RAW, MANIFEST };

if (require.main === module) {
    const [mode, ...rest] = process.argv.slice(2);
    const titles = mode === "families" ? titlesFor(rest[0].split(",")) : rest;
    pin([...new Set(titles)]).then(r => console.log(JSON.stringify(r)), e => { console.error(e.message); process.exit(1); });
}
