"use strict";

// Build-time only: read every pinned quest page (scripts/wiki-fetch.cjs) into structured facts:
// requirements as a tree, skill levels with boost and start flags, items, kills, rewards, access
// unlocks and what each quest is required for. Cross-checks direct quest requirements against the cache.
// Usage: node scripts/living-wiki-quests.cjs   (writes data/wiki-quests.json)
const fs = require("node:fs");
const path = require("node:path");
const wt = require("./wikitext.cjs");
const repo = path.resolve(__dirname, "..");
const RAW = path.join(repo, "dist/wiki");
const OUT = path.join(repo, "data/wiki-quests.json");
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^the/, "");
const plain = s => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^{}]*\}\}/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

const questTree = nodes => nodes.map(n => ({ name: wt.links(n.text)[0] ?? plain(n.text), children: questTree(n.children) })).filter(n => n.name);

function parseRequirements(text) {
    const out = { quests: [], skills: [], other: [] };
    for (const node of wt.bullets(text)) {
        const skill = wt.skillReq(node.text);
        // SCP also draws non-skill requirements: "Quest" is quest points, "Combat" a combat level, "Overall" total level.
        if (skill && skill.skill === "quest") { out.questPoints = skill.level; continue; }
        if (skill && skill.skill === "combat") { out.combat = skill.level; continue; }
        if (skill && ["overall", "total"].includes(skill.skill)) { out.totalLevel = skill.level; continue; }
        if (skill) { out.skills.push(skill); continue; }
        if (/quests?/i.test(plain(node.text)) && node.children.length) { out.quests.push(...questTree(node.children)); continue; }
        const links = wt.links(node.text);
        const text = plain(node.text);
        if (links.length === 1 && text.replace(/\(.*\)/, "").trim().toLowerCase().replace(/^(completion of|completed|completion of the quest)\s+/, "") === links[0].toLowerCase()) { out.quests.push({ name: links[0], children: questTree(node.children), maybe: true }); continue; }
        if (text) out.other.push(text);
    }
    return out;
}

function parseQuest(title, text) {
    const [info] = wt.templates(text, "Infobox Quest");
    const [details] = wt.templates(text, "Quest details");
    const [rewards] = wt.templates(text, "Quest rewards");
    const q = { title, members: info ? /^yes/i.test(info.params.members ?? "") : null, missing: [] };
    if (!info) q.missing.push("Infobox Quest");
    if (details) {
        q.difficulty = plain(details.params.difficulty ?? "") || null;
        q.length = plain(details.params.length ?? "") || null;
        q.requires = details.params.requirements ? parseRequirements(details.params.requirements) : { quests: [], skills: [], other: [] };
        q.items = wt.bullets(details.params.items ?? "").map(n => wt.links(n.text)[0] ?? plain(n.text));
        q.kills = wt.bullets(details.params.kills ?? "").map(n => ({ name: wt.links(n.text)[0] ?? plain(n.text), level: Number(n.text.match(/level\s+(\d+)/i)?.[1]) || null }));
    } else { q.requires = null; q.missing.push("Quest details"); }
    if (rewards) {
        const r = { questPoints: Number(rewards.params.qp) || 0, xp: [], access: [], other: [] };
        for (const n of wt.bullets(rewards.params.rewards ?? "")) {
            const [scp] = wt.templates(n.text, "SCP");
            if (scp && /^[\d,]+$/.test(scp.positional[1] ?? "") && /experience/i.test(plain(n.text) + " experience")) { r.xp.push({ skill: scp.positional[0].toLowerCase(), xp: Number(scp.positional[1].replace(/,/g, "")) }); continue; }
            if (/^\s*access to\b/i.test(plain(n.text))) { r.access.push(...wt.links(n.text).slice(0, 1)); continue; }
            const line = plain(n.text);
            if (line) r.other.push(line);
        }
        q.rewards = r;
    } else { q.rewards = null; q.missing.push("Quest rewards"); }
    const section = text.match(/==\s*Required for completing\s*==([\s\S]*?)(?=\n==[^=]|$)/i);
    q.requiredFor = section ? wt.bullets(section[1]).map(n => wt.links(n.text)[0]).filter(Boolean) : [];
    return q;
}

function flatten(tree) { return tree.flatMap(n => [n.name, ...flatten(n.children)]); }

function build() {
    const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
    const cache = require(path.join(repo, "data/quest-cache.json"));
    const manifest = require(path.join(repo, "data/wiki-revisions.json"));
    const byName = new Map();
    for (const e of index.entries) for (const n of [e.name, ...(e.aliases ?? [])]) if (!byName.has(norm(n))) byName.set(norm(n), e);
    const questKeys = new Map(index.entries.filter(e => e.family === "quests").map(e => [norm(e.name), e.key]));
    const cacheNames = new Set(cache.rows.map(r => norm(r.displayname)));
    const quests = {};
    for (const file of fs.readdirSync(RAW)) {
        const page = JSON.parse(fs.readFileSync(path.join(RAW, file), "utf8"));
        if (!page.content || !/\{\{Infobox Quest/.test(page.content)) continue;
        const q = parseQuest(page.title, page.content);
        // A bare link in a requirement only counts as a quest when the index knows that quest.
        const keep = [], moved = [];
        for (const n of q.requires?.quests ?? []) (n.maybe && !questKeys.has(norm(n.name)) ? moved : keep).push(n);
        // A tree node that names no quest the index or cache knows is page prose, not a quest ("Above quests all require...").
        const known = n => questKeys.has(norm(n.name)) || cacheNames.has(norm(n.name));
        const prune = nodes => nodes.filter(known).map(n => ({ name: n.name, children: prune(n.children) }));
        const dropped = [];
        const walk = nodes => { for (const n of nodes) { if (!known(n)) dropped.push(n.name); walk(n.children); } };
        walk(keep);
        if (q.requires) { q.requires.quests = prune(keep); q.requires.other.push(...moved.map(n => n.name), ...dropped); }
        q.revid = manifest.pages[page.title].revid;
        q.requiresKeys = q.requires ? [...new Set(flatten(q.requires.quests).map(n => questKeys.get(norm(n))).filter(Boolean))] : [];
        q.unlockKeys = (q.rewards?.access ?? []).map(n => byName.get(norm(n))?.key).filter(Boolean);
        q.requiredForKeys = q.requiredFor.map(n => questKeys.get(norm(n))).filter(Boolean);
        quests[page.title] = q;
    }
    const rows = new Map(cache.rows.map(r => [r.row, r]));
    const wikiByNorm = new Map(Object.values(quests).map(q => [norm(q.title), q]));
    const disagreements = [];
    for (const row of cache.rows) {
        const q = wikiByNorm.get(norm(row.displayname));
        if (!q?.requires) continue;
        const wiki = [...new Set(q.requires.quests.map(n => norm(n.name)))].sort();
        const cacheSet = [...new Set((row.requirement_quests ?? []).map(id => norm(rows.get(id).displayname)))].sort();
        if (JSON.stringify(wiki) !== JSON.stringify(cacheSet)) disagreements.push({ quest: row.displayname, wiki, cache: cacheSet });
    }
    // Skill levels: the Wiki page against the cache table. Both are kept; neither is silently preferred.
    const SKILLS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting", "fletching", "fishing", "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving", "slayer", "farming", "runecraft", "hunter", "construction"];
    const skillDisagreements = [];
    for (const row of cache.rows) {
        const q = wikiByNorm.get(norm(row.displayname));
        if (!q?.requires) continue;
        const cacheSkills = [];
        for (let i = 0; i + 1 < (row.requirement_stats ?? []).length; i += 2) cacheSkills.push(`${SKILLS[row.requirement_stats[i]] ?? "skill-" + row.requirement_stats[i]} ${row.requirement_stats[i + 1]}`);
        const wikiSkills = q.requires.skills.map(x => `${x.skill} ${x.level}`);
        if (JSON.stringify([...cacheSkills].sort()) !== JSON.stringify([...wikiSkills].sort())) skillDisagreements.push({ quest: row.displayname, wiki: wikiSkills.sort(), cache: cacheSkills.sort() });
    }
    return { source: "OSRS Wiki quest pages via the MediaWiki API; text CC BY-NC-SA 3.0", quests, disagreements, skillDisagreements };
}

module.exports = { parseQuest, parseRequirements, build, OUT };

if (require.main === module) {
    const out = build();
    fs.writeFileSync(OUT, JSON.stringify(out) + "\n");
    const all = Object.values(out.quests);
    console.log(all.length, "quests;", out.disagreements.length, "disagree with the cache;", all.filter(q => q.missing.length).length, "with a missing template");
}
