const test = require("node:test");
const assert = require("node:assert");
const I = require("../../../src/Inventory.LivingPlayer.js");
const Q = require("../../../src/Questing.LivingPlayer.js");

const cooks = I.questItems(Q.QUESTS, k => k === "cooks_assistant");

test("every item has one class: tools, gear, quest items, food, coins, products, valuables, junk", () => {
    const ctx = { questItems: cooks, price: n => ({ "Uncut sapphire": 1500, "Iron dagger": 30 })[n] ?? null };
    const c = n => I.classify(n, ctx);
    assert.deepStrictEqual(["Bronze axe", "Small fishing net", "Tinderbox", "Bucket"].map(c), ["tool", "tool", "tool", "tool"]);
    assert.deepStrictEqual(["Bronze sword", "Iron full helm", "Iron dagger"].map(c), ["gear", "gear", "gear"]);
    assert.deepStrictEqual(["Egg", "Bucket of milk", "Pot of flour"].map(c), ["quest", "quest", "quest"], "an open quest's items");
    assert.deepStrictEqual(["Shrimps", "Coins", "Logs", "Copper ore", "Uncut sapphire", "Burnt fish"].map(c), ["food", "coins", "product", "product", "valuable", "junk"]);
    assert.strictEqual(I.classify("Egg", { questItems: new Set() }), "product", "no open quest: an egg is a product");
    assert.strictEqual(I.classify("Raw shrimps", {}), "product");
    assert.strictEqual(I.classify("Raw shrimps", { cooking: true }), "food");
});

test("guard: no step drops or sells a quest item, a tool or worn gear; valuables are never dropped; banking keeps what it uses", () => {
    const ctx = { questItems: cooks, price: n => (n === "Uncut ruby" ? 3000 : null) };
    const drop = I.guard({ do: "drop", items: ["Egg", "Bronze axe", "Uncut ruby", "Logs", "Burnt fish", "Bronze sword"] }, ctx);
    assert.deepStrictEqual(drop.items, ["Logs", "Burnt fish"]);
    assert.strictEqual(drop.kept.length, 4);
    const sell = I.guard({ do: "sell", items: ["Egg", "Tinderbox", "Uncut ruby", "Logs"] }, ctx);
    assert.deepStrictEqual(sell.items, ["Uncut ruby", "Logs"]);
    const bank = I.guard({ do: "bank", items: ["Egg", "Bronze axe", "Coins", "Logs", "Shrimps"] }, ctx);
    assert.deepStrictEqual(bank.items, ["Logs", "Shrimps"], "tools, quest items and coins stay in the bag");
    assert.strictEqual(I.guard({ do: "drop", items: ["Egg", "Bronze axe"] }, ctx), null, "nothing left: no step");
    assert.deepStrictEqual(I.guard({ do: "gather", items: ["x"] }, ctx), { do: "gather", items: ["x"] }, "other steps pass unchanged");
});

test("readyFor: a gathering trip starts nearly empty (one tool, 27 caught); a fight keeps room for loot; no bank drops only junk", () => {
    const tools = ["Bronze axe", "Tinderbox"];
    assert.strictEqual(I.readyFor("gather", { carried: [...tools, "Coins", "Logs", "Logs"] }), null, "a few loose items are fine");
    const r = I.readyFor("gather", { carried: [...tools, "Coins", ...Array(10).fill("Copper ore"), "Shrimps", "Burnt fish"] });
    assert.deepStrictEqual([r.do, r.items], ["bank", ["Copper ore", "Shrimps", "Burnt fish"]]);
    assert.strictEqual(I.readyFor("gather", { carried: [...tools, "Egg", "Bucket of milk", "Pot of flour", "Logs", "Logs"], questItems: cooks }), null, "quest items do not count against the trip");
    const fight = I.readyFor("fight", { carried: ["Bronze sword", ...Array(10).fill("Shrimps"), ...Array(15).fill("Logs")] });
    assert.deepStrictEqual([fight.do, fight.items], ["bank", ["Logs"]], "food stays for a fight");
    const uim = I.readyFor("gather", { carried: [...tools, ...Array(6).fill("Logs"), "Burnt fish", "Egg"], bank: false, questItems: cooks });
    assert.deepStrictEqual([uim.do, uim.items], ["drop", ["Burnt fish"]], "without a bank only junk goes, never products or quest items");
});

test("a fight or a batch after another activity starts with the old load banked (live 2026-12-20: Bot 1025, logs, 1 fish a trip)", () => {
    // Ten logs and room for loot: still banked before the fight; three loose items are fine.
    const fight = I.readyFor("fight", { carried: ["Bronze sword", "Shrimps", "Shrimps", ...Array(10).fill("Logs")] });
    assert.deepStrictEqual([fight?.do, fight?.items], ["bank", ["Logs"]]);
    assert.strictEqual(I.readyFor("fight", { carried: ["Bronze sword", "Shrimps", "Logs", "Logs", "Logs"] }), null);
    // A batch withdraw clears everything loose (keepFor 0), keeping tools and quest items.
    const clear = I.readyFor("gather", { carried: ["Bronze axe", "Egg", "Shrimps", ...Array(24).fill("Logs")], keepFor: 0, questItems: cooks });
    assert.deepStrictEqual([clear?.do, clear?.items], ["bank", ["Shrimps", "Logs"]]);
});

test("quest items beyond what the quest asks for are banked; what it needs stays (Doric: 4 copper of 20 carried)", () => {
    const doric = I.questItems(Q.QUESTS, k => k === "dorics_quest");
    assert.strictEqual(I.questNeed("Copper ore", { questItems: doric }), 4);
    const carried = { "Copper ore": 20, Clay: 6 };
    const step = I.guard({ do: "bank", items: ["Copper ore", "Clay"] }, { questItems: doric, count: n => carried[n] ?? 0 });
    assert.deepStrictEqual(step.items, ["Copper ore"]);
    assert.deepStrictEqual(step.amounts, { "Copper ore": 16 });
    assert.strictEqual(I.guard({ do: "bank", items: ["Clay"] }, { questItems: doric, count: n => carried[n] ?? 0 }), null, "exactly what Doric asks for: kept");
    assert.strictEqual(I.guard({ do: "drop", items: ["Copper ore"] }, { questItems: doric, count: n => carried[n] ?? 0 }), null, "never dropped");
});

test("a buy with a full bag banks what it may first, keeping tools and quest items (live: Bot 7547 and four refusing stores)", () => {
    const carried = [...Array(24).fill("Logs"), "Bronze axe", "Egg", "Coins", "Copper ore"];
    const step = I.readyFor("buy", { carried, room: 1, questItems: cooks, count: n => carried.filter(x => x === n).length });
    assert.strictEqual(step.do, "bank");
    assert.ok(step.items.includes("Logs"));
    assert.ok(!step.items.some(n => ["Bronze axe", "Egg", "Coins"].includes(n)), JSON.stringify(step.items));
    assert.strictEqual(I.readyFor("buy", { carried: carried.slice(1), room: 1, questItems: cooks }), null, "one free slot is enough");
    // Only the slot it needs: one log banked, the other 23 kept for the knife it buys (live: Bot 1025 banked 25 logs, then chopped again).
    assert.deepStrictEqual([step.items, step.amounts], [["Logs"], { Logs: 1 }]);
});

test("the buy executor clears a full bag before shopping and ends its round on a full bag", () => {
    const src = require("./fixtures/source.cjs").source();
    // One slot for the item, and one for coins still in the bank (F9: Supplies.buySlots); those it took out stay in the bag (`cashKeep`).
    assert.match(src, /room = buySlots\(\{ cost,[\s\S]{0,200}28 - inv\.length < room \? Inventory\.readyFor\("buy"[\s\S]{0,300}cashKeep: cost/);
    assert.match(src, /cashToBank\(\{ carried: coinsHeld\(sdk\), need: Math\.max\(step\.cashKeep \?\? 0, Questing\.purseFor\(step\)\), persona \}\)/);
    assert.match(src, /if \(result\.bought\) break;\s*\/\/[^\n]*\n\s*if \(bagItems\(sdk\)\.length >= 28\) \{ result\.shop = "no room in the bag"; break; \}/);
});

test("a fight for a needed drop makes room for it first (live: Bot 5178 left each Raw beef, \"no room\")", () => {
    const carried = [...Array(26).fill("Raw shrimps"), "Bronze scimitar", "Coins"];
    const step = I.readyFor("loot", { carried, room: 1, count: n => carried.filter(x => x === n).length });
    assert.deepStrictEqual([step.do, step.items, step.amounts], ["bank", ["Raw shrimps"], { "Raw shrimps": 1 }]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step\.do === "fight" && step\.questNeeds\?\.length && inv\.length >= 28\) \{\s*const ready = Inventory\.readyFor\("loot"/);
});

test("a quest errand that collects makes room first (live: Bot 5178 \"sheared 0 wool\" with a full bag)", () => {
    const carried = [...Array(24).fill("Coal"), "Shears", "Bronze scimitar", "Coins", "Lobster"];
    const step = I.readyFor("errand", { carried, room: 20, count: n => carried.filter(x => x === n).length });
    assert.strictEqual(step.do, "bank");
    assert.ok(step.items.includes("Coal") && !step.items.includes("Shears"), JSON.stringify(step.items));
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step\.quest && step\.do !== "fight" && step\.products\?\.length && 28 - inv\.length < Math\.min\(step\.want \?\? 1, 27\)\) \{\s*const ready = Inventory\.readyFor\("errand"/);
});

test("half-made items are products: an unstrung bow is banked before a trip, not kept as gear (live 2026-12-20: Fresh 4 with 25, Lapper with 20)", () => {
    for (const n of ["Shortbow (u)", "Oak longbow (u)", "Bronze bolts (unf)"]) assert.strictEqual(I.classify(n), "product", n);
    assert.strictEqual(I.classify("Bronze sword"), "gear", "a weapon is still gear");
    const carried = ["Iron axe", "Knife", ...Array(20).fill("Shortbow (u)")];
    const ready = I.readyFor("gather", { carried });
    assert.deepStrictEqual(ready?.items, ["Shortbow (u)"], "the bows go in; the axe and knife stay");
});

test("a tool beyond the one it works with is surplus: banked or sold, one kept, never dropped (live 2026-12-20: Bot 7154 with 22 smithed bronze axes)", () => {
    const carried = ["Hammer", "Coins", ...Array(22).fill("Bronze axe"), "Fishing rod", "Bronze pickaxe", "Small fishing net", "Egg"];
    const count = n => carried.filter(x => x === n).length;
    const ready = I.readyFor("gather", { carried, count });
    assert.ok(ready?.items.includes("Bronze axe"));
    assert.strictEqual(ready.amounts["Bronze axe"], 21, "one axe stays");
    assert.ok(!ready.items.includes("Hammer") && !ready.items.includes("Fishing rod"), "single tools stay");
    assert.strictEqual(I.guard({ do: "sell", items: ["Bronze axe"] }, { count }).amounts["Bronze axe"], 21);
    assert.strictEqual(I.guard({ do: "drop", items: ["Bronze axe"] }, { count }), null, "never dropped");
    // One axe: nothing to spare.
    assert.strictEqual(I.guard({ do: "bank", items: ["Bronze axe"] }, { count: () => 1 }), null);
    // The sell step keeps what `amounts` leaves (the plugin).
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const keep = Selling\.keepBack\(step, countOf\);/);
    assert.match(src, /const carriedOf = name => countOf\(name\) > keep\[name\];/);
});

test("spare gear is loose too, and strung bows are gear: what fletching and smithing make leaves the bag (live 2026-12-20: Fresh 1 with 22 oak shields)", () => {
    for (const n of ["Oak shortbow", "Shortbow", "Willow longbow", "Oak shield"]) assert.strictEqual(I.classify(n), "gear", n);
    const carried = ["Iron axe", "Knife", ...Array(22).fill("Oak shield"), "Oak logs"];
    const ready = I.readyFor("gather", { carried, count: n => carried.filter(x => x === n).length });
    assert.ok(ready?.items.includes("Oak shield"), JSON.stringify(ready));
    assert.ok(!ready.items.includes("Iron axe") && !ready.items.includes("Knife"));
    // One worn-style piece carried alone is not pushed out before a trip.
    assert.strictEqual(I.readyFor("gather", { carried: ["Bronze sword", "Bronze axe"] }), null);
});

test("readyFor: a trip banks the tools it will not use and keeps the ones it does; unknown trip keeps every tool", () => {
    const carried = ["Bronze axe", "Bronze pickaxe", "Small fishing net", "Tinderbox", "Coins"];
    const fish = I.readyFor("gather", { carried, using: ["Small fishing net"] });
    assert.deepStrictEqual(fish.items.sort(), ["Bronze axe", "Bronze pickaxe", "Tinderbox"], "banks the axe, pickaxe and tinderbox");
    // The plugin guards the returned step again: the step carries what the trip uses, so the second guard keeps it.
    assert.deepStrictEqual(I.guard(fish, {}).items.sort(), ["Bronze axe", "Bronze pickaxe", "Tinderbox"]);
    const fight = I.readyFor("fight", { carried, using: [] });
    assert.ok(fight.items.includes("Small fishing net") && fight.items.includes("Bronze axe"), "a fighter banks its tools");
    assert.strictEqual(I.readyFor("gather", { carried }), null, "no known trip: tools stay");
    assert.strictEqual(I.guard({ do: "bank", items: ["Bronze axe"] }, {}), null, "a plain bank keeps tools");
});

test("readyFor: a quest item past what the quest needs makes room; what it needs stays (Bot 7154, Doric's copper, 2026-12-20)", () => {
    const { readyFor } = require("../../../src/Inventory.LivingPlayer.js");
    const carried = ["Coins", "Bronze pickaxe", ...Array(6).fill("Clay"), ...Array(20).fill("Copper ore")];
    const questItems = new Map([["clay", 6], ["copper ore", 4]]);
    const step = readyFor("buy", { carried, room: 1, questItems });
    assert.equal(step?.do, "bank");
    assert.deepStrictEqual(step.items, ["Copper ore"]);
    assert.ok(step.amounts["Copper ore"] >= 1 && step.amounts["Copper ore"] <= 16, JSON.stringify(step.amounts));
    // Exactly what the quest needs: nothing loose, no room to make.
    assert.equal(readyFor("buy", { carried: ["Coins", "Bronze pickaxe", ...Array(6).fill("Clay"), ...Array(4).fill("Copper ore"), ...Array(16).fill("Clay")], room: 1, questItems: new Map([["clay", 22], ["copper ore", 4]]) }), null);
});

// Audit 2026-12-22: Quest 10 took a Plank out for Getting Ahead, then banked that Plank to make room for the Steel nails, and round
// again. What it just took out stays: room comes from the rest of the bag.
test("making room to take something out never banks what it just took out", () => {
    const { readyFor } = require("../../../src/Inventory.LivingPlayer.js");
    const carried = [...Array(20).fill("Plank"), ...Array(8).fill("Bones")];
    const step = readyFor("buy", { carried, room: 1, keep: ["Plank"], count: n => carried.filter(x => x === n).length });
    assert.ok(step, "something else goes");
    assert.ok(!step.items.some(n => /plank/i.test(n)), JSON.stringify(step.items));
});

test("what a quest handed over stays in the bag while a quest is open (Demon Slayer: Rovin's key was banked, and he was asked for it again for an hour)", () => {
    const Inv = require("../../../src/Inventory.LivingPlayer.js");
    const item = { "Silverlight key": { value: 100, actions: [null, null, null, null, "Destroy"] }, "Notes": { value: 0, actions: [null, "Drop"] }, "Barrows gloves": { value: 0, actions: ["Wear"] }, Logs: { value: 40, actions: [] } };
    const handout = Inv.handouts(["Silverlight key", "Notes", "Barrows gloves", "Logs"], n => item[n], { demon_slayer: { tries: 3 } });
    assert.deepStrictEqual([...handout], ["silverlight key", "notes"], "the key as the live item data has it: worth 100, Destroy instead of Drop");
    const carried = ["Silverlight key", ...Array(27).fill("Logs")], ctx = { handout, count: n => carried.filter(x => x === n).length };
    assert.strictEqual(Inv.classify("Silverlight key", ctx), "quest");
    assert.strictEqual(Inv.guard({ do: "bank", items: ["Silverlight key"] }, ctx), null);
    assert.deepStrictEqual(Inv.guard({ do: "bank", items: ["Silverlight key", "Logs"] }, ctx).items, ["Logs"]);
    assert.deepStrictEqual(Inv.readyFor("gather", { carried, ...ctx }).items, ["Logs"]);
    assert.strictEqual(Inv.handouts(["Silverlight key"], n => item[n], { demon_slayer: { done: 5 } }).size, 0, "no quest open: tidied away as before");
});

// Live 2026-12-24: Legends' Quest needs 28 things in all, and its Papyrus had no slot ("inventory full?" 265 times).
test("a full bag of quest items gives up one the step does not use now, for what it takes out", () => {
    const { roomToTake, guard, itemsFor } = require("../../../src/Inventory.LivingPlayer.js");
    const now = ["Radimus notes", "Charcoal", "Papyrus"], later = Array.from({ length: 26 }, (_, i) => "Relic " + i);
    const carried = ["Radimus notes", "Charcoal", ...later], count = n => carried.filter(c => c === n).length;
    const set = names => new Map(names.map(n => [n.toLowerCase(), 1]));
    const ctx = { carried, room: 1, bank: true, count, questItems: set([...now, ...later]), yielding: set(now) };
    const step = roomToTake(ctx);
    assert.equal(step?.do, "bank");
    assert.equal(step.items.length, 1);
    assert.match(step.items[0], /^Relic/);
    assert.ok(guard(step, { ...ctx, questItems: itemsFor(step, ctx) }), "and the last check lets it through");
    assert.equal(roomToTake({ ...ctx, yielding: set([...now, ...later]) }), null, "all of it in use");
    assert.match(require("./fixtures/source.cjs").source(), /withdrawing\.length && inv\.length >= 28\) \{\s+const ready = Inventory\.roomToTake\(/);
});
