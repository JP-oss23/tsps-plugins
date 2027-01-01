"use strict";

const { fakeSdk } = require("../living-player/fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const checkout = require("../../scripts/tsps-baseline.cjs").checkout();
const { build, render, INFRASTRUCTURE } = require(path.join(repo, "scripts/living-world-index.cjs"));
const inventory = require(path.join(checkout, "docs/progress/osrs-progress.json"));
const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
const { lookup, search, coverage } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));

const players = inventory.categories.filter(c => !INFRASTRUCTURE.includes(c.name));

test("every player-facing inventory entry is indexed exactly once", () => {
    const expected = players.reduce((n, c) => n + c.items.length, 0);
    assert.equal(index.entries.filter(e => !e.cacheOnly && !e.guideOnly).length, expected);
    assert.equal(new Set(index.entries.map(e => e.key)).size, index.entries.length);
    const inInventory = e => !e.cacheOnly && !e.guideOnly;
    for (const [family, count] of [["skills", 24], ["quests", 185], ["minigames", 51], ["bosses", 53], ["raids", 4]]) {
        assert.equal(index.entries.filter(e => e.family === family && inInventory(e)).length, count, family);
    }
});

test("infrastructure categories are left out and reported", () => {
    assert.deepEqual(INFRASTRUCTURE.every(name => inventory.categories.some(c => c.name === name)), true);
    assert.ok(index.entries.every(e => !INFRASTRUCTURE.includes(e.category)));
    assert.deepEqual(index.excluded.map(e => e.category).sort(), [...INFRASTRUCTURE].sort());
});

test("records carry public facts only", () => {
    const text = JSON.stringify(index);
    assert.doesNotMatch(text, /server\/|devNotes|implementedIn|acceptanceCriteria|taskTemplate|"tasks":|\.plugin\.js|Main sync/);
    const allowed = ["aliases", "cacheOnly", "guideOnly", "parts", "requirementsStatus", "rewards", "unlocks", "requiredFor", "category", "family", "key", "name", "requires", "wiki"];
    const required = ["aliases", "category", "family", "key", "name", "wiki"];
    for (const e of index.entries) {
        const keys = Object.keys(e);
        assert.ok(required.every(k => keys.includes(k)) && keys.every(k => allowed.includes(k)), e.key);
        if (e.requires) assert.ok(["quests", "bosses", "minigames", "raids"].includes(e.family), e.key);
    }
});

test("generation is deterministic and the checked-in index is current", () => {
    assert.equal(render(build({ checkout })), render(build({ checkout })));
    const file = path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js");
    const normalize = t => t.replaceAll("\r\n", "\n");
    assert.equal(normalize(fs.readFileSync(file, "utf8")), normalize(render(build({ checkout }))));
    assert.ok(Buffer.byteLength(render(build({ checkout }))) < 200 * 1024);
});

test("lookup and search work without any playable method", () => {
    assert.equal(lookup("quests/cooks-assistant").name, "Cook's Assistant");
    assert.equal(lookup("nope/none"), null);
    assert.ok(search("chambers of xeric").some(e => e.family === "raids"));
    assert.ok(search("tombs of amascut").some(e => e.family === "raids"));
    assert.deepEqual(search("zzzz-nothing"), []);
    assert.equal(search("fishing")[0].family, "skills");
});

test("coverage reports indexed entries per family and playable gaps separately", () => {
    const report = coverage({ playable: new Set(["quests/cooks-assistant"]) });
    assert.equal(report.families.quests.playable, 1);
    assert.equal(report.families.raids.playable, 0);
    const extra = require(path.join(repo, "../src/data/knowledge/Entities.LivingPlayer.js"));
    assert.equal(report.total.indexed, index.entries.length + extra.monsters.length + extra.prayers.length + extra.tasks.length);
    assert.equal(report.families.quests.indexed, 185 + index.entries.filter(e => e.cacheOnly || e.guideOnly).length);
});

const relations = require(path.join(repo, "../src/data/knowledge/Relations.LivingPlayer.js"));
const { aspire } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));

test("authored relations name indexed entries and carry a source and review date", () => {
    for (const [key, rel] of Object.entries(relations)) {
        assert.ok(lookup(key), key);
        assert.match(rel.source, /^https:\/\/oldschool\.runescape\.wiki\//);
        assert.match(rel.reviewed, /^\d{4}-\d{2}-\d{2}$/);
        for (const need of rel.requires ?? []) assert.ok(lookup(need), need);
    }
    assert.deepEqual(relations["raids/tombs-of-amascut"].requires, ["quests/beneath-cursed-sands"]);
});

test("a fresh account knows the raid, says why it cannot enter and picks the prerequisite", () => {
    const r = aspire("raids/tombs-of-amascut", () => false, () => 1);
    assert.equal(r.known, true);
    assert.equal(r.name, "Tombs of Amascut");
    assert.equal(r.eligible, "no");
    assert.ok(r.missing.includes("quests/beneath-cursed-sands"));
    assert.equal(r.firstStep.kind, "quest");
    assert.equal(r.playable, false);
});

test("a finished prerequisite leaves eligibility unknown, never yes", () => {
    const r = aspire("raids/tombs-of-amascut", () => true, () => 99);
    assert.equal(r.eligible, "unknown");
    assert.deepEqual(r.missing, []);
    assert.equal(r.firstStep, null);
});

test("an unreadable quest state is unknown, not missing and not done", () => {
    const r = aspire("raids/tombs-of-amascut", () => null, () => 99);
    assert.equal(r.eligible, "unknown");
    assert.deepEqual(r.missing, []);
    assert.equal(r.unread.length, 5);
});

test("a raid with no recorded requirements is known with the gap stated", () => {
    const r = aspire("raids/chambers-of-xeric", () => false);
    assert.equal(r.known, true);
    assert.equal(r.eligible, "unknown");
    assert.equal(r.gap, "requirements not recorded");
    assert.equal(aspire("nope/none", () => false).known, false);
});

const { chain, unlocks } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));
const cache = require(path.join(repo, "data/quest-cache.json"));

test("quests the cache lists but the inventory lacks are indexed and searchable", () => {
    const only = index.entries.filter(e => e.cacheOnly);
    assert.ok(only.length >= 10);
    for (const name of ["Mage Arena II", "Bear Your Soul", "Family Pest"]) {
        assert.ok(search(name).some(e => e.cacheOnly && e.name === name), name);
    }
    assert.equal(index.entries.filter(e => e.family === "quests").length, 185 + only.length + index.entries.filter(e => e.guideOnly).length);
});

test("every cache quest requirement resolves and the whole graph has no cycle", () => {
    const rows = new Map(cache.rows.map(r => [r.row, r]));
    for (const r of cache.rows) for (const q of r.requirement_quests ?? []) assert.ok(rows.has(q), r.displayname + " " + q);
    const state = new Map();
    const visit = key => {
        if (state.get(key) === 1) assert.fail("cycle at " + key);
        if (state.get(key) === 2) return;
        state.set(key, 1);
        for (const need of lookup(key).requires?.quests ?? []) visit(need);
        state.set(key, 2);
    };
    for (const e of index.entries) if (e.requires) visit(e.key);
    for (const e of index.entries) for (const need of e.requires?.quests ?? []) assert.ok(lookup(need), need);
});

test("a chain lists every prerequisite once, each after the ones it needs", () => {
    const order = chain("quests/beneath-cursed-sands");
    assert.deepEqual([...order].sort(), ["quests/contact", "quests/gertrudes-cat", "quests/icthlarins-little-helper", "quests/prince-ali-rescue"]);
    for (const key of order) for (const need of lookup(key).requires?.quests ?? []) assert.ok(order.indexOf(need) < order.indexOf(key), key);
    assert.deepEqual(chain("quests/cooks-assistant"), []);
    assert.deepEqual([...chain("raids/tombs-of-amascut")].sort(), [...order, "quests/beneath-cursed-sands"].sort());
});

test("unlocks is the reverse of a requirement, direct and through chains", () => {
    assert.ok(unlocks("quests/contact").includes("quests/beneath-cursed-sands"));
    assert.ok(unlocks("quests/contact", { transitive: true }).includes("raids/tombs-of-amascut"));
    assert.deepEqual(unlocks("raids/tombs-of-amascut"), []);
});

test("a fresh account's whole path to a raid is ordered, with skill and quest-point gaps", () => {
    const levels = () => 1;
    const r = aspire("raids/tombs-of-amascut", () => false, levels);
    assert.equal(r.eligible, "no");
    assert.deepEqual(r.path.map(s => s.key).slice(-1), ["quests/beneath-cursed-sands"]);
    assert.equal(r.path.length, 5);
    assert.ok(["quests/gertrudes-cat", "quests/prince-ali-rescue"].includes(r.firstStep.key));
    assert.ok(r.skillGaps.some(g => g.skill === "agility" && g.need === 62 && g.have === 1));
    assert.ok(r.skillGaps.every(g => g.need > g.have));
});

test("progress moves the first step and shrinks the gaps", () => {
    const done = new Set(["quests/gertrudes-cat", "quests/prince-ali-rescue", "quests/icthlarins-little-helper"]);
    const r = aspire("raids/tombs-of-amascut", key => done.has(key), skill => (skill === "agility" ? 70 : 1));
    assert.equal(r.firstStep.key, "quests/contact");
    assert.equal(r.path.length, 2);
    assert.ok(!r.skillGaps.some(g => g.skill === "agility"));
});

test("an unreadable quest in the chain is unread, never counted as done or missing", () => {
    const r = aspire("raids/tombs-of-amascut", key => (key === "quests/contact" ? null : true), () => 99);
    assert.deepEqual(r.unread, ["quests/contact"]);
    assert.equal(r.eligible, "unknown");
});

const guideData = require(path.join(repo, "data/optimal-quest-order.json"));
const { guideOrder, nextInGuide } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));

test("the Wiki's optimal quest guide is indexed in order with its source trail", () => {
    assert.equal(index.guide.length, guideData.names.length);
    assert.equal(index.guideSource.url, "https://oldschool.runescape.wiki/w/Optimal_quest_guide");
    assert.equal(guideOrder()[0].key, "quests/learning-the-ropes");
    assert.ok(index.guide.every(g => lookup(g.key)));
    assert.deepEqual(index.guide.filter(g => g.lowConfidence).length, guideData.names.length - guideData.lowConfidenceFrom + 1);
    const rfd = index.guide.filter(g => g.part);
    assert.equal(rfd.length, 10);
    assert.ok(rfd.every(g => g.key === "quests/recipe-for-disaster"));
});

test("quests only the guide names are still searchable and known", () => {
    for (const name of ["A New Leaf", "The Graveyard", "Into the Tombs"]) assert.ok(search(name).some(e => e.guideOnly && e.name === name), name);
});

test("the guide never asks for a quest before its cache prerequisites", () => {
    const first = new Map();
    guideOrder().forEach((g, i) => { if (!first.has(g.key)) first.set(g.key, i); });
    const bad = [];
    for (const [key, at] of first) for (const need of chain(key)) if (first.has(need) && first.get(need) > at) bad.push(key + " before " + need);
    assert.deepEqual(bad, []);
});

test("nextInGuide offers the first unfinished quest whose prerequisites are done", () => {
    assert.equal(nextInGuide(() => false).key, "quests/learning-the-ropes");
    const done = new Set(["quests/learning-the-ropes", "quests/cooks-assistant"]);
    const next = nextInGuide(key => done.has(key));
    assert.ok(!done.has(next.key));
    assert.ok(chain(next.key).every(k => done.has(k)));
    assert.equal(nextInGuide(() => true), null);
    const unread = nextInGuide(key => (key === "quests/sheep-shearer" ? null : done.has(key)));
    assert.equal(unread.key, "quests/sheep-shearer");
    assert.deepEqual(unread.unread, ["quests/sheep-shearer"]);
});

test("NPC clusters come from every floor, its own first (live: Bot 7547 at the castle bank upstairs found no shop keeper)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const asked = [];
    const sdk = fakeSdk({ npcClusters: (kind, keys, at) => { asked.push(at.z); return at.z === 0 ? [{ x: 3211, y: 3247, z: 0 }] : at.z === 2 ? [{ x: 3260, y: 3260, z: 2 }] : []; } });
    const got = W.clusters(sdk, "names", ["shop keeper"], { x: 3209, y: 3220, z: 2 });
    assert.deepStrictEqual(asked, [0, 1, 2, 3]);
    assert.deepStrictEqual(got.map(a => a.z), [2, 0], "same floor 51 tiles off beats 27 tiles off two floors down");
    assert.deepStrictEqual(W.clusters(sdk, "names", ["shop keeper"], { x: 3211, y: 3240, z: 1 }).map(a => a.z), [0, 2], "one flight of stairs costs less than a long walk");
});

test("a named NPC upstairs is found from the ground floor (live: Sanfew, Druidic Ritual)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const sdk = fakeSdk({ npcClusters: (kind, keys, at) => kind === "names" && keys[0] === "sanfew" && at.z === 1 ? [{ x: 2897, y: 3426, z: 1 }] : [] });
    assert.deepStrictEqual(W.of(sdk).npcsNamed(["Sanfew"], { x: 2925, y: 3486, z: 0 }).map(a => [a.x, a.y, a.z]), [[2897, 3426, 1]]);
});

test("NPC clusters are static: a character asks the SDK the same question from the same tile once", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    let calls = 0;
    const one = fakeSdk({ npcClusters: (kind, keys, from) => { calls += 1; return from.z === 0 ? [{ x: 3230, y: 3295, z: 0, name: keys[0] }] : []; } });
    const sdk = () => one;
    const here = { x: 3222, y: 3218, z: 0 };
    const a = World.clusters(sdk(), "names", ["chicken"], here);
    assert.strictEqual(calls, 4, "one per floor");
    const b = World.clusters(sdk(), "names", ["chicken"], { ...here });
    assert.strictEqual(calls, 4, "asked again, the same answer");
    assert.deepStrictEqual(b, a);
    // What a caller does to its answer does not reach the next one.
    b[0].x = 1; b.push({ x: 0 });
    assert.deepStrictEqual(World.clusters(sdk(), "names", ["chicken"], here), a);
    // Another name or kind is another question; another place is not: the SDK answers with every cluster of a floor, in order of distance.
    World.clusters(sdk(), "names", ["cow"], here);
    World.clusters(sdk(), "attackableNames", ["chicken"], here);
    const nearby = World.clusters(sdk(), "names", ["chicken"], { ...here, x: 3223 });
    assert.strictEqual(calls, 12, "the next tile");
    assert.strictEqual(nearby[0].distance, 77, "distance recomputed for the caller tile");
    World.clusters(sdk(), "names", ["chicken"], { ...here, x: 3240 });
    assert.strictEqual(calls, 12, "another part of the map");
    // Another character's SDK is asked for itself when no shared world data is given.
    World.clusters(fakeSdk({ npcClusters: one.npcClusters }), "names", ["chicken"], here);
    assert.strictEqual(calls, 16);
    // Characters on one server share the static caches (clusters, objectSites, skillMethods).
    let siteCalls = 0, methodCalls = 0, sharedClusterCalls = 0;
    const makeSdk = () => (fakeSdk({
        npcClusters: (kind, keys, from) => { sharedClusterCalls += 1; return from.z === 0 ? [{ x: 3230, y: 3295, z: 0, name: keys[0] }] : []; },
        objectSites: () => { siteCalls += 1; return [{ name: "Tree", id: 1276, x: 3225, y: 3220, z: 0 }]; },
        skillMethods: () => { methodCalls += 1; return [{ name: "Logs", level: 1 }]; },
        obj: () => null, // the server's own cache
    }));
    const w1 = World.of(makeSdk());
    const w2 = World.of(makeSdk());
    w1.npcsNamed(["Chicken"], here);
    w2.npcsNamed(["Chicken"], { ...here, x: 3224 });
    assert.strictEqual(sharedClusterCalls, 4, "shared world data reuses npcClusters across bots");
    w1.sites("Tree", here, 8);
    w2.sites("Tree", { ...here, x: 3224 }, 8);
    assert.strictEqual(siteCalls, 1, "shared world data reuses objectSites across bots");
    w1.methods("woodcutting", 99);
    w2.methods("woodcutting", 99);
    assert.strictEqual(methodCalls, 1, "shared world data reuses skillMethods across bots");
});

// The SDK's planRoute already shares one planning budget per tick among every bot. A second, fleet-wide queue of two in front of it
// made 500 bots wait in line for routes (live 2026-12-21: about 7 steps per bot-hour), so each bot's search starts at once.
test("the planner starts every bot's route search at once, with no fleet-wide queue", async () => {
    const Routes = require("../../../src/Routes.LivingPlayer.js");
    let active = 0;
    const release = [];
    const planRoute = () => new Promise(resolve => {
        active += 1;
        release.push(() => { active -= 1; resolve({ result: "planned", tiles: [] }); });
    });
    const bots = Array.from({ length: 5 }, () => Routes.remembering({ search: planRoute, memory: Routes.memory(), here: () => ({ x: 3222, y: 3218, z: 0 }) }));
    const pending = bots.map((r, i) => r(3200 + i, 3200, 0));
    await new Promise(res => setImmediate(res));
    assert.equal(active, 5, "all five searches are in flight together");
    release.splice(0).forEach(done => done());
    await Promise.all(pending);
});

// 25 December: the cache calls one hedge "Thorny hedge " and a method asked for by its name lost the space, so it was "not allowed" for good.
test("methods: a row's name has no stray spaces", () => {
    const Worlds = require("../../../src/World.LivingPlayer.js"), rows = [{ name: "Thorny hedge ", level: 56, kind: "make" }, { name: "Nice hedge", level: 60, kind: "make" }];
    const world = Worlds.of(fakeSdk({ skillMethods: () => rows }));
    assert.deepEqual(world.methods("construction").map(m => m.name), ["Thorny hedge", "Nice hedge"]);
    assert.equal(world.methods("construction")[1], rows[1], "every other row as it came");
});
