"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../../../src/Production.LivingPlayer.js");

test("menuLabel: the product's own name, else the offered name it ends with (live probe: the potter's wheel offers Pot for Unfired pot)", () => {
    const wheel = ["Pot", "Pie dish", "Bowl", "Plant pot", "Set of cups"];
    assert.equal(P.menuLabel("Unfired pot", wheel), "Pot");
    assert.equal(P.menuLabel("Empty cup", ["Pot", "Pie dish", "Bowl", "Plant pot", "Cup"]), "Cup");
    assert.equal(P.menuLabel("Unfired plant pot", wheel), "Plant pot", "the longest ending wins");
    assert.equal(P.menuLabel("Bowl", wheel), "Bowl");
    assert.equal(P.menuLabel("Ball of wool", wheel), "Ball of wool", "nothing offered fits: the product, as before");
    assert.equal(P.menuLabel("Pot", null), "Pot");
});

test("menuLabel: a cooking menu that names the input is answered with it (live probe 2026-12-19: the range offers Bread dough for Bread)", () => {
    assert.equal(P.menuLabel("Bread", ["Bread dough"], null, ["Bread dough"]), "Bread dough");
    assert.equal(P.menuLabel("Bread", ["Bread", "Bread dough"], null, ["Bread dough"]), "Bread", "the product first when it is offered");
    assert.equal(P.menuLabel("Unfired pot", ["Pot", "Bowl"], null, ["Soft clay"]), "Pot", "an input not offered changes nothing");
});

test("an input a gatherer can bring is gathered before any monster is fought for it (live probe: fought an earthen nagua for soft clay)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const pot = { tools: [], inputs: [{ name: "Soft clay", count: 1 }], outputs: ["Unfired pot"], at: { locs: ["Potter's Wheel"], npcs: [], use: "Soft clay" }, members: false, skill: "crafting", kind: "make", name: "Unfired pot", level: 1, xp: 6.3 };
    const world = World.fake({ methods: { crafting: [pot] }, drops: [{ item: "Soft clay", npc: { name: "Earthen nagua" } }] });
    const registry = Registry.build(world, { skills: ["crafting"] });
    const base = { world, registry, skill: "crafting", pin: "Unfired pot", level: 1, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, poss: possessions({ inventory: [] }),
        fight: (names, item) => ({ do: "fight", target: names[0], forItem: item }) };
    const asked = [];
    const gathered = P.next(fakeSdk({ ...base, gather: (item, count) => (asked.push([item, count]), { do: "gather", skill: "mining", method: "soft clay rocks" }) }));
    assert.deepEqual([gathered.do, gathered.method], ["gather", "soft clay rocks"]);
    assert.equal(asked[0][0], "Soft clay");
    // Nothing to gather it from: the monster, as before.
    const fought = P.next(fakeSdk({ ...base, gather: () => null }));
    assert.equal(fought.do, "fight");
});

test("a method whose quest is not done is not made: the next one is, and a pin says which quest (read.skillMethods quests)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const row = (name, level, quests) => ({ tools: [], inputs: [{ name: "Guam potion (unf)", count: 1 }, { name: "Eye of newt", count: 1 }], outputs: [name], at: null, members: true,
        skill: "herblore", kind: "make", name, level, xp: 25, ...(quests ? { quests } : {}) });
    const world = World.fake({ methods: { herblore: [row("Attack potion(3)", 3, ["Druidic Ritual"]), row("Sanfew serum(4)", 2, ["Druidic Ritual", "Zogre Flesh Eaters"])] } });
    const registry = Registry.build(world, { skills: ["herblore"] });
    const poss = possessions({ inventory: [{ name: "Guam potion (unf)", amount: 1 }, { name: "Eye of newt", amount: 1 }] });
    const base = { world, registry, skill: "herblore", level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, poss, questDone: q => q === "Druidic Ritual" };
    const step = P.next(base);
    assert.deepEqual([step.do, step.product], ["make", "Attack potion(3)"]);
    const pinned = P.next({ ...base, pin: "Sanfew serum(4)" });
    assert.deepEqual([pinned.do, pinned.blocked], ["idle", "quest"]);
    assert.match(pinned.why, /Zogre Flesh Eaters/);
    // Quests unknown (no questDone): as before, every method.
    assert.equal(P.next({ ...base, questDone: undefined, pin: "Sanfew serum(4)" }).do, "make");
});

test("a method taught outside a quest (read.skillMethods unlocks) is left alone until taught; a pin says which (live probe: Attack mix(2), nothing made)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const row = (name, level, unlocks) => ({ tools: [], inputs: [{ name: "Attack potion(2)", count: 1 }, { name: "Roe", count: 1 }], outputs: [name], at: null, members: true,
        skill: "herblore", kind: "make", name, level, xp: 30, ...(unlocks ? { unlocks } : {}) });
    const world = World.fake({ methods: { herblore: [row("Attack mix(2)", 4, ["barbarian_herblore:started"]), row("Attack potion(1)", 3)] } });
    const registry = Registry.build(world, { skills: ["herblore"] });
    const poss = possessions({ inventory: [{ name: "Attack potion(2)", amount: 1 }, { name: "Roe", amount: 1 }] });
    const base = { world, registry, skill: "herblore", level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, poss };
    assert.deepEqual([P.next(base).do, P.next(base).product], ["make", "Attack potion(1)"], "the mix is skipped, the next method is made");
    const pinned = P.next({ ...base, pin: "Attack mix(2)" });
    assert.deepEqual([pinned.do, pinned.blocked, pinned.unlock], ["idle", "unlock", "barbarian_herblore:started"]);
    // Once the character knows it was taught (Otto), the mix is made.
    assert.deepEqual([P.next({ ...base, taught: u => u.startsWith("barbarian_herblore") }).product], ["Attack mix(2)"]);
    // One the client is never told of (null) is not chosen, but a pin tries it: the game's answer is the only way to know.
    assert.equal(P.next({ ...base, taught: () => null }).product, "Attack potion(1)");
    assert.equal(P.next({ ...base, taught: () => null, pin: "Attack mix(2)" }).product, "Attack mix(2)");
});

test("a pinned method goes to its station wherever it is; one it chose itself too, when none is nearer (live probe: the Ectofuntus Loader from Lumbridge)", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const row = { tools: [], inputs: [{ name: "Bat bones", count: 1 }, { name: "Pot", count: 1 }], outputs: ["Bat bonemeal"], at: { locs: ["Loader"], npcs: [], use: "Bat bones" },
        members: true, skill: "prayer", kind: "make", name: "Bat bonemeal", level: 1, xp: 0 };
    const world = World.fake({ methods: { prayer: [row] }, sites: { Loader: [{ name: "Loader", x: 3660, y: 3525, z: 1 }] } });
    const registry = Registry.build(world, { skills: ["prayer"] });
    const poss = possessions({ inventory: [{ name: "Bat bones", amount: 5 }, { name: "Pot", amount: 5 }] });
    const base = { world, registry, skill: "prayer", level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, poss };
    const pinned = P.next({ ...base, pin: "Bat bonemeal" });
    assert.ok(pinned.do !== "idle", JSON.stringify(pinned));
    assert.equal(JSON.stringify(pinned).includes("3660"), true, "it goes to the Loader at Port Phasmatys");
    assert.notEqual(P.next(base).do, "idle", "chosen, 440 tiles is no reason not to go: the route planner says what cannot be reached");
});

test("menuLabel: the row's own menu label (read.skillMethods at.menu) when the menu offers it (live probe: the wheel's Set of cups is an Unfired cup)", () => {
    const wheel = ["Pot", "Pie dish", "Bowl", "Plant pot", "Set of cups"];
    assert.equal(P.menuLabel("Unfired cup", wheel, "Set of cups"), "Set of cups");
    assert.equal(P.menuLabel("Unfired pot", wheel, "Not offered"), "Pot", "a label the menu does not offer: the name rules, as before");
});

test("a station or a gathering site the map marks with a quest (Cam Torum's Forge, Perilous Moons) is skipped until that quest is done", () => {
    const P = require("../../../src/Production.LivingPlayer.js");
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const here = { x: 1440, y: 9600, z: 0 };
    const world = { sitesNamed: () => [
        { name: "Forge", x: 1445, y: 9600, z: 0, quests: ["Perilous Moons"] },
        { name: "Furnace", x: 1500, y: 9600, z: 0 },
    ] };
    const smelt = { name: "Bronze bar", method: { at: { locs: ["Furnace", "Forge"] } } };
    assert.strictEqual(P.stationFor(world, smelt, here, {}, 0, () => false).name, "Furnace");
    assert.strictEqual(P.stationFor(world, smelt, here, {}, 0, q => q === "Perilous Moons").name, "Forge");
    assert.strictEqual(P.stationFor(world, smelt, here, {}, 0).name, "Forge", "not told: as before");
    const rocks = { sitesNamed: () => [{ name: "Rocks", x: 1445, y: 9600, z: 0, quests: ["Perilous Moons"] }, { name: "Rocks", x: 1460, y: 9600, z: 0 }] };
    const mine = { name: "Copper", target: ["Rocks"] };
    assert.strictEqual(G.placeFor(rocks, mine, here, {}, 0, () => false).x, 1460);
    assert.strictEqual(G.placeFor(rocks, mine, here, {}, 0, () => true).x, 1445);
});

test("a station nobody clicks (the Ectofuntus Loader, no options) is found by its exact name, not a RegExp (live probe 2026-12-19)", () => {
    const P = require("../../../src/Production.LivingPlayer.js");
    const W = require("../../../src/World.LivingPlayer.js");
    // The map answers an optionless loc only for its name as a string, as sdk.read.objectSites does.
    const asked = [];
    const sdk = fakeSdk({ objectSites: q => { asked.push(q.name); return typeof q.name === "string" && q.name.toLowerCase() === "loader" ? [{ name: "Loader", id: 16654, x: 3660, y: 3525, z: 1, distance: 3 }] : []; } });
    const world = W.of(sdk);
    const grind = { name: "Bat bonemeal", method: { at: { locs: ["Loader"] } } };
    const at = P.stationFor(world, grind, { x: 3660, y: 3522, z: 1 }, {}, 0);
    assert.deepStrictEqual([at?.name, at?.x, at?.y, at?.z], ["Loader", 3660, 3525, 1]);
    assert.deepStrictEqual(asked, ["Loader"]);
});

test("magic: with no monster in view it walks to the nearest spawn it may cast at (World.monstersUpTo), and notes a spot that had none", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const w = W.fake({ monsters: [{ x: 3250, y: 3220, z: 0, level: 2 }, { x: 3230, y: 3220, z: 0, level: 30 }, { x: 3300, y: 3300, z: 0, level: 5 }] });
    assert.deepStrictEqual(w.monstersUpTo({ x: 3222, y: 3218, z: 0 }, 5).map(m => [m.x, m.level]), [[3250, 2], [3300, 5]]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step\.do === "cast"\) \{[\s\S]{0,4600}pick\(\) \? \[\] : \(\(step\.targets \? world\.npcsNamed\(step\.targets\.filter\(n => mine\.has\(n\)\), at\) : world\.monstersUpTo\?\.\(at, Math\.max\(5, myLevel\)\)\)[\s\S]{0,300}!Places\.avoid\(places, Places\.key\("cast", a\.x, a\.y\), now\) && !Danger\.dangerNear\(places, a, Places, now\)\);[\s\S]{0,120}Production\.toTarget\(\{[^\n]*walk: s => walkTile\([^\n]*none: s => \{ places = Places\.note\(places, Places\.key\("cast", s\.x, s\.y\), false, now\)/);
});

// The spells that are not cast at a monster (read.skillMethods kind "spell"), and what a combat spell needs besides runes.
const spellSetup = (rows, { inventory = [], equipment = [], sites = {}, ...rest } = {}) => {
    const Registry = require("../../../src/Registry.LivingPlayer.js"), World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const world = { ...World.fake({ methods: { magic: rows } }), sitesNamed: names => names.flatMap(n => sites[n] ?? []) };
    return { world, registry: Registry.build(world, { skills: ["magic"] }), skill: "magic", level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 },
        poss: possessions({ inventory, equipment }), ...rest };
};
const spellRow = (name, inputs, at, extra = {}) => ({ tools: [], inputs, outputs: [], members: true, skill: "magic", kind: "spell", name, level: 1, xp: 50, at: { spell: name, spellbook: "normal", ...at }, ...extra });
const nature = { name: "Nature rune", count: 1 }, natures = { name: "Nature rune", amount: 30 };

test("a spell on an item, on itself and on a loc is a spell step; unasked it makes things, and never alchs or reanimates", () => {
    const ring = spellRow("Ring of recoil", [{ name: "Sapphire ring", count: 1 }, nature], { spell: "Lvl-1 Enchant", cast: "item", on: "Sapphire ring" }, { outputs: ["Ring of recoil"] });
    const orb = spellRow("Water orb", [{ name: "Unpowered orb", count: 1 }, nature], { spell: "Charge Water Orb", cast: "loc", locs: ["Obelisk of Water"] }, { outputs: ["Water orb"] });
    const bones = spellRow("Banana", [{ name: "Bones", count: 1, any: ["Bones", "Big bones"] }, nature], { spell: "Bones to Bananas", cast: "self" }, { outputs: ["Banana"] });
    const alchemy = spellRow("High Level Alchemy", [nature], { cast: "item" });
    const head = spellRow("Ensouled goblin head", [{ name: "Ensouled goblin head", count: 1 }, nature], { spell: "Basic Reanimation", cast: "item", on: "Ensouled goblin head", area: { x1: 1664, y1: 3871, x2: 1746, y2: 3897 } });
    const rows = [ring, orb, bones, alchemy, head];
    const inventory = [natures, { name: "Sapphire ring", amount: 1 }, { name: "Sapphire ring", amount: 1 }, { name: "Unpowered orb", amount: 1 }, { name: "Big bones", amount: 1 }, { name: "Ensouled goblin head", amount: 1 }];
    const base = spellSetup(rows, { inventory, sites: { "Obelisk of Water": [{ name: "Obelisk of Water", x: 2844, y: 3423, z: 0 }] } });
    const step = pin => P.next({ ...base, pin });
    assert.deepEqual([step("Ring of recoil")].map(s => [s.do, s.spell, s.cast, s.on, s.casts]), [["spell", "Lvl-1 Enchant", "item", ["Sapphire ring"], 2]]);
    assert.deepEqual([step("Water orb").cast, step("Water orb").station.name, step("Water orb").area.x], ["loc", "Obelisk of Water", 2844]);
    assert.deepEqual([step("Banana").do, step("Banana").cast, step("Banana").casts], ["spell", "self", 1], "any bones will do");
    assert.equal(step("High Level Alchemy").on, null, "any item");
    assert.deepEqual([step("Ensouled goblin head").area.x, step("Ensouled goblin head").area.y], [1705, 3884], "only by the Dark Altar");
    // Ran live by 25 Dec (Superheat Item, Lvl-1 Enchant, String Jewellery, Bake Pie), so training picks those that make something.
    const free = P.next(base), kept = base.registry.methods.filter(m => /Alchemy|Ensouled/.test(m.name));
    assert.deepEqual([free.do, /Alchemy|Ensouled/.test(free.method)], ["spell", false]);
    assert.ok(kept.length >= 2);
    assert.equal(P.next({ ...base, registry: { ...base.registry, methods: kept } }).do, "idle", "not chosen by itself");
});

test("a spell that needs another skill's level says so (Bake Pie: Cooking; the Lunar book: 40 Defence)", () => {
    const pie = spellRow("Apple pie", [{ name: "Uncooked apple pie", count: 1 }, nature], { spell: "Bake Pie", cast: "self" }, { skills: { Defence: 40, Cooking: 30 } });
    const base = spellSetup([pie], { inventory: [natures, { name: "Uncooked apple pie", amount: 1 }], pin: "Apple pie" });
    const low = P.next({ ...base, levels: { defence: 40, cooking: 12 } });
    assert.deepEqual([low.do, low.blocked], ["idle", "level"]);
    assert.match(low.why, /Cooking 30/);
    assert.equal(P.next({ ...base, levels: { defence: 40, cooking: 30 } }).do, "spell");
    assert.equal(P.next(base).do, "spell", "levels unknown: as before");
});

test("a combat spell: its staff is wielded first, one primed on the caster is cast on itself, one with few targets names them", () => {
    const iban = { ...spellRow("Iban Blast", [nature], {}, { staves: ["Iban's staff", "Iban's staff (u)"] }), kind: "cast" };
    const mark = { ...spellRow("Mark Of Darkness", [nature], { cast: "self" }), kind: "cast" };
    const crumble = { ...spellRow("Crumble Undead", [nature], {}, { limitedTargets: true, targets: ["Zombie", "Skeleton"] }), kind: "cast" };
    const staff = { name: "Iban's staff (u)", amount: 1 };
    const at = (inventory, equipment, pin) => P.next(spellSetup([iban, mark, crumble], { inventory, equipment, pin }));
    assert.deepEqual([at([natures, staff], [], "Iban Blast")].map(s => [s.do, s.item]), [["equip", "Iban's staff (u)"]]);
    assert.equal(at([natures], [staff], "Iban Blast").do, "cast");
    assert.notEqual(at([natures], [], "Iban Blast").do, "cast", "no staff: it finds one");
    assert.deepEqual([at([natures], [], "Mark Of Darkness")].map(s => [s.do, s.cast]), [["spell", "self"]]);
    assert.deepEqual(at([natures], [], "Crumble Undead").targets, ["Zombie", "Skeleton"]);
});

test("what it was taught outside a quest is read from the client: Otto's mixes, super antifire, broad arrows, the balm", () => {
    const knows = (varbits, done = []) => u => P.taughtOf({ varbitOf: id => varbits[id] ?? 0, questDone: q => done.includes(q) })(u);
    assert.deepEqual(["barbarian_herblore", "barbarian_herblore:started", "super_antifire", "Broader Fletching", "relicyms_balm"].map(knows({})), [false, false, false, false, false]);
    assert.equal(knows({ 3761: 1 })("barbarian_herblore"), false, "asked for the attack mix only");
    assert.equal(knows({ 3761: 1 })("barbarian_herblore:started"), true);
    assert.equal(knows({ 3761: 3 })("barbarian_herblore"), true);
    assert.equal(knows({ 6140: 1 })("super_antifire"), true);
    assert.equal(knows({ 3208: 1 })("Broader Fletching"), true);
    assert.equal(knows({}, ["Zogre Flesh Eaters"])("relicyms_balm"), true);
    assert.equal(knows({ 3761: 3, 6140: 1 })("something new"), false, "unknown: left alone");
    // Lunar's Tan Leather and Recharge Dragonstone, by the diary tab.
    const diary = done => P.taughtOf({ varbitOf: () => 0, questDone: () => false, diaryDone: (d, tier) => done && d === "fremennik" && tier === "hard" })("fremennik_hard_diary");
    assert.deepEqual([diary(false), diary(true)], [false, true]);
    // Never sent to a client: peaches and the god spells; the pendant's quest at least is.
    assert.deepEqual(["bones_to_peaches", "god_spell"].map(knows({})), [null, null]);
    assert.deepEqual([knows({})("digsite_pendant"), knows({}, ["The Dig Site"])("digsite_pendant")], [false, null]);
});

test("casting a spell: each cast is proved by its experience, a menu is answered, and three for nothing stop it", async () => {
    const run = async (step, { gain = () => 10, menu = null, bag = ["Sapphire ring", "Sapphire ring", "Nature rune"], loc = null, said } = {}) => {
        let xp = 0, open = null; const sent = [], picked = [];
        const io = fakeSdk({ xp: () => xp, wait: async () => {}, bag: () => bag.map((name, slot) => ({ name, slot })), loc: () => loc, ground: () => ({ id: 1, x: 5, y: 6 }),
            cast: (spell, target) => { sent.push([spell, target]); if (menu) open = menu; else { const g = gain(sent.length); xp += g; if (g && step.uses?.length) bag = bag.filter((n, i) => i !== bag.indexOf(step.uses[0].name)); } },
            menu: () => open, choose: async (name) => { picked.push(name); open = null; xp += 9; }, sure: () => null, ready: () => bag.length > 0, ...(said ? { said } : {}) });
        return { out: await P.castSpell({ step, io }), sent, picked };
    };
    const ring = { spell: "Lvl-1 Enchant", cast: "item", on: ["Sapphire ring"], casts: 2, uses: [{ name: "Sapphire ring", count: 1 }] };
    const two = await run(ring);
    assert.deepEqual([two.out.casts, two.sent[0]], [2, ["Lvl-1 Enchant", { kind: "inventory", slot: 0 }]]);
    const none = await run({ ...ring, casts: 9 }, { gain: () => 0 });
    assert.equal(none.out.casts, 0); assert.equal(none.sent.length, 3); assert.match(none.out.stuck, /no XP from 3 casts/);
    const told = await run({ ...ring, casts: 9 }, { gain: () => 0, said: () => ["You need a chisel."] });
    assert.match(told.out.stuck, /no XP from 3 casts in a row: You need a chisel\./, "with what the game said");
    const bolts = await run({ spell: "Crossbow Bolt Enchantments", cast: "self", casts: 1, menu: "Opal bolts (e)", uses: [] }, { menu: ["Opal bolts (e)"] });
    assert.deepEqual([bolts.out.casts, bolts.picked, bolts.sent[0][1]], [1, ["Opal bolts (e)"], undefined]);
    const any = await run({ spell: "High Level Alchemy", cast: "item", on: null, casts: 1, uses: [] }, { bag: ["Nature rune", "Coins", "Steel sword"] });
    assert.equal(any.sent[0][1].slot, 2, "never its runes or coins");
    const gone = await run({ spell: "Charge Water Orb", cast: "loc", station: { name: "Obelisk of Water" }, casts: 1, uses: [] });
    assert.match(gone.out.stuck, /no Obelisk of Water in view/);
    const grab = await run({ spell: "Telekinetic Grab", cast: "ground", casts: 1, uses: [] });
    assert.deepEqual(grab.sent[0][1], { kind: "ground", id: 1, x: 5, y: 6 });
});

// Live 2026-12-25 (method check): Monster Inspect and the seven spells for another player had no way to be cast.
test("a spell for a monster or another player: the nearest in view, another when one gives nothing, a wait for somebody to come by", async () => {
    const run = async (cast, views, takes, casts = 2) => {
        let xp = 0, tick = 0; const sent = [];
        const io = fakeSdk({ xp: () => xp, wait: async () => { tick += 1; }, bag: () => [], menu: () => null, sure: () => false, ready: () => true, said: () => ["They are not accepting aid."],
            others: kind => (assert.equal(kind, cast), views(tick)), cast: (spell, target) => { sent.push(target); if (takes(target.index)) xp += 30; } });
        return { out: await P.castSpell({ step: { spell: "Stat Spy", cast, casts }, io }), sent };
    };
    const three = () => [{ index: 4 }, { index: 7 }, { index: 9 }];
    const spy = await run("player", three, i => i === 7);
    assert.deepEqual([spy.out.casts, spy.sent], [2, [{ kind: "player", index: 4 }, { kind: "player", index: 7 }, { kind: "player", index: 7 }]]);
    assert.deepEqual((await run("npc", three, () => true, 1)).sent, [{ kind: "npc", index: 4 }]);
    const refused = await run("player", three, () => false);
    assert.equal(refused.sent.length, 3, "each asked once"); assert.match(refused.out.stuck, /gave nothing on 3 players: They are not accepting aid\./);
    assert.equal((await run("player", t => (t < 20 ? [] : [{ index: 4 }]), () => true, 1)).out.casts, 1, "waits for one");
    assert.match((await run("player", () => [], () => true)).out.stuck, /no player in view/);
    const row = (name, kind) => ({ ...spellRow(name, [nature], { cast: kind }), kind: "spell" });
    for (const kind of ["npc", "player"]) { const s = P.next(spellSetup([row("Stat Spy", kind)], { inventory: [natures], pin: "Stat Spy" })); assert.deepEqual([s.do, s.cast], ["spell", kind]); }
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const others = kind => \(kind === "npc" \? [\s\S]{0,900}toTarget\(\{ spots, pick: \(\) => others\("npc"\)/);
});

// Live 2026-12-25 (method check): Spellbook Swap asks which book, "Standard" or "Ancient"; unanswered, the cast gave nothing three times.
test("the spellbook a Spellbook Swap asks for is picked; any other menu is left alone", () => {
    assert.equal(P.sureOf({ kind: "options", options: ["Standard", "Ancient"] }), "Standard");
    assert.equal(P.sureOf({ kind: "options", options: ["Ancient", "Arceuus"] }), "Ancient");
    assert.equal(P.sureOf({ kind: "options", options: ["Standard", "Something else"] }), null);
    assert.equal(P.sureOf({ kind: "options", options: [] }), null);
});

test("a station or gathering site on its own floor beats a nearer one upstairs (World.floorCost, as Interaction's NPC groups)", () => {
    const P = require("../../../src/Production.LivingPlayer.js");
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const here = { x: 3200, y: 3200, z: 0 };
    const world = { sitesNamed: () => [{ name: "Furnace", x: 3210, y: 3200, z: 1 }, { name: "Furnace", x: 3235, y: 3200, z: 0 }] };
    assert.strictEqual(P.stationFor(world, { name: "Bronze bar", method: { at: { locs: ["Furnace"] } } }, here, {}, 0).z, 0);
    const rocks = { sitesNamed: () => [{ name: "Rocks", x: 3210, y: 3200, z: 1 }, { name: "Rocks", x: 3235, y: 3200, z: 0 }] };
    assert.strictEqual(G.placeFor(rocks, { name: "Copper", target: ["Rocks"] }, here, {}, 0).z, 0);
});

test("runecrafting: an altar behind ruins is a make step at the ruins with its entry; without a talisman or tiara it gets one first", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const world = World.fake(require("./fixtures/world.json"));
    const registry = Registry.build(world);
    const air = registry.methods.find(m => m.key === "runecrafting:make:air rune");
    assert.deepEqual([air.stage, air.capability, air.chooses], ["executable", "runecraft", true]);
    assert.ok(Registry.activities(registry).includes("runecrafting"), "the chooser offers Runecrafting");
    const base = { world, registry, skill: "runecrafting", pin: "Air rune", level: 1, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } };
    const step = P.next({ ...base, poss: possessions({ inventory: [{ name: "Air talisman", amount: 1 }, ...Array(10).fill({ name: "Rune essence", amount: 1 })] }) });
    assert.deepEqual([step.do, step.how, step.altarId, step.sets], ["make", "rune", 34760, 10]);
    assert.deepEqual([step.area.x, step.area.y], [2983, 3288], "the tile beside the ruins south of Falador");
    assert.ok(step.entry.use.includes("Air talisman") && step.entry.wear.includes("Air tiara"));
    const worn = P.next({ ...base, poss: possessions({ inventory: Array(5).fill({ name: "Rune essence", amount: 1 }), equipment: [{ name: "Air tiara", amount: 1 }] }) });
    assert.equal(worn.how, "rune", "a worn tiara opens the ruins too");
    const none = P.next({ ...base, poss: possessions({ inventory: Array(5).fill({ name: "Rune essence", amount: 1 }) }) });
    assert.notEqual(none.how, "rune", "no talisman or tiara: it does not walk to ruins it cannot enter");
    // An altar in the open (Astral, Kourend's dark essence) has no entry: played at that altar by its id (open-altar), not through ruins.
    assert.ok(registry.methods.filter(m => m.skill === "runecrafting" && !m.method.at?.entry).every(m => m.stage === "executable" && m.capability === "open-altar"));
});

test("combination runes: the elemental rune is used on the other altar (useAt), with both talismans; a missing one is got first", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const entry = { locs: ["Mysterious ruins"], locIds: [34815], tile: { x: 3185, y: 3165, z: 0 }, use: ["Water talisman", "Elemental talisman"], wear: ["Water tiara"] };
    const mud = { skill: "runecrafting", kind: "make", name: "Mud rune", level: 13, xp: 9.3, tools: [["Earth talisman"]], members: true,
        inputs: [{ name: "Pure essence", count: 1, any: ["Pure essence", "Daeyalt essence"] }, { name: "Earth rune", count: 1 }], outputs: ["Mud rune"],
        at: { locs: ["Altar"], npcs: [], use: "Earth rune", locId: 34762, entry } };
    const world = World.fake({ methods: { runecrafting: [mud] } });
    const registry = Registry.build(world, { skills: ["runecrafting"] });
    const m = registry.methods.find(x => x.name === "Mud rune");
    assert.deepEqual([m.stage, m.capability], ["executable", "runecraft"]);
    const base = { world, registry, skill: "runecrafting", pin: "Mud rune", level: 20, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } };
    const kit = [{ name: "Water talisman", amount: 1 }, { name: "Earth talisman", amount: 1 }, { name: "Earth rune", amount: 6 }, ...Array(10).fill({ name: "Pure essence", amount: 1 })];
    const step = P.next({ ...base, poss: possessions({ inventory: kit }) });
    assert.deepEqual([step.do, step.how, step.useAt, step.altarId, step.sets], ["make", "rune", "Earth rune", 34762, 6], "as many as the earth runes allow");
    const noEarth = P.next({ ...base, poss: possessions({ inventory: kit.filter(i => i.name !== "Earth talisman") }) });
    assert.notEqual(noEarth.how, "rune", "the earth talisman (spent a use) is got before the trip");
    const plain = P.next({ ...base, pin: null, skill: "runecrafting", poss: possessions({ inventory: kit }) });
    assert.equal(plain.useAt ?? null, "Earth rune");
});

test("crafting: gems, leather and battlestaves combine in the bag; weaving and molten glass at a station; jewellery names its furnace interface", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const furnaces = ["Furnace"];
    const rows = [
        { skill: "crafting", kind: "make", name: "Sapphire", level: 20, xp: 50, tools: [["Chisel"]], inputs: [{ name: "Uncut sapphire", count: 1 }], outputs: ["Sapphire"], at: null, members: false },
        { skill: "crafting", kind: "make", name: "Leather gloves", level: 1, xp: 13.8, tools: [["Needle", "Costume needle"]], inputs: [{ name: "Leather", count: 1 }, { name: "Thread", count: 1 }], outputs: ["Leather gloves"], at: null, members: false },
        { skill: "crafting", kind: "make", name: "Water battlestaff", level: 54, xp: 100, tools: [], inputs: [{ name: "Water orb", count: 1 }, { name: "Battlestaff", count: 1 }], outputs: ["Water battlestaff"], at: null, members: true },
        { skill: "crafting", kind: "make", name: "Basket", level: 36, xp: 56, tools: [], inputs: [{ name: "Willow branch", count: 6, any: ["Willow branch"] }], outputs: ["Basket"], at: { locs: ["Loom"], npcs: [], option: "Weave" }, members: true },
        { skill: "crafting", kind: "make", name: "Molten glass", level: 1, xp: 20, tools: [], inputs: [{ name: "Bucket of sand", count: 1 }, { name: "Soda ash", count: 1 }], outputs: ["Molten glass"], at: { locs: furnaces, npcs: [], use: "Bucket of sand", menu: "Molten glass" }, members: true },
        { skill: "crafting", kind: "make", name: "Gold ring", level: 5, xp: 15, tools: [["Ring mould"]], inputs: [{ name: "Gold bar", count: 1 }], outputs: ["Gold ring"], at: { locs: furnaces, npcs: [], use: "Gold bar", jewellery: "gold", component: 8 }, members: false },
    ];
    const world = World.fake({ methods: { crafting: rows }, sites: { Furnace: [{ name: "Furnace", x: 3226, y: 3254, z: 0 }], Loom: [{ name: "Loom", x: 3226, y: 3216, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["crafting"] });
    const cap = n => registry.methods.find(m => m.name === n)?.capability;
    assert.deepEqual(["Sapphire", "Leather gloves", "Water battlestaff", "Basket", "Molten glass", "Gold ring"].map(cap),
        ["make-combine", "make-combine", "make-combine", "make-station", "make-station", "make-station"]);
    const base = { world, registry, skill: "crafting", level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } };
    const ring = P.next({ ...base, pin: "Gold ring", poss: possessions({ inventory: [{ name: "Ring mould", amount: 1 }, ...Array(5).fill({ name: "Gold bar", amount: 1 })] }) });
    assert.deepEqual([ring.do, ring.how, ring.jewellery, ring.sets, ring.station?.name], ["make", "station", "gold", 5, "Furnace"]);
    assert.equal(ring.component, 8, "the menu's button for it: without one the SDK shuts the menu again");
    assert.match(require("./fixtures/source.cjs").source(), /craftJewelry\([^\n]*\{ component: step\.component \}\)/);
    const gloves = P.next({ ...base, pin: "Leather gloves", poss: possessions({ inventory: [{ name: "Needle", amount: 1 }, { name: "Thread", amount: 10 }, ...Array(3).fill({ name: "Leather", amount: 1 })] }) });
    assert.deepEqual([gloves.how, gloves.use, gloves.sets], ["combine", ["Needle", "Leather", "Thread"], 3]);
});

test("cannonballs: a bar used on a furnace with the ammo mould is a station make, never a bar the smelter picks", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const Smithing = require("../../../src/Smithing.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const ball = { skill: "smithing", kind: "make", name: "Cannonball", level: 35, xp: 25.6, tools: [["Ammo mould", "Double ammo mould"]], inputs: [{ name: "Steel bar", count: 1 }],
        outputs: ["Cannonball"], makes: 4, quests: ["Dwarf Cannon"], members: true, at: { locs: ["Furnace"], npcs: [], use: "Steel bar", menu: "Cannonball" } };
    const steel = { skill: "smithing", kind: "make", name: "Steel bar", level: 30, xp: 17.5, tools: [], inputs: [{ name: "Iron ore", count: 1 }, { name: "Coal", count: 2 }], outputs: ["Steel bar"], members: false, at: { locs: ["Furnace"], npcs: [], option: "Smelt" } };
    const world = World.fake({ methods: { smithing: [steel, ball] }, sites: { Furnace: [{ name: "Furnace", x: 3226, y: 3254, z: 0 }] } });
    const registry = Registry.build(world, { skills: ["smithing"] });
    assert.deepEqual(["Steel bar", "Cannonball"].map(n => registry.methods.find(m => m.name === n)?.capability), ["smith", "make-station"]);
    const count = n => (n === "Steel bar" ? 10 : 0);
    assert.equal(Smithing.barFor(world, 99, count), null, "the smelter does not take a steel bar for an ore");
    const step = P.next({ world, registry, skill: "smithing", pin: "Cannonball", level: 40, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 },
        poss: possessions({ inventory: [{ name: "Ammo mould", amount: 1 }, ...Array(10).fill({ name: "Steel bar", amount: 1 })] }) });
    assert.deepEqual([step.do, step.how, step.useAt, step.menu, step.sets], ["make", "station", "Steel bar", "Cannonball", 10]);
});

test("a station that does not start is walked up to and used again; one that still does not says why (method check 2026-12-24: 26 recipes, 'nothing made')", async () => {
    const { startAt } = require("../../../src/Production.LivingPlayer.js");
    const run = async ({ opensAfter = Infinity, near = false, canWalk = true, late = 0, used = { success: true } }) => {
        const did = []; let ticks = 0, uses = 0;
        const r = await startAt(fakeSdk({ name: "Range", use: async () => { did.push("use"); uses += 1; ticks = 0; return used; },
            wait: async () => { ticks += 1; }, started: () => (near || uses > opensAfter) && ticks >= late,
            approach: async () => { did.push("approach"); near = canWalk; return canWalk; } }));
        return { r, did };
    };
    const door = await run({});
    assert.deepEqual(door.did, ["use", "approach", "use"], "behind the house's wall: through its door, then again");
    assert.equal(door.r.success, true);
    const slow = await run({ opensAfter: 0, late: 4 });
    assert.deepEqual([slow.did, slow.r.success], [["use"], true], "a menu four ticks on is no failure");
    const never = await run({ canWalk: false });
    assert.equal(never.r.success, false);
    assert.match(never.r.message, /nothing happened at the Range/);
    const refused = await run({ canWalk: false, used: { success: false, message: "I can't reach that!" } });
    assert.equal(refused.r.message, "I can't reach that!");
});

// Live 2026-12-24 (Bind, Blood Rush): others were at the first spot's monsters, and the spell was given up there and then.
test("a spell's target is looked for at the next spots too", async () => {
    const { toTarget } = require("../../../src/Production.LivingPlayer.js");
    const run = async (full, spots = ["a", "b", "c", "d", "e"], fails = []) => {
        let at = null; const walked = [], empty = [];
        const found = await toTarget(fakeSdk({ spots, pick: () => (at === full ? { name: "Goblin" } : null), walk: async s => { walked.push(s); if (fails.includes(s)) return "failed: no route"; at = s; return "ok"; }, wait: async () => {}, none: s => empty.push(s) }));
        return [Boolean(found.target), walked.join(""), empty.join("")];
    };
    assert.deepEqual(await run("b"), [true, "ab", "a"]);
    assert.deepEqual(await run("b", undefined, ["a"]), [true, "ab", "a"], "one it cannot reach is passed over too");
    assert.deepEqual(await run("z"), [false, "abcd", "abcd"], "four, then something else");
    assert.deepEqual(await run(null), [true, "", ""], "in view already");
    assert.match(require("./fixtures/source.cjs").source(), /Production\.toTarget\(\{/);
});

// Live 2026-12-24 (bread, 20 of 23 recipes): the door of the house at 3230,3196 is round its far side; the game walked there and it was called back every six ticks.
test("a station the game is still walking to is waited for", async () => {
    const { startAt } = require("../../../src/Production.LivingPlayer.js");
    let x = 3227, uses = 0;
    const walks = far => startAt(fakeSdk({ name: "Range", use: async () => { uses++; return { success: true }; }, wait: async () => { if (x > far) x -= 2; }, spot: () => String(x), started: () => x <= 3187, approach: async () => { x = 3227; return true; } }));
    assert.deepEqual([(await walks(3187)).success, uses], [true, 1], "forty tiles round");
    x = 3227; uses = 0;
    assert.equal((await walks(3215)).success, false, "it stopped short, and nothing came");
    assert.match(require("./fixtures/source.cjs").source(), /Production\.startAt\(\{[^\n]*spot: \(\) =>/);
});

// Live 2026-12-24, 117 recipes: at the Lumbridge range (3230,3196) the walk ends one tile off, corner to corner across the house's wall, and that
// counted as there: used twice from the same tile, "I can't reach that!".
test("a station beside it behind a wall is gone round to by its other side", async () => {
    const { startAt } = require("../../../src/Production.LivingPlayer.js");
    const did = []; let inside = false, steps = 0;
    const r = await startAt(fakeSdk({ name: "Range", use: async () => { did.push("use"); return inside ? { success: true } : { success: false, message: "I can't reach that!" }; },
        wait: async () => {}, started: () => inside, approach: async () => { did.push("approach"); return steps++ === 0; }, otherSide: async () => { did.push("round"); inside = true; return true; } }));
    assert.deepEqual([did, r.success], [["use", "approach", "use", "round", "use"], true]);
    did.length = 0; inside = false; steps = 1;
    const shut = await startAt(fakeSdk({ name: "Range", use: async () => ({ success: false, message: "I can't reach that!" }), wait: async () => {}, started: () => false, approach: async () => false, otherSide: async () => { did.push("round"); return false; } }));
    assert.deepEqual([did, shut.message], [["round"], "I can't reach that!"]);
    assert.match(require("./fixtures/source.cjs").source(), /approach: \(\) => approach\(step\.station\), otherSide: \(\) => otherSide\(\{ sdk, actions, plan, result, target: stationLoc\(\) \}\)/);
});

test("a method whose row gives its station's tile goes to that one, not the nearest of its name (the Chaos altar that takes bones)", () => {
    // Live 2026-12-24: ten altars are called Chaos altar; every offering went to Varrock's (3259,3381), "nothing used", 34 of 34.
    const row = { tools: [], inputs: [{ name: "Big bones", count: 1 }], outputs: [], at: { locs: ["Chaos altar"], npcs: [], use: "Big bones", tile: { x: 2947, y: 3820, z: 0 } } };
    const sites = [{ name: "Chaos altar", id: 61, x: 3259, y: 3381, z: 0 }, { name: "Chaos altar", id: 411, x: 2947, y: 3820, z: 0 }];
    const world = { sitesNamed: () => sites };
    const at = P.stationFor(world, { name: "Big bones on the Chaos altar", method: row }, { x: 3222, y: 3218, z: 0 }, {}, 0);
    assert.deepStrictEqual([at.x, at.y], [2947, 3820]);
    // Not among the nearest the map search lists: still that tile.
    const far = P.stationFor({ sitesNamed: () => sites.slice(0, 1) }, { name: "Big bones on the Chaos altar", method: row }, { x: 3222, y: 3218, z: 0 }, {}, 0);
    assert.deepStrictEqual([far.name, far.x, far.y], ["Chaos altar", 2947, 3820]);
});

test("an offering the altar spared is no reason to stop: the bone stays and the XP comes", () => {
    assert.strictEqual(P.goesOn({ repeat: true }, { before: [9], after: [9], xp: 52 }), true);
    assert.strictEqual(P.goesOn({ repeat: true }, { before: [9], after: [9], xp: 0 }), false, "nothing happened at all");
    assert.strictEqual(P.goesOn({}, { before: [9], after: [8], xp: 0 }), true, "used up");
    assert.strictEqual(P.goesOn({}, { before: [9], after: [9], xp: 5 }), false, "a make menu's batch is over");
    assert.match(require("./fixtures/source.cjs").source(), /if \(!Production\.goesOn\(step, \{ before, after: step\.inputs\.map\(i => held\(i\.name\)\), xp: skillXp\(\) - xpBefore \}\)\) break;/);
});

test("a make menu's longer name for the product is taken when only one fits its words", () => {
    // Live 2026-12-24: glassblowing offers "Unpowered staff orb", fletching "Unstrung composite bow".
    assert.strictEqual(P.menuLabel("Unpowered orb", ["Beer glass", "Oil lamp", "Unpowered staff orb", "Vial"]), "Unpowered staff orb");
    assert.strictEqual(P.menuLabel("Unstrung comp bow", ["Unstrung composite bow"]), "Unstrung composite bow");
    assert.strictEqual(P.menuLabel("Shortbow", ["Oak shortbow (u)", "Willow shortbow (u)"]), "Shortbow", "two fit: neither is guessed");
    assert.strictEqual(P.menuLabel("Unpowered orb", ["Beer glass", "Vial"]), "Unpowered orb");
});

// Live 2026-12-24 (methods): TSPS wants the hammer or the pestle only carried for a brutal arrow, an unstrung crossbow and anti-odour salt;
// the hammer used on the arrows is "Nothing interesting happens", and nothing was made.
test("where the tool on the thing does nothing, the two things are put together, and that is kept to", async () => {
    const play = works => { const tried = []; let made = false; return { tried, done: () => made, use: async (a, b) => { tried.push(a + "+" + b); made = works === a + "+" + b; return { success: true }; }, again: () => { made = false; } }; };
    const step = { use: ["Hammer", "Flighted ogre arrow", "Bronze nails"], tools: ["Hammer"], inputs: [{ name: "Flighted ogre arrow", count: 6 }, { name: "Bronze nails", count: 6 }] };
    const go = (g, memo, s = step) => P.combine(fakeSdk({ step: s, memo, use: g.use, wait: async () => {}, started: g.done }));
    const held = play("Flighted ogre arrow+Bronze nails"), memo = {};
    await go(held, memo); held.again(); await go(held, memo);
    assert.deepEqual(held.tried, ["Hammer+Flighted ogre arrow", "Flighted ogre arrow+Bronze nails", "Flighted ogre arrow+Bronze nails"]);
    const worked = play("Hammer+Flighted ogre arrow"); await go(worked, {});
    assert.deepEqual(worked.tried, ["Hammer+Flighted ogre arrow"], "a needle on leather goes on as before");
    const logs = play("none"); await go(logs, {}, { use: ["Knife", "Logs"], tools: ["Knife"], inputs: [{ name: "Logs", count: 1 }] });
    assert.deepEqual(logs.tried, ["Knife+Logs"], "one thing has no other to go with");
    const potion = play("none"); await go(potion, {}, { use: ["Guam", "Eye"], tools: [], inputs: [{ name: "Guam", count: 1 }, { name: "Eye", count: 1 }] });
    assert.deepEqual(potion.tried, ["Guam+Eye"]);
    assert.match(require("./fixtures/source.cjs").source(), /Production\.combine\(\{ step, memo: together/);
});

// Live 2026-12-24 (methods): Annakarl, Carrallanger and Dareeyak ask first, and nobody answered.
test("a teleport into the Wilderness it was asked for is said yes to, and nothing else is", () => {
    const ask = title => ({ kind: "options", title, options: ["Yes, teleport me now.", "No, I want to stay here."] });
    assert.equal(P.sureOf(ask("Are you sure you wish to teleport to the Wilderness?")), "Yes, teleport me now.");
    assert.equal(P.sureOf({ kind: "options", options: ["Yes, teleport me now.", "No, I want to stay here."] }), "Yes, teleport me now.");
    assert.equal(P.sureOf({ kind: "options", options: ["Yes.", "No."] }), null);
    assert.equal(P.sureOf(null), null);
    assert.match(require("./fixtures/source.cjs").source(), /Production\.sureOf\(sdk\.client\.read\.getDialog/);
});

test("hunter meats that want Hunters' Rumours: never told to a client, so only the game's refusal says no", () => {
    const P = require("../../../src/Production.LivingPlayer.js");
    const taught = P.taughtOf({ varbitOf: () => 0, questDone: () => false });
    assert.equal(taught("hunter_rumours:25"), null); assert.equal(taught("hunter_rumours:50"), null); assert.equal(taught("something else"), false);
});

test("the astral altar is found by its id, past the many nearer things called Altar (live 2026-12-24: \"no Altar known within reach\")", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    const asked = [];
    const altars = [...Array(60).keys()].map(i => ({ name: "Altar", id: 409, x: 3240 + i, y: 3210, z: 0 })).concat({ name: "Altar", id: 34771, x: 2157, y: 3863, z: 0 });
    const world = World.of(fakeSdk({ objectSites: q => { asked.push(q); return altars.filter(a => q.id == null || [].concat(q.id).includes(a.id)).slice(0, q.limit ?? 50); } }));
    const m = { name: "Astral rune", method: { at: { locs: ["Altar"], locId: 34771, option: "Craft-rune" } } };
    const at = P.stationFor(world, m, { x: 3222, y: 3218, z: 0 }, {}, 0);
    assert.deepEqual([at?.x, at?.y], [2157, 3863]);
    const plain = P.stationFor(world, { name: "Bones", method: { at: { locs: ["Altar"] } } }, { x: 3222, y: 3218, z: 0 }, {}, 0);
    assert.equal(plain.x, 3240, "a row without an id takes the nearest; the two answers are remembered apart");
});

test("a tool that opens another thing's menu is not the way: the two parts go together (chisel on an antler offers bolts, not the crossbow, live 2026-12-24)", async () => {
    const step = { product: "Hunters' sunlight crossbow", use: ["Chisel", "Sunlight antelope antler"], tools: ["Chisel"], inputs: [{ name: "Sunlight antelope antler", count: 1 }, { name: "Hunters' crossbow", count: 1 }] };
    const uses = [], memo = {};
    let menu = null, made = false;
    const io = fakeSdk({ step, memo, wait: async () => {}, started: () => Boolean(menu) || made, offered: () => menu,
        use: async (a, b) => { uses.push([a, b]); if (a === "Chisel") menu = ["Sunlight antler bolts"]; else { menu = null; made = true; } return { success: true }; } });
    await P.combine(io);
    assert.deepEqual(uses, [["Chisel", "Sunlight antelope antler"], ["Sunlight antelope antler", "Hunters' crossbow"]]);
    made = false;
    await P.combine(io);
    assert.deepEqual(uses.at(-1), ["Sunlight antelope antler", "Hunters' crossbow"], "remembered");
    assert.equal(uses.length, 3);
});

test("a menu that does offer the product keeps the tool's way", async () => {
    const step = { product: "Oak shortbow (u)", use: ["Knife", "Oak logs"], tools: ["Knife"], inputs: [{ name: "Oak logs", count: 1 }, { name: "Bow string", count: 1 }] };
    const uses = [];
    await P.combine(fakeSdk({ step, memo: {}, wait: async () => {}, started: () => true, offered: () => ["Arrow shafts", "Oak shortbow (u)"], use: async (a, b) => { uses.push([a, b]); return { success: true }; } }));
    assert.deepEqual(uses, [["Knife", "Oak logs"]]);
});

test("the karambwan lesson is a talk no client is told of: open once its quest is done", () => {
    const taught = done => P.taughtOf({ varbitOf: () => 0, questDone: () => done });
    assert.equal(taught(false)("cooked_karambwan"), false);
    assert.equal(taught(true)("cooked_karambwan"), null);
});

// Live 2026-12-25, Plank Make (1,750 coins a plank): it banked its 25,250 coins, took one coin out, and again, for 20 minutes: four spells.
test("a spell that costs coins has them taken out for a few casts, and they are not banked before it is cast", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js"), World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const { purseFor } = require("../../../src/Questing.LivingPlayer.js"), { cashErrand } = require("../../../src/Supplies.LivingPlayer.js");
    const row = { tools: [], inputs: [{ name: "Camphor logs", count: 1 }, { name: "Coins", count: 1750 }, { name: "Nature rune", count: 1 }], outputs: ["Camphor plank"], at: { spell: "Plank Make", cast: "item", on: "Camphor logs" }, members: false, skill: "magic", kind: "spell", name: "Camphor plank", level: 1, xp: 90 };
    const world = World.fake({ methods: { magic: [row] } }), registry = Registry.build(world, { skills: ["magic"] });
    const held = [{ name: "Camphor logs", id: 1, amount: 1 }, { name: "Nature rune", id: 2, amount: 50 }];
    const next = (coins, banked) => P.next({ world, registry, skill: "magic", pin: "Camphor plank", level: 1, persona: { likes: {} }, rules: { bank: true }, here: { x: 3222, y: 3218, z: 0 },
        poss: possessions({ inventory: [...held, ...(coins ? [{ name: "Coins", id: 995, amount: coins }] : [])], bankOpen: true, bank: banked ? [{ name: "Coins", id: 995, amount: banked }] : [] }) });
    const out = next(0, 25250);
    assert.deepEqual([out.do, out.items, out.amounts], ["withdraw", ["Coins"], { Coins: 7000 }]);
    assert.deepEqual(next(0, 5000).amounts, { Coins: 5000 }, "all it has when that is less");
    const cast = next(7000, 18250), persona = { thrift: 100 };
    assert.equal(cast.do, "spell");
    assert.equal(cashErrand({ carried: 7000, need: purseFor(cast), persona }), false, "kept for the spell");
    assert.equal(cashErrand({ carried: 25250, need: purseFor(cast), persona }), true, "the rest is still banked");
});

test("Teleport to House is cast on itself, not at a monster (its row names no destination: \"no monster in view to cast Teleport to House at\")", () => {
    const Registry = require("../../../src/Registry.LivingPlayer.js"), World = require("../../../src/World.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const row = { tools: [], inputs: [{ name: "Law rune", count: 1 }], outputs: [], at: { spell: "Teleport to House", spellbook: "normal", teleport: null }, members: false, skill: "magic", kind: "cast", name: "Teleport to House", level: 1, xp: 30 };
    const world = World.fake({ methods: { magic: [row] } }), registry = Registry.build(world, { skills: ["magic"] });
    const step = P.next({ world, registry, skill: "magic", pin: "Teleport to House", level: 1, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, poss: possessions({ inventory: [{ name: "Law rune", id: 563, amount: 5 }] }) });
    assert.deepEqual([step.do, step.spell, step.casts], ["spell", "Teleport to House", 1]);
});
