"use strict";
// Prayer offerings: bones used on an altar, one per click (Wiki, Chaos Temple: each bone offered separately, half saved).
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../../src/Registry.LivingPlayer.js");
const P = require("../../../src/Production.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");

const offer = { tools: [], inputs: [{ name: "Bones", count: 1 }], outputs: [], at: { locs: ["Chaos altar"], npcs: [], use: "Bones", tile: { x: 2947, y: 3820, z: 0 } }, members: true, skill: "prayer", kind: "offer", name: "Bones on the Chaos altar", level: 1, xp: 15.7 };

test("registry: an offering at an altar binds to the offer capability Production plays", () => {
    const b = R.bind(offer);
    assert.deepEqual([b.capability, b.stage], ["offer", "executable"]);
    assert.ok(P.CAPS.includes("offer"));
});

const world = World.fake({ methods: { prayer: [offer] }, sites: { "Chaos altar": [{ name: "Chaos altar", x: 2948, y: 3821, z: 0 }] } });
const registry = R.build(world, { skills: ["prayer"] });
const poss = { has: n => n === "Bones", holds: n => ({ carried: n === "Bones" ? 20 : 0, banked: 0, worn: 0 }), coins: { carried: 0, banked: 0 } };
const rules = wilderness => ({ trains: () => true, bank: true, wilderness, build: "main" });

test("next: with bones carried and the Wilderness allowed, offer them at the altar until they are gone", () => {
    const step = P.next({ world, registry, skill: "prayer", pin: "Bones on the Chaos altar", level: 1, poss, persona: {}, here: { x: 2950, y: 3800, z: 0 }, policy: rules(true), wild: () => true });
    assert.deepEqual([step.do, step.how, step.useAt, step.station?.name, step.repeat], ["make", "station", "Bones", "Chaos altar", true]);
});

test("next: an altar in the Wilderness is not used by an account that keeps out of it", () => {
    const step = P.next({ world, registry, skill: "prayer", pin: "Bones on the Chaos altar", level: 1, poss, persona: {}, here: { x: 2950, y: 3800, z: 0 }, policy: rules(false), wild: () => true });
    assert.equal(step.do, "idle");
    assert.match(step.why, /Wilderness/);
});

const astral = { tools: [], inputs: [{ name: "Pure essence", count: 1, any: ["Pure essence"] }], outputs: ["Astral rune"], at: { locs: ["Altar"], npcs: [], option: "Craft-rune", locId: 34771 }, members: false, skill: "runecrafting", kind: "make", name: "Astral rune", level: 40, xp: 8.7 };

test("an altar in the open (no ruins: the Astral altar) binds to open-altar, and the step clicks Craft-rune on that altar's id, not the nearest Altar", () => {
    assert.deepEqual([R.bind(astral).capability, R.bind(astral).stage], ["open-altar", "executable"]);
    const w = World.fake({ methods: { runecrafting: [astral] }, sites: { Altar: [{ name: "Altar", id: 409, x: 2150, y: 3860, z: 0 }, { name: "Altar", id: 34771, x: 2156, y: 3864, z: 0 }] } });
    const reg = R.build(w, { skills: ["runecrafting"] });
    const ess = { has: n => n === "Pure essence", holds: n => ({ carried: n === "Pure essence" ? 20 : 0, banked: 0, worn: 0 }), coins: { carried: 0, banked: 0 } };
    const step = P.next({ world: w, registry: reg, skill: "runecrafting", pin: "Astral rune", level: 40, poss: ess, persona: {}, here: { x: 2150, y: 3858, z: 0 }, policy: rules(true) });
    assert.deepEqual([step.do, step.how, step.option, step.locId, step.station?.x], ["make", "station", "Craft-rune", 34771, 2156]);
});
