"use strict";
// Hunter traps (bird snares, box traps): the pure part of the executor. Lay up to the level's trap limit, then click what each laid trap
// shows: Check when it caught something, Dismantle when it fell without a catch, Take when it lies on the ground again.
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../../../src/Hunter.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");

const swift = { tools: [["Bird snare"]], inputs: [], outputs: ["Bones", "Raw bird meat", "Red feather"], at: { locs: [], npcs: ["Crimson swift"], trap: "bird" }, members: false, skill: "hunter", kind: "gather", name: "Crimson swift", level: 1, xp: 34 };
const warbler = { ...swift, name: "Golden warbler", at: { ...swift.at, npcs: ["Golden warbler"] }, level: 5, xp: 47 };
const pit = { tools: [[]], inputs: [], outputs: [], at: { locs: [], npcs: ["Spined larupia"], trap: "pit" }, members: false, skill: "hunter", kind: "gather", name: "Spined larupia", level: 31, xp: 180 };

test("registry: bird snares and box traps bind to the trap executor; pitfalls and the rest stay gaps", () => {
    assert.equal(R.bind(swift).capability, "trap");
    assert.equal(R.bind(swift).stage, "executable");
    assert.equal(R.bind({ ...swift, tools: [["Box trap"]], at: { ...swift.at, trap: "box" } }).capability, "trap");
    assert.notEqual(R.bind(pit).stage, "executable");
});

test("the trap limit by Hunter level (Wiki, Hunter: one trap, one more at 20, 40, 60 and 80)", () => {
    assert.deepEqual([1, 19, 20, 39, 40, 60, 80, 99].map(H.trapLimit), [1, 1, 2, 2, 3, 4, 5, 5]);
});

const world = World.fake({ methods: { hunter: [swift, warbler, pit] }, named: { "crimson swift": [{ x: 2610, y: 2925, z: 0, key: "Crimson swift" }], "golden warbler": [{ x: 2640, y: 2940, z: 0, key: "Golden warbler" }] } });
const registry = R.build(world, { skills: ["hunter"] });
const poss = held => ({ has: n => held.includes(n), holds: n => ({ carried: held.includes(n) ? 1 : 0, banked: 0, worn: 0 }) });

test("next: the best bird it can trap that it can find, a trap step with its tool and limit; no tool: a step that gets one", () => {
    const here = { x: 2600, y: 2920, z: 0 };
    const step = H.next({ world, registry, level: 5, poss: poss(["Bird snare"]), persona: {}, here, places: {}, now: 0 });
    assert.equal(step.do, "trap");
    assert.equal(step.method, "Golden warbler", "more XP, and its birds are on the map");
    assert.equal(step.tool, "Bird snare");
    assert.equal(step.limit, 1);
    assert.deepEqual(step.targets, ["Golden warbler"]);
    assert.equal(H.next({ world, registry, level: 1, poss: poss(["Bird snare"]), persona: {}, here, places: {}, now: 0 }).method, "Crimson swift");
    const none = H.next({ world, registry, level: 5, poss: poss([]), persona: {}, here, places: {}, now: 0, acquire: null });
    assert.notEqual(none.do, "trap");
});

test("next: caught for an item, the trap step stops at the count wanted; enough reads the bag", () => {
    const here = { x: 2600, y: 2920, z: 0 };
    const step = H.next({ world, registry, level: 80, poss: poss(["Bird snare"]), persona: {}, acquire: () => null, here, pin: "Crimson swift", wanted: { item: "Red feather", count: 2 } });
    assert.deepEqual([step.do, step.wanted], ["trap", { item: "Red feather", count: 2 }]);
    assert.equal(H.enough(step, [{ name: "Red feather", amount: 1 }]), false);
    assert.equal(H.enough(step, [{ name: "Red feather", amount: 1 }, { name: "red feather" }]), true);
    assert.equal(H.enough({ do: "trap" }, []), false, "a session of hunting has no count");
    const src = require("./fixtures/source.cjs").source();
    assert.equal(src.split("!Hunter.enough(step, bagItems(sdk))").length, 3, "both trap loops");
});

test("react: Check a caught trap, Dismantle a fallen one, Take one lying on the ground, wait on one still set", () => {
    const laid = [{ x: 10, y: 10, id: 9345 }, { x: 11, y: 10, id: 9345 }, { x: 12, y: 10, id: 9345 }, { x: 13, y: 10, id: 9345 }];
    const locs = [
        { x: 10, y: 10, id: 9373, name: "Bird snare", options: ["Check", "Investigate"] },
        { x: 11, y: 10, id: 9344, name: "Bird snare", options: ["Dismantle", "Investigate"] },
        { x: 13, y: 10, id: 9345, name: "Bird snare", options: ["Dismantle", "Investigate"] },
    ];
    const ground = [{ x: 12, y: 10, id: 10006, name: "Bird snare" }];
    const acts = H.react({ laid, locs, ground, tool: "Bird snare" });
    assert.deepEqual(acts.map(a => [a.x, a.click]), [[10, "Check"], [11, "Dismantle"], [12, "Take"]]);
    // Gone with nothing on the ground (someone else's tile, a despawn): forgotten.
    assert.deepEqual(H.react({ laid: [{ x: 20, y: 20, id: 9345 }], locs: [], ground: [], tool: "Bird snare" }).map(a => a.click), ["Forget"]);
});

test("layTile: where it stands if no trap is there, else the nearest free tile beside it", () => {
    const here = { x: 50, y: 50, z: 0 };
    assert.deepEqual(H.layTile(here, [], () => false), here);
    const t = H.layTile(here, [{ x: 50, y: 50 }], () => false);
    assert.equal(Math.max(Math.abs(t.x - 50), Math.abs(t.y - 50)), 1);
    const blocked = t2 => !(t2.x === 52 && t2.y === 50) && !(t2.x === 50 && t2.y === 50);
    assert.deepEqual(H.layTile(here, [{ x: 50, y: 50 }], blocked), { x: 52, y: 50, z: 0 });
});

test("verdict: a trap step is judged by Hunter XP, not by the clicks", () => {
    const { STATUS, snapshot, verdict } = require("../../../src/Activity.LivingPlayer.js");
    const step = { do: "trap", skill: "hunter", method: "Crimson swift", tool: "Bird snare" };
    const before = snapshot({ inventory: [{ name: "Bird snare" }], skills: [{ name: "hunter", xp: 0 }] });
    const after = snapshot({ inventory: [{ name: "Bird snare" }, { name: "Bones" }], skills: [{ name: "hunter", xp: 34 }] });
    assert.equal(verdict(step, before, after, { walk: "ok", caught: 1, laid: 2 }).status, STATUS.SUCCESS);
    const none = verdict(step, before, before, { walk: "ok", caught: 0, laid: 3, trap: ["Lay: no room"] });
    assert.equal(none.status, STATUS.FAILED);
    assert.match(none.why, /no Hunter XP.*Lay: no room/);
});

test("site traps: a deadfall or net trap is set on the map's loc with what it takes; a pitfall (a chase) is not played", () => {
    const H = require("../../../src/Hunter.LivingPlayer.js");
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const kebbit = { skill: "hunter", kind: "gather", name: "Wild kebbit", level: 23, xp: 128, tools: [["Knife"]], inputs: [{ name: "Logs", count: 1, any: ["Logs", "Oak logs"] }],
        outputs: ["Bones", "Kebbit claws"], at: { locs: ["Boulder"], locIds: [19215, 19216], option: "Set-trap", npcs: ["Wild kebbit"], trap: "deadfall" } };
    const larupia = { skill: "hunter", kind: "gather", name: "Spined larupia", level: 31, xp: 180, tools: [["Knife"], ["Teasing stick"]], inputs: [{ name: "Logs", count: 1 }],
        outputs: ["Big bones"], at: { locs: ["Pit"], locIds: [19253], option: "Trap", tease: true, npcs: ["Spined larupia"], trap: "pit" } };
    const world = World.fake({ methods: { hunter: [kebbit, larupia] }, named: { "wild kebbit": [{ key: "Wild kebbit", name: "Wild kebbit", x: 2330, y: 3580, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["hunter"] });
    const cap = n => registry.methods.find(m => m.name === n);
    assert.deepEqual([cap("Wild kebbit").stage, cap("Wild kebbit").capability], ["executable", "trap-site"]);
    assert.notEqual(cap("Spined larupia").stage, "executable", "a pitfall needs a teasing chase: not played");
    const base = { world, registry, level: 40, persona: { likes: {} }, here: { x: 2330, y: 3575, z: 0 } };
    const step = H.next({ ...base, poss: possessions({ inventory: [{ name: "Knife", amount: 1 }, ...Array(4).fill({ name: "Logs", amount: 1 })] }) });
    assert.deepEqual([step.do, step.site, step.sites, step.option, step.inputs.map(i => i.name)], ["trap", true, [19215, 19216], "Set-trap", ["Logs"]]);
    const noLogs = H.next({ ...base, acquire: () => null, obtain: () => null, poss: possessions({ inventory: [{ name: "Knife", amount: 1 }] }) });
    assert.notEqual(noLogs.do, "trap", "no logs: it gets them first, or says it cannot");
});

test("site traps: set the nearest free site; Check a catch, Dismantle a fallen one, forget a site that is free again", () => {
    const H = require("../../../src/Hunter.LivingPlayer.js");
    const here = { x: 10, y: 10, z: 0 };
    const locs = [{ id: 19215, x: 12, y: 10, name: "Boulder", options: ["Set-trap"] }, { id: 19216, x: 20, y: 10, name: "Boulder", options: ["Set-trap"] }, { id: 1, x: 11, y: 10, name: "Rock", options: [] }];
    assert.deepEqual(H.siteFor({ locs, sites: [19215, 19216], option: "Set-trap", laid: [], here }).x, 12);
    assert.deepEqual(H.siteFor({ locs, sites: [19215, 19216], option: "Set-trap", laid: [{ x: 12, y: 10 }], here }).x, 20);
    const laid = [{ x: 1, y: 1, id: 100 }, { x: 2, y: 2, id: 100 }, { x: 3, y: 3, id: 100 }, { x: 4, y: 4, id: 100 }];
    const seen = [{ x: 1, y: 1, id: 101, options: ["Check"] }, { x: 2, y: 2, id: 102, options: ["Dismantle"] }, { x: 3, y: 3, id: 19215, options: ["Set-trap"] }, { x: 4, y: 4, id: 100, options: ["Dismantle"] }];
    assert.deepEqual(H.reactSite({ laid, locs: seen, option: "Set-trap" }).map(a => a.click), ["Check", "Dismantle", "Forget"], "the one still set waits");
});

// Methods server, 24 Dec: no box trap method was ever proven. A box trap that has caught something is called "Shaking box": it was given up as taken.
test("a trap that caught something is checked under whatever name it shows then", () => {
    const H2 = require("../../../src/Hunter.LivingPlayer.js");
    const shaking = { x: 5, y: 5, id: 721, name: "Shaking box", options: ["Check", "Reset"] };
    assert.deepEqual(H2.react({ laid: [{ x: 5, y: 5, id: 9380 }], locs: [shaking], ground: [], tool: "Box trap" }), [{ x: 5, y: 5, click: "Check", loc: shaking }]);
    assert.deepEqual(H2.react({ laid: [{ x: 5, y: 5, id: 9380 }], locs: [{ x: 5, y: 5, id: 3, name: "Fern", options: ["Examine"] }], ground: [], tool: "Box trap" }).map(a => a.click), ["Forget"]);
});

test("a bag full of logs is made room in before a deadfall is set: full, it caught nothing for want of a place (method check 2026-12-25)", () => {
    const H = require("../../../src/Hunter.LivingPlayer.js");
    const inputs = [{ name: "Logs", count: 1, any: ["Logs", "Oak logs"] }], bag = (logs, other) => [...Array(other).fill({ name: "Knife" }), ...Array(logs).fill({ name: "Oak logs" })].map((i, slot) => ({ ...i, slot }));
    assert.deepEqual(H.surplus({ inputs, bag: bag(26, 2) }).map(i => i.slot), [27, 26, 25, 24], "four places for what is caught");
    assert.deepEqual(H.surplus({ inputs, bag: bag(20, 2) }), [], "room enough");
    assert.deepEqual(H.surplus({ inputs, bag: bag(3, 25) }).map(i => i.slot), [27], "two are kept for its traps");
    assert.deepEqual(H.surplus({ inputs: [], bag: bag(26, 2) }), []);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(step\.site\) for \(const spare of Hunter\.surplus\(/);
});
