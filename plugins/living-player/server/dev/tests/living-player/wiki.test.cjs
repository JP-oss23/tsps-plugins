"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const wiki = require(path.join(repo, "scripts/living-wiki.cjs"));
const facts = require(path.join(repo, "data/wiki-facts.json"));
const manifest = require(path.join(repo, "data/wiki-revisions.json"));
const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));

const table = `{| class="wikitable"
!colspan=2 |Boss
!Level
!Requirements
|-
|[[File:Kree.png]]
|[[Kree'arra]]
|580
|{{SCP|Ranged|70}}<br>[[Mith grapple]]
|-
|[[File:Vorkath.png]] || [[Vorkath]] || 732 || [[Dragon Slayer II]]
|-
|[[File:Corp.png]]
|[[Corporeal Beast]]
|785
|N/A
|}`;

test("a wikitext table parses into labelled rows, whatever the cell layout", () => {
    const [t] = wiki.parseTables(table);
    // colspan=2 on "Boss" covers the image cell and the name cell.
    assert.deepEqual(t.headers, ["Boss", "Boss", "Level", "Requirements"]);
    assert.equal(t.rows.length, 3);
    assert.equal(wiki.cellText(t.rows[0][1]), "Kree'arra");
    assert.equal(wiki.cellText(t.rows[1][1]), "Vorkath");
    assert.equal(wiki.cellText(t.rows[2][3]), "N/A");
    assert.equal(wiki.cellText('data-sort-value="Maiden, The"|The Maiden of Sugadinti'), "The Maiden of Sugadinti");
});

test("requirements split into quests, skill levels and other text, and N/A is none", () => {
    const quests = new Map([["dragonslayerii", "quests/dragon-slayer-ii"]]);
    assert.deepEqual(wiki.requirementsOf("{{SCP|Ranged|70}}<br>[[Mith grapple]]", quests), { quests: [], skills: [{ skill: "ranged", level: 70 }], other: ["Mith grapple"] });
    assert.deepEqual(wiki.requirementsOf("[[Dragon Slayer II]]", quests), { quests: ["quests/dragon-slayer-ii"], skills: [], other: [] });
    assert.deepEqual(wiki.requirementsOf("N/A", quests), { quests: [], skills: [], other: [] });
    assert.deepEqual(wiki.requirementsOf("Agility 85 or [[Pet rock]]", quests).anyOf[0].skills, [{ skill: "agility", level: 85 }]);
});

test("a line that says 'or' is an alternative group; the other lines stay required", () => {
    const quests = new Map([["enterTheAbyss".toLowerCase(), "quests/enter-the-abyss"], ["fairytaleiicureaqueen", "quests/fairytale-ii-cure-a-queen"]]);
    const r = wiki.requirementsOf("{{SCP|Slayer|85|link=yes}}<br>{{SCP|Combat|85}}{{efn|name=x|Note with [[Fairy Rings]].}}<br>{{SCP|Quest}} [[Enter the Abyss]] or {{SCP|Quest}} [[Fairytale II - Cure a Queen]] (partially)", quests);
    assert.deepEqual(r.skills, [{ skill: "slayer", level: 85 }]);
    assert.equal(r.combat, 85);
    assert.deepEqual(r.other, []);
    assert.deepEqual(r.anyOf[0].quests, ["quests/enter-the-abyss", "quests/fairytale-ii-cure-a-queen"]);
    assert.equal(r.quests.length, 0);
    const by = name => facts.bosses.find(b => b.name === name);
    assert.ok(by("Dagannoth Rex").requires.anyOf.length >= 1);
    assert.ok(by("Kalphite Queen").requires.anyOf.length >= 1);
    assert.equal(by("Kree'arra").requires.anyOf, undefined);
});

test("free text no link or skill covers is kept, not dropped", () => {
    const r = wiki.requirementsOf("Another player, or [[Pet rock]] and [[Rune thrownaxe]], or Agility 85", new Map());
    assert.equal(r.anyOf.length, 1);
    assert.deepEqual(r.anyOf[0].skills, [{ skill: "agility", level: 85 }]);
    assert.ok(r.anyOf[0].other.includes("Another player"));
    assert.ok(r.anyOf[0].other.includes("Pet rock") && r.anyOf[0].other.includes("Rune thrownaxe"));
    const sw = wiki.requirementsOf("{{SCP|overall|500}} [[total level]]<br/>{{SCP|combat|40}} [[combat level]]", new Map());
    assert.deepEqual(sw.other, []);
    assert.equal(sw.totalLevel, 500);
});

test("every fact names the exact page revision it came from, and that revision is pinned", () => {
    for (const [title, rev] of Object.entries(facts.pages)) {
        assert.ok(manifest.pages[title], title);
        assert.equal(manifest.pages[title].revid, rev.revid, title);
        assert.match(manifest.pages[title].sha256, /^[0-9a-f]{64}$/);
    }
    assert.ok(facts.bosses.length > 100);
});

test("boss requirements are read from the Wiki table, not summarised", () => {
    const by = name => facts.bosses.find(b => b.name === name);
    assert.deepEqual(by("Vorkath").requires.quests, ["quests/dragon-slayer-ii"]);
    assert.deepEqual(by("Kree'arra").requires.skills, [{ skill: "ranged", level: 70 }]);
    assert.deepEqual(by("The Whisperer").requires.quests.length > 0, true);
    assert.equal(by("Corporeal Beast").requires.quests.length, 0);
    assert.ok(by("Zulrah").section);
});

test("a quest whose own name contains 'or' does not make a requirement either-or", () => {
    const quests = new Map([["fightorflight", "quests/fight-or-flight"]]);
    assert.equal(wiki.requirementsOf("[[Fight or Flight]]", quests).alt, undefined);
});

test("every quest a requirement names is a quest in the index", () => {
    const keys = new Set(index.entries.map(e => e.key));
    for (const e of index.entries) {
        for (const r of [e.requires, ...(e.parts ?? []).map(x => x.requires)]) for (const q of r?.quests ?? []) assert.ok(keys.has(q), e.key + " -> " + q);
    }
    for (const b of facts.bosses) for (const q of b.requires?.quests ?? []) assert.ok(keys.has(q), b.name + " -> " + q);
});

test("rows whose quest we cannot resolve are listed, never dropped or guessed", () => {
    assert.ok(Array.isArray(facts.unresolved));
    for (const u of facts.unresolved) assert.ok(u.page && u.text, JSON.stringify(u));
});

test("an infobox with no requirements field is reported as not stated, never as none", () => {
    const a = facts.activities.find(x => x.title === "Chambers of Xeric");
    assert.equal(a.requirementsStatus, "not-in-infobox");
    assert.equal(facts.activities.find(x => x.title === "Barbarian Assault").requirementsStatus, "none-stated");
    const sw = facts.activities.find(x => x.title === "Soul Wars").requires;
    assert.equal(sw.combat, 40);
    assert.equal(sw.totalLevel, 500);
    assert.equal(facts.activities.find(x => x.title === "Guardians of the Rift").requires.quests[0], "quests/temple-of-the-eye");
});

test("the index carries the requirements it can source and says so", () => {
    const vorkath = index.entries.find(e => e.key === "bosses/vorkath");
    assert.deepEqual(vorkath.requires.quests, ["quests/dragon-slayer-ii"]);
    assert.equal(vorkath.requires.source, "wiki");
    const xeric = index.entries.find(e => e.key === "raids/chambers-of-xeric");
    assert.equal(xeric.requires, undefined);
    assert.equal(xeric.requirementsStatus, "not-in-infobox");
    const kings = index.entries.find(e => e.key === "bosses/dagannoth-kings");
    assert.equal(kings.parts.length, 3);
    assert.ok(kings.parts.every(p => p.requires.anyOf.length >= 1));
    const gwd = index.entries.find(e => e.key === "bosses/god-wars-dungeon-generals");
    assert.deepEqual(gwd.parts.map(p => p.name).sort(), ["Commander Zilyana", "General Graardor", "K'ril Tsutsaroth", "Kree'arra"]);
    assert.equal(index.entries.find(e => e.key === "minigames/soul-wars").requires.combat, 40);
});

test("requirement lines chain: 'or' starts an alternative, 'and' continues one", () => {
    const q = new Map();
    const kq = wiki.requirementsOf("{{plink|Rope}} (x2) or<br/>{{SCP|diary}} [[Desert Diary|Hard Desert Diary]]", q);
    assert.deepEqual(kq.anyOf.map(a => a.other), [["Rope"], ["Hard Desert Diary"]]);
    const dks = wiki.requirementsOf("Another player, or<br/>{{plink|Pet rock}} and<br/>{{plink|Rune thrownaxe}}, or<br/>{{SCP|Agility|85|link=yes}}", q);
    assert.equal(dks.anyOf.length, 3);
    assert.deepEqual(dks.anyOf[1].other, ["Pet rock", "Rune thrownaxe"]);
    assert.deepEqual(dks.anyOf[2].skills, [{ skill: "agility", level: 85 }]);
});
