"use strict";
// Farming patches (allotments, hops, flowers, herbs): plant, leave, come back, harvest. The pure part of the executor.
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../../../src/Farming.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");

// Rows as the SDK gives them since feat/sdk-skill-rows-farming-hunter (at.locs, at.locIds).
const potato = { tools: [], inputs: [{ name: "Potato seed", count: 3 }], outputs: ["Potato"], at: { patch: "ALLOTMENT", locs: ["Allotment"], locIds: [8550, 8551] }, members: false, skill: "farming", kind: "make", name: "Potato", level: 1, xp: 8, harvestXp: 9 };
const marigold = { tools: [], inputs: [{ name: "Marigold seed", count: 1 }], outputs: ["Marigolds"], at: { patch: "FLOWER", locs: ["Flower Patch"], locIds: [7847] }, members: false, skill: "farming", kind: "make", name: "Marigolds", level: 2, xp: 8.5, harvestXp: 47 };
const guam = { tools: [], inputs: [{ name: "Guam seed", count: 1 }], outputs: ["Grimy guam leaf"], at: { patch: "HERB", locs: ["Herb patch"], locIds: [8150] }, members: false, skill: "farming", kind: "make", name: "Grimy guam leaf", level: 9, xp: 11, harvestXp: 12.5 };
const oak = { tools: [], inputs: [{ name: "Oak sapling", count: 1 }], outputs: ["Oak logs"], at: { patch: "TREE", locs: ["Tree patch"], locIds: [8389] }, members: false, skill: "farming", kind: "make", name: "Oak logs", level: 15, xp: 14, harvestXp: 0 };
const bare = { ...potato, name: "Potato (old row)", at: { patch: "ALLOTMENT" } };

test("registry: allotment, hops, flower, herb and tree rows that name their patches bind to farm; rows without patches stay gaps", () => {
    for (const m of [potato, marigold, guam, oak]) assert.deepEqual([R.bind(m).capability, R.bind(m).stage], ["farm", "executable"], m.name);
    assert.notEqual(R.bind({ ...oak, at: { patch: "HESPORI", locs: ["Hespori patch"] } }).stage, "executable", "a kind it does not play: its harvest is a boss");
    assert.notEqual(R.bind(bare).stage, "executable");
});

test("tools a patch needs: a rake for the weeds, a seed dibber to plant, a spade to dig up an allotment or hops; herbs and flowers are picked", () => {
    assert.deepEqual(F.toolsFor("ALLOTMENT"), ["Rake", "Seed dibber", "Spade"]);
    assert.deepEqual(F.toolsFor("HOPS"), ["Rake", "Seed dibber", "Spade"]);
    assert.deepEqual(F.toolsFor("HERB"), ["Rake", "Seed dibber"]);
    assert.deepEqual(F.toolsFor("FLOWER"), ["Rake", "Seed dibber"]);
});

test("what to click on a patch, from what the client shows of it", () => {
    const patch = { locs: ["Allotment"] };
    assert.deepEqual(F.atPatch({ name: "Allotment", options: ["Rake", "Inspect", "Guide"] }, patch), { do: "Rake" });
    assert.deepEqual(F.atPatch({ name: "Allotment", options: ["Inspect", "Guide"] }, patch), { do: "plant" });
    assert.deepEqual(F.atPatch({ name: "Potatoes", options: ["Harvest", "Inspect", "Guide"] }, patch), { do: "Harvest" });
    assert.deepEqual(F.atPatch({ name: "Herbs", options: ["Pick", "Inspect", "Guide"] }, { locs: ["Herb patch"] }), { do: "Pick" });
    // An empty vine patch offers only "Dig", and a treated one nothing: neither is a crop to dig up (method check 2026-12-25: twelve digs a go).
    assert.deepEqual(F.atPatch({ name: "Vine patch", options: ["Dig", "Inspect", "Guide"] }, { locs: ["Vine patch"] }), { do: "plant" });
    assert.deepEqual(F.atPatch({ name: "Treated patch", options: ["Inspect", "Guide"] }, { locs: ["Vine patch"] }), { do: "plant" });
    assert.deepEqual(F.atPatch({ name: "Dead vine", options: ["Clear", "Inspect", "Guide"] }, { locs: ["Vine patch"] }), { do: "Clear" });
    assert.deepEqual(F.atPatch({ name: "Vine", options: ["Inspect", "Guide"] }, { locs: ["Vine patch"] }), { do: "wait", why: "growing" });
    assert.deepEqual(F.atPatch({ name: "Dead potatoes", options: ["Clear", "Inspect", "Guide"] }, patch), { do: "Clear" });
    assert.deepEqual(F.atPatch({ name: "Diseased potatoes", options: ["Cure", "Inspect", "Guide"] }, patch), { do: "wait", why: "diseased" });
    assert.deepEqual(F.atPatch({ name: "Potato seed", options: ["Inspect", "Guide"] }, patch), { do: "wait", why: "growing" });
    assert.equal(F.atPatch(null, patch).do, "lost");
});

const world = World.fake({ methods: { farming: [potato, marigold, guam] },
    sites: { Allotment: [{ name: "Allotment", id: 8551, x: 3055, y: 3304, z: 0 }, { name: "Allotment", id: 8551, x: 3056, y: 3304, z: 0 }, { name: "Allotment", id: 8550, x: 3055, y: 3310, z: 0 }],
        "Flower Patch": [{ name: "Flower Patch", id: 7847, x: 3054, y: 3307, z: 0 }], "Herb patch": [{ name: "Herb patch", id: 8150, x: 3058, y: 3311, z: 0 }] } });
const registry = R.build(world, { skills: ["farming"] });
const holding = (items) => ({ has: n => (items[n] ?? 0) > 0, holds: n => ({ carried: items[n] ?? 0, banked: 0, worn: 0 }), coins: { carried: 0, banked: 0 } });
const kit = { Rake: 1, "Seed dibber": 1, Spade: 1 };
const here = { x: 3050, y: 3300, z: 0 };
const rules = { trains: () => true, bank: true, wilderness: false, build: "main" };

test("next: with tools and seeds, plant the best crop it can at the nearest patch of that kind (one patch per object, not per tile)", () => {
    const step = F.next({ world, registry, level: 10, poss: holding({ ...kit, "Potato seed": 6, "Guam seed": 2 }), here, farm: {}, now: 0, policy: rules });
    assert.deepEqual([step.do, step.action, step.method, step.seed, step.count], ["farm", "plant", "Grimy guam leaf", "Guam seed", 1]);
    assert.deepEqual([step.patch.id, step.patch.x, step.patch.y], [8150, 3058, 3311]);
    assert.equal(F.patchesOf(world, potato, here).length, 2, "the two tiles of 8551 are one patch");
});

test("next: a missing tool is got first; no seeds for any crop is said so", () => {
    const noRake = F.next({ world, registry, level: 10, poss: holding({ "Seed dibber": 1, Spade: 1, "Potato seed": 3 }), here, farm: {}, now: 0, policy: rules, acquire: null });
    assert.notEqual(noRake.do, "farm");
    assert.match(JSON.stringify(noRake), /Rake/);
    const noSeed = F.next({ world, registry, level: 10, poss: holding(kit), here, farm: {}, now: 0, policy: rules, acquire: null });
    assert.notEqual(noSeed.action, "plant");
});

test("next: a patch it planted is not planted again; one due comes first (a player goes back to its crops)", () => {
    const farm = F.planted({}, { id: 8150, x: 3058, y: 3311, z: 0, patch: "HERB" }, "Grimy guam leaf", 1000);
    assert.equal(F.next({ world, registry, level: 10, poss: holding({ ...kit, "Guam seed": 2, "Potato seed": 3 }), here, farm, now: 2000, policy: rules }).patch.id !== 8150, true);
    const due = F.next({ world, registry, level: 10, poss: holding(kit), here, farm, now: 1000 + F.FIRST_LOOK_MS, policy: rules });
    assert.deepEqual([due.do, due.action, due.patch.id], ["farm", "tend", 8150]);
});

test("memory: tended patches come back later, harvested ones are forgotten, nothing is kept past a day", () => {
    let farm = F.planted({}, { id: 8150, x: 3058, y: 3311, z: 0, patch: "HERB" }, "Grimy guam leaf", 0);
    assert.equal(F.due(farm, F.FIRST_LOOK_MS - 1).length, 0);
    assert.equal(F.due(farm, F.FIRST_LOOK_MS).length, 1);
    farm = F.looked(farm, 8150, F.FIRST_LOOK_MS, "growing");
    assert.equal(F.due(farm, F.FIRST_LOOK_MS + 1).length, 0);
    assert.equal(F.due(farm, F.FIRST_LOOK_MS + F.LOOK_AGAIN_MS).length, 1);
    assert.deepEqual(F.looked(farm, 8150, 1, "harvested"), {});
    assert.deepEqual(F.due(farm, 25 * 3600000), []);
});

test("verdict: Farming XP, or a seed it saw go into the patch (TSPS pays planting XP later), succeeds; a crop still growing is in progress", () => {
    const { STATUS, snapshot, verdict } = require("../../../src/Activity.LivingPlayer.js");
    const same = snapshot({ inventory: [{ name: "Rake" }], skills: [{ name: "farming", xp: 0 }] });
    const more = snapshot({ inventory: [{ name: "Rake" }], skills: [{ name: "farming", xp: 9 }] });
    assert.equal(verdict({ do: "farm", action: "tend" }, same, more, { walk: "ok", farmed: ["Harvest"] }).status, STATUS.SUCCESS);
    assert.equal(verdict({ do: "farm", action: "plant" }, same, same, { walk: "ok", planted: true, farmed: ["Rake", "plant"] }).status, STATUS.SUCCESS);
    assert.equal(verdict({ do: "farm", action: "tend" }, same, same, { walk: "ok", farmed: ["wait: growing"], waiting: "growing" }).status, STATUS.IN_PROGRESS);
    const v = verdict({ do: "farm", action: "plant" }, same, same, { walk: "ok", farmed: ["plant: nothing interesting happens"] });
    assert.equal(v.status, STATUS.FAILED);
    assert.match(v.why, /nothing interesting/);
});

test("trees, fruit trees and bushes: their tools, and what each look of the patch asks for, health check first", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    assert.deepEqual(F.toolGroupsFor("TREE").map(g => g[0]), ["Rake", "Spade", "Bronze axe"]);
    assert.ok(F.toolGroupsFor("TREE")[2].includes("Rune axe"), "any axe chops it");
    assert.deepEqual(F.toolsFor("FRUIT_TREE"), ["Rake", "Spade", "Bronze axe"]);
    assert.deepEqual(F.toolsFor("BUSH"), ["Rake", "Seed dibber", "Spade"]);
    const patch = { locs: ["Fruit Tree Patch"] };
    assert.equal(F.atPatch({ name: "Apple tree", options: ["Check-health", "Inspect", "Guide"] }, patch).do, "Check-health");
    assert.equal(F.atPatch({ name: "Apple tree", options: ["Chop down", "Pick-apple", "Inspect"] }, patch).do, "Pick-apple", "the fruit before the axe");
    assert.equal(F.atPatch({ name: "Apple tree", options: ["Chop down", "Inspect"] }, patch).do, "Chop down");
    assert.equal(F.atPatch({ name: "Apple tree stump", options: ["Clear", "Inspect"] }, patch).do, "Clear");
    assert.equal(F.atPatch({ name: "Redberry bush", options: ["Pick-from", "Clear"] }, { locs: ["Bush Patch"] }).do, "Pick-from");
    assert.equal(F.atPatch({ name: "Oak tree", options: ["Inspect", "Guide"] }, { locs: ["Tree patch"] }).do, "wait");
});

test("a tree crop is planted when it has the sapling and the tools, an axe of any kind", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const oak = { tools: [], inputs: [{ name: "Oak sapling", count: 1 }], outputs: ["Oak logs"], at: { patch: "TREE", locs: ["Tree patch"], locIds: [8388] }, members: false, skill: "farming", kind: "make", name: "Oak logs", level: 15, xp: 14, harvestXp: 0, checkXp: 467.3 };
    const world = World.fake({ methods: { farming: [oak] }, sites: { "Tree patch": [{ name: "Tree patch", id: 8388, x: 3229, y: 3459, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["farming"] });
    assert.equal(registry.methods.find(m => m.name === "Oak logs").capability, "farm");
    const poss = possessions({ inventory: [{ name: "Rake", amount: 1 }, { name: "Spade", amount: 1 }, { name: "Steel axe", amount: 1 }, { name: "Oak sapling", amount: 1 }] });
    const step = F.next({ world, registry, level: 20, poss, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } });
    assert.deepEqual([step.do, step.action, step.seed], ["farm", "plant", "Oak sapling"]);
});

test("a tree is looked at after hours, not minutes, and kept two days; a checked one is due again at once", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    const tree = { id: 8388, x: 1, y: 1, z: 0, patch: "TREE", locs: ["Tree patch"] };
    let farm = F.planted({}, tree, "Oak logs", 0);
    assert.equal(F.due(farm, 60 * 60000).length, 0, "not after an hour");
    assert.equal(F.due(farm, 2 * 3600000).length, 1, "after two");
    assert.equal(F.due(farm, 30 * 3600000).length, 1, "still its own after a day");
    farm = F.looked(farm, 8388, 2 * 3600000, "checked");
    assert.equal(F.due(farm, 2 * 3600000).length, 1, "checked: the fruit or the axe next");
    farm = F.looked(farm, 8388, 2 * 3600000, "growing");
    assert.equal(F.due(farm, 2.5 * 3600000).length, 0, "growing: an hour later");
});

test("a crop is ranked by its whole XP: an oak's health check outweighs a herb's planting", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const oak = { tools: [], inputs: [{ name: "Oak sapling", count: 1 }], outputs: ["Oak logs"], at: { patch: "TREE", locs: ["Tree patch"], locIds: [8388] }, skill: "farming", kind: "make", name: "Oak logs", level: 15, xp: 14, harvestXp: 0, checkXp: 467.3 };
    const guam = { tools: [], inputs: [{ name: "Guam seed", count: 1 }], outputs: ["Grimy guam leaf"], at: { patch: "HERB", locs: ["Herb patch"], locIds: [8150] }, skill: "farming", kind: "make", name: "Grimy guam leaf", level: 9, xp: 11, harvestXp: 12.5 };
    const world = World.fake({ methods: { farming: [guam, oak] }, sites: { "Tree patch": [{ name: "Tree patch", id: 8388, x: 3229, y: 3459, z: 0 }], "Herb patch": [{ name: "Herb patch", id: 8150, x: 3058, y: 3311, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["farming"] });
    const poss = possessions({ inventory: ["Rake", "Spade", "Seed dibber", "Bronze axe", "Oak sapling", "Guam seed"].map(name => ({ name, amount: 1 })) });
    assert.equal(F.next({ world, registry, level: 20, poss, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } }).seed, "Oak sapling");
});

test("no sapling: it is raised, a pot filled at the patch, the seed sown, the seedling watered, then left to grow", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const raise = { seed: "Acorn", seedling: "Oak seedling", watered: "Oak seedling (w)", pot: "Empty plant pot", filled: "Filled plant pot", tools: [["Gardening trowel"], ["Watering can(8)", "Watering can(1)"]] };
    const oak = { tools: [], inputs: [{ name: "Oak sapling", count: 1 }], outputs: ["Oak logs"], at: { patch: "TREE", locs: ["Tree patch"], locIds: [8388] }, raise, skill: "farming", kind: "make", name: "Oak logs", level: 15, xp: 14, harvestXp: 0, checkXp: 467.3 };
    const world = World.fake({ methods: { farming: [oak] }, sites: { "Tree patch": [{ name: "Tree patch", id: 8388, x: 3229, y: 3459, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["farming"] });
    const base = { world, registry, level: 20, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, acquire: () => null, obtain: () => null };
    const kit = ["Rake", "Spade", "Bronze axe", "Gardening trowel", "Watering can(8)"].map(name => ({ name, amount: 1 }));
    const with_ = items => F.next({ ...base, poss: possessions({ inventory: [...kit, ...items.map(name => ({ name, amount: 1 }))] }) });
    const fill = with_(["Acorn", "Empty plant pot"]);
    assert.deepEqual([fill.do, fill.action, fill.stage, fill.pot, fill.patch?.id], ["farm", "raise", "fill", "Empty plant pot", 8388]);
    assert.deepEqual([with_(["Acorn", "Filled plant pot"]).stage, with_(["Acorn", "Filled plant pot"]).use], ["sow", ["Acorn", "Filled plant pot"]]);
    const water = with_(["Oak seedling"]);
    assert.deepEqual([water.stage, water.use], ["water", ["Oak seedling", "Watering can(8)"]]);
    const growing = with_(["Oak seedling (w)"]);
    assert.deepEqual([growing.do, growing.growing], ["idle", true]);
    assert.equal(with_(["Oak sapling"]).action, "plant", "a sapling: planted as before");
    const noTrowel = F.next({ ...base, poss: possessions({ inventory: [...kit.filter(i => i.name !== "Gardening trowel"), { name: "Acorn", amount: 1 }, { name: "Empty plant pot", amount: 1 }] }) });
    assert.notEqual(noTrowel.action, "raise", "the trowel is got first");
});

// Live 2026-12-24: eighteen kinds of tree, each "nothing done at the patch", with a bag full of the very saplings it came to plant.
test("a full bag stops only what puts something in it: weeds are raked and a sapling planted all the same", () => {
    const F = require("../../../src/Farming.LivingPlayer.js");
    for (const what of ["Rake", "plant", "wait", "lost", "Check-health", "Clear", "Dig-up"]) assert.equal(F.needsRoom(what), false, what);
    for (const what of ["Harvest", "Pick", "Pick-fruit", "Pick-from", "Chop down", "Chop-down"]) assert.equal(F.needsRoom(what), true, what);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /for \(let n = 0; n < 12 && !danger\.flee; n\+\+\) \{\s+const loc = patchLoc\(\), what = Farming\.atPatch\(loc, p\);\s+if \(bagItems\(sdk\)\.length >= 28 && Farming\.needsRoom\(what\.do\)\) \{ result\.farmed\.push\("no room in the bag"\); break; \}/);
});

// Live 2026-12-24 and 2026-12-25 (method check): cactus, mushroom, nightshade, grapes, calquat, spirit tree, celastrus, redwood, crystal tree,
// anima, seaweed and coral: "no capability plays a make method of farming", though each is raked, planted and picked as the others are.
test("the special patches are played as the others: seeds with a dibber, saplings with a spade", () => {
    const row = (patch, seed) => ({ ...marigold, name: patch, inputs: [{ name: seed, count: 1 }], at: { patch, locs: [patch + " patch"], locIds: [1] } });
    for (const kind of ["CACTUS", "MUSHROOM", "BELLADONNA", "GRAPES", "SEAWEED", "CORAL", "ANIMA"]) {
        assert.equal(R.bind(row(kind, "Seed")).capability, "farm", kind);
        assert.ok(F.toolsFor(kind).includes("Seed dibber"), kind);
    }
    for (const kind of ["CALQUAT", "SPIRIT_TREE", "CRYSTAL_TREE"]) { assert.equal(R.bind(row(kind, "Sapling")).capability, "farm", kind); assert.deepEqual(F.toolsFor(kind), ["Rake", "Spade"], kind); }
    for (const kind of ["CELASTRUS", "REDWOOD"]) assert.deepEqual(F.toolsFor(kind), ["Rake", "Spade", "Bronze axe"], kind);
    const slow = F.planted({}, { id: 1, x: 1, y: 1, patch: "CALQUAT", locs: ["x"] }, "Calquat fruit", 0);
    assert.equal(Object.values(slow)[0].lookAt, 2 * 3600000, "hours to grow, as any tree");
});

test("a vine patch is treated with saltpetre before its seed: the saltpetre is got first and named on the step", () => {
    const vine = { ...marigold, name: "Grapes", level: 1, inputs: [{ name: "Grape seed", count: 1 }], at: { patch: "GRAPES", locs: ["Vine patch"], locIds: [11810] } };
    const w = World.fake({ methods: { farming: [vine] }, sites: { "Vine patch": [{ name: "Vine patch", id: 11810, x: 3055, y: 3304, z: 0 }] } });
    const ask = more => F.next({ world: w, registry: R.build(w, { skills: ["farming"] }), level: 40, poss: holding({ ...kit, "Gardening trowel": 1, "Grape seed": 1, ...more }), here, farm: {}, now: 0, policy: rules, acquire: null });
    assert.deepEqual([ask({ Saltpetre: 1 }).action, ask({ Saltpetre: 1 }).treat], ["plant", "Saltpetre"]);
    assert.match(JSON.stringify(ask({})), /Saltpetre/); assert.notEqual(ask({}).do, "farm");
    assert.match(require("./fixtures/source.cjs").source(), /if \(step\.treat && [\s\S]{0,200}useItemOnLoc\([^\n]*step\.treat/);
});

// Live 2026-12-25: "Rake: I can't reach that!" at the redwood patch. Its nine parts fill 8x8 tiles and the row names the middle one.
test("the redwood patch is worked from the part nearest the player, never its middle; other patches by their own object", () => {
    const p = { id: 34055, x: 1228, y: 3754, z: 0, patch: "REDWOOD", locs: ["Redwood tree patch"] };
    const part = (id, x, y, name = "Redwood tree patch") => ({ id, x, y, z: 0, name, options: ["Rake"] });
    const near = [part(34055, 1228, 3754), part(34054, 1225, 3754), part(34056, 1230, 3754), part(34058, 1228, 3751), part(34477, 1233, 3755, "Rope ladder")];
    assert.equal(F.patchLoc(near, p, { x: 1233, y: 3754 }).id, 34056);
    assert.equal(F.patchLoc(near, p, { x: 1224, y: 3754 }).id, 34054);
    assert.equal(F.patchLoc([part(8150, 10, 10, "Herbs"), part(1, 11, 10, "Fence")], { id: 8150, x: 10, y: 10, patch: "HERB" }, { x: 12, y: 10 }).id, 8150);
    assert.equal(F.patchLoc([part(5, 11, 10, "Herbs"), part(1, 20, 10, "Fence")], { id: 8150, x: 10, y: 10, patch: "HERB" }, { x: 12, y: 10 }).id, 5, "its look is another object");
    assert.equal(F.patchLoc([], p, { x: 1, y: 1 }), null);
});
