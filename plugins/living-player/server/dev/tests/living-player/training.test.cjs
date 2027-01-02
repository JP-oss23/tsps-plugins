"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const src = path.join(repo, "../src/data/skilling");
const { parseSection, sections, rowsOf } = require(path.join(repo, "scripts/living-wiki-training.cjs"));
const { parseTables } = require(path.join(repo, "scripts/living-wiki.cjs"));
const { methodsFor, ahead } = require(path.join(src, "Train.LivingPlayer.js"));
const { methods } = require(path.join(src, "Training.LivingPlayer.js"));
const wiki = require(path.join(repo, "data/wiki-training.json"));
const manifest = require(path.join(repo, "data/wiki-revisions.json")).pages;

test("sections follow the heading path and a table becomes level and rate rows", () => {
    const text = "intro\n== Fast ==\n=== Levels 35–99: Teak ===\n{| class=\"wikitable\"\n! {{SCP|Woodcutting}} level\n! XP/h\n|-\n| 35\n| 93,000\n|-\n| 99\n| 235,000\n|}\n{{Equipment\n|head = Lumberjack hat\n|neck = \n}}";
    const secs = sections(text);
    assert.deepEqual(secs.map(s => s.path), [[], ["Fast"], ["Fast", "Levels 35–99: Teak"]]);
    const s = parseSection(secs[2], new Map());
    assert.deepEqual(s.rows, [{ level: 35, xph: 93000, xp: 93000 }, { level: 99, xph: 235000, xp: 235000 }]);
    assert.deepEqual(s.gear, { head: "Lumberjack hat" });
    assert.deepEqual(rowsOf(parseTables("{|\n! Fish\n! Level\n|-\n| Shrimp\n| 1\n|}")[0]).length, 1);
});

test("every scanned page is pinned and most skills have methods", () => {
    for (const p of Object.values(wiki.pages)) assert.ok(Object.values(manifest).some(m => m.revid === p.revid));
    for (const skill of ["mining", "woodcutting", "fishing", "cooking", "thieving", "melee", "magic", "ranged", "runecraft", "agility", "hunter", "farming"]) assert.ok((methods[skill] ?? []).length >= 5, skill);
});

test("a level gets the methods that cover it, best rate first, and a free account only free guides", () => {
    const wc = methodsFor("woodcutting", 60);
    assert.ok(wc.length > 0);
    assert.ok(wc.every(m => (m.min ?? 0) <= 60 && (m.max === undefined || m.max >= 60)));
    for (let i = 1; i < wc.length; i++) assert.ok((wc[i - 1].xph?.[1] ?? 0) >= (wc[i].xph?.[1] ?? 0));
    assert.ok(methodsFor("woodcutting", 30, { members: false }).every(m => m.m === "f2p"));
    assert.ok(methodsFor("strength", 40).length > 0, "attack, strength and defence read the melee guide");
    const next = ahead("woodcutting", 10);
    assert.ok(next.every(m => m.min > 10));
});

test("the training data stays small", () => {
    assert.ok(JSON.stringify(methods).length < 80000);
});
