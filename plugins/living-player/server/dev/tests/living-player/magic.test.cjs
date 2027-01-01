const test = require("node:test");
const assert = require("node:assert");
const Registry = require("../../../src/Registry.LivingPlayer.js");
const Production = require("../../../src/Production.LivingPlayer.js");
const Activity = require("../../../src/Activity.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");
const Places = require("../../../src/Places.LivingPlayer.js");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");

// Magic rows as the SDK lists them with TSPS #8315: each cast's runes as inputs, a teleport with where it lands.
const rune = (name, count = 1) => ({ name, count });
const spell = (name, level, xp, inputs, at = {}) => ({ tools: [], inputs, outputs: [], members: false, skill: "magic", kind: "cast", name, level, xp, at: { spell: name, ...at } });
const rows = [
    spell("Wind Strike", 1, 5.5, [rune("Air rune"), rune("Mind rune")]),
    spell("Water Strike", 5, 7.5, [rune("Water rune"), rune("Air rune"), rune("Mind rune")]),
    spell("Varrock Teleport", 25, 35, [rune("Law rune"), rune("Air rune", 3), rune("Fire rune")], { spellbook: "normal", teleport: { x: 3213, y: 3424, z: 0 } }),
];
const shops = [{ name: "Aubury's Rune Shop.", keepers: [{ name: "Aubury" }], stock: [{ name: "Air rune" }, { name: "Mind rune" }, { name: "Water rune" }, { name: "Fire rune" }] }];
const world = World.fake({ methods: { magic: rows }, shops });
const registry = Registry.build(world, { skills: ["magic"] });
const here = { x: 3222, y: 3218, z: 0 };
const bag = (...items) => possessions({ inventory: items.map(([name, amount]) => ({ name, amount })), coins: 0 });

test("Magic cast rows bind to magic:cast: executable, exact, in the chooser after its live run; a row with no runes does not", () => {
    const r = registry.methods.find(m => m.name === "Wind Strike");
    assert.deepEqual([r.stage, r.capability, r.exact, r.chooses], ["executable", "magic:cast", true, true]);
    const bare = Registry.build(World.fake({ methods: { magic: [spell("Wind Strike", 1, 5.5, [])] } }), { skills: ["magic"] });
    assert.notStrictEqual(bare.methods[0].capability, "magic:cast");
});

test("with runes it casts the best combat spell its level allows, as many casts as the runes make; a teleport only when pinned", () => {
    const poss = bag(["Air rune", 30], ["Mind rune", 12], ["Water rune", 5], ["Law rune", 2], ["Fire rune", 2]);
    const step = Production.next({ world, registry, skill: "magic", level: 30, persona: { likes: {} }, here, poss });
    assert.deepStrictEqual([step.do, step.spell, step.casts, step.teleport], ["cast", "Water Strike", 5, null]);
    const pinned = Production.next({ world, registry, skill: "magic", pin: "Varrock Teleport", level: 30, persona: { likes: {} }, here, poss });
    assert.deepStrictEqual([pinned.do, pinned.spell, pinned.teleport], ["cast", "Varrock Teleport", { x: 3213, y: 3424, z: 0 }]);
});

test("a spell of another spellbook: it prays for the book first, when the quest is done and the spell is worth the walk", () => {
    // Live 2026-12-24: Paddewwa Teleport pinned on the normal spellbook, "the cast gave no Magic XP" again and again.
    const burst = spell("Smoke Rush", 20, 30, [rune("Air rune"), rune("Mind rune")], { spellbook: "ancient" });
    const books = World.fake({ methods: { magic: [...rows, burst] }, shops });
    const small = spell("Smoke Puff", 20, 6, [rune("Air rune"), rune("Mind rune")], { spellbook: "ancient" });
    const both = { world: books, registry: Registry.build(books, { skills: ["magic"] }), skill: "magic", level: 30, persona: { likes: {} }, here, poss: bag(["Air rune", 30], ["Mind rune", 12]) };
    const change = Production.next({ ...both, book: "normal" });
    assert.deepStrictEqual([change.do, change.book, change.at, change.ids], ["book", "ancient", { x: 3232, y: 9311, z: 0 }, [6552]]);
    // Not for a little more, not where a quest is owed, and not once the altar proved out of reach.
    const only = (row, more = {}) => { const w = World.fake({ methods: { magic: [...rows, row] }, shops }); return Production.next({ ...both, world: w, registry: Registry.build(w, { skills: ["magic"] }), book: "normal", ...more }).spell; };
    assert.strictEqual(only(small), "Wind Strike");
    assert.strictEqual(only({ ...burst, quests: ["Desert Treasure I"] }, { questDone: () => false }), "Wind Strike");
    assert.strictEqual(only(burst, { places: Places.note({}, change.k, false, 0), now: 1000 }), "Wind Strike");
    // Back to the normal book at the altar it changed at.
    const back = Production.next({ ...both, book: "ancient", pin: "Wind Strike", registry: both.registry });
    assert.strictEqual(back.spell, "Wind Strike", "a row that names no book");
    const home = World.fake({ methods: { magic: [spell("Wind Bolt", 17, 13.5, [rune("Air rune"), rune("Mind rune")], { spellbook: "normal" })] }, shops });
    assert.deepStrictEqual((s => [s.do, s.book, s.ids])(Production.next({ ...both, world: home, registry: Registry.build(home, { skills: ["magic"] }), book: "lunar" })), ["book", "normal", [34771]]);
    assert.strictEqual(Production.next({ ...both, book: "ancient" }).spell, "Smoke Rush");
    const pinned = Production.next({ ...both, book: "normal", pin: "Smoke Rush" });
    assert.deepStrictEqual([pinned.do, pinned.book, pinned.why], ["book", "ancient", "Pray at the altar in the Jaldraocht Pyramid: Smoke Rush needs the ancient spellbook"]);
    // A row that names no book is as before (Wind Strike above).
    assert.match(require("./fixtures/source.cjs").source(), /Production\.next\(\{[^\n]*\bbook: spellbookNow\(\)/);
});

test("without runes it buys them at a shop that stocks them, with coins; with none it does not cast", () => {
    const step = Production.next({ world, registry, skill: "magic", pin: "Wind Strike", level: 1, persona: { likes: {} }, here,
        poss: possessions({ inventory: [{ name: "Coins", amount: 200 }] }) });
    assert.deepStrictEqual([step.do, step.item, step.keepers], ["buy", "Air rune", ["Aubury"]]);
});

test("a cast is judged by the Magic XP it gave; no monster in view is unreachable, no XP a failure", () => {
    const snap = xp => ({ inventory: [], coins: 0, xp: { magic: xp } });
    const step = { do: "cast", spell: "Wind Strike" };
    assert.strictEqual(Activity.verdict(step, snap(0), snap(11), { step, casts: 2, target: "Chicken" }).status, Activity.STATUS.SUCCESS);
    assert.strictEqual(Activity.verdict(step, snap(0), snap(0), { step, noTarget: true }).status, Activity.STATUS.UNREACHABLE);
    // The chicken it casts at hits back: still a success by the XP (live: Mage, +90 Magic XP, judged "attacked during cast").
    const fought = xp => ({ ...snap(xp), inCombat: true });
    assert.strictEqual(Activity.verdict(step, snap(0), fought(90), { step, casts: 9, target: "Chicken" }).status, Activity.STATUS.SUCCESS);
    assert.strictEqual(Activity.verdict(step, snap(0), snap(0), { step, stuck: "no XP from 3 casts in a row" }).status, Activity.STATUS.FAILED);
});

test("the monster a cast aims at fighting back is no reason to flee (the watchdog skips the cast target)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(!attacker \|\| attacker\.index === casting\.target\) continue;/);
    assert.match(src, /casting\.target = target\.index;\s*const before = xpOf\(\);\s*sdk\.client\.write\.spellOnNpc\(target\.index, step\.spell\);/);
});

// Live 26 Dec: a free bot never enchanted, superheated or tanned by spell; only a method asked for by name did.
test("training makes things by spell too, from what it can get; a teleport, a reanimation or a spell that makes nothing stays asked for", () => {
    const make = (name, xp, inputs, outputs) => ({ ...spell(name, 7, xp, inputs, { cast: "item", on: inputs[0].name, spellbook: "normal" }), kind: "spell", outputs });
    const w = World.fake({ methods: { magic: [...rows, make("Ring of recoil", 17.5, [rune("Sapphire ring"), rune("Cosmic rune"), rune("Water rune")], ["Ring of recoil"]), make("Low Level Alchemy", 31, [rune("Nature rune"), rune("Fire rune", 3)], []), make("Ensouled imp head", 286, [rune("Ensouled imp head"), rune("Nature rune")], [])] }, shops });
    const go = poss => Production.next({ world: w, registry: Registry.build(w, { skills: ["magic"] }), skill: "magic", level: 30, persona: { likes: {} }, here, poss, book: "normal" });
    const step = go(bag(["Sapphire ring", 6], ["Cosmic rune", 9], ["Water rune", 9], ["Ensouled imp head", 1], ["Nature rune", 9], ["Fire rune", 90], ["Air rune", 30], ["Mind rune", 12]));
    assert.deepStrictEqual([step.do, step.method, step.casts], ["spell", "Ring of recoil", 6]);
    assert.strictEqual(go(bag(["Nature rune", 9], ["Fire rune", 90], ["Air rune", 30], ["Mind rune", 12])).spell, "Wind Strike");
});

test("the book changes at the altar: judged by the book it is on after, and an altar out of reach is left for a while", () => {
    const snap = { inventory: [], coins: 0, xp: {} }, step = { do: "book", book: "lunar", k: "book:lunar" };
    assert.strictEqual(Activity.verdict(step, snap, snap, { step, bookNow: "lunar" }).status, Activity.STATUS.SUCCESS);
    assert.strictEqual(Activity.verdict(step, snap, snap, { step, bookNow: "normal" }).status, Activity.STATUS.FAILED);
    assert.strictEqual(Activity.verdict(step, snap, snap, { step, bookNow: "normal", walk: "failed: No route" }).status, Activity.STATUS.UNREACHABLE);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step\.do === "book"[\s\S]{0,1800}places = Places\.note\(places, step\.k, result\.bookNow === step\.book, now\)/);
});
