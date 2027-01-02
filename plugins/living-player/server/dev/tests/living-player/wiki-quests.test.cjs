"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const wq = require(path.join(repo, "scripts/living-wiki-quests.cjs"));
const quests = require(path.join(repo, "data/wiki-quests.json"));
const cache = require(path.join(repo, "data/quest-cache.json"));
const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
const manifest = require(path.join(repo, "data/wiki-revisions.json"));

const sample = `{{Infobox Quest
|name = Beneath Cursed Sands
|members = Yes
|series = [[Quests/Series#Kharidian|Kharidian]], #4
}}
{{Quest details
|start = Talk to [[Jamila]].
|difficulty = Master
|length = Medium
|requirements = *Completion of the following quests:
**[[Contact!]]
***[[Prince Ali Rescue]]
*{{SCP|Agility|62|link=yes}} {{Boostable|no}} {{Questreqstart|yes}}
*Access to [[Sophanem]]
|items = * [[Coal]]
* [[Iron bar]]
|kills = * [[Head Menaphite Guard]] (level 174)
}}
{{Quest rewards
|qp = 2
|rewards =
*{{SCP|Agility|50,000}} [[Agility]] experience
*Access to the [[Tombs of Amascut]]
*A [[Keris partisan]].
}}
==Required for completing==
Completion of Beneath Cursed Sands is required for the following:
* [[Into the Tombs]] (miniquest)
* [[Fool's Gold]] (upcoming quest)

==Transcript==`;

test("a quest page parses to requirements, items, kills, rewards, unlocks and what it is required for", () => {
    const q = wq.parseQuest("Beneath Cursed Sands", sample);
    assert.equal(q.members, true);
    assert.equal(q.difficulty, "Master");
    assert.equal(q.length, "Medium");
    assert.deepEqual(q.requires.quests, [{ name: "Contact!", children: [{ name: "Prince Ali Rescue", children: [] }] }]);
    assert.deepEqual(q.requires.skills, [{ skill: "agility", level: 62, boostable: false, atStart: true }]);
    assert.deepEqual(q.requires.other, ["Access to Sophanem"]);
    assert.deepEqual(q.items, ["Coal", "Iron bar"]);
    assert.deepEqual(q.kills, [{ name: "Head Menaphite Guard", level: 174 }]);
    assert.equal(q.rewards.questPoints, 2);
    assert.deepEqual(q.rewards.xp, [{ skill: "agility", xp: 50000 }]);
    assert.deepEqual(q.rewards.access, ["Tombs of Amascut"]);
    assert.deepEqual(q.requiredFor, ["Into the Tombs", "Fool's Gold"]);
});

test("a page missing a template reports it instead of inventing fields", () => {
    const q = wq.parseQuest("Odd", "{{Infobox Quest\n|members = No\n}}\nBody");
    assert.equal(q.members, false);
    assert.equal(q.requires, null);
    assert.equal(q.rewards, null);
    assert.deepEqual(q.missing.sort(), ["Quest details", "Quest rewards"]);
});

test("scanned quests carry their pinned revision", () => {
    assert.ok(Object.keys(quests.quests).length > 180);
    for (const [title, q] of Object.entries(quests.quests)) assert.equal(manifest.pages[title].revid, q.revid, title);
});

test("the Wiki's direct quest requirements match the cache quest table", () => {
    const rows = new Map(cache.rows.map(r => [r.row, r]));
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^the/, "");
    const byName = new Map(Object.keys(quests.quests).map(t => [norm(t), quests.quests[t]]));
    let compared = 0;
    for (const row of cache.rows) {
        const q = byName.get(norm(row.displayname));
        if (!q?.requires) continue;
        compared++;
        const wikiDirect = new Set(q.requires.quests.map(n => norm(n.name)));
        const cacheDirect = new Set((row.requirement_quests ?? []).map(id => norm(rows.get(id).displayname)));
        const known = (quests.disagreements ?? []).find(d => d.quest === row.displayname);
        if (!known) assert.deepEqual([...wikiDirect].sort(), [...cacheDirect].sort(), row.displayname);
    }
    assert.ok(compared > 100, "compared " + compared);
});

test("quest points, combat and total level are not read as skills, and skill levels are cross-checked", () => {
    const q = wq.parseRequirements("*{{SCP|Quest|32}} quest points\n*{{SCP|Combat|40}}\n*{{SCP|Overall|500}}\n*{{SCP|Cooking|30}}");
    assert.equal(q.questPoints, 32);
    assert.equal(q.combat, 40);
    assert.equal(q.totalLevel, 500);
    assert.deepEqual(q.skills.map(s => s.skill), ["cooking"]);
    assert.equal(quests.quests["Dragon Slayer I"].requires.questPoints, 32);
    assert.ok(!Object.values(quests.quests).some(x => x.requires?.skills.some(s => s.skill === "quest")));
    assert.ok(quests.skillDisagreements.length < 20);
    for (const d of quests.skillDisagreements) assert.ok(d.quest && Array.isArray(d.wiki) && Array.isArray(d.cache));
});

test("every disagreement is listed with both sides, never hidden", () => {
    for (const d of quests.disagreements) assert.ok(d.quest && Array.isArray(d.wiki) && Array.isArray(d.cache), JSON.stringify(d));
});

test("requirement and reward names are resolved to index keys where the index has them", () => {
    const keys = new Set(index.entries.map(e => e.key));
    for (const q of Object.values(quests.quests)) for (const k of q.requiresKeys ?? []) assert.ok(keys.has(k), k);
    const bcs = quests.quests["Beneath Cursed Sands"];
    assert.ok(bcs.requiresKeys.includes("quests/contact"));
    assert.ok(bcs.unlockKeys.includes("raids/tombs-of-amascut"));
    assert.ok(bcs.requiredForKeys.includes("quests/into-the-tombs"));
});

const { grants, unlockedBy, aspire, lookup } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));

test("the index carries each quest's scanned rewards, access unlocks and what it is required for", () => {
    const e = index.entries.find(x => x.key === "quests/beneath-cursed-sands");
    assert.equal(e.rewards.questPoints, 2);
    assert.deepEqual(e.rewards.xp, [{ skill: "agility", xp: 50000 }]);
    assert.ok(e.unlocks.includes("raids/tombs-of-amascut"));
    assert.ok(e.requiredFor.includes("quests/into-the-tombs"));
    assert.ok(e.requires.skills.some(s => s.skill === "agility" && s.level === 62));
    assert.equal(index.entries.find(x => x.key === "quests/dragon-slayer-i").requires.questPoints, 32);
});

test("grants and unlockedBy answer what a quest opens and what opens a place", () => {
    assert.ok(grants("quests/beneath-cursed-sands").includes("raids/tombs-of-amascut"));
    assert.ok(unlockedBy("raids/tombs-of-amascut").includes("quests/beneath-cursed-sands"));
    assert.deepEqual(unlockedBy("quests/cooks-assistant"), []);
    assert.ok(aspire("raids/tombs-of-amascut", () => false, () => 1).unlockedBy.includes("quests/beneath-cursed-sands"));
});

test("the Wiki's skill levels join the cache's, and the higher of two sources is the one to meet", () => {
    const e = lookup("quests/roving-elves");
    assert.ok(e.requires.skills.some(s => s.skill === "agility" && s.level === 56), "Wiki-only requirement kept");
    const tai = lookup("quests/tai-bwo-wannai-trio").requires.skills;
    assert.ok(tai.some(s => s.skill === "firemaking" && s.level === 30), "cache-only requirement kept");
    for (const entry of index.entries.filter(x => x.requires?.skills)) {
        const names = entry.requires.skills.map(s => s.skill);
        assert.equal(new Set(names).size, names.length, entry.key + " lists a skill twice");
    }
});
