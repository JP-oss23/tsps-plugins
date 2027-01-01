const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const Registry = require("../../../src/Registry.LivingPlayer.js");
const Production = require("../../../src/Production.LivingPlayer.js");
const Activity = require("../../../src/Activity.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");

// TSPS's Bury rows as the SDK lists them: one input, the item's own option, no tool and no product.
const bury = (name, xp) => ({ tools: [], inputs: [{ name, count: 1 }], outputs: [], at: null, members: false, skill: "prayer", kind: "use", name, level: 1, xp, option: "Bury" });
const world = World.fake({ methods: { prayer: [bury("Bones", 4.5), bury("Big bones", 15)] } });
const registry = Registry.build(world, { skills: ["prayer"] });
const here = { x: 3222, y: 3218, z: 0 };

test("Prayer's Bury rows bind to item-consume: executable, exact, and in the chooser (every executor is, 2026-12-20)", () => {
    const r = registry.methods.find(m => m.name === "Bones");
    assert.deepEqual([r.stage, r.capability, r.exact, r.chooses], ["executable", "item-consume", true, true]);
    // Every capability with an executor is chosen on its own, except one its row holds back until a live run (autonomous: false: farm, trap) and a 0 XP supply row.
    const full = Registry.build(World.fake(require("./fixtures/world.json")));
    const held = new Set(Registry.HANDLERS.filter(h => h.autonomous === false).map(h => h.name));
    assert.deepEqual([...new Set(full.methods.filter(m => m.stage === "executable" && !m.chooses && !held.has(m.capability) && m.method.xp !== 0).map(m => m.capability))], []);
    for (const skill of ["prayer", "crafting", "herblore", "thieving"]) assert.ok(Registry.activities(full).includes(skill), skill + " is an activity the chooser offers");
});

test("with bones in the bag the step buries them (the item's own option, no product); without, it fights for them", () => {
    const step = Production.next({ world, registry, skill: "prayer", pin: "Bones", level: 1, persona: { likes: {} }, here, poss: possessions({ inventory: [{ name: "Bones", amount: 1 }, { name: "Bones", amount: 1 }] }) });
    assert.deepEqual([step.do, step.how, step.option, step.products], ["make", "item", "Bury", []]);
    const fought = [];
    const w = fakeSdk({ ...world, drops: () => [{ npc: { name: "Chicken" } }] });
    const none = Production.next({ world: w, registry, skill: "prayer", pin: "Bones", level: 1, persona: { likes: {} }, here, poss: possessions({ inventory: [] }), fight: (names, item) => (fought.push([names, item]), { do: "fight", target: names[0], forItem: item }) });
    assert.deepEqual([none.do, none.target], ["fight", "Chicken"]);
    assert.deepEqual(fought, [[["Chicken"], "Bones"]]);
});

test("a bury is judged by the bones that left the bag and the Prayer XP; a lap by laps and Agility XP", () => {
    const snap = (items, xp) => Activity.snapshot({ inventory: Object.entries(items).map(([name, amount]) => ({ name, amount })), skills: Object.entries(xp).map(([name, experience]) => ({ name, experience })), inCombat: false });
    const step = { do: "make", skill: "prayer", method: "Bones", option: "Bury", inputs: [{ name: "Bones", count: 1 }], products: [] };
    assert.equal(Activity.verdict(step, snap({ Bones: 5 }, { prayer: 0 }), snap({}, { prayer: 22 }), {}).status, "SUCCESS");
    assert.equal(Activity.verdict(step, snap({ Bones: 5 }, { prayer: 0 }), snap({ Bones: 5 }, { prayer: 0 }), {}).status, "FAILED");
    const lap = { do: "lap", skill: "agility", method: "Draynor Village Rooftop" };
    assert.equal(Activity.verdict(lap, snap({}, { agility: 0 }), snap({}, { agility: 380 }), { laps: 3 }).status, "SUCCESS");
    assert.equal(Activity.verdict(lap, snap({}, { agility: 0 }), snap({}, { agility: 0 }), { laps: 0, lap: ["lost at obstacle 3"] }).status, "FAILED");
});

// Live 2026-12-25 (method check): asked for kindling, "no capability plays a use method of firemaking": nothing gathers it, so the gatherer's
// burn never took it.
test("something lit with a tinderbox that no gatherer brings (kindling) is burnt from the bag, one at a time", () => {
    const row = { tools: [["Tinderbox"]], inputs: [{ name: "Kindling", count: 1 }], outputs: [], at: null, members: false, skill: "firemaking", kind: "use", name: "Kindling", level: 1, xp: 48 };
    const logs = { ...row, inputs: [{ name: "Logs", count: 1 }], name: "Logs", xp: 40 };
    const tree = { tools: [["Bronze axe"]], inputs: [], outputs: ["Logs"], at: { locs: ["Tree"], option: "Chop down" }, members: false, skill: "woodcutting", kind: "gather", name: "Tree", level: 1, xp: 25 };
    const w = World.fake({ methods: { firemaking: [row, logs], woodcutting: [tree] } }), reg = Registry.build(w, { skills: ["firemaking", "woodcutting"] });
    const of = name => reg.methods.find(m => m.name === name);
    assert.deepEqual([of("Kindling").stage, of("Kindling").capability, of("Kindling").chooses, of("Logs").capability], ["executable", "burn-held", false, "burn"]);
    assert.equal(Registry.executorFor(of("Kindling"), { fed: true, produceCaps: Production.CAPS }), "produce");
    const bag = ["Tinderbox", "Kindling", "Kindling"].map(name => ({ name, amount: 1 }));
    const step = Production.next({ world: w, registry: reg, skill: "firemaking", pin: "Kindling", level: 1, persona: { likes: {} }, here, poss: possessions({ inventory: bag }) });
    assert.deepEqual([step.do, step.how, step.use, step.sets, step.repeat, step.products], ["make", "combine", ["Tinderbox", "Kindling"], 2, true, []]);
});
