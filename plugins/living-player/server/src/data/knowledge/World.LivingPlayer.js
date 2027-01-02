"use strict";

// Shared, read-only public world knowledge. Every character sees the same index,
// including content it dislikes or cannot play. Personal history lives in the notebook.
const worldIndex = require("./WorldIndex.LivingPlayer");
const entities = require("./Entities.LivingPlayer");
// One searchable list: the content inventory and cache entries plus the bestiary, prayers and Slayer tasks.
// Aliases and category are derived here rather than stored, to keep the generated module small.
const CATEGORY = { monsters: "Monsters", prayers: "Prayers", "slayer-tasks": "Slayer tasks" };
const aliasesOf = name => { const lower = name.toLowerCase(); return [...new Set([lower, lower.replace(/^the /, ""), lower.replace(/['’]/g, "")])].sort(); };
const derived = list => list.map(e => ({ ...e, category: CATEGORY[e.family], aliases: aliasesOf(e.name) }));
const index = { ...worldIndex, entries: [...worldIndex.entries, ...derived(entities.monsters), ...derived(entities.prayers), ...derived(entities.tasks)] };
const relations = require("./Relations.LivingPlayer");

const byKey = new Map(index.entries.map(e => [e.key, e]));
const norm = text => String(text).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

function lookup(key) {
    return byKey.get(key) ?? null;
}

// Exact name or alias first, then whole-phrase containment. Order is stable.
function search(query) {
    const q = norm(query);
    if (!q) return [];
    const exact = [], partial = [];
    for (const e of index.entries) {
        const names = [e.name, ...e.aliases].map(norm);
        if (names.includes(q)) exact.push(e);
        else if (names.some(n => n.includes(q))) partial.push(e);
    }
    return [...exact, ...partial];
}

// `playable`: keys with a demonstrated method. Indexed, known and playable stay separate.
function coverage({ playable = new Set() } = {}) {
    const families = {};
    for (const e of index.entries) {
        const f = (families[e.family] ??= { indexed: 0, playable: 0 });
        f.indexed++;
        if (playable.has(e.key)) f.playable++;
    }
    const total = { indexed: index.entries.length, playable: Object.values(families).reduce((n, f) => n + f.playable, 0) };
    return { families, total, excluded: index.excluded };
}

function requirementsOf(key) {
    const own = lookup(key)?.requires?.quests ?? [];
    return [...new Set([...own, ...(relations[key]?.requires ?? [])])].sort();
}

// Every prerequisite of a goal once, each after what it needs (depth first, stable).
function chain(key) {
    const order = [];
    const seen = new Set([key]);
    const visit = k => {
        for (const need of requirementsOf(k)) {
            if (seen.has(need)) continue;
            seen.add(need);
            visit(need);
            order.push(need);
        }
    };
    visit(key);
    return order;
}

const reverse = new Map();
for (const e of index.entries) {
    for (const need of requirementsOf(e.key)) (reverse.get(need) ?? reverse.set(need, []).get(need)).push(e.key);
}
for (const key of Object.keys(relations)) {
    for (const need of requirementsOf(key)) if (!(reverse.get(need) ?? []).includes(key)) (reverse.get(need) ?? reverse.set(need, []).get(need)).push(key);
}

// Places and content a quest's reward gives access to (the Wiki's "Access to ..." reward lines).
function grants(key) {
    return [...(lookup(key)?.unlocks ?? [])];
}

// The quests whose reward opens this entry. An alternative way in is not a hard requirement.
const opener = new Map();
for (const e of index.entries) for (const target of e.unlocks ?? []) (opener.get(target) ?? opener.set(target, []).get(target)).push(e.key);
function unlockedBy(key) {
    return [...(opener.get(key) ?? [])].sort();
}

// What a finished entry opens, directly or through chains.
function unlocks(key, { transitive = false } = {}) {
    const out = new Set();
    const walk = k => {
        for (const next of reverse.get(k) ?? []) {
            if (out.has(next)) continue;
            out.add(next);
            if (transitive) walk(next);
        }
    };
    walk(key);
    return [...out].sort();
}

// What a character can say about a distant goal. `done(key)` answers true, false or null (the game
// cannot tell); `level(skill)` is the base level or null. The path lists every unfinished
// prerequisite in order; the first step is the first one whose own prerequisites are all done.
// Eligibility is never "yes" from the catalogue alone and playable stays false until proved.
function aspire(key, done, level = () => null) {
    const entry = lookup(key);
    if (!entry) return { known: false, key };
    const result = { known: true, key, name: entry.name, eligible: "unknown", missing: [], unread: [], path: [], skillGaps: [], firstStep: null, unlockedBy: unlockedBy(key), playable: false };
    const everything = [...chain(key), key];
    const state = new Map(everything.slice(0, -1).map(k => [k, done(k)]));
    for (const [k, v] of state) {
        if (v === false) result.missing.push(k);
        else if (v !== true) result.unread.push(k);
    }
    if (!relations[key] && !entry.requires && !chain(key).length) return { ...result, gap: "requirements not recorded" };
    const wanted = new Map();
    for (const k of everything) {
        if (state.get(k) === true) continue;
        for (const { skill, level: need } of lookup(k)?.requires?.skills ?? []) wanted.set(skill, Math.max(wanted.get(skill) ?? 0, need));
    }
    for (const [skill, need] of [...wanted].sort((a, b) => a[0].localeCompare(b[0]))) {
        const have = level(skill);
        if (Number.isInteger(have) && have < need) result.skillGaps.push({ skill, need, have });
    }
    result.path = everything.slice(0, -1).filter(k => state.get(k) !== true).map(k => ({ key: k, name: lookup(k).name }));
    if (result.missing.length) {
        result.eligible = "no";
        const first = result.path.find(step => requirementsOf(step.key).every(need => state.get(need) === true));
        const target = first ?? result.path[0];
        result.firstStep = { kind: "quest", key: target.key, name: target.name };
    }
    return result;
}

// The Wiki's optimal quest order (members), as a list of { key, part?, lowConfidence? }.
function guideOrder() {
    return index.guide;
}

// The first quest in the guide the character has not finished and could start now: every cache
// prerequisite is done. `done(key)` is true, false or null. A quest with an unreadable state is
// returned in `unread` of the answer, never assumed finished or unfinished.
function nextInGuide(done) {
    const seen = new Set();
    for (const { key } of index.guide) {
        if (seen.has(key)) continue;
        seen.add(key);
        const state = done(key);
        if (state === true) continue;
        const needs = chain(key).map(k => [k, done(k)]);
        if (needs.some(([, v]) => v === false)) continue;
        return { key, name: lookup(key).name, unread: [...(state === null ? [key] : []), ...needs.filter(([, v]) => v === null).map(([k]) => k)] };
    }
    return null;
}

// Every entry, compact, for a character choosing from the whole game: key, name, family and requirements. Built once and shared.
let compact = null;
function catalogue() {
    return (compact ??= Object.freeze(index.entries.map(e => Object.freeze({ key: e.key, name: e.name, family: e.family, ...(e.requires ? { requires: e.requires } : {}), ...(e.combat ? { combat: e.combat } : {}), ...(e.slayerLevel > 1 ? { slayerLevel: e.slayerLevel } : {}) }))));
}

module.exports = { catalogue, lookup, search, coverage, aspire, requirementsOf, chain, unlocks, grants, unlockedBy, guideOrder, nextInGuide };
