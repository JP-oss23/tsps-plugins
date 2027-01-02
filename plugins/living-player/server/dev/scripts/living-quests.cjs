#!/usr/bin/env node
"use strict";
// Quest outcomes of a fleet, read from its saves after it stops: every Living Player's `questLog` (Questing.questLogAfter) summed per
// quest: how many characters tried it, finished it, are holding it (a step the executor cannot play), and the commonest last failures
// with the step they happened on. Read-only (node:sqlite, readOnly); nothing is written to the saves.
//
//   node scripts/living-quests.cjs <players.sqlite> [more.sqlite ...] [--json]

/** The life note of one save (`script:living-player` attribute, its `life`), or null. */
function lifeOf(save) {
    const parse = v => (typeof v === "string" ? JSON.parse(v) : v);
    try { const note = parse(save?.attributes?.["script:living-player"]); return note ? parse(note.life) ?? null : null; } catch { return null; }
}

// One reason however many coordinates, counts or names of items it carries.
const shape = s => String(s ?? "").replace(/-?\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 100);

/** Per quest: `{ key, name, characters, done, holding, tries, fails, reasons: [[reason, n]], steps: [[step, n]], holds: [[why, n]] }`, most tried first. */
function summarise(lives) {
    const by = new Map();
    for (const life of lives) {
        for (const [key, e] of Object.entries(life?.questLog ?? {})) {
            const q = by.get(key) ?? { key, name: e.name ?? key, characters: 0, done: 0, holding: 0, tries: 0, fails: 0, reasons: new Map(), steps: new Map(), holds: new Map() };
            q.characters += 1; q.tries += e.tries ?? 0; q.fails += e.fails ?? 0;
            if (e.done) q.done += 1;
            if (e.hold) { q.holding += 1; q.holds.set(shape(e.hold.why), (q.holds.get(shape(e.hold.why)) ?? 0) + 1); }
            if (e.last) {
                q.reasons.set(shape(e.last.why), (q.reasons.get(shape(e.last.why)) ?? 0) + 1);
                q.steps.set(shape(e.last.step), (q.steps.get(shape(e.last.step)) ?? 0) + 1);
            }
            if (e.name) q.name = e.name;
            by.set(key, q);
        }
    }
    const top = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return [...by.values()].map(q => ({ ...q, reasons: top(q.reasons), steps: top(q.steps), holds: top(q.holds) }))
        .sort((a, b) => b.characters - a.characters || a.key.localeCompare(b.key));
}

function main(argv) {
    const json = argv.includes("--json");
    const files = argv.filter(a => a !== "--json");
    if (!files.length) { console.error("usage: living-quests.cjs <players.sqlite> [more.sqlite ...] [--json]"); process.exit(2); }
    const { DatabaseSync } = require("node:sqlite");
    const lives = [];
    for (const file of files) {
        const db = new DatabaseSync(file, { readOnly: true });
        for (const row of db.prepare("select save_json from player_saves").all()) { try { const life = lifeOf(JSON.parse(row.save_json)); if (life) lives.push(life); } catch { /* a save that does not parse is skipped */ } }
        db.close();
    }
    const rows = summarise(lives);
    if (json) return console.log(JSON.stringify({ characters: lives.length, quests: rows }, null, 2));
    const logged = lives.filter(l => Object.keys(l.questLog ?? {}).length).length;
    console.log(lives.length + " characters, " + logged + " with a quest log, " + rows.length + " quests touched");
    for (const q of rows) {
        console.log(q.name.padEnd(34) + " characters " + q.characters + ", done " + q.done + ", holding " + q.holding + ", steps " + q.tries + ", failed " + q.fails);
        for (const [r, n] of q.reasons) console.log("    " + n + "x " + r);
        for (const [s, n] of q.steps) console.log("    at " + n + "x " + s);
        for (const [h, n] of q.holds) console.log("    held " + n + "x " + h);
    }
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { lifeOf, summarise, shape };
