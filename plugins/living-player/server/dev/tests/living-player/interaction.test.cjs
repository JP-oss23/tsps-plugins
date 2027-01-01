"use strict";
// Interaction.next: which pickpocket target a character goes to, from read.skillMethods rows as the SDK gives them.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const Interaction = require("../../../src/Interaction.LivingPlayer");

const row = (name, level, xp, at, extra = {}) => ({ skill: "thieving", stage: "executable", capability: "npc-interact", name, key: "thieving:gather:" + name, level, xp,
    method: { name, level, xp, tools: [], outputs: [], at: { locs: [], option: "Pickpocket", ...at }, ...extra } });
const registry = { methods: [
    row("man", 1, 8, { npcs: ["Man"] }),
    row("student", 25, 0, { npcs: ["Student"], npcIds: [3634] }, { quests: ["The Dig Site"] }),
    row("ham storeroom guard", 20, 22.2, { npcs: ["Guard"], npcIds: [4522, 4523] }),
    row("guard", 40, 46.8, { npcs: ["Guard"] }),
    row("cave goblin", 36, 40, { npcs: ["Cave goblin"] }, { quests: ["Death to the Dorgeshuun"] }),
] };
// Every NPC name stands somewhere near (Varrock's guards, the Digsite's student, Dorgeshuun's goblins).
const world = { npcsNamedOffering: (names) => names.map((n, i) => ({ key: n.toLowerCase(), x: 3200 + i, y: 3200, z: 0 })), itemId: () => null };
const poss = { has: () => false, holds: () => null };
const policy = { trains: () => true, sessionMinutes: 10 };
const here = { x: 3200, y: 3200, z: 0 };
const next = (args) => Interaction.next({ world, registry, skill: "thieving", poss, policy, here, ...args });

test("a quest-gated pickpocket waits for its quest (the Digsite student, live probe 2026-12-19)", () => {
    const pinned = next({ pin: "cave goblin", level: 50, questDone: () => false });
    assert.deepEqual([pinned.do, pinned.blocked, pinned.quest], ["idle", "quest", "Death to the Dorgeshuun"]);
    const done = next({ pin: "cave goblin", level: 50, questDone: q => q === "Death to the Dorgeshuun" });
    assert.equal(done.do, "interact");
    // Chosen, not pinned: the best target it may use, not the gated one with more XP.
    assert.equal(next({ level: 50, questDone: () => false }).method, "guard");
    assert.equal(next({ level: 50, questDone: () => true }).method, "guard", "46.8 beats 40");
});

test("a target that is only some NPCs of its name (at.npcIds) is not sent to the name's nearest group", () => {
    const pinned = next({ pin: "ham storeroom guard", level: 30 });
    assert.deepEqual([pinned.do, pinned.blocked], ["idle", "sdk"]);
    // At level 30 the H.A.M. guard (level 20) is not chosen over Man for being "Guard": it is left out.
    assert.equal(next({ level: 30 }).method, "man");
    const student = next({ pin: "student", level: 30, questDone: () => true });
    assert.deepEqual([student.do, student.blocked], ["idle", "sdk"]);
});

test("one of only some NPCs of its name is found by their ids, where the SDK's map can (npcClusters \"ids\")", () => {
    const w = { ...world, npcsWithIds: ids => (ids.includes(4522) ? [{ x: 3150, y: 3250, z: 0 }] : []) };
    const step = Interaction.next({ world: w, registry, skill: "thieving", poss, policy, here, pin: "ham storeroom guard", level: 30 });
    assert.deepEqual([step.do, step.area.x, step.area.y, step.npcIds], ["interact", 3150, 3250, [4522, 4523]]);
    // Chosen on its own merits as well, now it can be found.
    assert.equal(Interaction.next({ world: w, registry, skill: "thieving", poss, policy, here, level: 30 }).method, "ham storeroom guard");
    // The click goes to one of those ids, not to the nearest of the name.
    const npcs = [{ index: 1, id: 3010, name: "Guard", distance: 1 }, { index: 2, id: 4523, name: "Guard", distance: 5 }, { index: 3, id: 4522, name: "Guard", distance: 9 }];
    assert.equal(Interaction.oneOf(npcs, step).index, 2);
    assert.equal(Interaction.oneOf(npcs.slice(0, 1), step), null);
    assert.equal(Interaction.oneOf(npcs, { targets: ["Guard"] }), undefined, "any of the name: left to the SDK");
});

test("being caught is part of pickpocketing: it goes on, waits the stun out, and only gives up on a long run of them", () => {
    let t = { fails: 0, caught: 0 };
    const caught = { success: false, reason: "caught" }, gone = { success: false, reason: "not_found" };
    for (let i = 0; i < 12; i++) t = Interaction.tally(t, caught);
    assert.deepEqual([t.fails, t.caught, t.rest], [0, 12, 8]);
    assert.equal(Interaction.givesUp(t), false);
    t = Interaction.tally(t, { success: true }); assert.deepEqual([t.fails, t.caught, t.rest], [0, 0, 0]);
    for (let i = 0; i < 6; i++) t = Interaction.tally(t, gone);
    assert.equal(t.rest, 2); assert.equal(Interaction.givesUp(t), true, "six times nobody there");
    t = { fails: 0, caught: 0 }; for (let i = 0; i < 30; i++) t = Interaction.tally(t, caught);
    assert.equal(Interaction.givesUp(t), true);
});

test("the map read by id: null on an SDK without it", () => {
    const World = require("../../../src/World.LivingPlayer");
    const w = fn => World.of(fakeSdk({ npcClusters: fn }));
    assert.deepEqual(w((kind, keys) => (kind === "ids" && keys[0] === "3634" ? [{ x: 1, y: 2, z: 0, count: 1, distance: 3 }] : [])).npcsWithIds([3634], { x: 0, y: 0, z: 0 }).map(a => [a.x, a.y]).slice(0, 1), [[1, 2]]);
    assert.equal(w(() => { throw new Error("No NPC cluster kind 'ids'"); }).npcsWithIds([3634], { x: 0, y: 0, z: 0 }), null);
});

test("a skill with stalls and pickpockets is played by what was pinned (live probe 2026-12-19: Bakery stall sent to Interaction)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer");
    const caps = ["make-station"];
    const thieving = { fed: false, makes: 0, interacts: 30, produceCaps: caps };
    assert.equal(Registry.executorFor({ capability: "gather" }, thieving), null, "a stall: Gathering");
    assert.equal(Registry.executorFor({ capability: "npc-interact" }, thieving), "interact");
    assert.equal(Registry.executorFor(null, thieving), "interact", "chosen without a pin: as before");
    assert.equal(Registry.executorFor({ capability: "make-station" }, { fed: true, produceCaps: caps }), "produce");
    assert.equal(Registry.executorFor({ capability: "smith" }, { fed: false, makes: 3, produceCaps: caps }), "produce", "other pins: as their activity, as before");
    assert.equal(Registry.executorFor(null, { fed: true, makes: 3, produceCaps: caps }), null);
});

test("a group on its own floor beats a nearer one upstairs (live probe 2026-12-19: the Falador wall's guards, never reached)", () => {
    const groups = [{ key: "guard:pickpocket", x: 3055, y: 3330, z: 1 }, { key: "guard:pickpocket", x: 3006, y: 3322, z: 0 }];
    const w = { ...world, npcsNamedOffering: () => groups };
    const step = Interaction.next({ world: w, registry, skill: "thieving", poss, policy, here: { x: 3063, y: 3284, z: 0 }, pin: "guard", level: 50 });
    assert.deepEqual([step.do, step.area.x, step.area.z], ["interact", 3006, 0]);
});

test("a pinned trap, plank or room goes to its own executor, not to Production for the one thing its skill makes (method check 2026-12-24)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer");
    // Hunter's net trap is made in the bag, so "hunter" has one Production method; the traps themselves are Hunter's.
    for (const capability of ["trap", "trap-site", "build", "room", "sawmill", "farm", "agility:lap", "slayer:task"])
        assert.equal(Registry.executorFor({ capability }, { fed: false, makes: 1, interacts: 1, produceCaps: ["make-combine"] }), null, capability);
});

test("one of a kind by the form it shows: Pollnivneach's bandits stand there under another id (live 2026-12-25: 'none of its kind in view')", () => {
    const Interaction = require("../../../src/Interaction.LivingPlayer.js"), step = { npcIds: [734, 735] };
    const shown = { id: 1975, shownId: 734, name: "Bandit", distance: 3 }, other = { id: 1976, shownId: 736, name: "Bandit", distance: 1 };
    assert.equal(Interaction.oneOf([other, shown], step), shown);
    assert.equal(Interaction.oneOf([other], step), null);
    assert.equal(Interaction.oneOf([{ id: 735, distance: 2 }], step).id, 735);
});

test("a pocket that gives no XP is picked when something came out of it: the Digsite's student (method check 2026-12-25: left as 'not known')", () => {
    const Interaction = require("../../../src/Interaction.LivingPlayer.js");
    const missed = { success: false, reason: "caught", message: "Failed to pickpocket Student" };
    assert.equal(Interaction.picked(missed, 3, 4).success, true);
    assert.equal(Interaction.picked(missed, 3, 3), missed);
    assert.equal(Interaction.picked({ success: false, reason: "not_found" }, 3, 4).success, false, "only a click that was made");
    assert.deepEqual(Interaction.picked({ success: true }, 3, 3), { success: true });
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Interaction\.picked\(clicked, had, carriedNow\(\)\)/);
});

test("a loc further off than a click looks is walked to first: the Cosmic Altar is 19 tiles from where its ruins put you (method check 2026-12-25)", async () => {
    const Interaction = require("../../../src/Interaction.LivingPlayer.js"), walked = [];
    const at = { x: 2142, y: 4813, z: 0 }, altar = { id: 34766, name: "Altar", x: 2141, y: 4832 };
    const sdk = fakeSdk({ self: () => 0, location: () => at, getNearbyLocs: ({ radius }) => [altar, { id: 1, name: "Portal", x: 2142, y: 4812 }].filter(l => Math.max(Math.abs(l.x - at.x), Math.abs(l.y - at.y)) <= radius) });
    const walk = async (tile, tolerance) => { walked.push([tile.x, tile.y, tile.z, tolerance]); return "ok"; };
    assert.equal(await Interaction.nearTo({ sdk, walk, is: l => /^altar$/i.test(l.name) }), true);
    assert.deepEqual(walked, [[2141, 4832, 0, 4]]);
    assert.equal(await Interaction.nearTo({ sdk, walk, is: l => l.id === 1 }), false, "near enough already");
    assert.equal(await Interaction.nearTo({ sdk, walk, is: l => l.id === 2 }), false, "none to be seen");
    const src = require("./fixtures/source.cjs").source();
    assert.equal((src.match(/nearTo(?:\(l|\(\{)/g) ?? []).length, 3, "to the altar, and back to a portal");
});

// Method check 2026-12-25: Inga stood behind her closed door. Every click was "I can't reach that!", read as "caught" thirty times.
test("a pocket out of reach is not a pocket caught: it goes to her door, then to the next citizen", () => {
    const missed = { success: false, reason: "caught", message: "Failed to pickpocket Inga" };
    assert.equal(Interaction.outOfReach(missed, false), missed);
    assert.equal(Interaction.outOfReach({ success: true }, true).success, true);
    const r = Interaction.outOfReach(missed, true);
    assert.equal(r.reason, "cant_reach");
    assert.deepEqual(Interaction.tally({ fails: 1, caught: 3 }, r), { fails: 2, caught: 3, rest: 2 });

    const step = { targets: ["Inga", "Lensa"], option: "Pickpocket" };
    const npcs = [{ index: 1, id: 3942, name: "Inga", distance: 2, options: ["Talk-to", "Pickpocket"] }, { index: 2, id: 3943, name: "Lensa", distance: 9, options: ["Talk-to", "Pickpocket"] },
        { index: 3, id: 5, name: "Market Guard", distance: 1, options: ["Attack"] }];
    assert.equal(Interaction.oneOf(npcs, step), undefined, "any of its kind while all can be reached");
    assert.equal(Interaction.oneOf(npcs, step, new Set([1])).index, 2);
    assert.equal(Interaction.oneOf(npcs, step, new Set([1, 2])), null);
    assert.equal(Interaction.oneOf(npcs, { ...step, npcIds: [3942] }, new Set([1])), null);
});
