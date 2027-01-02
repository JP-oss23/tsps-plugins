"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const S = require("../../../src/Smithing.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const { verdict, snapshot, STATUS } = require("../../../src/Activity.LivingPlayer.js");
const W = require("../../../src/World.LivingPlayer.js").fake(require("./fixtures/world.json"));

const smith = { aspiration: "maxing", patience: 50, thrift: 50, likes: { smithing: 1 } };
const lumbridge = { x: 3222, y: 3218, z: 0 };
const rules = Account.policy({ mode: "none", build: "main", persona: smith });
const world = ({ carried = {}, bank = {}, persona = smith, level = 1, free = 20 } = {}) => S.next({
    world: W, level, rules, persona, here: lumbridge, free,
    count: n => carried[n] ?? 0, banked: n => bank[n] ?? 0, atHand: n => (carried[n] ?? 0) > 0,
    getTool: (name) => ({ do: "buy", item: name }),
});

test("a miner who likes Smithing smelts the copper and tin pairs it carries at the nearest furnace", () => {
    const step = world({ carried: { "Copper ore": 14, "Tin ore": 14 } });
    assert.deepStrictEqual([step.do, step.bar, step.furnace.name, step.furnace.x, step.furnace.y], ["smelt", "Bronze bar", "Furnace", 3226, 3256], "Lumbridge's, as the map places it");
});

test("with bars and a hammer it smiths the best item its level and bars allow; without a hammer it gets one", () => {
    assert.deepStrictEqual([world({ carried: { "Bronze bar": 14, Hammer: 1 } }).do, world({ carried: { "Bronze bar": 14, Hammer: 1 } }).product], ["smith", "Bronze axe"]);
    assert.strictEqual(world({ carried: { "Bronze bar": 14, Hammer: 1 }, level: 7 }).product, "Bronze full helm");
    assert.strictEqual(world({ carried: { "Bronze bar": 1, Hammer: 1 }, level: 7 }).product, "Bronze knife", "one bar at 7: knives (TSPS: level 7, one bar)");
    assert.deepStrictEqual(world({ carried: { "Bronze bar": 3 } }), { do: "buy", item: "Hammer" });
    assert.strictEqual(world({ carried: { "Bronze bar": 3 }, bank: { Hammer: 1 } }).do, "withdraw");
});

test("ore of one kind only goes on mining (null); both ores in the bank are taken out in pairs", () => {
    assert.strictEqual(world({ carried: { "Copper ore": 26 } }), null);
    const take = world({ bank: { "Copper ore": 26, "Tin ore": 30 }, free: 26 });
    assert.deepStrictEqual([take.do, take.amounts], ["withdraw", { "Copper ore": 13, "Tin ore": 13 }]);
});

test("one who dislikes Smithing, or whose build does not train it, never smelts", () => {
    assert.strictEqual(world({ carried: { "Copper ore": 5, "Tin ore": 5 }, persona: { ...smith, likes: { smithing: -1 } } }), null);
    const pure = Account.policy({ mode: "none", build: "specialist", persona: { ...smith, specialty: "fishing" } });
    assert.strictEqual(S.wantsToSmith({ rules: pure, persona: smith }), false);
});

test("smelting and smithing are judged by what was made and Smithing XP", () => {
    const before = snapshot({ inventory: [{ name: "Copper ore" }, { name: "Tin ore" }], skills: [{ name: "Smithing", experience: 0 }] });
    const after = snapshot({ inventory: [{ name: "Bronze bar" }], skills: [{ name: "Smithing", experience: 6 }] });
    assert.strictEqual(verdict({ do: "smelt", products: ["Bronze bar"] }, before, after, { furnaceAt: {} }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict({ do: "smelt", products: ["Bronze bar"] }, before, before, { furnaceAt: {}, smelt: "no menu" }).status, STATUS.FAILED);
    assert.strictEqual(verdict({ do: "smelt", products: ["Bronze bar"] }, before, before, {}).status, STATUS.UNREACHABLE);
});

test("a tool in use is never a product to bank: the woodcutter keeps its Bronze axe, the smith its hammer", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    assert.strictEqual(G.isProduct(W, "Bronze axe"), false);
    assert.strictEqual(G.isProduct(W, "Bronze pickaxe"), false);
    assert.strictEqual(G.isProduct(W, "Hammer"), false);
    assert.strictEqual(G.isProduct(W, "Bronze dagger"), true);
    assert.strictEqual(G.isProduct(W, "Logs"), true);
});

test("what it smelts and smiths is TSPS's: iron ore alone makes an iron bar; a steel bar wants coal", () => {
    assert.strictEqual(world({ carried: { "Iron ore": 5 }, level: 15 }).bar, "Iron bar");
    assert.strictEqual(world({ carried: { "Iron ore": 5 }, level: 14 }), null, "iron needs Smithing 15");
    assert.strictEqual(world({ carried: { "Iron ore": 5, Coal: 10 }, level: 30 }).bar, "Steel bar");
    assert.strictEqual(world({ carried: { "Iron bar": 3, Hammer: 1 }, level: 15 }).bar, "Iron bar");
});

test("smelt and smith pick the furnace or anvil by its route and carried coins, not as the crow flies (live: the Al Kharid toll)", () => {
    const src = require("./fixtures/source.cjs").source();
    const branch = src.slice(src.indexOf('} else if (step.do === "smelt" || step.do === "smith")'), src.indexOf('} else if (step.do === "make")'));
    assert.match(branch, /Smithing\.nearest\(world, step\.do === "smelt" \? "Furnace" : "Anvil"/);
    assert.match(branch, /const place = \(chosen && \(await byRoute\(plan, \[chosen\], poss\.coins\.carried\)\)\[0\]\) \?\? /, "the decided one first, when its route is fine");
    assert.match(branch, /await nearestByRoute\(plan, options\.filter\(o => o\.k !== chosen\?\.k\), poss\.coins\.carried\)/);
    assert.ok(branch.indexOf("nearestByRoute") < branch.indexOf("walkTile("), "chosen before it walks");
});

test("at a furnace or anvil the game cannot reach (Doric's, indoors), it walks to it once (the planner opens doors) and uses it again", () => {
    const src = require("./fixtures/source.cjs").source();
    const branch = src.slice(src.indexOf('} else if (step.do === "smelt" || step.do === "smith")'), src.indexOf('} else if (step.do === "make")'));
    assert.match(branch, /const start = held\(input\), since = lastSerial\(sdk\)/);
    assert.match(branch, /!approached && cannotReach\(sdk, since\)\) \{\n\s+approached = true;\n\s+log\.push\("could not reach it: " \+ \(\(await approach\(/);
    assert.match(branch, /if \(approached \|\| !cannotReach\(sdk, since\)\) break;/, "a smelt use that could not reach is not the end");
});

test("a furnace or anvil the map marks with a quest (Doric's anvils) is skipped until that quest is done", () => {
    const S = require("../../../src/Smithing.LivingPlayer.js");
    const world = { sites: () => [
        { name: "Anvil", x: 2950, y: 3451, z: 0, quests: ["Doric's Quest"] },
        { name: "Anvil", x: 3188, y: 3426, z: 0 },
    ] };
    const here = { x: 2950, y: 3448, z: 0 };
    assert.deepStrictEqual(S.nearest(world, "Anvil", here, {}, 0, "anvil", () => false).map(a => a.x), [3188]);
    assert.deepStrictEqual(S.nearest(world, "Anvil", here, {}, 0, "anvil", q => q === "Doric's Quest").map(a => a.x), [2950, 3188]);
    // Not told: as before (every site).
    assert.strictEqual(S.nearest(world, "Anvil", here, {}, 0, "anvil").length, 2);
});

test("a pinned method is that product or its bar, never the best other (live 2026-12-18: a probe pinned to Bronze dagger smithed Bronze axes)", () => {
    const pinned = (pin, o = {}) => S.next({ world: W, pin, level: o.level ?? 1, rules, persona: smith, here: lumbridge, free: 20,
        count: n => (o.carried ?? {})[n] ?? 0, banked: n => (o.bank ?? {})[n] ?? 0, atHand: n => ((o.carried ?? {})[n] ?? 0) > 0, getTool: name => ({ do: "buy", item: name }) });
    assert.strictEqual(pinned("Bronze dagger", { carried: { "Bronze bar": 14, Hammer: 1 } }).product, "Bronze dagger");
    // Ore only: the pinned product's bar is smelted, not another.
    assert.strictEqual(pinned("Bronze dagger", { carried: { "Copper ore": 5, "Tin ore": 5, "Iron ore": 5 }, level: 15 }).bar, "Bronze bar");
    assert.strictEqual(pinned("Iron bar", { carried: { "Copper ore": 5, "Tin ore": 5, "Iron ore": 5 }, level: 15 }).bar, "Iron bar");
    // A pinned bar is smelted even with bars to smith carried.
    assert.strictEqual(pinned("Bronze bar", { carried: { "Copper ore": 5, "Tin ore": 5, "Iron bar": 5, Hammer: 1 }, level: 15 }).do, "smelt");
});

test("ore is smelted by the batch: two ores while it can still mine go on mining; a full bag, eight bars' worth or no way to mine more smelts", () => {
    const pair = { "Copper ore": 1, "Tin ore": 1 };
    const ask = (carried, more) => S.next({ world: W, level: 1, rules, persona: smith, here: lumbridge, free: 20, more,
        count: n => carried[n] ?? 0, banked: () => 0, atHand: n => (carried[n] ?? 0) > 0, getTool: name => ({ do: "buy", item: name }) });
    assert.strictEqual(ask(pair, true), null, "one bar's worth is not a trip to the furnace");
    assert.strictEqual(ask({ "Copper ore": 7, "Tin ore": 7 }, true), null);
    assert.strictEqual(ask({ "Copper ore": 8, "Tin ore": 8 }, true).do, "smelt", "a batch");
    assert.strictEqual(ask(pair, false).do, "smelt", "bag full or no pickaxe: what it has");
    assert.strictEqual(S.MIN_BATCH, 8);
});

// 25 December: "Chain", asked for by name, was the first piece on the grid with chain in its name: a Steel Chainbody, seven levels too high.
test("a piece on the anvil is the one of that very name, and only failing that one that has it in its name", async () => {
    const anvil = grid => { const asked = []; return fakeSdk({ asked, smithAtAnvil: async want => { asked.push(want); const re = want instanceof RegExp ? want : new RegExp(want, "i"), hit = grid.find(n => re.test(n)); return hit ? { success: true, product: hit } : { success: false, reason: "no_product", message: "No " + want }; } }); };
    assert.equal((await S.strike({ actions: anvil(["Steel chainbody", "Chain"]), product: "Chain", bar: "Steel bar" })).product, "Chain");
    assert.equal((await S.strike({ actions: anvil(["Steel Chainbody"]), product: "Steel chainbody", bar: "Steel bar" })).product, "Steel Chainbody");
    assert.equal((await S.strike({ actions: anvil(["Bronze dart tip"]), product: "Dart tip", bar: "Bronze bar" })).product, "Bronze dart tip");
    const hard = fakeSdk({ n: 0, smithAtAnvil: async () => { hard.n++; return { success: false, reason: "not_smithed" }; } });
    await S.strike({ actions: hard, product: "Chain", bar: "Steel bar" });
    assert.equal(hard.n, 1, "any other refusal is not a matter of names");
    assert.match(require("./fixtures/source.cjs").source(), /await Smithing\.strike\(\{ actions, product: step\.product, bar: input \}\)/);
});
