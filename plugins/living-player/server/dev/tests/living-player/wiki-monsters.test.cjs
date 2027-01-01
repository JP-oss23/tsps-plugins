"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const { parseMonster } = require(path.join(repo, "scripts/living-wiki-monsters.cjs"));
const { templates } = require(path.join(repo, "scripts/wikitext.cjs"));
const data = require(path.join(repo, "data/wiki-monsters.json"));
const manifest = require(path.join(repo, "data/wiki-revisions.json")).pages;
const entities = require(path.join(repo, "../src/data/knowledge/Entities.LivingPlayer.js"));

test("an infobox with versions gives one record per version, fields read as numbers, lists and booleans", () => {
    const v = parseMonster("{{Infobox Monster\n|version1 = A\n|version2 = B\n|members = Yes\n|combat = 124\n|slaylvl = 85\n|slayxp = 150\n|assignedby = vannaka, nieve\n|attack style = [[Stab]]\n|aggressive = No\n|id1 = 1,2\n|id2 = 3\n}}");
    assert.equal(v.length, 2);
    assert.deepEqual(v[0], { version: "A", members: true, combat: 124, slayerLevel: 85, slayerXp: 150, assignedBy: ["vannaka", "nieve"], attackStyles: ["stab"], aggressive: false, ids: [1, 2] });
    assert.deepEqual(v[1].ids, [3]);
});

test("an infobox nested inside another template is still found", () => {
    assert.equal(templates("{{Outer|\n{{Infobox Monster|combat = 5}}\n}}", "Infobox Monster").length, 1);
});

test("nearly every bestiary entry has a Wiki infobox and each is pinned", () => {
    assert.ok(Object.keys(data.monsters).length >= 1300);
    assert.ok(data.noInfobox.length <= 10);
    for (const m of Object.values(data.monsters)) assert.equal(manifest[m.page].revid, m.revid, m.page);
});

test("the Wiki agrees with osrsreboxed-db on slayer level, and a combat disagreement is only a missing level", () => {
    for (const m of entities.monsters) {
        const w = data.monsters[m.key];
        if (!w) continue;
        const sl = w.versions.map(v => v.slayerLevel).filter(x => x != null);
        if (m.slayerLevel > 1 && sl.length) assert.ok(sl.includes(m.slayerLevel), m.key);
        const cs = w.versions.map(v => v.combat).filter(x => x != null);
        if (m.combat?.[0] > 0 && cs.length) assert.ok(cs.some(c => c >= m.combat[0] && c <= m.combat[1]), m.key);
    }
});
