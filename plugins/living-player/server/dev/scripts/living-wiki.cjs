"use strict";

// Build-time only: turn pinned OSRS Wiki wikitext (scripts/wiki-fetch.cjs) into structured facts.
// Reads the Boss page tables and the Activity infoboxes, keeps each fact's page and revision, and
// reports what it could not resolve. A missing infobox field is "not stated", never "no requirements".
// Usage: node scripts/living-wiki.cjs   (writes data/wiki-facts.json)
const fs = require("node:fs");
const path = require("node:path");
const repo = path.resolve(__dirname, "..");
const RAW = path.join(repo, "dist/wiki");
const OUT = path.join(repo, "data/wiki-facts.json");
const SKILLS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting", "fletching", "fishing", "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving", "slayer", "farming", "runecraft", "hunter", "construction", "sailing", "combat", "overall", "total", "time"];
const norm = text => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const unlink = text => text.replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "").replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target, label) => label ?? target);

function parseTables(wikitext) {
    const tables = [];
    const re = /^\{\|[^\n]*\n([\s\S]*?)^\|\}/gm;
    let m;
    while ((m = re.exec(wikitext))) {
        const blocks = m[1].split(/^\|-[^\n]*$/m).map(b => b.trim()).filter(Boolean);
        let headers = [];
        const rows = [];
        for (const block of blocks) {
            const lines = block.split("\n");
            if (lines[0].startsWith("!") && !headers.length) {
                // A header with colspan=N covers N cells in every row, so it is repeated N times.
                headers = lines.filter(l => l.startsWith("!")).flatMap(l => l.slice(1).split("!!")).flatMap(h => {
                    const span = Number(h.match(/colspan\s*=\s*"?(\d+)/i)?.[1] ?? 1);
                    return Array(span).fill(cellText(h.replace(/^[^|]*\|(?!\|)/, "")));
                });
                continue;
            }
            const cells = [];
            for (const line of lines) {
                if (line.startsWith("|")) cells.push(...line.slice(1).split("||").map(c => c.replace(/^[a-z]+\s*=\s*"[^"]*"\s*\|(?!\|)/i, "")));
                else if (cells.length) cells[cells.length - 1] += "\n" + line;
            }
            rows.push(cells);
        }
        tables.push({ headers, rows });
    }
    return tables;
}

// Plain text of a wikitext cell: links to their label, templates dropped, breaks to spaces.
function cellText(cell) {
    return unlink(cell.replace(/^\s*[a-z-]+="[^"]*"\s*\|(?!\|)/i, "")).replace(/\{\{[^{}]*\}\}/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/'''?/g, "").replace(/\s+/g, " ").trim();
}

// One requirement line (no line breaks): skills (SCP templates and "Skill N" text), quests (links the index knows),
// combat level, and other text. Never guesses: an unknown link is "other".
function parseLine(line, quests) {
    const out = { quests: [], skills: [], other: [] };
    // Item templates ({{plink|Rope}}) name the item: keep the name as text before templates are dropped.
    line = line.replace(/\{\{plink[a-z]*\|([^|}]+)[^}]*\}\}/gi, "$1");
    for (const m of line.matchAll(/\{\{SCP\|([^|}]+)\|(\d+)/gi)) {
        const name = m[1].trim().toLowerCase(), level = Number(m[2]);
        if (name === "combat") out.combat = level;
        else if (["overall", "total"].includes(name)) out.totalLevel = level;
        else if (name === "quest") out.questPoints = level;
        else out.skills.push({ skill: name, level });
    }
    const rest = line.replace(/\{\{SCP\|[^}]*\}\}/gi, "");
    for (const m of rest.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
        const key = quests.get(norm(m[1].replace(/^The /i, "")));
        if (key) { if (!out.quests.includes(key)) out.quests.push(key); } else if (!/^(file|image):/i.test(m[1])) { const t = (m[0].match(/\|([^\]]+)\]\]$/)?.[1] ?? m[1]).trim(); if (!out.other.includes(t)) out.other.push(t); }
    }
    const text = cellText(rest.replace(/\[\[[^\]]*\]\]/g, " "));
    for (const m of text.matchAll(new RegExp(`\\b(${SKILLS.join("|")})\\s+(\\d{1,3})\\b|\\b(\\d{1,3})\\s+(${SKILLS.join("|")})\\b`, "gi"))) {
        const skill = (m[1] ?? m[4]).toLowerCase(), level = Number(m[2] ?? m[3]);
        if (skill === "combat") out.combat ??= level;
        else if (!out.skills.some(x => x.skill === skill && x.level === level)) out.skills.push({ skill, level });
    }
    // Words that name the generic requirement already captured as a number are not "other".
    out.other = out.other.filter(o => !(/^(total|combat) level$/i.test(o)));
    // Free text no link or skill covers ("Another player", "A light source") is kept, so nothing the Wiki says is dropped.
    const leftover = text.replace(new RegExp(`\\b(${SKILLS.join("|")})\\s+\\d{1,3}\\b|\\b\\d{1,3}\\s+(${SKILLS.join("|")})\\b`, "gi"), " ")
        .split(/,|\bor\b|\band\b|\(|\)|;/i).map(t => t.replace(/\bpartially\b|\b(first time only)\b/gi, " ").trim()).filter(t => t.length > 2 && !/^(x|\d+)$/i.test(t));
    for (const t of leftover) if (!out.other.some(o => o.toLowerCase() === t.toLowerCase())) out.other.push(t);
    return out;
}

// A cell holds one requirement per line. A line that says "or" is a set of alternatives (anyOf); every other
// line is required. Footnotes are dropped. "N/A" and "None" mean the Wiki states no requirement.
function requirementsOf(cell, quests) {
    const out = { quests: [], skills: [], other: [] };
    const text = cell.replace(/\{\{efn[^{}]*(?:\{\{[^{}]*\}\}[^{}]*)*\}\}/gi, "").trim();
    if (!text || /^(n\/a|none|-)$/i.test(cellText(text))) return out;
    // A line ending in "or" starts a new alternative on the next line; a line ending in "and" continues the same
    // alternative ("Rope (x2) or / Pet rock and / Rune thrownaxe" = Rope, or Pet rock + Rune thrownaxe).
    const lines = text.split(/<br\s*\/?>|\n/i).map(l => l.trim()).filter(Boolean);
    const tail = l => cellText(l).replace(/[,;.]+$/, "").match(/\b(or|and)\s*$/i)?.[1].toLowerCase();
    const merge = (into, part) => {
        for (const k of ["quests", "skills", "other"]) for (const v of part[k]) if (!into[k].some(x => JSON.stringify(x) === JSON.stringify(v))) into[k].push(v);
        for (const k of ["combat", "totalLevel", "questPoints"]) if (part[k] !== undefined) into[k] = part[k];
    };
    for (let i = 0; i < lines.length; i++) {
        const alternatives = [{ quests: [], skills: [], other: [] }];
        let line = lines[i], either = false;
        for (;;) {
            merge(alternatives[alternatives.length - 1], parseLine(line, quests));
            // "A, or B" on one line is also a choice.
            if (/\bor\b/i.test(cellText(line.replace(/\[\[[^\]]*\]\]/g, " ").replace(/\{\{[^{}]*\}\}/g, " ")))) either = true;
            const t = tail(line);
            if (!t || i + 1 >= lines.length) break;
            if (t === "or") { either = true; alternatives.push({ quests: [], skills: [], other: [] }); }
            line = lines[++i];
        }
        if (either) (out.anyOf ??= []).push(...alternatives.filter(a => a.quests.length || a.skills.length || a.other.length || a.combat || a.totalLevel || a.questPoints));
        else merge(out, alternatives[0]);
    }
    return out;
}

function questMap() {
    const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
    return new Map(index.entries.filter(e => e.family === "quests").flatMap(e => [[norm(e.name).replace(/^the/, ""), e.key]]));
}

const read = title => {
    const file = path.join(RAW, title.replace(/[^A-Za-z0-9._-]+/g, "_") + ".json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
};

function build() {
    const quests = questMap();
    const pages = {};
    const unresolved = [];
    const bosses = [];
    const boss = read("Boss");
    pages.Boss = { revid: boss.revid, timestamp: boss.timestamp };
    // Section headings in order, so each table knows which section it sits in.
    const heads = [...boss.content.matchAll(/^=+\s*([^=\n]+?)\s*=+\s*$/gm)].map(m => ({ at: m.index, name: m[1] }));
    const tables = [...boss.content.matchAll(/^\{\|[^\n]*\n[\s\S]*?^\|\}/gm)];
    for (const t of tables) {
        const [parsed] = parseTables(t[0]);
        const section = [...heads].reverse().find(h => h.at < t.index)?.name ?? "";
        const reqAt = parsed.headers.findIndex(h => /^requirements?$/i.test(h));
        const nameAt = parsed.headers.findIndex(h => /^(boss|npc)$/i.test(h));
        if (nameAt < 0) continue;
        for (const row of parsed.rows) {
            const at = label => parsed.headers.findIndex(h => label.test(h));
            const name = cellText(row[nameAt] ?? "");
            if (!name || /^File:/i.test(name)) continue;
            const record = { name, section, level: Number.parseInt(cellText(row[at(/^level$/i)] ?? ""), 10) || null };
            if (reqAt >= 0 && row[reqAt] !== undefined) {
                record.requires = requirementsOf(row[reqAt], quests);
                for (const o of record.requires.other) if (/\bquest\b/i.test(o) || o.length > 40) unresolved.push({ page: "Boss", text: `${name}: ${o}` });
            }
            bosses.push(record);
        }
    }
    const activities = [];
    for (const file of fs.readdirSync(RAW)) {
        const page = JSON.parse(fs.readFileSync(path.join(RAW, file), "utf8"));
        const box = page.content?.match(/\{\{Infobox Activity[\s\S]*?\n\}\}/);
        if (!box) continue;
        const field = name => box[0].match(new RegExp(`\\|\\s*${name}\\s*=([\\s\\S]*?)(?=\\n\\|[a-zA-Z]+\\s*=|\\n\\}\\})`))?.[1].trim();
        const raw = field("requirements");
        const record = { title: page.title, type: cellText(field("type") ?? "") || null, members: /^yes/i.test(field("members") ?? "") ? true : /^no/i.test(field("members") ?? "") ? false : null };
        if (raw === undefined) record.requirementsStatus = "not-in-infobox";
        else if (/^none$/i.test(cellText(raw))) { record.requirementsStatus = "none-stated"; record.requires = { quests: [], skills: [], other: [] }; }
        else { record.requirementsStatus = "stated"; record.requires = requirementsOf(raw, quests); }
        pages[page.title] = { revid: page.revid, timestamp: page.timestamp };
        activities.push(record);
    }
    activities.sort((a, b) => a.title.localeCompare(b.title));
    return { source: "OSRS Wiki via the MediaWiki API (scripts/wiki-fetch.cjs); text CC BY-NC-SA 3.0", pages, bosses, activities, unresolved };
}

module.exports = { parseTables, cellText, requirementsOf, build, OUT };

if (require.main === module) {
    const facts = build();
    fs.writeFileSync(OUT, JSON.stringify(facts) + "\n");
    console.log(facts.bosses.length, "boss rows,", facts.activities.length, "activities,", facts.unresolved.length, "unresolved");
}
