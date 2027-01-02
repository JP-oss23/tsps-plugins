#!/usr/bin/env node
"use strict";
// Research only: what the real Quest Helper says each quest needs, read through the isolated test server's agent MCP
// (quest_helper_quests, then quest_helper with verbose for every quest) on one online test account. Writes
// data/questhelper-requirements.json: per quest its item requirements (ids, quantity, "can be obtained during the quest"),
// recommended items, general and combat requirements, rewards and the sidebar's section titles and step texts.
// A requirement's met/pass state is the test account's and is dropped. Not bundled.
//
//   node scripts/living-questhelper.cjs <worktree> <online player>
//   node scripts/living-questhelper.cjs --needs <worktree>/tools/quest-helper-exporter/quest-helper-upstream   (afterwards)
//   node scripts/living-questhelper.cjs --lists <lists.json>   (afterwards)
// The headless ask knows only the state it is sent, so some quests come back without a list (The Dig Site wants varbit 2544). A bot's own ask
// (sdk.client.actions.questHelper, on a throwaway server) learns what is missing: its overviews, { key: { items, recommended } }, fill those.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/** The quests (keys) and quest points a helper's own source wants first: the live overview leaves out what the asking account has met. */
function needsOf(java) {
    const body = /getGeneralRequirements\(\)\s*\{([\s\S]*?)\n\t?\}/.exec(java)?.[1] ?? "";
    const quests = [], add = c => { if (!quests.includes(c.toLowerCase())) quests.push(c.toLowerCase()); };
    for (const m of body.matchAll(/QuestHelperQuest\.(\w+)|QuestPointRequirement\(\d+|\b([a-z]\w+)\b/g)) {
        const field = m[2] ? new RegExp("\\b" + m[2] + "\\s*=\\s*new QuestRequirement\\(QuestHelperQuest\\.(\\w+)").exec(java)?.[1] : m[1];
        if (field) add(field);
    }
    return { quests, points: Math.max(0, ...[...body.matchAll(/QuestPointRequirement\((\d+)/g)].map(m => Number(m[1]))) };
}
/** `--needs <quest-helper source root>`: adds `needs` to every quest of the file already made, offline. */
function addNeeds(root) {
    const file = path.join(__dirname, "..", "data", "questhelper-requirements.json"), data = JSON.parse(fs.readFileSync(file, "utf8")), flat = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const helpers = path.join(root, "src/main/java/com/questhelper"), sources = new Map();
    const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".java")) sources.set(e.name.slice(0, -5), p); } };
    walk(path.join(helpers, "helpers"));
    const named = fs.readFileSync(path.join(helpers, "questinfo/QuestHelperQuest.java"), "utf8");
    const classes = new Map([...named.matchAll(/^\s*([A-Z0-9_]+)\(new (\w+)\(/gm)].map(m => [flat(m[1]), m[2]]));
    const without = [], classOf = (key, quest) => classes.get(flat(key)) ?? classes.get(flat(quest.name));
    const keyOf = new Map(Object.entries(data.quests).map(([key, quest]) => [classOf(key, quest), key]));
    for (const [key, quest] of Object.entries(data.quests)) {
        const source = sources.get(classOf(key, quest));
        if (!source) { without.push(key); continue; }
        const needs = needsOf(fs.readFileSync(source, "utf8"));
        quest.needs = { ...needs, quests: needs.quests.map(k => (data.quests[k] ? k : keyOf.get(classes.get(flat(k))) ?? Object.keys(data.quests).find(x => x.startsWith(k) || k.startsWith(x)) ?? k)) };
    }
    fs.writeFileSync(file, JSON.stringify(data, null, 1) + "\n");
    console.log(Object.keys(data.quests).length + " quests, no source for: " + (without.join(", ") || "none"));
}
/** Fills the quests that have no item list from `lists` ({ key: { items, recommended } }); the keys filled. */
function mergeLists(quests, lists) {
    const empty = Object.keys(lists).filter(k => quests[k] && !quests[k].items?.length && lists[k].items?.length);
    for (const k of empty) Object.assign(quests[k], { items: lists[k].items, recommended: lists[k].recommended ?? quests[k].recommended ?? [] });
    return empty;
}
function addLists(from) {
    const file = path.join(__dirname, "..", "data", "questhelper-requirements.json"), data = JSON.parse(fs.readFileSync(file, "utf8"));
    const filled = mergeLists(data.quests, JSON.parse(fs.readFileSync(from, "utf8")));
    fs.writeFileSync(file, JSON.stringify(data, null, 1) + "\n");
    console.log(filled.length + " filled: " + filled.join(", "));
}
module.exports = { needsOf, mergeLists };
if (require.main === module) { if (process.argv[2] === "--needs") addNeeds(process.argv[3]); else if (process.argv[2] === "--lists") addLists(process.argv[3]); else main(); }

function main() {
const [worktree, player] = process.argv.slice(2);
if (!worktree || !player) { console.error("usage: living-questhelper.cjs <worktree> <online player>"); process.exit(2); }
const mcp = (tool, args) => {
    const out = execFileSync("bash", ["scripts/agents/mcp", tool, JSON.stringify(args)], { cwd: worktree, encoding: "utf8", timeout: 180000, maxBuffer: 64 << 20 });
    const body = JSON.parse(out).result?.content?.[0]?.text ?? "";
    try { return JSON.parse(body); } catch { throw new Error(body.slice(0, 200)); }
};
const req = r => ({ name: r.name, ids: r.ids, quantity: r.quantity, ...(r.tooltip ? { note: r.tooltip } : {}) });

const list = mcp("quest_helper_quests", { player }).quests;
const quests = {};
const failed = {};
for (const { questKey, name } of list) {
    try {
        const r = mcp("quest_helper", { player, quest: questKey, verbose: true, fresh: true });
        const o = r.overview ?? {};
        quests[questKey] = {
            name, difficulty: o.difficulty ?? null, type: o.questType ?? null,
            items: (o.itemRequirements ?? []).map(req), recommended: (o.itemRecommended ?? []).map(req),
            general: (o.generalRequirements ?? []).map(g => g.name ?? g.text ?? String(g)), combat: (o.combatRequirements ?? []).map(c => c.name ?? String(c)),
            rewards: (o.rewards ?? []).map(x => x.text ?? String(x)),
            sections: (r.sectionsRaw ?? []).filter(s => !s.hidden).map(s => ({ title: s.title, needs: (s.requirements ?? []).map(req), steps: (s.steps ?? []).map(st => (st.text ?? []).join(" ")) })),
        };
    } catch (error) { failed[questKey] = String(error.message ?? error).slice(0, 160); }
    process.stdout.write(".");
}
const out = { source: "Quest Helper (Zoinkwiz/quest-helper, through the TSPS evaluator)", commit: null, quests, failed };
try { out.commit = mcp("quest_helper", { player, quest: "cooks_assistant" }).sourceCommit ?? null; } catch { /* keep null */ }
const file = path.join(__dirname, "..", "data", "questhelper-requirements.json");
fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log("\n" + Object.keys(quests).length + " quests, " + Object.keys(failed).length + " failed -> " + file);
}
