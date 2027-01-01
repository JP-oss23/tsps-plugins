"use strict";
// Audit of the "executable" classification: every exact executable record must be something the real executor lists for that
// very method (its inputs, target, output), over the whole 24-skill fixture. A handler that claims more than its executor plays fails here.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const World = require("../../../src/World.LivingPlayer.js");
const G = require("../../../src/Gathering.LivingPlayer.js");
const Smithing = require("../../../src/Smithing.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");

const world = World.fake(require("./fixtures/world.json"));
const reg = R.forWorld(world);
const exact = cap => reg.methods.filter(r => r.stage === "executable" && r.exact && r.capability === cap);
const lower = s => String(s).toLowerCase();

test("every SDK skill identifier is enumerated (runecrafting, not runecraft)", () => {
    assert.ok(R.SKILLS.includes("runecrafting") && !R.SKILLS.includes("runecraft"));
    assert.ok(reg.methods.some(m => m.skill === "runecrafting"));
    // The combat skills are trained by the fight loop (Fighting), not by skill methods: the SDK lists none for them (its boss rows went,
    // TSPS 2026-12-19), and that is the only gap allowed.
    assert.deepEqual(reg.gaps.filter(g => !["attack", "defence", "strength", "hitpoints", "ranged", "combat"].includes(g.skill)), [], JSON.stringify(reg.gaps));
});

test("gather: Gathering lists the exact method with its target, option and products", () => {
    for (const r of exact("gather")) {
        const g = G.gatherMethods(world, r.skill).find(m => m.name === r.name);
        assert.ok(g, r.key);
        assert.deepEqual([g.target, g.option, g.products], [r.method.at.locs, r.method.at.option, r.method.outputs], r.key);
    }
});

test("burn: Gathering burns exactly the input the method names", () => {
    const burnable = G.burnable(world, 99).map(l => lower(l.name));
    for (const r of exact("burn")) assert.ok(burnable.includes(lower(r.method.inputs[0].name)), r.key);
});

test("fletch: Gathering fletches exactly that log into that product", () => {
    const list = G.fletchable(world, 99);
    for (const r of exact("fletch")) assert.ok(list.some(f => lower(f.log) === lower(r.method.inputs[0].name) && lower(f.product) === lower(r.method.outputs[0])), r.key);
});

test("smith: the Smithing executor produces that bar or item", () => {
    for (const r of exact("smith")) assert.ok(Smithing.isProduct(world, r.method.outputs[0] ?? r.method.name), r.key);
});

test("a fishing method is played as asked; cooking the catch is an activity, never promised as an exact method", () => {
    for (const r of reg.methods.filter(m => m.capability === "cook")) assert.equal(r.exact, false, r.key);
    for (const r of reg.methods.filter(m => m.capability === "fish")) { assert.equal(r.exact, true, r.key); assert.ok(require("../../../src/Life.LivingPlayer.js").rowMethod(r.method), "no spot known for " + r.key); }
    assert.ok(R.activities(reg).includes("fishing"));
});


test("cook: only a fish the fishing loop catches is called executable (live probe: barley malt ran the fishing loop, nothing caught)", () => {
    const fished = new Set(reg.methods.filter(m => m.capability === "fish").flatMap(m => (m.method.outputs ?? []).map(o => o.toLowerCase())));
    const cooks = reg.methods.filter(m => m.capability === "cook");
    assert.ok(cooks.length > 0);
    for (const r of cooks) assert.ok((r.method.inputs ?? []).some(i => fished.has(String(i.name).toLowerCase())), r.key);
    const malt = reg.methods.find(m => m.key === "cooking:make:barley malt");
    // Not by the fishing loop: Production's range path, which gets its barley as any input (shop, bank, gather).
    if (malt) assert.deepEqual([malt.capability, malt.stage], ["cook-range", "executable"]);
    const beef = reg.methods.find(m => m.key === "cooking:make:cooked meat");
    assert.deepEqual([beef?.capability, beef?.method.inputs[0].name], ["cook-range", "Raw beef"], "the Wiki's cow-field method");
});
test("nothing outside the executors' reach is called executable", () => {
    const names = new Set(reg.methods.filter(r => r.stage === "executable" && r.exact).map(r => r.capability));
    assert.deepEqual([...names].sort(), ["agility:lap", "build", "burn", "burn-held", "cook-range", "farm", "fish", "fletch", "gather", "item-consume", "item-option", "magic:cast", "make-combine", "make-station", "npc-interact", "offer", "open-altar", "room", "runecraft", "sawmill", "smith", "trap", "trap-site"]);
    // Magic casts are played once the SDK lists their runes (TSPS #8315; live: Wind Strike, data/registry-evidence.json); Hunter is not.
    assert.ok(reg.methods.filter(m => m.skill === "magic").every(r => r.capability === "magic:cast" && r.stage === "executable"), "every cast row");
    // Hunter: traps laid from the bag (bird snares, box traps) and set on the map (deadfalls, net traps, the monkey boulder) are played
    // (Hunter.LivingPlayer); pitfalls (a teasing chase) and the magic box are not. The net trap itself is a 0 XP make row.
    for (const r of reg.methods.filter(m => m.skill === "hunter" && m.method.kind === "gather")) assert.equal(r.stage === "executable", ["bird", "box", "deadfall", "swamp", "orange", "red", "black", "tecu", "monkey"].includes(r.method.at?.trap), r.key);
    // Prayer: every Bury row (an item's own option, in the bag) is played; offerings on an altar and bones buried where they lie are not yet.
    const bury = reg.methods.filter(m => m.skill === "prayer" && m.kind === "use" && !m.method.at?.ground);
    assert.ok(bury.length > 0 && bury.every(r => r.capability === "item-consume" && r.stage === "executable"), "every Bury row");
    // Offerings on an altar are played (Production's station path, one click a bone); bones buried where they lie are not yet.
    assert.ok(reg.methods.filter(m => m.skill === "prayer" && m.kind === "offer").every(r => r.capability === "offer" && r.stage === "executable"), "every offering");
    assert.ok(reg.methods.filter(m => m.skill === "prayer" && m.method.at?.ground).every(r => r.stage !== "executable"), "ground bones wait");
});

test("agility: for every lap method whose course starts somewhere, a pin yields exactly that lap step", () => {
    const Agility = require("../../../src/Agility.LivingPlayer.js");
    const recs = reg.methods.filter(r => r.capability === "agility:lap");
    if (!recs.length) return; // a fixture without Agility rows
    const courses = recs.map((r, i) => ({ key: r.method.at.course, name: r.name, level: r.level, obstacles: [{ index: 1, objects: [1000 + i] }, { index: 2, objects: [2000 + i] }] }));
    for (const r of recs) {
        const step = Agility.next({ registry: reg, courses, startOf: () => ({ x: 3222, y: 3222, z: 0 }), pin: r.name, level: 99, here: { x: 3222, y: 3218, z: 0 }, policy: { trains: () => true, wilderness: true } });
        assert.deepEqual([step.do, step.key, step.course], ["lap", r.key, r.method.at.course], r.key + " " + JSON.stringify(step).slice(0, 120));
    }
});

test("production: for every make method, holding its inputs and tool yields exactly that make step", () => {
    const Production = require("../../../src/Production.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const fixture = require("./fixtures/world.json");
    const recs = reg.methods.filter(r => Production.CAPS.includes(r.capability));
    assert.ok(recs.length > 300, "fletching, herblore and crafting methods are bound: " + recs.length);
    const sites = Object.fromEntries(recs.flatMap(r => r.method.at?.locs ?? []).map(n => [n, [{ name: n, x: 3222, y: 3222, z: 0 }]]));
    const w = World.fake({ ...fixture, sites: { ...fixture.sites, ...sites } });
    for (const r of recs) {
        const inv = [...(r.method.tools ?? []).map(g => ({ name: g[0], amount: 1 })), ...(r.method.at?.entry?.use ?? []).slice(0, 1).map(name => ({ name, amount: 1 })), ...r.method.inputs.map(i => ({ name: i.name, amount: i.count }))];
        // Taught every unlock (Otto, Primula, the Slayer reward): this checks the make step, not the teaching (production.test.cjs does).
        const step = Production.next({ world: w, registry: reg, skill: r.skill, pin: r.name, level: 99, poss: possessions({ inventory: inv }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, taught: () => true });
        // A spell is cast, not made: holding its runes yields that cast. Teleport to House has no target, so it is cast on oneself.
        if (r.capability === "magic:cast") { assert.deepEqual([step.do, step.key], [r.key === "magic:cast:teleport to house" ? "spell" : "cast", r.key], r.key + " " + JSON.stringify(step).slice(0, 120)); continue; }
        assert.deepEqual([step.do, step.key, step.product], ["make", r.key, r.method.outputs[0]], r.key + " " + JSON.stringify(step).slice(0, 120));
        assert.equal(step.how, ["make-station", "cook-range", "offer", "open-altar"].includes(r.capability) ? "station" : r.capability === "runecraft" ? "rune" : /^item-/.test(r.capability) ? "item" : "combine");
    }
});

test("production: a missing input is fetched or withdrawn, a low level and a removed row block, and a build that does not train it idles", () => {
    const Production = require("../../../src/Production.LivingPlayer.js");
    const Account = require("../../../src/Account.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const r = reg.methods.find(m => m.key === "herblore:make:imp repellent") ?? reg.methods.find(m => m.capability === "make-combine" && m.skill === "herblore");
    const base = { world, registry: reg, skill: "herblore", pin: r.name, level: 99, persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } };
    const banked = Production.next({ ...base, poss: possessions({ inventory: [], bankOpen: true, bank: r.method.inputs.map(i => ({ name: i.name, count: i.count })) }) });
    assert.deepEqual([banked.do, banked.from], ["withdraw", "bank"]);
    assert.equal(Production.next({ ...base, level: 1, pin: reg.methods.filter(m => m.skill === "herblore" && m.level > 1)[0].name, poss: possessions({ inventory: [] }) }).blocked, "level");
    assert.equal(Production.next({ ...base, pin: "no such potion", poss: possessions({ inventory: [] }) }).gone, true);
    assert.equal(Production.next({ ...base, poss: possessions({ inventory: [] }), policy: Account.policy({ mode: "none", build: "combat-only", persona: {} }) }).do, "idle");
});

test("interaction: every npc-interact method yields an interact step for exactly that method, at a placed NPC group", () => {
    const Interaction = require("../../../src/Interaction.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const fixture = require("./fixtures/world.json");
    const recs = reg.methods.filter(r => r.capability === "npc-interact");
    assert.ok(recs.length >= 28);
    const named = Object.fromEntries(recs.flatMap(r => r.method.at.npcs).map(n => [n.toLowerCase(), [{ key: n.toLowerCase(), x: 3222, y: 3222, z: 0 }]]));
    const w = World.fake({ ...fixture, named });
    for (const r of recs) {
        const inv = (r.method.tools ?? []).map(g => ({ name: g[0], amount: 1 }));
        const step = Interaction.next({ world: w, registry: reg, skill: r.skill, pin: r.name, level: 99, poss: possessions({ inventory: inv }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, questDone: () => true });
        // A target that is only some NPCs of its name (at.npcIds) waits for a map read by id: blocked, said so, nothing clicked.
        if (r.method.at.npcIds?.length) { assert.deepEqual([step.do, step.blocked], ["idle", "sdk"], r.key); continue; }
        assert.deepEqual([step.do, step.key, step.option], ["interact", r.key, r.method.at.option], r.key + " " + JSON.stringify(step).slice(0, 100));
        // Its quest not done: blocked by it.
        if (r.method.quests?.length) assert.deepEqual(Interaction.next({ world: w, registry: reg, skill: r.skill, pin: r.name, level: 99, poss: possessions({ inventory: inv }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, questDone: () => false }).blocked, "quest", r.key);
    }
    // No NPC in reach: idle with the reason, nothing clicked. A low level and a removed row block.
    const none = Interaction.next({ world, registry: reg, skill: "thieving", pin: "man", level: 99, poss: possessions({ inventory: [] }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } });
    assert.equal(none.do, "idle");
    assert.equal(Interaction.next({ world: w, registry: reg, skill: "thieving", pin: "nobody", level: 99, poss: possessions({ inventory: [] }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } }).gone, true);
});

test("interaction goes to NPCs of the name that offer the option, not the nearest of the name (live probe: Lumbridge's Guards have no Pickpocket)", () => {
    const Interaction = require("../../../src/Interaction.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const fixture = require("./fixtures/world.json");
    const guard = reg.methods.find(r => r.capability === "npc-interact" && r.method.at.npcs.includes("Guard") && !r.method.at.npcIds);
    const here = { x: 3222, y: 3218, z: 0 };
    const named = { guard: [{ key: "guard", x: 3215, y: 3213, z: 0 }, { key: "guard", x: 3210, y: 3382, z: 0 }] };
    const ask = world => Interaction.next({ world, registry: reg, skill: "thieving", pin: guard.name, level: 99, poss: possessions({ inventory: [] }), persona: { likes: {} }, here });
    const offering = World.fake({ ...fixture, named, namedOffering: { "guard:pickpocket": [{ key: "guard:pickpocket", x: 3210, y: 3382, z: 0 }] } });
    assert.deepEqual([ask(offering).do, ask(offering).area.x, ask(offering).area.y], ["interact", 3210, 3382], "Varrock's Guard, not Lumbridge's");
    // A pinned method goes to its NPCs wherever they are (Varrock's guards, 700 tiles off); chosen too, when none is nearer.
    {
        const varrock = World.fake({ ...fixture, namedOffering: { "guard:pickpocket": [{ key: "guard:pickpocket", x: 3210, y: 3382, z: 0 }] } });
        const far = { x: 2500, y: 3218, z: 0 };
        const go = pin => Interaction.next({ world: varrock, registry: reg, skill: "thieving", pin, level: 99, poss: possessions({ inventory: [] }), persona: { likes: {} }, here: far, questDone: () => true });
        assert.deepEqual([go(guard.name).do, go(guard.name).area?.x], ["interact", 3210]);
        assert.equal(go(null).area?.x, 3210, "chosen, 710 tiles is no reason not to go");
    }
    // An SDK without "nameOptions": the names alone, as before.
    assert.deepEqual([ask(World.fake({ ...fixture, named })).area.x], [3215]);
    // World.of asks the SDK for "name:option", and falls back to "names" when the SDK has no such kind.
    const asked = [];
    const sdk = kinds => (fakeSdk({ npcClusters: (kind, keys, at) => { asked.push(kind + " " + keys.join()); if (!kinds.includes(kind)) throw new Error("No NPC cluster kind '" + kind + "'"); return at.z === 0 ? [{ x: 3210, y: 3382, z: 0 }] : []; } }));
    assert.equal(World.of(sdk(["nameOptions", "names"])).npcsNamedOffering(["Guard"], "Pickpocket", here).length, 1);
    assert.equal(asked[0], "nameOptions guard:pickpocket");
    asked.length = 0;
    assert.equal(World.of(sdk(["names"])).npcsNamedOffering(["Guard"], "Pickpocket", here).length, 1);
    assert.ok(asked.includes("names guard"));
});

// ---- Herblore: a potion's whole chain from TSPS's methods, shops and drop tables ----
test("herb cleaning is an item option (TSPS's Clean rows), and makes Herblore an activity a character can choose", () => {
    const clean = reg.methods.find(m => m.key === "herblore:use:guam leaf");
    assert.deepEqual([clean.capability, clean.stage, clean.chooses, clean.activity], ["item-option", "executable", true, "herblore"]);
    assert.ok(R.activities(reg).includes("herblore"));
    assert.ok(reg.methods.filter(m => m.capability === "item-option").every(m => m.skill === "herblore"), "only herbs have a Clean option");
});

test("a potion is made from its chain: clean the herb, then herb and vial, then the secondary; each missing piece from the bag, a shop or a drop", () => {
    const Production = require("../../../src/Production.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const fixture = require("./fixtures/world.json");
    const shops = [{ name: "Jatix's Herblore Shop.", keepers: [{ name: "Jatix" }], stock: [{ name: "Vial of water" }, { name: "Eye of newt" }] }];
    const w = World.fake({ ...fixture, shops });
    w.drops = q => q.item === "Grimy guam leaf" ? [{ npc: { id: 520, name: "Chaos druid" }, rarity: 0.09 }] : [];
    const fought = [];
    const fight = (names, item) => { fought.push([names, item]); return { do: "fight", target: names[0], need: item }; };
    const at = (inv, extra = {}) => Production.next({ world: w, registry: reg, skill: "herblore", level: 3, poss: possessions({ inventory: inv.map(([name, amount]) => ({ name, amount })) }), persona: { likes: {} }, here: { x: 2925, y: 3486, z: 0 }, fight, ...extra });
    const coins = ["Coins", 500];
    // Nothing: the herb comes from a monster that drops it (no shop sells it).
    assert.deepEqual([at([coins]).do, at([coins]).target, at([coins]).need], ["fight", "Chaos druid", "Grimy guam leaf"]);
    assert.deepEqual(fought[0], [["Chaos druid"], "Grimy guam leaf"]);
    // A grimy herb: clean it.
    const clean = at([coins, ["Grimy guam leaf", 1]]);
    assert.deepEqual([clean.do, clean.how, clean.option, clean.product], ["make", "item", "Clean", "Guam leaf"]);
    // A clean herb and no vial: buy vials of water where TSPS's shop list has them.
    const vial = at([coins, ["Guam leaf", 1]]);
    assert.deepEqual([vial.do, vial.item, vial.via, vial.keepers], ["buy", "Vial of water", "shop", ["Jatix"]]);
    // Herb and vial: the unfinished potion; then the eye of newt; then the potion.
    assert.equal(at([coins, ["Guam leaf", 1], ["Vial of water", 1]]).product, "Guam potion (unf)");
    assert.deepEqual([at([coins, ["Guam potion (unf)", 1]]).do, at([coins, ["Guam potion (unf)", 1]]).item], ["buy", "Eye of newt"]);
    assert.equal(at([coins, ["Guam potion (unf)", 1], ["Eye of newt", 1]]).product, "Attack potion(3)");
    // No coins and no fight: what it cannot supply is said, not guessed.
    const stuck = at([["Guam leaf", 1]], { fight: () => null });
    assert.equal(stuck.do, "idle", JSON.stringify(stuck));
});

test("an item a monster drops is fought for only among monsters it could fight, likeliest first", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.itemFight\(\{/); // which monster: fighting.test.cjs, P3 and P4
    assert.match(src, /Production\.next\(\{[^}]*fight: policy\.combat \? fightForItem : null[^}]*\}\)/);
});

test("hunter: for every trap method whose creatures are on the map, a pin yields exactly that trap step with its own tool", () => {
    const Hunter = require("../../../src/Hunter.LivingPlayer.js");
    const recs = reg.methods.filter(r => r.capability === "trap");
    if (!recs.length) return;
    const named = {}; recs.forEach((r, i) => { for (const n of r.method.at.npcs) named[n.toLowerCase()] = [{ x: 3000 + i, y: 3000, z: 0, key: n }]; });
    const world = { ...World.fake({ named }), itemId: () => null };
    for (const r of recs) {
        const tool = r.method.tools[0][0];
        const step = Hunter.next({ world, registry: reg, pin: r.name, level: 99, poss: { has: n => n === tool, holds: n => ({ carried: n === tool ? 1 : 0, banked: 0, worn: 0 }) }, persona: {}, here: { x: 3000, y: 3000, z: 0 }, policy: { trains: () => true, bank: true } });
        assert.deepEqual([step.do, step.key, step.tool], ["trap", r.key, tool], r.key + " " + JSON.stringify(step).slice(0, 120));
    }
});

test("a fish asked for by name is cooked, not fished for: the raw fish in the bag goes on the range", () => {
    const Production = require("../../../src/Production.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const r = reg.methods.find(m => m.key === "cooking:make:trout");
    assert.equal(R.eligible(reg, r.key, { levels: { cooking: 15 } }).ok, true);
    assert.equal(r.asked, "cooking", "played as cooking when asked for");
    assert.equal(r.activity, "fishing", "left to the fishing loop otherwise");
    assert.equal(R.executorFor(r, { fed: true, produceCaps: Production.CAPS }), "produce");
    const fixture = require("./fixtures/world.json"), at = (r.method.at.locs ?? []);
    const w = World.fake({ ...fixture, sites: { ...fixture.sites, ...Object.fromEntries(at.map(n => [n, [{ name: n, x: 3222, y: 3222, z: 0 }]])) } });
    const base = { world: w, registry: reg, skill: "cooking", level: 15, poss: possessions({ inventory: [{ name: "Raw trout", amount: 5 }] }), persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 } };
    const step = Production.next({ ...base, pin: "Trout" });
    assert.deepEqual([step.do, step.key, step.how], ["make", r.key, "station"]);
    assert.notEqual(Production.next(base).key, r.key, "a bot nobody asked cooks its catch as before");
});

test("a piece whose row names only its menu line (dragonhide armour) is made in the bag with that line", () => {
    const row = { skill: "crafting", kind: "make", name: "Green d'hide body", level: 63, xp: 186, tools: [["Needle", "Costume needle"]], inputs: [{ name: "Green dragon leather", count: 3 }, { name: "Thread", count: 1 }], outputs: ["Green d'hide body"], at: { locs: [], npcs: [], menu: "Green dragonhide body" } };
    assert.equal(R.bind(row).capability, "make-combine");
    assert.notEqual(R.bind({ ...row, at: { ...row.at, npcs: ["Tanner"] } }).capability, "make-combine");
    assert.notEqual(R.bind({ ...row, at: { ...row.at, house: true } }).capability, "make-combine");
});

test("several rows of one name: the one that trains the skill stands, whatever order the SDK lists them in", () => {
    const row = (level, xp, input, count) => ({ skill: "fletching", kind: "make", name: "Seeking iron arrow", level, xp, inputs: [{ name: "Seeking headless arrow", count }, { name: input, count }], outputs: ["Seeking iron arrow"], at: null });
    const rows = [row(1, 0, "Iron arrow", 150), row(15, 37.5, "Iron arrowtips", 15), row(1, 0, "Iron arrow", 15)];
    for (const list of [rows, [...rows].reverse(), [rows[1], rows[0]]]) {
        const [r] = R.build({ methods: s => (s === "fletching" ? list : []) }).methods;
        assert.deepEqual([r.level, r.xp, r.method.inputs[1].name], [15, 37.5, "Iron arrowtips"]);
    }
    // Two that both train it (shafts from logs, from oak logs): the first listed, as before.
    const [shaft] = R.build({ methods: s => (s === "fletching" ? [row(1, 5, "Logs", 1), row(90, 35, "Redwood logs", 1)] : []) }).methods;
    assert.equal(shaft.level, 1);
});

test("a stall under guard: a wide berth at first, then the moment nobody sees it, for up to a minute and a half", async () => {
    const run = async see => { let t = 0; const w = await G.untilUnseen(fakeSdk({ watcher: margin => see(t, margin), wait: async n => { t += n; } })); return [w?.name ?? null, t]; };
    assert.deepEqual(await run(() => null), [null, 0]);
    // A square full of guards (Ardougne): never nobody within seven tiles, but often nobody within the game's five.
    assert.deepEqual(await run((t, margin) => (margin > 0 || t < 40 ? { name: "Guard" } : null)), [null, 40]);
    // Always seen: given up after 150 ticks.
    assert.deepEqual(await run(() => ({ name: "Guard" })), ["Guard", 150]);
    let n = 0; const w = await G.untilUnseen(fakeSdk({ watcher: () => ({ name: "Guard" }), wait: async () => { n += 1; }, stop: () => n >= 3 }));
    assert.deepEqual([w.name, n], ["Guard", 3], "left alone when it has to flee");
});

test("a Slayer master asked for by name is the one it goes to", () => {
    const Slayer = require("../../../src/Slayer.LivingPlayer.js");
    const masters = [{ name: "Turael", names: ["Turael"], combat: 0 }, { name: "Vannaka", names: ["Vannaka"], combat: 40 }], base = { masters, combat: 80, slayer: 50, rules: {}, where: () => ({ x: 1, y: 1, z: 0 }) };
    assert.equal(Slayer.next({ ...base, pin: "Turael" }).master, "Turael");
    assert.equal(Slayer.next({ ...base, pin: "Vannaka" }).master, "Vannaka");
    assert.match(Slayer.next({ ...base, combat: 20, pin: "Vannaka" }).why, /no Slayer master it can reach|Vannaka/);
    const r = reg.methods.find(m => m.key === "slayer:task:turael");
    assert.equal(r.asked, "slayer"); assert.equal(R.eligible(reg, r.key, { levels: { slayer: 1 } }).ok, true); assert.equal(R.executorFor(r, { produceCaps: [] }), null);
});
