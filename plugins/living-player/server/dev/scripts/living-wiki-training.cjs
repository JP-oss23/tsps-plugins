"use strict";

// Build-time only: read the pinned Wiki skill training guides (scripts/wiki-fetch.cjs) into data/wiki-training.json.
// Per page and section: the heading path, what the tables say (level, XP/h, GP/h, cost per XP and the row's label), quests
// the section links, items and places it links, the gear the Wiki suggests ({{Equipment}}) and the first sentences.
// Nothing is judged here: a method is a Wiki section, its numbers are the Wiki's, and a field the section lacks is absent.
const fs = require("node:fs");
const path = require("node:path");
const { parseTables, cellText } = require("./living-wiki.cjs");
const { templates, links } = require("./wikitext.cjs");
const repo = path.resolve(__dirname, "..");
const RAW = path.join(repo, "dist/wiki");
const fileOf = title => title.replace(/[^A-Za-z0-9._-]+/g, "_") + ".json";
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const SKILLS = ["attack", "strength", "defence", "ranged", "prayer", "magic", "runecraft", "construction", "hitpoints", "agility", "herblore", "thieving", "crafting", "fletching", "slayer", "hunter", "mining", "smithing", "fishing", "cooking", "firemaking", "woodcutting", "farming", "sailing"];
const PAGES = [
    ...SKILLS.flatMap(s => [["Pay-to-play " + s[0].toUpperCase() + s.slice(1) + " training", s, "p2p"], ["Free-to-play " + s[0].toUpperCase() + s.slice(1) + " training", s, "f2p"]]),
    ...SKILLS.map(s => [s[0].toUpperCase() + s.slice(1) + " training", s, "p2p"]),
    ["Melee training", "melee", "p2p"], ["Combat training", "combat", "p2p"], ["Pay-to-play Melee training", "melee", "p2p"], ["Free-to-play Melee training", "melee", "f2p"],
];
const num = text => { const m = String(text).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : undefined; };

function sections(wikitext) {
    const heads = [...wikitext.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)].map(m => ({ at: m.index, end: m.index + m[0].length, depth: m[1].length, name: cellText(m[2]) }));
    const out = [];
    const stack = [];
    const first = heads[0]?.at ?? wikitext.length;
    out.push({ path: [], body: wikitext.slice(0, first) });
    heads.forEach((h, i) => {
        while (stack.length && stack[stack.length - 1].depth >= h.depth) stack.pop();
        stack.push(h);
        out.push({ path: stack.map(s => s.name), body: wikitext.slice(h.end, heads[i + 1]?.at ?? wikitext.length) });
    });
    return out;
}

// A table row becomes { label, level, xph, gph, gpxp } by the column headers; a table with no level and no rate is not a method table.
function rowsOf(table) {
    const h = table.headers.map(x => x.toLowerCase());
    const col = re => h.findIndex(x => re.test(x));
    const level = col(/level/), xph = col(/xp\s*\/\s*h|xp per hour|xp\/hour/), gph = col(/gp\s*\/\s*h|profit/), gpxp = col(/gp\s*\/\s*xp|cost per xp/), xp = col(/^(xp|experience)\b|xp each|xp\/(cast|loop|shoal)/);
    if (level < 0 && xph < 0 && gph < 0) return [];
    const labelAt = h.findIndex((x, i) => i !== level && !/xp|gp|cost|profit|level|time|#|value|material/.test(x) && x !== "");
    return table.rows.map(r => {
        const row = {};
        const label = labelAt >= 0 ? cellText(r[labelAt] ?? "") : "";
        if (label) row.label = label.slice(0, 80);
        for (const [key, at] of [["level", level], ["xph", xph], ["gph", gph], ["gpxp", gpxp], ["xp", xp]]) {
            const v = at >= 0 ? num(cellText(r[at] ?? "")) : undefined;
            if (v !== undefined) row[key] = v;
        }
        return row;
    }).filter(r => r.level !== undefined || r.xph !== undefined || r.gph !== undefined);
}

function parseSection(sec, quests) {
    const text = sec.body;
    const tables = [...text.matchAll(/^\{\|[^\n]*\n[\s\S]*?^\|\}/gm)].flatMap(t => parseTables(t[0]).flatMap(rowsOf));
    const equipment = templates(text, "Equipment")[0];
    const gear = equipment ? Object.fromEntries(Object.entries(equipment.params).filter(([k, v]) => k !== "align" && cellText(v)).map(([k, v]) => [k, cellText(v)])) : undefined;
    const linked = links(text.replace(/\{\|[\s\S]*?^\|\}/gm, ""));
    const questKeys = [...new Set(linked.map(l => quests.get(norm(l.replace(/^The /i, "")))).filter(Boolean))];
    const prose = cellText(text.replace(/\{\|[\s\S]*?^\|\}/gm, "").replace(/\{\{[^{}]*(?:\{\{[^{}]*\}\}[^{}]*)*\}\}/g, "").replace(/^\s*[*#:].*$/gm, "")).slice(0, 320);
    const skillMentions = [...text.matchAll(/\{\{SCP\|([A-Za-z]+)\|(\d+)/g)].map(m => ({ skill: m[1].toLowerCase(), level: Number(m[2]) })).filter(m => SKILLS.includes(m.skill));
    const out = { path: sec.path };
    if (tables.length) out.rows = tables.flat();
    if (gear && Object.keys(gear).length) out.gear = gear;
    if (questKeys.length) out.quests = questKeys;
    if (linked.length) out.links = linked.slice(0, 40);
    if (skillMentions.length) out.levelsMentioned = skillMentions.filter((m, i, a) => a.findIndex(x => x.skill === m.skill && x.level === m.level) === i).slice(0, 12);
    if (prose) out.text = prose;
    return out;
}

function build() {
    const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
    const quests = new Map(index.entries.filter(e => e.family === "quests").map(e => [norm(e.name).replace(/^the/, ""), e.key]));
    const manifest = require(path.join(repo, "data/wiki-revisions.json")).pages;
    const pages = {};
    for (const [title, skill, mode] of PAGES) {
        const file = path.join(RAW, fileOf(title));
        if (!manifest[title] || !fs.existsSync(file)) continue;
        const page = JSON.parse(fs.readFileSync(file, "utf8"));
        if (page.title !== title) continue; // a redirect landed on another page already read
        const secs = sections(page.content).map(s => parseSection(s, quests)).filter(s => s.rows || s.gear || s.quests || s.path.length);
        pages[title] = { skill, mode, revid: manifest[title].revid, sections: secs };
    }
    return { source: "OSRS Wiki skill training guides via the MediaWiki API", pages };
}

module.exports = { sections, rowsOf, parseSection, build, PAGES };

if (require.main === module) {
    const out = build();
    fs.writeFileSync(path.join(repo, "data/wiki-training.json"), JSON.stringify(out, null, 1) + "\n");
    const secs = Object.values(out.pages).flatMap(p => p.sections);
    console.log(`${Object.keys(out.pages).length} pages, ${secs.length} sections, ${secs.filter(s => s.rows).length} with rate tables, ${secs.filter(s => s.quests).length} naming quests`);
}
