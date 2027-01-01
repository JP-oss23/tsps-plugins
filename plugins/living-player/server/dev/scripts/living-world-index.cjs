"use strict";

// Build-time only: derive the public world index for Living Player from the TSPS content
// inventory. Keeps names, family, wiki link and aliases. Leaves out implementation paths,
// dev notes, task state and acceptance text, so no character can read project internals.
// Usage: node scripts/living-world-index.cjs [tsps-checkout]   (writes the generated module)

const fs = require("node:fs");
const path = require("node:path");
const repo = path.resolve(__dirname, "..");
const OUT = path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js");
// Engine and client plumbing: not something a character can do or ask about.
const INFRASTRUCTURE = ["Core engine", "Client & interfaces"];

const SKILLS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting", "fletching", "fishing", "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving", "slayer", "farming", "runecraft", "hunter", "construction"];
const norm = text => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const slug = text => text.toLowerCase().replace(/['’]/g, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function build({ checkout }) {
    const inventory = JSON.parse(fs.readFileSync(path.join(checkout, "docs/progress/osrs-progress.json"), "utf8"));
    const entries = [];
    const excluded = [];
    const seen = new Set();
    for (const category of inventory.categories) {
        if (INFRASTRUCTURE.includes(category.name)) {
            excluded.push({ category: category.name, count: category.items.length });
            continue;
        }
        const family = slug(category.name);
        for (const item of category.items) {
            let key = `${family}/${slug(item.name)}`;
            for (let n = 2; seen.has(key); n++) key = `${family}/${slug(item.name)}-${n}`;
            seen.add(key);
            const lower = item.name.toLowerCase();
            const aliases = [...new Set([lower, lower.replace(/^the /, ""), lower.replace(/['’]/g, "")])].sort();
            entries.push({ key, name: item.name, family, category: category.name, wiki: item.wiki ?? null, aliases });
        }
    }
    // Quest requirements come from the cache quest table (DB table 0), captured by
    // scripts/dump-quest-cache.cjs. A requirement id is a table row id, not the quest's id column.
    const cache = JSON.parse(fs.readFileSync(path.join(repo, "data/quest-cache.json"), "utf8"));
    const keyOf = new Map();
    const quests = new Map(entries.filter(e => e.family === "quests").map(e => [norm(e.name), e]));
    for (const row of cache.rows) {
        let entry = quests.get(norm(row.displayname));
        if (!entry) {
            let key = `quests/${slug(row.displayname)}`;
            for (let n = 2; seen.has(key); n++) key = `quests/${slug(row.displayname)}-${n}`;
            seen.add(key);
            const lower = row.displayname.toLowerCase();
            entry = { key, name: row.displayname, family: "quests", category: "Quests", wiki: null, aliases: [...new Set([lower, lower.replace(/^the /, ""), lower.replace(/['’]/g, "")])].sort(), cacheOnly: true };
            entries.push(entry);
            quests.set(norm(row.displayname), entry);
        }
        keyOf.set(row.row, entry);
    }
    for (const row of cache.rows) {
        const requires = {};
        const need = (row.requirement_quests ?? []).map(id => keyOf.get(id).key).sort();
        if (need.length) requires.quests = need;
        const skills = [];
        for (let i = 0; i + 1 < (row.requirement_stats ?? []).length; i += 2) skills.push([SKILLS[row.requirement_stats[i]] ?? `skill-${row.requirement_stats[i]}`, row.requirement_stats[i + 1]]);
        if (skills.length) requires.skills = skills.sort((a, b) => a[0].localeCompare(b[0])).map(([skill, level]) => ({ skill, level }));
        if (row.requirement_questpoints) requires.questPoints = row.requirement_questpoints;
        if (row.requirement_combat) requires.combat = row.requirement_combat;
        if (Object.keys(requires).length) keyOf.get(row.row).requires = requires;
    }
    // The Wiki's optimal quest guide: build-time research, with its source trail in data/optimal-quest-order.json.
    // Entries the inventory and cache lack are added as guide-only so every named quest is searchable.
    const guideData = JSON.parse(fs.readFileSync(path.join(repo, "data/optimal-quest-order.json"), "utf8"));
    const byName = new Map(entries.filter(e => e.family === "quests").map(e => [norm(e.name).replace(/^the/, ""), e]));
    const guide = guideData.names.map((raw, i) => {
        const [base, part] = raw.split("/");
        let entry = byName.get(norm(base).replace(/^the/, ""));
        if (!entry) {
            let key = `quests/${slug(base)}`;
            for (let n = 2; seen.has(key); n++) key = `quests/${slug(base)}-${n}`;
            seen.add(key);
            const lower = base.toLowerCase();
            entry = { key, name: base, family: "quests", category: "Quests", wiki: null, aliases: [...new Set([lower, lower.replace(/^the /, ""), lower.replace(/['’]/g, "")])].sort(), guideOnly: true };
            entries.push(entry);
            byName.set(norm(base).replace(/^the/, ""), entry);
        }
        return { key: entry.key, ...(part ? { part } : {}), ...(i + 1 >= guideData.lowConfidenceFrom ? { lowConfidence: true } : {}) };
    });
    // Quest facts scanned from the Wiki quest pages (data/wiki-quests.json): skill levels (merged with the cache,
    // keeping the higher level of the two), quest points, combat, rewards, access unlocks and what each quest is required for.
    const wq = JSON.parse(fs.readFileSync(path.join(repo, "data/wiki-quests.json"), "utf8"));
    const wikiQuest = new Map(Object.values(wq.quests).map(q => [norm(q.title).replace(/^the/, ""), q]));
    for (const e of entries.filter(x => x.family === "quests")) {
        const q = wikiQuest.get(norm(e.name).replace(/^the/, ""));
        if (!q) continue;
        const requires = e.requires ?? {};
        const level = new Map((requires.skills ?? []).map(s => [s.skill, s.level]));
        for (const s of q.requires?.skills ?? []) level.set(s.skill, Math.max(level.get(s.skill) ?? 0, s.level));
        if (level.size) requires.skills = [...level].sort((a, b) => a[0].localeCompare(b[0])).map(([skill, n]) => ({ skill, level: n }));
        if (q.requires?.questPoints) requires.questPoints = Math.max(requires.questPoints ?? 0, q.requires.questPoints);
        if (q.requires?.combat) requires.combat = Math.max(requires.combat ?? 0, q.requires.combat);
        if (q.requires?.totalLevel) requires.totalLevel = q.requires.totalLevel;
        if (q.requires?.other?.length) requires.other = q.requires.other;
        if (q.items?.length) requires.items = q.items;
        if (q.kills?.length) requires.kills = q.kills;
        if (Object.keys(requires).length) e.requires = requires;
        if (q.rewards) e.rewards = { questPoints: q.rewards.questPoints, ...(q.rewards.xp.length ? { xp: q.rewards.xp } : {}) };
        if (q.unlockKeys.length) e.unlocks = q.unlockKeys;
        if (q.requiredForKeys.length) e.requiredFor = q.requiredForKeys;
    }
    // Boss, minigame and raid requirements come from pinned Wiki wikitext (data/wiki-facts.json, built by
    // scripts/living-wiki.cjs). A page with no requirements field is "not-in-infobox", never "none".
    const facts = JSON.parse(fs.readFileSync(path.join(repo, "data/wiki-facts.json"), "utf8"));
    const GROUPS = {
        "bosses/dagannoth-kings": ["Dagannoth Supreme", "Dagannoth Rex", "Dagannoth Prime"],
        "bosses/god-wars-dungeon-generals": ["Kree'arra", "Commander Zilyana", "General Graardor", "K'ril Tsutsaroth"],
        "bosses/the-forgotten-four": ["Duke Sucellus", "The Leviathan", "The Whisperer", "Vardorvis"],
        "bosses/moons-of-peril": ["Blood Moon", "Blue Moon", "Eclipse Moon"],
    };
    // The first row for a name wins: a boss's main section comes before its quest appearances.
    const wikiBossAll = new Map();
    for (const b of facts.bosses) if (!wikiBossAll.has(norm(b.name))) wikiBossAll.set(norm(b.name), b);
    // Exact name first; else a unique row that starts with it ("Brutus" -> "Brutus & Demonic Brutus").
    const findBoss = name => wikiBossAll.get(norm(name)) ?? (() => { const main = facts.bosses.filter(b => !/^(Quest|Event) bosses$/.test(b.section));
        for (const test of [b => norm(b.name).startsWith(norm(name)), b => norm(b.name).includes(norm(name))]) { const hits = main.filter(test); if (hits.length === 1) return hits[0]; }
        return null; })();
    const wikiBoss = { get: n => { const b = findBoss(n); return b?.requires ? b : undefined; } };
    const wikiActivity = new Map(facts.activities.map(a => [norm(a.title.replace(/\s*\((?:minigame|raid)\)$/i, "")), a]));
    const pack = r => ({ ...(r.quests.length ? { quests: r.quests } : {}), ...(r.skills.length ? { skills: r.skills } : {}), ...(r.combat ? { combat: r.combat } : {}), ...(r.questPoints ? { questPoints: r.questPoints } : {}), ...(r.other.length ? { other: r.other } : {}), ...(r.anyOf ? { anyOf: r.anyOf.map(g => ({ ...(g.quests.length ? { quests: g.quests } : {}), ...(g.skills.length ? { skills: g.skills } : {}), ...(g.other.length ? { other: g.other } : {}) })) } : {}), source: "wiki" });
    for (const e of entries) {
        if (!["bosses", "minigames", "raids"].includes(e.family) || e.requires) continue;
        if (GROUPS[e.key]) {
            const parts = GROUPS[e.key].map(n => wikiBoss.get(n)).filter(Boolean).map(b => ({ name: b.name, requires: pack(b.requires) }));
            if (parts.length) e.parts = parts;
            continue;
        }
        const row = e.family === "bosses" ? findBoss(e.name) : null;
        if (row?.requires) { e.requires = pack(row.requires); continue; }
        if (row) { e.requirementsStatus = "no-requirements-column"; continue; }
        const act = wikiActivity.get(norm(e.name));
        if (!act) continue;
        if (act.requires) e.requires = pack(act.requires);
        else e.requirementsStatus = act.requirementsStatus;
    }
    entries.sort((a, b) => a.key.localeCompare(b.key));
    return { version: 4, entries, excluded, guide, guideSource: { url: guideData.source, retrieved: guideData.retrieved }, wikiPages: Object.keys(facts.pages).length };
}

function render(index) {
    return `"use strict";\n\n// Generated by scripts/living-world-index.cjs from the TSPS content inventory. Do not edit.\nmodule.exports = ${JSON.stringify(index)};\n`;
}

module.exports = { build, render, INFRASTRUCTURE };

if (require.main === module) {
    const checkout = (process.argv[2] ? path.resolve(process.argv[2]) : require("./tsps-baseline.cjs").checkout());
    fs.writeFileSync(OUT, render(build({ checkout })));
    console.log(OUT);
}
