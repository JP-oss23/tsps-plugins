"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const G = require("../../../src/Gathering.LivingPlayer.js");
test("stock sales without a gathering haul cannot crash or create phantom hauls", () => {
    for (const result of [{ sold: 0 }, { pending: true }, { sold: 20 }]) {
        assert.strictEqual(G.haulAfter(null, { do: "ge-sell", stockTrip: true }, result), null);
        assert.strictEqual(G.haulAfter(null, { do: "ge-sell" }, result), null);
    }
    const haul = { key: "iron", products: ["Iron ore"] };
    assert.equal(G.haulAfter(haul, { do: "ge-sell", haul: "iron" }, { sold: 0 }).tries, 1);
});

test("a nearby spot needs the requested tool, option, floor and walking access", () => {
    const spots = [1,2,3,4,5].map(index => ({ index, name: "Fishing spot", distance: index,
        options: [index === 1 ? "Cage" : "Net"], z: index === 2 ? 1 : 0 }));
    const sdk = fakeSdk({ self: () => 0, location: () => ({ z: 0 }), getNearbyNpcs: () => spots,
        npcsNear: () => spots, index: h => h.index, fishingOption: (h, tool) => h.index !== 3 && tool === "NET" ? 1 : 0,
        canReachEntity: (_, h) => h.index !== 4, getNearbyLocs: () => spots, canReachObject: (_, o) => o.index === 4 });
    assert.equal(G.usableTarget(sdk, /spot/, "Net", true, "NET"), spots[4]);
    assert.equal(G.usableTarget(sdk, /spot/, "Net", true, "HARPOON"), null);
    assert.equal(G.usableTarget(sdk, /spot/, "Net", false), spots[3]);
});

const Account = require("../../../src/Account.LivingPlayer.js");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
const Acquire = require("../../../src/data/economy/Acquire.LivingPlayer.js");
const { verdict, snapshot, STATUS } = require("../../../src/Activity.LivingPlayer.js");
// What the player SDK answers on TSPS (scripts/living-world-fixture.cjs): the skill catalogue, the map's trees and rocks, item ids.
const world = require("../../../src/World.LivingPlayer.js").fake(require("./fixtures/world.json"));

const Registry = require("../../../src/Registry.LivingPlayer.js");
const GATHERERS = Registry.activities(Registry.forWorld(world), { capabilities: ["gather", "fish"] }), ALL = Registry.activities(Registry.forWorld(world));
const persona = { aspiration: "maxing", patience: 50, thrift: 50, likes: {} };
const lumbridge = { x: 3222, y: 3218, z: 0 };
const base = (skill, inv, extra = {}) => ({ world, skill, level: 1, poss: possessions({ inventory: inv }), persona, acquire: Acquire, here: lumbridge, ...extra });

test("an unreachable pickaxe seller does not rule out a permitted nearby spawn", () => {
    const acquire = { plan: () => ({ route: { via: "shop", keepers: ["Smith"] },
        alternatives: [{ via: "spawn", at: [[3223,3218,0]] }] }) };
    const step = G.next(base("mining", [], { failed: () => true, acquire }));
    assert.equal(step.do, "fetch");
    assert.match(step.item, /pickaxe/i);
});

test("rod fishing spot keys follow the SDK tool catalogue, independently of menu wording", () => {
    const { FISHING } = require("../../../src/Life.LivingPlayer.js");
    for (const m of FISHING) assert.equal(m.spot, m.spotTool.toLowerCase());
    assert.equal(FISHING.find(m => m.option === "Lure").spot, "fly_fishing_rod");
    assert.equal(FISHING.find(m => m.option === "Bait").spot, "fishing_rod");
});

test("with an axe it chops normal trees near Lumbridge; at 15 it chops oaks", () => {
    const step = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }]));
    assert.deepStrictEqual([step.do, step.target, step.option], ["gather", "Tree", "Chop down"]);
    assert.strictEqual(G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }], { level: 15 })).target, "Oak tree");
});

test("without an axe it gets one: from the bank first, else a shop or spawn the economy knows", () => {
    const fromBank = G.next({ ...base("woodcutting", []), poss: possessions({ inventory: [], bankOpen: true, bank: [{ name: "Bronze axe", count: 1 }] }) });
    assert.deepStrictEqual([fromBank.do, fromBank.from], ["withdraw", "bank"]);
    const buy = G.next(base("woodcutting", [{ name: "Coins", amount: 100 }]));
    assert.ok(["buy", "fetch"].includes(buy.do), buy.do);
    assert.strictEqual(buy.item, "Bronze axe");
});

test("mining balances copper and tin for bronze", () => {
    const tool = { name: "Bronze pickaxe", amount: 1 };
    assert.strictEqual(G.next(base("mining", [tool, { name: "Copper ore", amount: 3 }])).target, "Tin rocks");
    assert.strictEqual(G.next(base("mining", [tool, { name: "Tin ore", amount: 3 }])).target, "Copper rocks");
});

test("a full load of logs is banked by a keeper and sold at a general store by a wealth main", () => {
    const axe = [{ name: "Bronze axe", amount: 1 }];
    const iron = G.next(base("woodcutting", axe, { full: true, items: ["Logs"], policy: Account.policy({ mode: "ironman", build: "main", persona }) }));
    assert.strictEqual(iron.do, "bank");
    const wealth = G.next(base("woodcutting", axe, { full: true, items: ["Logs"], policy: Account.policy({ mode: "none", build: "wealth", persona: { ...persona, aspiration: "wealth" } }) }));
    assert.deepStrictEqual([wealth.do, wealth.general], ["sell", true]);
});

test("a skiller still gathers; a pure does too (no combat XP involved)", () => {
    const axe = [{ name: "Bronze axe", amount: 1 }];
    assert.strictEqual(G.next(base("woodcutting", axe, { policy: Account.policy({ mode: "none", build: "skiller", persona }) })).do, "gather");
});

test("a woodcutting trip keeps the tinderbox and the knife with the axe (live 2026-12-20: Mid 4 banked and withdrew its Tinderbox in turn)", () => {
    const I = require("../../../src/Inventory.LivingPlayer.js");
    const step = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }], { policy: Account.policy({ mode: "none", build: "skiller", persona }) }));
    assert.strictEqual(step.do, "gather");
    assert.ok(step.using.includes("Tinderbox") && step.using.includes("Knife"), JSON.stringify(step.using));
    const ready = I.readyFor("gather", { carried: ["Bronze axe", "Tinderbox", "Bronze pickaxe"], using: step.using });
    assert.deepStrictEqual(ready.items, ["Bronze pickaxe"], "the pickaxe goes, the tinderbox stays");
});

test("the activity follows the character's likes, and a recent give-up moves it on", () => {
    assert.strictEqual(G.choose({ activities: GATHERERS, persona: { ...persona, likes: {} } }), "fishing");
    assert.strictEqual(G.choose({ activities: GATHERERS, persona: { ...persona, likes: { mining: 1 } } }), "mining");
    assert.strictEqual(G.choose({ activities: GATHERERS, persona: { ...persona, likes: { fishing: -1 } } }), "woodcutting");
    assert.strictEqual(G.choose({ activities: GATHERERS, persona: { ...persona, likes: { mining: 1 } }, abandoned: s => s === "mining" }), "fishing");
});

test("gathering is judged by logs in the inventory, not by the click", () => {
    const step = { do: "gather", skill: "woodcutting", method: "tree", products: ["Logs"], area: { name: "x" } };
    const before = snapshot({ inventory: [{ name: "Bronze axe", amount: 1 }] });
    assert.strictEqual(verdict(step, before, before, { walk: "ok" }).status, STATUS.FAILED);
    const after = snapshot({ inventory: [{ name: "Bronze axe", amount: 1 }, { name: "Logs", amount: 1 }, { name: "Logs", amount: 1 }] });
    assert.strictEqual(verdict(step, before, after, { walk: "ok" }).status, STATUS.IN_PROGRESS);
});

test("a woodcutter who likes Firemaking burns a full load of logs when it has a tinderbox", () => {
    const fm = { ...persona, likes: { firemaking: 1 } };
    const inv = [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }];
    const step = G.next(base("woodcutting", inv, { persona: fm, full: true, items: ["Logs"], levels: { firemaking: 1 } }));
    assert.deepStrictEqual([step.do, step.logs], ["burn", ["Logs"]]);
    // Oak logs need Firemaking 15: at 1 it keeps them (banks or sells) instead.
    const oak = G.next(base("woodcutting", inv, { persona: fm, full: true, items: ["Oak logs"], levels: { firemaking: 1 } }));
    assert.notStrictEqual(oak.do, "burn");
});

test("without a tinderbox it gets one first, the way it gets any tool; one who dislikes Firemaking never burns", () => {
    const fm = { ...persona, likes: { firemaking: 1 } };
    const step = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }, { name: "Coins", amount: 10 }], { persona: fm, full: true, items: ["Logs"], levels: { firemaking: 1 } }));
    assert.ok(["buy", "fetch", "withdraw"].includes(step.do), step.do);
    assert.strictEqual(step.item ?? step.items?.[0], "Tinderbox");
    const no = { ...persona, likes: { firemaking: -1 } };
    const kept = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }], { persona: no, full: true, items: ["Logs"], levels: { firemaking: 1 } }));
    assert.notStrictEqual(kept.do, "burn");
});

test("burning is judged by logs gone and Firemaking XP, not by the click", () => {
    const before = snapshot({ inventory: [{ name: "Tinderbox" }, ...Array(5).fill({ name: "Logs" })], skills: [{ name: "Firemaking", experience: 0 }] });
    const after = snapshot({ inventory: [{ name: "Tinderbox" }, { name: "Logs" }], skills: [{ name: "Firemaking", experience: 160 }] });
    const step = { do: "burn", logs: ["Logs"] };
    assert.strictEqual(verdict(step, before, after, {}).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, before, before, { burn: ["cannot light here"] }).status, STATUS.FAILED);
});

test("a woodcutter who likes Fletching cuts its logs with a knife into what its level allows", () => {
    const fl = { ...persona, likes: { fletching: 1 } };
    const inv = [{ name: "Bronze axe", amount: 1 }, { name: "Knife", amount: 1 }];
    const step = G.next(base("woodcutting", inv, { persona: fl, full: true, items: ["Logs"], levels: { fletching: 1 } }));
    assert.deepStrictEqual([step.do, step.log, step.product], ["fletch", "Logs", "Arrow shaft"]);
    assert.strictEqual(G.next(base("woodcutting", inv, { persona: fl, full: true, items: ["Logs"], levels: { fletching: 10 } })).product, "Longbow (u)");
    const noKnife = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }, { name: "Coins", amount: 10 }], { persona: fl, full: true, items: ["Logs"], levels: { fletching: 1 } }));
    assert.strictEqual(noKnife.item ?? noKnife.items?.[0], "Knife");
    assert.strictEqual(G.isProduct(world, "Longbow (u)"), true);
    assert.strictEqual(G.isProduct(world, "Knife"), false);
});

test("liking both, it does the one it likes more; equal likes, the skill it is lower in", () => {
    const both = { ...persona, likes: { fletching: 1, firemaking: 1 } };
    const inv = [{ name: "Bronze axe", amount: 1 }, { name: "Knife", amount: 1 }, { name: "Tinderbox", amount: 1 }];
    assert.strictEqual(G.next(base("woodcutting", inv, { persona: both, full: true, items: ["Logs"], levels: { fletching: 5, firemaking: 1 } })).do, "burn");
    assert.strictEqual(G.next(base("woodcutting", inv, { persona: both, full: true, items: ["Logs"], levels: { fletching: 1, firemaking: 5 } })).do, "fletch");
});

test("motives: each character picks its activity for its own reasons, and says why", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const A = require("../../../src/Account.LivingPlayer.js");
    const base = { aspiration: "maxing", patience: 50, thrift: 50, likes: {} };
    const rules = p => A.policy({ mode: "none", build: "main", persona: p });
    // A competitive, bold character with no particular likes fights; a neutral one does not (nobody fights by default).
    const fighter = { ...base, aspiration: "specialist", competitiveness: 80, risk: 80 };
    const f = G.motives({ activities: ALL, persona: fighter, policy: rules(fighter), levels: { fishing: 5, woodcutting: 5, mining: 5, attack: 1 } });
    assert.strictEqual(f.activity, "combat");
    assert.ok(f.why.includes("wants to prove itself"));
    assert.notStrictEqual(G.motives({ activities: ALL, persona: base, policy: rules(base), levels: { fishing: 5, woodcutting: 5, mining: 5, attack: 5, strength: 5, defence: 5 } }).activity, "combat");
    // Maxing trains its weakest skill; wealth picks something that earns.
    // Skills the chooser offers since every executor is in it (2026-12-20) are levelled too, or the missing one is the weakest.
    // Slayer too (its task row is in the fixture since 2026-12-21).
    const m = G.motives({ activities: ALL, persona: base, policy: rules(base), levels: { fishing: 20, woodcutting: 3, prayer: 20, crafting: 20, thieving: 20, runecrafting: 20, slayer: 20, mining: 15, attack: 10, strength: 10, defence: 10, cooking: 20, firemaking: 20, smithing: 20, fletching: 20, herblore: 20, agility: 20, magic: 20, thieving: 20 } });
    assert.deepStrictEqual([m.activity, m.why.includes("its weakest skill")], ["woodcutting", true]);
    // Agility is in the chooser (live 2026-12-18): at level 1 it is the weakest skill, and a maxing character trains it.
    assert.strictEqual(G.motives({ activities: ALL, persona: base, policy: rules(base), levels: { fishing: 20, woodcutting: 20, mining: 15, attack: 10, strength: 10, defence: 10, cooking: 20, firemaking: 20, smithing: 20, fletching: 20, herblore: 20, magic: 20, thieving: 20, prayer: 20, crafting: 20, runecrafting: 20, slayer: 20 } }).activity, "agility");
    // Magic is in the chooser once the SDK lists spells' runes (TSPS #8315): at level 1 it is the weakest skill, and maxing trains it.
    assert.strictEqual(G.motives({ activities: ALL, persona: base, policy: rules(base), levels: { fishing: 20, woodcutting: 20, mining: 15, attack: 10, strength: 10, defence: 10, cooking: 20, firemaking: 20, smithing: 20, fletching: 20, herblore: 20, agility: 20, thieving: 20, prayer: 20, crafting: 20, runecrafting: 20, slayer: 20 } }).activity, "magic");
    // Thieving is in the chooser once the SDK lists the stalls (TSPS #8534): at level 1 it is the weakest skill, and maxing trains it.
    assert.strictEqual(G.motives({ activities: ALL, persona: base, policy: rules(base), levels: { fishing: 20, woodcutting: 20, mining: 15, attack: 10, strength: 10, defence: 10, cooking: 20, firemaking: 20, smithing: 20, fletching: 20, herblore: 20, agility: 20, magic: 20, prayer: 20, crafting: 20, runecrafting: 20, slayer: 20 } }).activity, "thieving");
    const rich = { ...base, aspiration: "wealth" };
    assert.ok(["fishing", "woodcutting", "mining"].includes(G.motives({ activities: ALL, persona: rich, policy: rules(rich) }).activity));
    // Memory: it keeps failing at what it likes, so something else wins; every monster beating it puts it off combat.
    const liker = { ...base, aspiration: "specialist", likes: { mining: 1, fishing: 1 } };
    assert.strictEqual(G.motives({ activities: ALL, persona: liker, policy: rules(liker) }).activity, "fishing");
    assert.strictEqual(G.motives({ activities: ALL, persona: liker, policy: rules(liker), stats: { "fish:net": { attempts: 6, success: 0, progress: 0 } } }).activity, "mining");
    assert.notStrictEqual(G.motives({ activities: ALL, persona: fighter, policy: rules(fighter), monstersHard: true, levels: { fishing: 5, woodcutting: 5, mining: 5 } }).activity, "combat");
});

test("production chosen for its own sake (focus): firemaking burns, fletching cuts, whatever it usually likes", () => {
    const plain = { ...persona, likes: {} };
    const inv = [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }, { name: "Knife", amount: 1 }];
    const burn = G.next(base("woodcutting", inv, { persona: plain, focus: "firemaking", full: true, items: ["Logs"], levels: { firemaking: 1, fletching: 1 } }));
    assert.strictEqual(burn.do, "burn");
    const cut = G.next(base("woodcutting", inv, { persona: plain, focus: "fletching", full: true, items: ["Logs"], levels: { firemaking: 1, fletching: 1 } }));
    assert.strictEqual(cut.do, "fletch");
    assert.deepStrictEqual(G.feeds(world), { firemaking: "woodcutting", fletching: "woodcutting", smithing: "mining" });
});

test("cutting for Fletching or Firemaking chops trees whose logs it can use at its level", () => {
    assert.strictEqual(G.methodFor(world, "woodcutting", 30, null, { focus: "fletching", levels: { fletching: 1 } }).name, "normal tree");
    assert.strictEqual(G.methodFor(world, "woodcutting", 30, null, { focus: "fletching", levels: { fletching: 20 } }).name, "oak");
    assert.strictEqual(G.methodFor(world, "woodcutting", 30, null).name, "willow", "at 30 the best tree is a willow");
});

test("motives: everything given up lately means try again, not 'nothing allowed'; the exclusions are reported", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const A = require("../../../src/Account.LivingPlayer.js");
    const p = { aspiration: "maxing", likes: { mining: 1 } };
    const all = G.motives({ activities: ALL, persona: p, policy: A.policy({ mode: "none", build: "main", persona: p }), abandoned: () => true });
    assert.strictEqual(all.activity, "mining");
    assert.match(all.why[0], /tries again/);
    const some = G.motives({ activities: ALL, persona: p, policy: A.policy({ mode: "none", build: "main", persona: p }), abandoned: s => s === "mining" });
    assert.notStrictEqual(some.activity, "mining");
    assert.deepStrictEqual(some.excluded, ["mining"]);
});

test("chosen for Firemaking with no tinderbox to be had: it says so (and earns coins), rather than bank its logs", () => {
    const plain = { ...persona, likes: {} };
    const step = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }], { persona: plain, focus: "firemaking", full: true, items: ["Logs"], levels: { firemaking: 1 }, acquire: null }));
    assert.ok(step.do === "idle" ? /Tinderbox/.test(step.why) : ["buy", "fetch", "withdraw"].includes(step.do), JSON.stringify(step));
});

test("earning coins (forCoins): with a tool it holds it gathers and sells every load; never burns, smiths or banks; without one it cannot", () => {
    const fm = { ...persona, likes: { ...persona.likes, firemaking: 3, smithing: 3 } };
    const logs = Array.from({ length: 27 }, () => ({ name: "Logs", count: 1 }));
    const full = G.next({ ...base("woodcutting", [{ name: "Bronze axe", count: 1 }, { name: "Tinderbox", count: 1 }, ...logs]), persona: fm, full: true, items: ["Logs"], forCoins: true, levels: { firemaking: 50 } });
    assert.strictEqual(full.do, "sell");
    assert.strictEqual(full.general, true);
    const cut = G.next({ ...base("woodcutting", [{ name: "Bronze axe", count: 1 }]), persona: fm, forCoins: true });
    assert.strictEqual(cut.do, "gather");
    const mine = G.next({ ...base("mining", [{ name: "Bronze pickaxe", count: 1 }, { name: "Copper ore", count: 5 }, { name: "Tin ore", count: 5 }]), persona: fm, forCoins: true, levels: { smithing: 10 } });
    assert.strictEqual(mine.do, "gather");
    const none = G.next({ ...base("mining", []), forCoins: true });
    assert.strictEqual(none.do, "idle");
});

test("on a castle roof it gathers at the trees below, not at a rooftop tree across the map (a floor counts as 30 tiles)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const here = { x: 3209, y: 3220, z: 2 };
    const picked = W.byFloor([{ name: "Tree", x: 3360, y: 2996, z: 2 }, { name: "Tree", x: 3200, y: 3240, z: 0 }], here);
    assert.deepStrictEqual([picked[0].x, picked[0].z], [3200, 0]);
    const upstairs = W.byFloor([{ name: "Anvil", x: 3210, y: 3221, z: 2 }, { name: "Anvil", x: 3200, y: 3240, z: 0 }], here);
    assert.strictEqual(upstairs[0].z, 2, "a station beside it on its floor still comes first");
});

test("chopping for Firemaking or Fletching gets the tinderbox or knife before the first log (live: Bot 7547's full bag and no room to buy one)", () => {
    const plain = { ...persona, likes: {} };
    const axeOnly = [{ name: "Bronze axe", amount: 1 }];
    for (const [focus, tool] of [["firemaking", "Tinderbox"], ["fletching", "Knife"]]) {
        const poss = possessions({ inventory: axeOnly, bankOpen: true, bank: [{ name: tool, amount: 1 }] });
        const step = G.next(base("woodcutting", axeOnly, { poss, persona: plain, focus, full: false, items: [], levels: { firemaking: 1, fletching: 1 } }));
        assert.deepStrictEqual([step.do, step.items, step.forMethod], ["withdraw", [tool], focus]);
    }
    const plainWood = G.next(base("woodcutting", axeOnly, { persona: plain, focus: null, full: false, items: [], levels: { firemaking: 1 } }));
    assert.strictEqual(plainWood.do, "gather", "plain woodcutting needs no tinderbox");
});

test("fireSpot: a clear own tile is used; an occupied one gives the nearest free tile, east-west first, skipping tried ones", () => {
    const here = { x: 3200, y: 3200, z: 0 };
    assert.deepStrictEqual(G.fireSpot(here, () => true), { x: 3200, y: 3200, z: 0 });
    // A fire on its own tile and on the tile west: it picks the east tile, not north or south.
    const fires = new Set(["3200,3200", "3199,3200"]);
    const clear = t => !fires.has(t.x + "," + t.y);
    assert.deepStrictEqual(G.fireSpot(here, clear), { x: 3201, y: 3200, z: 0 });
    // The east tile was tried and refused: the next nearest free one.
    const next = G.fireSpot(here, clear, { skip: t => t.x === 3201 && t.y === 3200 });
    assert.strictEqual(Math.max(Math.abs(next.x - 3200), Math.abs(next.y - 3200)), 1);
    assert.ok(clear(next) && !(next.x === 3201 && next.y === 3200));
    // Nothing free within the search: null (the burn step ends instead of trying occupied tiles).
    assert.strictEqual(G.fireSpot(here, () => false), null);
});

test("the burn executor looks at the tile (sdk.client.queries.fireTileClear) before lighting and moves to a free one", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const fireClear = t => \{ try \{ return sdk\.client\.queries\.fireTileClear\?\.\(sdk\.client\.read\.self\(\)/);
    const burn = src.slice(src.indexOf('} else if (step.do === "burn")'), src.indexOf('} else if (step.do === "cook")'));
    assert.ok(burn.indexOf("if (!fireClear(stand))") > 0 && burn.indexOf("if (!fireClear(stand))") < burn.indexOf("actions.burnLogs"), "looks before it lights");
    assert.match(burn, /Gathering\.fireSpot\(stand, fireClear/);
    assert.doesNotMatch(burn, /\[\[0, 3\], \[3, 0\]/, "no blind walk-aside");
});

test("a block with no way into it is skipped for the next site, every rock in it (live: Bot 7547 and the desert mine past Shantay Pass)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const rocks = [[3300, 3017], [3299, 3015], [3297, 3315]].map(([x, y]) => ({ name: "Copper rocks", x, y, z: 0 }));
    const w = World.fake({ sites: { "Copper rocks": rocks } });
    const here = { x: 3290, y: 3100, z: 0 }, method = { name: "Copper rocks", target: ["Copper rocks"] }, now = 1e9;
    assert.strictEqual(G.placeFor(w, method, here, {}, now).y, 3017, "nearest first, as before");
    const cut = Places.note({}, Places.cutKey(3300, 3017), false, now);
    assert.strictEqual(G.placeFor(w, method, here, cut, now).y, 3315, "the whole desert block is skipped, not just the rock it tried");
});

test("past a requirement, every rock beyond it is out for hours, a block away too (live 2026-12-19: Stress 1 and the 66 Agility stepping stone)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    // Tin past the stepping stones south of Al Kharid (two blocks of 16), and the Al Kharid mine, further but open.
    const rocks = [[3302, 3025], [3318, 3041], [3300, 3300]].map(([x, y]) => ({ name: "Tin rocks", x, y, z: 0 }));
    const w = World.fake({ sites: { "Tin rocks": rocks } });
    const here = { x: 3290, y: 3100, z: 0 }, method = { name: "Tin rocks", target: ["Tin rocks"] }, now = 1e9;
    assert.strictEqual(G.placeFor(w, method, here, {}, now).y, 3041, "nearest first, as before");
    // A plain cut (no route) on the first rock's block leaves the rock a block away: that is how it went back 12 times.
    const cut = Places.note({}, Places.cutKey(3318, 3041), false, now);
    assert.strictEqual(G.placeFor(w, method, here, cut, now).y, 3025);
    const gated = Places.gate({}, 3318, 3041, now);
    assert.strictEqual(G.placeFor(w, method, here, gated, now).y, 3300, "both rocks past the stones are out; the open mine is next");
    assert.strictEqual(G.placeFor(w, method, here, gated, now + 5 * 3600 * 1000).y, 3300, "still out hours later");
    assert.strictEqual(G.placeFor(w, method, here, gated, now + Places.LONG + 1).y, 3041, "tried again once the note expires");
});

test("a site where it was attacked lately, or next to it, is skipped (live: Bot 1025 and a Giant spider at the Lumbridge oaks)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const Danger = require("../../../src/Danger.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const oaks = [[3203, 3243], [3213, 3238], [3218, 3205]].map(([x, y]) => ({ name: "Oak tree", x, y, z: 0 }));
    const w = World.fake({ sites: { "Oak tree": oaks } });
    const here = { x: 3210, y: 3240, z: 0 }, method = { name: "oak", target: ["Oak tree"] }, now = 1e9;
    assert.strictEqual(G.placeFor(w, method, here, {}, now).x, 3213, "nearest first");
    // It fled from 3212,3239: that oak's area and the next one (3203,3243) are skipped, the oak south of the castle is not.
    const fled = Places.note({}, Danger.areaKey({ x: 3212, y: 3239 }, Places), false, now);
    assert.deepStrictEqual([G.placeFor(w, method, here, fled, now).x, G.placeFor(w, method, here, fled, now).y], [3218, 3205]);
    // Forgotten after a while, as any place it gave up on.
    assert.strictEqual(G.placeFor(w, method, here, fled, now + 24 * 3600 * 1000).x, 3213);
});

test("a gather walk that failed for want of a route notes its block cut off; a slow walk does not", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(\/\^failed\/\.test\(String\(walk \?\? ""\)\) && typeof plan === "function"\) \{\s*const r = await plan\(area\.x, area\.y, area\.z \?\? 0, REACH\)\.catch\(\(\) => null\);\s*if \(r && r\.result !== "planned" && r\.reason !== "search-limit"\) \{\s*places = Places\.note\(places, Places\.cutKey\(area\.x, area\.y\), false, now\);/);
    // Past a requirement: the gate is noted too, for every site beyond it.
    assert.match(src, /if \(r\.result === "needs-requirements"\) \{ places = Places\.gate\(places, area\.x, area\.y, now\);/);
    // Fights share it (live: Mid 8 picked desert monster after desert monster past the Ruins of Unkah gate): a blocked cluster is set aside and not fought.
    assert.match(src, /await routeFailed\(step\.area, result\.walk\);\s*if \(result\.cutOff && !result\.fareAsked\) places = Places\.note\(places, step\.k, false, now\);/);
    assert.match(src, /round < step\.kills && misses < 4 && !result\.left && !result\.cutOff;/);
    // Which cluster a fight goes to next is Fighting.areaOf (fighting.test.cjs).
});


test("a gather that got nothing at all sets its whole block aside, so the next site is outside it (live: Crafting Guild silver twice)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const World = require("../../../src/World.LivingPlayer.js");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(got === 0 && !result\.fareAsked && !\/\^\(left\|watched\): \/\.test\(String\(result\.gathered \?\? ""\)\)\) places = Places\.note\(places, Places\.cutKey\(step\.area\.x, step\.area\.y\), false, now\);/);
    const rocks = [[2941, 3285], [2941, 3288], [3176, 3365]].map(([x, y]) => ({ name: "Silver rocks", x, y, z: 0 }));
    const w = World.fake({ sites: { "Silver rocks": rocks } });
    const here = { x: 2964, y: 3216, z: 0 }, method = { name: "Silver rocks", target: ["Silver rocks"] }, now = 1e9;
    let places = Places.note({}, Places.key("area", 2941 >> 3, 3285 >> 3, "Silver rocks"), false, now);
    assert.strictEqual(G.placeFor(w, method, here, places, now).y, 3288, "the 8x8 area alone leaves the next rock of the guild");
    places = Places.note(places, Places.cutKey(2941, 3285), false, now);
    assert.strictEqual(G.placeFor(w, method, here, places, now).x, 3176, "the block set aside: the next site is elsewhere");
});

test("cutting for Firemaking reads its levels as the client names them: Woodcutting 31, Firemaking 19 cut oaks (live: Bot 1025 cut normal trees)", () => {
    const { levelOf } = require("../../../src/World.LivingPlayer.js");
    const skills = [{ name: "Woodcutting", baseLevel: 31, level: 31 }, { name: "Firemaking", baseLevel: 19, level: 19 }];
    assert.deepStrictEqual([levelOf(skills, "woodcutting"), levelOf(skills, "Firemaking"), levelOf(skills, "agility")], [31, 19, 1]);
    const step = G.next(base("woodcutting", [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }],
        { focus: "firemaking", level: levelOf(skills, "woodcutting"), levels: { firemaking: levelOf(skills, "firemaking") } }));
    assert.deepStrictEqual([step.do, step.target], ["gather", "Oak tree"]);
});

test("underground, banks, fishing spots and shops are looked for from the surface above (live 2026-12-18: Tamsin in Taverley Dungeon, Corin in the Wizards' Tower basement)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    assert.deepStrictEqual(W.surface({ x: 2893, y: 9832, z: 0 }), { x: 2893, y: 3432, z: 0 });
    assert.deepStrictEqual(W.surface({ x: 3106, y: 3160, z: 1 }), { x: 3106, y: 3160, z: 1 });
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Banks\.banksToTry\(\{ world, here: World\.surface\(here\)/);
    assert.match(src, /World\.clusters\(sdk, "fishingSpots", \[step\.spot\], World\.surface\(here\)\)/);
    assert.match(src, /const nearestKeepers = \(sdk, names, at, [^)]*here = World\.surface\(at\), access = \{\}\)/);
});

test("a pinned Firemaking or Fletching method chops the tree for its logs, not a tree of that name (live probe: \"no woodcutting method called Achey tree logs\")", () => {
    const plain = { ...persona, likes: {} };
    const kit = [{ name: "Bronze axe", amount: 1 }, { name: "Tinderbox", amount: 1 }, { name: "Knife", amount: 1 }];
    const burn = G.next(base("woodcutting", kit, { persona: plain, focus: "firemaking", pin: "Achey tree logs", full: false, items: [], levels: { firemaking: 1, fletching: 1 } }));
    // The fixture's map has no Achey Tree: the step looks for one, never reads the logs as a tree's name.
    assert.ok(!burn.gone && /Achey Tree/.test(burn.why ?? "") || burn.products?.includes("Achey tree logs"), JSON.stringify(burn));
    const shaft = G.next(base("woodcutting", kit, { persona: plain, focus: "fletching", pin: "Arrow shaft", full: false, items: [], levels: { firemaking: 1, fletching: 1 } }));
    assert.strictEqual(shaft.do, "gather", JSON.stringify(shaft));
    assert.ok(shaft.products.includes("Logs"), "the lowest tree whose logs make it: " + JSON.stringify(shaft));
});

test("trained for Firemaking or Fletching with logs in the bag and no axe, it uses the logs first (live probe: 26 Achey logs held, went to earn an axe)", () => {
    const plain = { ...persona, likes: {} };
    const burnKit = [{ name: "Tinderbox", amount: 1 }, { name: "Logs", amount: 5 }];
    const burn = G.next(base("woodcutting", burnKit, { persona: plain, focus: "firemaking", full: false, items: ["Logs"], levels: { firemaking: 1, fletching: 1 } }));
    assert.strictEqual(burn.do, "burn", JSON.stringify(burn));
    const cutKit = [{ name: "Knife", amount: 1 }, { name: "Logs", amount: 5 }];
    const cut = G.next(base("woodcutting", cutKit, { persona: plain, focus: "fletching", full: false, items: ["Logs"], levels: { firemaking: 1, fletching: 1 } }));
    assert.strictEqual(cut.do, "fletch", JSON.stringify(cut));
    // With an axe it still fills the bag first, as before.
    const axe = G.next(base("woodcutting", [...burnKit, { name: "Bronze axe", amount: 1 }], { persona: plain, focus: "firemaking", full: false, items: ["Logs"], levels: { firemaking: 1 } }));
    assert.strictEqual(axe.do, "gather", JSON.stringify(axe));
});

test("a pinned Fletching product is the one it cuts, not the best its level allows (javelin shafts for javelins, at Fletching 10)", () => {
    const plain = { ...persona, likes: {} };
    const kit = [{ name: "Knife", amount: 1 }, { name: "Logs", amount: 27 }];
    const step = G.next(base("woodcutting", kit, { persona: plain, focus: "fletching", pin: "Javelin shaft", full: true, items: ["Logs"], levels: { fletching: 10, firemaking: 1 } }));
    assert.deepStrictEqual([step.do, step.product], ["fletch", "Javelin shaft"], JSON.stringify(step));
    const free = G.next(base("woodcutting", kit, { persona: plain, focus: "fletching", full: true, items: ["Logs"], levels: { fletching: 10, firemaking: 1 } }));
    assert.notStrictEqual(free.product, undefined);
});

test("logs enough for the need (one log makes the 15 javelin shafts) are cut now, not after a full bag (live probe: 5 minutes of chopping)", () => {
    const plain = { ...persona, likes: {} };
    const kit = [{ name: "Knife", amount: 1 }, { name: "Bronze axe", amount: 1 }, { name: "Logs", amount: 1 }];
    const args = { persona: plain, focus: "fletching", pin: "Javelin shaft", full: false, items: ["Logs"], levels: { fletching: 10, firemaking: 1 } };
    assert.deepStrictEqual([G.next(base("woodcutting", kit, { ...args, enough: true })).do], ["fletch"]);
    assert.strictEqual(G.next(base("woodcutting", kit, args)).do, "gather", "training, with an axe: it fills the bag first, as before");
});

test("a level-36 woodcutter without an axe gets the best one its level allows, not the cheapest (queries.bestTool among)", () => {
    const fixture = require("./fixtures/world.json");
    const ids = { ...fixture.ids, "Iron axe": 1349, "Steel axe": 1353, "Mithril axe": 1355, "Adamant axe": 1357, "Rune axe": 1359 };
    // TSPS's answer: of the ids asked about, adamant is the best a level-36 woodcutter can use (rune needs 41).
    const asked = [];
    const tiers = [1359, 1357, 1355, 1353, 1349, 1351], usable = new Set([1357, 1355, 1353, 1349, 1351]);
    const best = (kind, among) => { asked.push(kind); return kind === "axe" ? tiers.find(id => among.includes(id) && usable.has(id)) ?? null : null; };
    const w = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, ids, best });
    const step = G.next({ ...base("woodcutting", [{ name: "Coins", amount: 5000 }]), world: w, level: 36 });
    assert.strictEqual(asked[0], "axe");
    assert.ok(["buy", "fetch"].includes(step.do), step.do + " " + step.why);
    assert.strictEqual(step.item, "Adamant axe");
    // An SDK that cannot answer leaves the old order: the cheapest it can obtain.
    const old = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, ids });
    assert.strictEqual(G.next({ ...base("woodcutting", [{ name: "Coins", amount: 5000 }]), world: old, level: 36 }).item, "Bronze axe");
});

test("a level-36 woodcutter still on a bronze axe upgrades it before the next load, from its bank or a shop it can afford (owner, 2026-12-20)", () => {
    const fixture = require("./fixtures/world.json");
    const ids = { ...fixture.ids, "Iron axe": 1349, "Steel axe": 1353, "Mithril axe": 1355, "Adamant axe": 1357, "Rune axe": 1359 };
    const w = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, ids, best: (kind, among) => [1357, 1355, 1353, 1349, 1351].find(id => among.includes(id)) ?? null });
    const at36 = (bag, extra = {}) => G.next({ ...base("woodcutting", bag), world: w, level: 36, ...extra });
    const up = at36([{ name: "Bronze axe", amount: 1 }, { name: "Coins", amount: 5000 }]);
    assert.ok(["buy", "fetch"].includes(up.do), up.do + " " + up.why);
    assert.deepStrictEqual([up.item, up.upgrade], ["Adamant axe", true]);
    // With the best it can use already in hand: it chops.
    assert.strictEqual(at36([{ name: "Adamant axe", amount: 1 }, { name: "Coins", amount: 5000 }]).do, "gather");
    // Penniless with a bronze axe: it chops too (no upgrade it can pay for).
    assert.strictEqual(at36([{ name: "Bronze axe", amount: 1 }]).do, "gather");
});

test("an axe it lately failed to buy (no keeper it could reach) is skipped for the next one down; the step says what TSPS called best", () => {
    const fixture = require("./fixtures/world.json");
    const ids = { ...fixture.ids, "Iron axe": 1349, "Steel axe": 1353, "Mithril axe": 1355, "Adamant axe": 1357, "Rune axe": 1359 };
    const w = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, ids, best: (kind, among) => [1357, 1355, 1353, 1349, 1351].find(id => among.includes(id)) ?? null });
    const at36 = extra => G.next({ ...base("woodcutting", [{ name: "Coins", amount: 5000 }]), world: w, level: 36, ...extra });
    const first = at36({});
    assert.deepStrictEqual([first.item, first.best, first.tried], ["Adamant axe", "Adamant axe", ["Adamant axe"]]);
    const next = at36({ failed: n => n === "Adamant axe" });
    assert.strictEqual(next.item, "Mithril axe");
});

test("toolOrder: from TSPS's best down for axes and pickaxes, as listed for other tools or when the SDK cannot say", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const names = ["Bronze felling axe", "Bronze axe", "Iron felling axe", "Iron axe", "Steel axe", "Mithril axe", "Adamant axe", "Rune axe"];
    const ids = { "Bronze axe": 1351, "Iron axe": 1349, "Steel axe": 1353, "Mithril axe": 1355, "Adamant axe": 1357, "Rune axe": 1359 };
    const tiers = [1359, 1357, 1355, 1353, 1349, 1351];
    const at = top => W.toolOrder(W.fake({ ids, best: (kind, among) => top === null ? null : top === 9999 ? 9999 : tiers.slice(tiers.indexOf(top)).find(id => among.includes(id)) ?? null }), names);
    assert.deepStrictEqual(at(1355), { order: ["Mithril axe", "Steel axe", "Iron axe", "Bronze axe"], best: "Mithril axe", kind: "axe" });
    assert.deepStrictEqual(at(null).order, names.slice(0, 6));
    assert.deepStrictEqual(at(9999).order, names.slice(0, 6), "an answer outside the list is ignored");
    assert.strictEqual(W.toolOrder(W.fake({ ids, best: () => 1351 }), ["Small fishing net"]).kind, null);
});

test("diary tools come in toolOrder's order, and fall back to a shop the game lists", () => {
    const src = f => require("fs").readFileSync(require("path").join(__dirname, "../../../src/" + f), "utf8").replace(/\r\n/g, "\n");
    assert.match(src("Objectives.LivingPlayer.js"), /for \(const n of toolOrder\(world, tool\)\.order\) \{ const got = getItem\(n\); if \(got\) return got; \}/);
    assert.match(require("./fixtures/source.cjs").source(), /getItem: name => Life\.shopFirst\(Life\.toolStep\(\{[^}]*forMethod: "diary"[^}]*\}\), \(\) => \(buyFailed\(name\) \? null : Gathering\.shopFor\(\{ world, poss, name, forMethod: "diary" \}\)/);
});

test("toolOrder skips tiers its levels do not allow: from an unobtainable no-requirement axe (Echo) it goes to the iron axe, not the rune axe", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const names = ["Bronze axe", "Iron axe", "Steel axe", "Rune axe", "Dragon axe", "Crystal axe", "Echo axe"];
    const ids = { "Bronze axe": 1351, "Iron axe": 1349, "Steel axe": 1353, "Rune axe": 1359, "Dragon axe": 6739, "Crystal axe": 23673, "Echo axe": 25110 };
    // TSPS at Woodcutting 1: bronze, iron and the Echo axe (no requirement); best of a list with Echo in it is Echo.
    const usable = new Set([1351, 1349, 25110]);
    const best = (kind, among) => [25110, 23673, 6739, 1359, 1353, 1349, 1351].find(id => among.includes(id) && usable.has(id)) ?? null;
    assert.deepStrictEqual(W.toolOrder(W.fake({ ids, best }), names).order, ["Echo axe", "Iron axe", "Bronze axe"]);
});

test("a pinned rock is gone to wherever the map has it; one it chose itself stays within a session's walk (live probe: blurite from Lumbridge)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const fx = require("./fixtures/world.json");
    // The Asgarnian Ice Dungeon's blurite, 6,300 tiles from Lumbridge in map coordinates, and no other.
    const far = W.fake({ ...fx, sites: { ...fx.sites, "Blurite rocks": [{ name: "Blurite rocks", x: 3049, y: 9566, z: 0 }] } });
    const inv = [{ name: "Bronze pickaxe", amount: 1 }];
    const pinned = G.next({ ...base("mining", inv, { level: 10 }), world: far, pin: "Blurite rocks" });
    assert.deepStrictEqual([pinned.do, pinned.area?.x, pinned.area?.y], ["gather", 3049, 9566]);
    const chosen = G.next({ ...base("mining", inv, { level: 10 }), world: far });
    assert.notStrictEqual(chosen.target, "Blurite rocks", "unpinned, it mines something near instead");
});

test("a stall row that names its locs (at.locIds) goes only to those: Port Roberts' Silver stall is not the mainland one", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const row = (name, xp, locIds) => ({ skill: "thieving", kind: "gather", name, level: 50, xp, tools: [], inputs: [], outputs: ["Silver ore"], members: true,
        at: { locs: ["Silver stall"], npcs: [], option: "Steal-from", locIds } });
    const w = W.fake({ methods: { thieving: [row("Silver stall", 205, [628]), row("Silver stall (Port Roberts)", 80, [58104])] },
        sites: { "Silver stall": [{ name: "Silver stall", id: 628, x: 2657, y: 3314, z: 0 }, { name: "Silver stall", id: 58104, x: 1870, y: 3290, z: 0 }] } });
    const at = pin => G.next({ ...base("thieving", [], { level: 50 }), world: w, pin, here: { x: 2000, y: 3300, z: 0 } }).area;
    assert.deepStrictEqual([at("Silver stall (Port Roberts)").x, at("Silver stall").x], [1870, 2657], "each to its own stall, not the nearest of the name");
});

test("watcherOf: a stall's guard or owner that can see it catches it; a busy guard, a wall, the baker's tile and a body on its tile do not (live probes 2026-12-19)", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const watch = { owners: ["Baker"], guards: ["guard", "black guard"], radius: 5, safeUnderOwner: true };
    const me = { x: 2667, y: 3310, z: 0, index: 7 };
    const guard = { name: "Guard", x: 2670, y: 3310, z: 0, hitpoints: 22, interactingIndex: -1 };
    assert.equal(G.watcherOf(watch, [guard], me)?.name, "Guard");
    assert.equal(G.watcherOf(watch, [{ ...guard, x: 2675 }], me), null, "beyond the radius");
    assert.equal(G.watcherOf(watch, [guard], me, () => false), null, "a wall between");
    assert.equal(G.watcherOf(watch, [{ ...guard, interactingIndex: 12 }], me), null, "busy with someone else");
    assert.equal(G.watcherOf(watch, [{ ...guard, interactingIndex: 7 }], me)?.name, "Guard", "looking at it");
    assert.equal(G.watcherOf(watch, [{ ...guard, hitpoints: 0 }], me), null, "dead");
    const baker = { name: "Baker", x: 2668, y: 3311, z: 0 };
    assert.equal(G.watcherOf(watch, [baker], me)?.name, "Baker");
    assert.equal(G.watcherOf(watch, [{ ...baker, x: 2667, y: 3310 }], me), null, "under the baker: the bakery stalls' safe spot");
    assert.equal(G.watcherOf({ ...watch, safeUnderOwner: undefined }, [{ ...baker, x: 2667, y: 3310 }], me)?.name, "Baker", "not a safe-spot stall");
    // Someone on its tile hides it from the guards (but not from an owner elsewhere).
    assert.equal(G.watcherOf(watch, [guard, { name: "Man", x: 2667, y: 3310, z: 0 }], me), null);
    assert.equal(G.watcherOf(null, [guard], me), null, "a stall row without watch: nobody");
});

test("watcherOf's margin: a patrolling guard just past the radius may walk in before the theft lands; an owner does not count (live probe 2026-12-20: Ardougne Silk stall)", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const watch = { owners: ["Silk merchant"], guards: ["guard"], radius: 5 };
    const me = { x: 2663, y: 3315, z: 0, index: 51 };
    // The probe's scene: a guard at 2664,3319 (4 tiles, clear line) caught it at once; one 6 or 7 tiles off is a step or two from that.
    const guard = { name: "Guard", x: 2664, y: 3321, z: 0, hitpoints: 22, interactingIndex: -1 };
    assert.equal(G.watcherOf(watch, [guard], me), null, "6 tiles: outside the game's radius");
    assert.equal(G.watcherOf(watch, [guard], me, () => true, 2)?.name, "Guard", "6 tiles, margin 2: waits for it");
    assert.equal(G.watcherOf(watch, [{ ...guard, y: 3322 }], me, () => true, 2)?.name, "Guard", "7 tiles, margin 2");
    assert.equal(G.watcherOf(watch, [{ ...guard, y: 3323 }], me, () => true, 2), null, "8 tiles: past the margin");
    assert.equal(G.watcherOf(watch, [guard], me, () => false, 2), null, "a wall between still hides it");
    const owner = { name: "Silk merchant", x: 2663, y: 3321, z: 0 };
    assert.equal(G.watcherOf(watch, [owner], me, () => true, 2), null, "an owner 6 tiles off stays behind its stall");
    // The plugin asks with the margin, and looks far enough to see those guards.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const GUARD_MARGIN = 2;/);
    assert.match(src, /Gathering\.watcherOf\(watch, sdk\.client\.read\.getNearbyNpcs\?\.\(\{ radius: \(watch\.radius \?\? 5\) \+ GUARD_MARGIN \+ 1 \}\) \?\? \[\], [^;]*, clear, margin\);/);
});

test("it fletches only what the logs it carries can make: an oak shield takes two oak logs (live 2026-12-20: Fresh 1 and LpFish1 threw every cycle with one log left)", () => {
    const fl = { ...persona, likes: { fletching: 1 } };
    const many = [{ name: "Bronze axe", amount: 1 }, { name: "Knife", amount: 1 }, ...Array(4).fill({ name: "Oak logs", amount: 1 })];
    const two = G.next(base("woodcutting", many, { persona: fl, full: true, items: ["Oak logs"], levels: { fletching: 30 } }));
    assert.deepStrictEqual([two.do, two.product, two.per], ["fletch", "Oak shield", 2], JSON.stringify(two));
    const one = [{ name: "Bronze axe", amount: 1 }, { name: "Knife", amount: 1 }, { name: "Oak logs", amount: 1 }];
    const last = G.next(base("woodcutting", one, { persona: fl, full: true, items: ["Oak logs"], levels: { fletching: 30 } }));
    assert.strictEqual(last.do, "fletch", JSON.stringify(last));
    assert.notStrictEqual(last.product, "Oak shield", "one log: the next product down");
    assert.strictEqual(last.per, 1);
    // The fletch step clicks only while the logs make one more.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const per = step\.per \?\? 1;\r?\n\s+for \(let tries = 0; tries < 3 && logs\(\) >= per; tries\+\+\)/);
});

test("a walk that failed past a requirement gates every site near it at once (live: Mid 2 tried four desert blocks past the same raft)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const now = 1797700000000, area = { x: 3169, y: 2902, z: 0 };
    const walk = "failed: The way to (3169, 2902, 0) needs: Grapple Broken Raft (items CROSSBOW=1, items MITH_GRAPPLE=1); Jump";
    const r = Places.walkNeeds({}, walk, area, now);
    assert.match(r.needs, /^Grapple Broken Raft/);
    assert.ok(Places.gatedNear(r.places, 3175, 2915, now), "the next desert block is out too");
    assert.ok(Places.gatedNear(r.places, 3175, 2915, now + 5 * 3600 * 1000), "and still out hours later");
    assert.ok(Places.avoid(r.places, Places.cutKey(3169, 2902), now));
    assert.strictEqual(Places.walkNeeds({}, "failed: Travel timed out at (1, 2, 0)", area, now), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const needsOnWay = onlyItems \? null : Places\.walkNeeds\(places, walk, area, now\);/);
    assert.strictEqual(Places.itemNeeds(walk.replace(/^.* needs: /, "")), null, "a crossbow and a grapple are gear, not a toll: still gated");
});

// Rune essence is mined in a mine no path reaches: a wizard's Teleport takes it there (read.skillMethods `at.via`, after Rune Mysteries).
test("rune essence: after Rune Mysteries it goes to the nearest wizard who teleports it to the mine; before, it is no choice", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const essence = { skill: "mining", kind: "gather", name: "Rune essence", level: 1, xp: 5, outputs: ["Rune essence"], tools: [["Bronze pickaxe"]], quests: ["Rune Mysteries"],
        at: { locs: ["Essence"], npcs: [], option: "Mine", via: { npcs: ["Aubury", "Wizard Cromperty"], option: "Teleport" } } };
    const copper = { skill: "mining", kind: "gather", name: "Copper ore", level: 1, xp: 17.5, outputs: ["Copper ore"], tools: [["Bronze pickaxe"]], at: { locs: ["Copper rocks"], npcs: [], option: "Mine" } };
    const w = Fake({ methods: { mining: [essence, copper] }, sites: { essence: [{ name: "Essence", x: 2912, y: 4832, z: 0 }], "copper rocks": [{ name: "Copper rocks", x: 3285, y: 3365, z: 0 }] },
        named: { aubury: [{ key: "aubury", x: 3253, y: 3402, z: 0, count: 1 }], "wizard cromperty": [{ key: "cromperty", x: 2683, y: 3326, z: 0, count: 1 }] } });
    const varrock = { x: 3250, y: 3420, z: 0 };
    const args = done => ({ world: w, skill: "mining", level: 1, poss: possessions({ inventory: [{ name: "Bronze pickaxe", amount: 1 }] }), persona, acquire: Acquire, here: varrock,
        pin: "Rune essence", questDone: q => done && q === "Rune Mysteries" });
    const step = G.next(args(true));
    assert.deepStrictEqual([step.do, step.method, step.area.x, step.area.y], ["gather", "Rune essence", 3253, 3402]);
    assert.deepStrictEqual(step.via, { npcs: ["Aubury", "Wizard Cromperty"], option: "Teleport" });
    // From Ardougne the nearest wizard is Cromperty, not Aubury.
    const ardy = G.next({ ...args(true), here: { x: 2660, y: 3305, z: 0 } });
    assert.deepStrictEqual([ardy.area.x, ardy.area.y], [2683, 3326]);
    const before = G.next(args(false));
    assert.deepStrictEqual([before.do, before.blocked], ["idle", "quest"]);
    // Chosen freely, the quest-gated essence is no choice before Rune Mysteries: copper is.
    assert.strictEqual(G.next({ ...args(false), pin: undefined }).method, "Copper ore");
});

// The rocks decide what comes out: Rune Essence gives pure essence at Mining 30 on a members world, so a pinned rune essence session
// counts pure essence as gathered (live playtest 2026-12-20: a full bag of it judged "nothing gathered").
test("rune essence: a session on the essence rocks counts pure essence too", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const row = (name, level) => ({ skill: "mining", kind: "gather", name, level, xp: 5, outputs: [name], tools: [["Bronze pickaxe"]],
        at: { locs: ["Rune Essence"], npcs: [], option: "Mine", via: { npcs: ["Aubury"], option: "Teleport" } } });
    const w = Fake({ methods: { mining: [row("Rune essence", 1), row("Pure essence", 30)] }, named: { aubury: [{ key: "aubury", x: 3253, y: 3402, z: 0, count: 1 }] } });
    const step = G.next({ world: w, skill: "mining", level: 30, poss: possessions({ inventory: [{ name: "Bronze pickaxe", amount: 1 }] }), persona, acquire: Acquire,
        here: { x: 3250, y: 3420, z: 0 }, pin: "Rune essence" });
    assert.deepStrictEqual(step.products.sort(), ["Pure essence", "Rune essence"]);
});

// No path leaves the essence mine: with its rocks in view, any other step starts with its portal (live playtest 2026-12-20: a full bag,
// a sell step tried from inside every cycle until the run ended).
test("inside the essence mine anything but mining there leaves by the portal first", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const essence = { skill: "mining", kind: "gather", name: "Rune essence", level: 1, xp: 5, outputs: ["Rune essence"], tools: [["Bronze pickaxe"]],
        at: { locs: ["Rune Essence"], npcs: [], option: "Mine", via: { npcs: ["Aubury"], option: "Teleport" } } };
    const w = Fake({ methods: { mining: [essence] } });
    const inMine = [{ name: "Rune Essence", x: 2925, y: 4848 }, { name: "Portal", x: 2932, y: 4854 }];
    assert.deepStrictEqual(G.leaveFirst(w, { do: "sell", items: ["Pure essence"] }, inMine)?.do, "leave");
    assert.strictEqual(G.leaveFirst(w, { do: "gather", via: essence.at.via, targets: ["Rune Essence"] }, inMine), null);
    assert.strictEqual(G.leaveFirst(w, { do: "sell" }, [{ name: "Copper rocks" }]), null);
    assert.strictEqual(G.leaveFirst(w, { do: "qh-loc" }, [{ name: "Rune essence", x: 2336, y: 10338 }]), null, "the rock under Lunar Isle: a mine with stairs and no portal");
});

// A miner who likes Runecrafting keeps its essence for it, as a keen fire-maker keeps its logs; one who does not sells or banks it as
// any ore (live playtest 2026-12-20: a wealth-minded miner sold a bag of pure essence).
test("a full bag of essence is kept for Runecrafting by one who likes it", () => {
    const bag = Array.from({ length: 27 }, () => ({ name: "Pure essence", amount: 1 })).concat([{ name: "Bronze pickaxe", amount: 1 }]);
    const args = likes => ({ ...base("mining", bag, { level: 30 }), persona: { ...persona, aspiration: "wealth", likes }, full: true, items: ["Pure essence"], levels: { runecrafting: 1 } });
    const keen = G.next(args({ runecrafting: 1 }));
    assert.ok(/keeps its Pure essence \(for runecrafting\)/.test(keen.why), JSON.stringify(keen));
    assert.notStrictEqual(keen.do, "sell");
    const plain = G.next(args({ runecrafting: -1 }));
    assert.ok(!/runecrafting/i.test(plain.why ?? ""), JSON.stringify(plain));
    assert.strictEqual(plain.do, "sell");
});

// One keep-or-sell rule (Account.keeps / splitFull) for a full bag and a fighter's surplus.
test("keep or sell: a keen skill's inputs and tools and a started quest's items are kept, the rest sold, kept items banked", () => {
    const rules = Account.policy ? null : null; // policies come from the account below
    const keepWith = (likes, build = "main", needs = []) => Account.keeps({ world, levels: { smithing: 1, cooking: 1, runecrafting: 1, mining: 1 },
        rules: { build, trains: () => true }, persona: { likes }, needs });
    assert.strictEqual(keepWith({ smithing: 1 })("Copper ore"), "for smithing");
    assert.strictEqual(keepWith({ cooking: 1 })("Raw shrimps"), "for cooking");
    assert.strictEqual(keepWith({})("Copper ore"), null);
    assert.strictEqual(keepWith({ smithing: -1 }, "skiller")("Copper ore"), null);
    assert.strictEqual(keepWith({}, "skiller")("Copper ore"), "for smithing");
    assert.strictEqual(keepWith({}, "main", ["Clay"])("clay"), "a quest needs it");
    const keep = keepWith({ smithing: 1 });
    assert.deepStrictEqual(Account.splitFull(["Copper ore", "Logs"], "sell", keep, { bank: true }).items, ["Logs"]);
    assert.deepStrictEqual(Account.splitFull(["Copper ore"], "sell", keep, { bank: true }), { how: "bank", items: ["Copper ore"], why: "keeps its Copper ore (for smithing)" });
    assert.strictEqual(Account.splitFull(["Copper ore"], "sell", keep, { bank: false }).how, "sell");
    assert.strictEqual(Account.splitFull(["Clay"], "sell", keepWith({}, "main", ["Clay"]), { bank: false }).how, "keep");
    assert.deepStrictEqual(Account.splitFull(["Copper ore"], "bank", keep, { bank: true }).how, "bank");
    // A fighter needing coins sells products the old pattern missed (essence), not what it keeps.
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const surplus = n => F.SURPLUS.test(n) || G.isProduct(world, n);
    assert.deepStrictEqual(F.earnFrom({ carried: ["Pure essence", "Copper ore"], surplus, unsellable: n => Boolean(keep(n)) }).items, ["Pure essence"]);
});

// Hauls: a gatherer that may bank and use the Exchange gathers to a target, banks each load, and decides the batch once.
test("haul: target by patience, loads banked until it is reached, then sold on the Exchange, kept, or stored", () => {
    assert.strictEqual(G.haulTarget({ patience: 0 }), 54);
    assert.strictEqual(G.haulTarget({ patience: 100 }), 594);
    const rules = { bank: true, exchange: true, whenFull: "sell", trains: () => true, build: "main" };
    const step = { do: "gather", key: "woodcutting:gather:yew", products: ["Yew logs"] };
    const haul = G.haulAfter(null, step, {}, { persona: { patience: 50 }, rules, now: 1 });
    assert.deepStrictEqual(haul, { key: "woodcutting:gather:yew", products: ["Yew logs"], target: 324, phase: "gather", since: 1, gathered: 0, bag: 0 });
    // A haul counts what goes into its bag: 460 already banked do not meet a new target (live playtest 2026-12-20).
    const bagOf = (n, banked = null) => possessions({ inventory: n ? [{ name: "Yew logs", amount: n }] : [], ...(banked === null ? {} : { bankOpen: true, bank: [{ name: "Yew logs", count: banked }] }) });
    const stocked = G.haulAfter(null, step, {}, { persona: { patience: 50 }, rules, now: 1, poss: bagOf(0, 460) });
    assert.strictEqual(G.haulTotal(stocked, bagOf(0, 500)), 0, "the bank growing is not gathering");
    assert.strictEqual(G.haulTotal(stocked, bagOf(12, 460)), 12);
    // Begun before it had seen its bank (a restart): 28 in the bag, then banked into 460 it had not seen. 28 more is 28, not 460.
    let h2 = G.haulAfter(null, step, {}, { persona: { patience: 50 }, rules, now: 1, poss: bagOf(28) });
    h2 = G.haulAfter(h2, { do: "bank", items: ["Yew logs"] }, {}, { poss: bagOf(0, 488) });
    h2 = G.haulAfter(h2, step, {}, { rules, poss: bagOf(28, 488) });
    assert.strictEqual(G.haulTotal(h2, bagOf(28, 488)), 28);
    assert.strictEqual(G.haulTotal({ ...haul, gathered: undefined, from: 460 }, bagOf(0, 500)), 40, "a haul saved before keeps its from");
    assert.strictEqual(G.haulAfter(null, step, {}, { persona: {}, rules: { ...rules, exchange: false } }), null, "no Exchange: load by load");
    const holding = n => possessions({ inventory: [{ name: "Bronze axe", amount: 1 }], bankOpen: true, bank: [{ name: "Yew logs", count: n }] });
    // Under the target: a full load is banked even by one who sells its loads.
    const args = (n, extra = {}) => ({ ...base("woodcutting", [{ name: "Bronze axe", amount: 1 }], { level: 60 }), persona: { ...persona, aspiration: "wealth" }, policy: rules, poss: holding(n), haul: { ...haul, gathered: n }, ...extra });
    const banked = G.next({ ...args(100), full: true, items: ["Yew logs"] });
    assert.deepStrictEqual([banked.do, banked.why], ["bank", "haul: 100/324 Yew logs"]);
    // Reached: sold on the Exchange, kept by one keen on a skill that uses them, stored by one who keeps its output.
    assert.deepStrictEqual([G.next(args(324)).do, G.next(args(324)).haul], ["ge-sell", "woodcutting:gather:yew"]);
    assert.strictEqual(G.next(args(324, { keep: n => (n === "Yew logs" ? "for fletching" : null) })).do, "haul-done");
    assert.strictEqual(G.next(args(324, { policy: { ...rules, whenFull: "bank" } })).outcome, "store");
    // An offer still out: the next step goes back to collect it; a sale that filled ends the haul; three empty tries give it up.
    assert.strictEqual(G.haulAfter(haul, { do: "ge-sell", haul: haul.key }, { pending: true }).phase, "selling");
    assert.strictEqual(G.haulAfter(haul, { do: "ge-sell", haul: haul.key }, { sold: 324 }), null);
    let h = haul; for (let i = 0; i < 3; i++) h = G.haulAfter(h, { do: "ge-sell", haul: haul.key }, { sold: 0 });
    assert.strictEqual(h, null);
});

// The Exchange: a sale a little under the quote, slots as the world gives them (3 free, 8 members), for buying and selling alike.
test("exchange: ask price, slots per world, and a sale that fills or is left out", async () => {
    const X = require("../../../src/Exchange.LivingPlayer.js");
    assert.strictEqual(X.askPrice(200), 190);
    assert.strictEqual(X.askPrice(null), null);
    assert.strictEqual(X.slotsFree([{}, {}, {}], false), 0);
    assert.strictEqual(X.slotsFree([{}, {}, {}], true), 5);
    const fake = ({ fills, offers = [] }) => {
        let inv = [{ name: "Yew logs", amount: 300, noted: true }], state = { isOpen: true, offers: [...offers] };
        return {
            sdk: fakeSdk({ getInventory: () => inv, getGEState: () => state, waitForTicks: async () => {} }),
            actions: {
                openGE: async () => ({ success: true }),
                collectGE: async () => { state.offers = state.offers.filter(o => !o.finished); return { success: true }; },
                placeGEOffer: async ({ item, quantity, price }) => { const offer = { slot: state.offers.length, type: "sell", item, quantity, price, finished: fills }; state.offers.push(offer); inv = []; return { success: true, offer }; },
                collectGEOffer: async () => { inv = [{ name: "Coins", amount: 300 * 190 }]; state.offers = []; return { success: true }; },
            },
        };
    };
    const filled = fake({ fills: true });
    const sold = await X.sell({ ...filled, item: "Yew logs", quote: 200 });
    assert.deepStrictEqual([sold.sold, sold.coins, sold.price, sold.pending], [300, 57000, 190, false]);
    const left = await X.sell({ ...fake({ fills: false }), item: "Yew logs", quote: 200, waitTicks: 4 });
    assert.strictEqual(left.pending, true);
    // Every free-world slot taken by unfinished offers: no fourth offer, it waits.
    const busy = fake({ fills: true, offers: [{ slot: 0, item: "Logs" }, { slot: 1, item: "Oak logs" }, { slot: 2, item: "Coal" }] });
    const refused = await X.sell({ ...busy, item: "Yew logs", quote: 200 });
    assert.deepStrictEqual([refused.pending, refused.why], [true, "all 3 exchange slots are in use"]);
    // On a members world the same offers leave room.
    assert.strictEqual((await X.sell({ ...fake({ fills: true, offers: [{ slot: 0, item: "Logs" }, { slot: 1, item: "Oak logs" }, { slot: 2, item: "Coal" }] }), item: "Yew logs", quote: 200, members: true })).pending, false);
});

// A group of trees beats a lone one a little nearer (live playtest 2026-12-20: a lone Varrock yew chosen over a group of four).
test("it walks on to a group of trees rather than a lone one a little nearer", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const yew = { skill: "woodcutting", kind: "gather", name: "Yew", level: 60, xp: 175, outputs: ["Yew logs"], tools: [["Rune axe"]], at: { locs: ["Yew tree"], npcs: [], option: "Chop down" } };
    const lone = { name: "Yew tree", x: 3228, y: 3458, z: 0 }, four = [0, 3, 6, 9].map(dx => ({ name: "Yew tree", x: 3250 + dx, y: 3475, z: 0 }));
    const w = Fake({ methods: { woodcutting: [yew] }, sites: { "yew tree": [lone, ...four] } });
    const area = G.placeFor(w, G.gatherMethods(w, "woodcutting")[0], { x: 3222, y: 3440, z: 0 }, {}, 0);
    assert.ok(area.x >= 3250, JSON.stringify(area));
    // Alone, far away, it is still the nearest it takes.
    const near = G.placeFor(Fake({ methods: { woodcutting: [yew] }, sites: { "yew tree": [lone, { name: "Yew tree", x: 3300, y: 3500, z: 0 }] } }), G.gatherMethods(w, "woodcutting")[0], { x: 3222, y: 3440, z: 0 }, {}, 0);
    assert.strictEqual(near.x, 3228);
});

// The real Varrock yews (sdk.read.objectSites, live playtest 2026-12-20): from Varrock West bank, one who banks its loads goes to the
// three yews north of the palace by the Grand Exchange's bankers, not the lone yew nearer with Varrock West's bank farther off.
test("one who banks its loads chooses the yews by the Grand Exchange over a lone yew nearer", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const yew = { skill: "woodcutting", kind: "gather", name: "Yew", level: 60, xp: 175, outputs: ["Yew logs"], tools: [["Rune axe"]], at: { locs: ["Yew tree"], npcs: [], option: "Chop down" } };
    const at = (x, y) => ({ name: "Yew tree", x, y, z: 0 });
    const w = Fake({ methods: { woodcutting: [yew] }, sites: { "yew tree": [at(3228, 3458), at(3248, 3472), at(3270, 3470), at(3266, 3493), at(3208, 3499), at(3221, 3502), at(3204, 3503)] },
        offering: { bank: [{ key: "ge", x: 3165, y: 3490, z: 0, count: 4 }, { key: "west", x: 3187, y: 3440, z: 0, count: 4 }] } });
    const m = G.gatherMethods(w, "woodcutting")[0], from = { x: 3185, y: 3436, z: 0 };
    const banks = w.npcsOffering("bank", from);
    const area = G.placeFor(w, m, from, {}, 0, () => true, undefined, { banks });
    assert.ok([3204, 3208, 3221].includes(area.x) && area.y >= 3499, JSON.stringify(area));
    // Two lone yews: the one a few steps from a banker beats one nearer with the bank far off (the bank walk alone decides).
    const two = Fake({ methods: { woodcutting: [yew] }, sites: { "yew tree": [at(3228, 3458), at(3172, 3482)] }, offering: { bank: [{ key: "ge", x: 3165, y: 3490, z: 0, count: 4 }, { key: "west", x: 3187, y: 3440, z: 0, count: 4 }] } });
    assert.strictEqual(G.placeFor(two, m, from, {}, 0, () => true, undefined, { banks: two.npcsOffering("bank", from) }).x, 3172);
    assert.strictEqual(G.placeFor(two, m, from, {}, 0, () => true, undefined, {}).x, 3228, "without banking, the nearer");
    // Through Gathering.next, as a hauler (bank and Exchange).
    const step = G.next({ ...base("woodcutting", [{ name: "Rune axe", amount: 1 }], { level: 60 }), world: w, here: from, policy: { bank: true, exchange: true, whenFull: "sell", trains: () => true, build: "main", sessionMinutes: 10 } });
    assert.ok(step.area && step.area.y >= 3499, JSON.stringify(step));
});

// What it has outgrown is not kept: at 99 Fletching yews (yew bows, 65-70) are for sale, magic logs kept; at 75 yews are kept.
test("keep: only materials for methods within 25 levels of its own", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const bow = (name, log, level) => ({ skill: "fletching", kind: "make", name, level, xp: level, inputs: [{ name: log, count: 1 }], tools: [["Knife"]], outputs: [name] });
    const w = Fake({ methods: { fletching: [bow("Yew shortbow (u)", "Yew logs", 65), bow("Yew longbow (u)", "Yew logs", 70), bow("Magic longbow (u)", "Magic logs", 85)] } });
    const keepAt = level => Account.keeps({ world: w, levels: { fletching: level }, rules: { build: "main", trains: () => true }, persona: { likes: { fletching: 1 } } });
    assert.strictEqual(keepAt(99)("Yew logs"), null);
    assert.strictEqual(keepAt(99)("Magic logs"), "for fletching");
    assert.strictEqual(keepAt(75)("Yew logs"), "for fletching");
});

// Bird's nests that fall while it chops are picked up; a full bag drops a log for one (TSPS ClueNests.Woodcutting).
test("nests: picked up nearest first, a log dropped for one when the bag is full, nothing else taken", () => {
    const ground = [{ name: "Bird nest", x: 3210, y: 3500 }, { name: "Bones", x: 3208, y: 3500 }, { name: "Clue nest (easy)", x: 3208, y: 3501 }];
    const here = { x: 3208, y: 3500 };
    assert.deepStrictEqual(G.nests(ground, [], ["Yew logs"], here).take.map(i => i.name), ["Clue nest (easy)", "Bird nest"]);
    const full = Array.from({ length: 28 }, () => ({ name: "Yew logs" }));
    assert.deepStrictEqual([G.nests(ground, full, ["Yew logs"], here).drop, G.nests(ground, full, ["Yew logs"], here).take.length], ["Yew logs", 2]);
    const tools = Array.from({ length: 28 }, () => ({ name: "Rune axe" }));
    assert.deepStrictEqual(G.nests(ground, tools, ["Yew logs"], here), { take: [], drop: null }, "a full bag with no log to drop leaves it");
    assert.deepStrictEqual(G.nests([{ name: "Bones" }], [], ["Yew logs"]), { take: [], drop: null });
});

// Nests are banked with each load (to open or crush later), never sold: a haul's bank, a banker's, and a seller's first.
test("nests: banked with a haul's load, with a banker's load, and before a seller sells its logs", () => {
    const rules = { bank: true, exchange: true, whenFull: "sell", trains: () => true, build: "main", mode: "main" };
    const bag = possessions({ inventory: [...Array.from({ length: 26 }, () => ({ name: "Yew logs", amount: 1 })), { name: "Bird nest", amount: 1 }, { name: "Rune axe", amount: 1 }], bankOpen: true, bank: [] });
    const args = extra => ({ ...base("woodcutting", [{ name: "Rune axe", amount: 1 }], { level: 60 }), persona, poss: bag, full: true, items: ["Yew logs"], ...extra });
    const haul = { key: "woodcutting:gather:yew", products: ["Yew logs"], target: 270, phase: "gather", since: 1, gathered: 30, bag: 0 };
    assert.deepStrictEqual(G.next(args({ policy: rules, haul })).items, ["Yew logs", "bird nest"]);
    assert.deepStrictEqual(G.next(args({ policy: { ...rules, exchange: false, whenFull: "bank" } })).items, ["Yew logs", "bird nest"]);
    const seller = G.next(args({ policy: { ...rules, exchange: false } }));
    assert.deepStrictEqual([seller.do, seller.items], ["bank", ["bird nest"]]);
    assert.strictEqual(G.next(args({ policy: { ...rules, bank: false, exchange: false } })).do, "sell", "no bank: the nest stays in the bag");
    assert.strictEqual(require("../../../src/Inventory.LivingPlayer.js").classify("Clue nest (easy)"), "valuable");
});

// Kept for a method only with its other inputs to hand: a 99 fletcher's yews are not kept for Greenman carvings (79) without Ent
// branches (live playtest 2026-12-20), and an unstrung bow is kept for stringing when it has bow strings.
test("keep: a method keeps its materials only when it has, or makes, the other inputs", () => {
    const Fake = require("../../../src/World.LivingPlayer.js").fake;
    const m = (name, inputs, level) => ({ skill: "fletching", kind: "make", name, level, xp: level, inputs: inputs.map(n => ({ name: n, count: 1 })), tools: [], outputs: [name] });
    const w = Fake({ methods: { fletching: [m("Greenman carving", ["Ent branch", "Greenman mask", "Yew logs"], 79), m("Magic longbow (u)", ["Magic logs"], 85),
        m("Magic longbow", ["Magic longbow (u)", "Bow string"], 85), m("Dragon crossbow (u)", ["Magic stock", "Dragon limbs"], 94), m("Magic stock", ["Magic logs"], 78)] } });
    const keepAt = has => Account.keeps({ world: w, levels: { fletching: 99 }, rules: { build: "main", trains: () => true }, persona: { likes: { fletching: 1 } }, has });
    assert.strictEqual(keepAt()("Yew logs"), null);
    assert.strictEqual(keepAt(n => n === "Ent branch" || n === "Greenman mask")("Yew logs"), "for fletching");
    assert.strictEqual(keepAt()("Magic logs"), "for fletching");
    assert.strictEqual(keepAt()("Magic stock"), null, "dragon limbs: no skill here makes them");
    assert.strictEqual(keepAt(n => n === "Dragon limbs")("Magic stock"), "for fletching");
    // A bow string some skill makes (spinning flax): the unstrung bow is kept for stringing.
    const spun = Fake({ methods: { fletching: [m("Magic longbow", ["Magic longbow (u)", "Bow string"], 85)], crafting: [{ ...m("Bow string", ["Flax"], 10), skill: "crafting" }] } });
    const keeps = Account.keeps({ world: spun, levels: { fletching: 99, crafting: 1 }, rules: { build: "main", trains: () => true }, persona: { likes: { fletching: 1 } } });
    assert.strictEqual(keeps("Magic longbow (u)"), "for fletching");
});

test("a miner who smiths keeps mining with a pair of ores and room in the bag, and smelts once the bag is full", () => {
    const Wd = require("../../../src/World.LivingPlayer.js").fake(require("./fixtures/world.json"));
    const keen = { aspiration: "maxing", patience: 50, thrift: 50, likes: { smithing: 1, mining: 1 } };
    const bag = n => [{ name: "Bronze pickaxe", amount: 1 }, ...Array(n).fill({ name: "Copper ore", amount: 1 }), ...Array(n).fill({ name: "Tin ore", amount: 1 })];
    const ask = (n, extra = {}) => G.next({ world: Wd, skill: "mining", level: 1, levels: { mining: 1, smithing: 1 }, poss: possessions({ inventory: bag(n) }), persona: keen, acquire: Acquire,
        here: { x: 3222, y: 3218, z: 0 }, free: 28 - bag(n).length, full: bag(n).length >= 28, items: n ? ["Copper ore", "Tin ore"] : [], ...extra });
    assert.strictEqual(ask(1).do, "gather", "two ores: it mines on");
    assert.strictEqual(ask(8).do, "smelt", "a batch of eight bars");
    const full = G.next({ world: Wd, skill: "mining", level: 1, levels: { mining: 1, smithing: 1 }, persona: keen, acquire: Acquire, here: { x: 3222, y: 3218, z: 0 }, free: 0, full: true, items: ["Copper ore", "Tin ore"],
        poss: possessions({ inventory: [{ name: "Bronze pickaxe", amount: 1 }, ...Array(3).fill({ name: "Copper ore", amount: 1 }), ...Array(3).fill({ name: "Tin ore", amount: 1 }), ...Array(21).fill({ name: "Clay", amount: 1 })] }) });
    assert.strictEqual(full.do, "smelt", "a full bag smelts what it has");
});

test("only a task-sized gather (a quest's ores) sets its own length; an ordinary gather or catch leaves it to the agenda", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../../../src/Gathering.LivingPlayer.js"), "utf8");
    assert.match(src, /sessionMinutes: minutes, errand: true,/);
    assert.strictEqual((src.match(/sessionMinutes/g) ?? []).length, 1, "no per-builder step length left to be overwritten");
});

test("a new character mines where nothing stronger hunts it (40 fresh accounts, 2026-12-22: 31 of 34 trips to Lumbridge Swamp's copper ended with its rats)", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    // What the SDK gives: every attackable spawn by name and by level, and the wiki's facts; the cows are strong enough but leave it alone.
    const spawns = [["giant rat", 6, 3230, 3150], ["cow", 9, 3300, 3280], ["goblin", 2, 3400, 3300]];
    const at = (keys, by, from) => spawns.filter(n => keys.includes(String(n[by])) && from.z === 0).map(([, , x, y]) => ({ x, y, z: 0, count: 3, distance: Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) }));
    const rock = (x, y) => ({ id: 1, name: "Copper rocks", x, y, z: 0 });
    const w = World.of(fakeSdk({
        npcClusterKeys: kind => spawns.map(n => String(n[kind === "combatLevels" ? 1 : 0])),
        npcClusters: (kind, keys, from) => at(keys, kind === "combatLevels" ? 1 : 0, from),
        monsters: ({ npc }) => ({ "giant rat": [{ combatLevel: 6, aggressive: true }, { combatLevel: 26, aggressive: true }], cow: [{ combatLevel: 9, aggressive: false }], goblin: [{ combatLevel: 2, aggressive: true }] })[npc] ?? [],
        objectSites: () => [rock(3229, 3148), rock(3302, 3282)],
    }));
    const here = { x: 3222, y: 3218, z: 0 }, method = { name: "copper rocks", target: ["Copper rocks"] };
    const chosen = combat => G.placeFor(w, method, here, {}, 1e9, () => true, 1000, { combat }).x;
    assert.equal(chosen(3), 3302, "beside the cows, further off: they are not aggressive");
    assert.equal(chosen(20), 3229, "past twice the rats' level they ignore it: the nearest again");
    assert.equal(chosen(null), 3229, "an unknown level changes nothing");
    const only = World.of(fakeSdk({ npcClusterKeys: () => ["giant rat", "6"], npcClusters: (kind, keys, from) => at(["giant rat", "6"], kind === "combatLevels" ? 1 : 0, from), monsters: () => [{ combatLevel: 6, aggressive: true }], objectSites: () => [rock(3229, 3148)] }));
    assert.equal(G.placeFor(only, method, here, {}, 1e9, () => true, 1000, { combat: 3 }).x, 3229, "the only place there is: still a place");
});

test("no rock or tree is out of reach for its distance: near ones first, else the far one, and the walk's route decides (the owner, 2026-12-23)", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js"), W = require("../../../src/World.LivingPlayer.js");
    const rows = [{ skill: "woodcutting", kind: "gather", name: "Yew", level: 60, xp: 175, tools: [["Bronze axe"]], outputs: ["Yew logs"], at: { locs: ["Yew tree"], npcs: [], option: "Chop down" } },
        { skill: "woodcutting", kind: "gather", name: "Oak", level: 15, xp: 37.5, tools: [["Bronze axe"]], outputs: ["Oak logs"], at: { locs: ["Oak tree"], npcs: [], option: "Chop down" } }];
    const here = { x: 3222, y: 3218, z: 0 }, yew = { name: "Yew tree", x: 2700, y: 3460, z: 0 }, oak = { name: "Oak tree", x: 3230, y: 3230, z: 0 };
    const pick = sites => G.methodFor(W.fake({ methods: { woodcutting: rows }, sites }), "woodcutting", 99, null, { here })?.name;
    assert.equal(pick({ "Yew tree": [yew], "Oak tree": [oak] }), "Oak", "a near one before a far better one");
    assert.equal(pick({ "Yew tree": [yew] }), "Yew", "none near: the far one");
});

test("a diary's own tree is waited for: everybody wants the one Dying tree (23 Dec: 46 walks to it given up after five looks)", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    assert.strictEqual(G.patience({ do: "gather", method: "normal tree" }), 5);
    assert.ok(G.patience({ do: "gather", diary: "diary:varrock:easy:dying-tree" }) >= 25, "a tree is back within a minute or so");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /!danger\.flee && fails < patience\)/);
});

// Live 2026-12-23: with the axes sold out at the crowd's shop, 40 upgrades in 20 minutes were given up; the Exchange sells them.
test("a better axe sold out at the shop is bought on the Exchange at a price it can pay", () => {
    const known = Acquire.guided(Acquire, () => 210), fixture = require("./fixtures/world.json");
    const w = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, ids: { ...fixture.ids, "Iron axe": 1349, "Steel axe": 1353 }, best: (kind, among) => [1353, 1349, 1351].find(id => among.includes(id)) ?? null });
    const next = (coins, failed) => G.next(base("woodcutting", [], { poss: possessions({ inventory: [{ name: "Bronze axe", amount: 1 }, { name: "Coins", amount: coins }], lastBank: { items: {}, full: true } }), world: w, level: 6, acquire: known, failed }));
    const soldOut = (name, via = "shop") => via === "shop";
    const step = next(900, soldOut);
    assert.deepEqual([step.do, step.via, step.upgrade, step.price], ["buy", "ge", true, 210]);
    assert.equal(next(900, () => false).via, "shop", "a shop that has it comes first");
    const none = failed => G.next(base("woodcutting", [], { poss: possessions({ inventory: [{ name: "Coins", amount: 900 }], lastBank: { items: {}, full: true } }), world: w, level: 6, acquire: known, failed }));
    assert.deepEqual([none(() => false).via, none(soldOut).via], ["shop", "ge"], "its first axe the same way");
    assert.notEqual(next(150, soldOut).via, "ge", "not with 150 coins");
    assert.notEqual(next(900, () => true).via, "ge", "nor where the Exchange failed too");
});

test("a farming patch that only sometimes shows a maple is not where maples are cut", () => {
    // Live 2026-12-24: from Lumbridge the nearest "Maple tree" of the map is the patch at 3192,3230 (`variant`), "nothing gathered at Maple tree".
    const World = require("../../../src/World.LivingPlayer.js");
    const method = { name: "Maple", target: ["Maple tree"] };
    const patch = { name: "Maple tree", id: 8391, x: 3192, y: 3230, z: 0, variant: true }, tree = { name: "Maple tree", id: 10832, x: 2749, y: 3465, z: 0 };
    const at = sites => { const p = G.placeFor(World.fake({ sites: { "Maple tree": sites } }), method, lumbridge, {}, 0); return [p.x, p.y]; };
    assert.deepStrictEqual(at([patch, tree]), [2749, 3465]);
    assert.deepStrictEqual(at([patch]), [3192, 3230], "nothing but such ones: they are all there is");
});

// Methods server, 24 Dec: six stalls "watched: Guard" from the one tile it stood on, with a side of the stall no guard could see.
test("a thief watched where it stands goes round the stall to a side nobody sees; none, or no stall in view: it waits where it is", () => {
    const G2 = require("../../../src/Gathering.LivingPlayer.js"), stall = { x: 10, y: 10 }, me = { x: 9, y: 10, z: 0 };
    const seenAt = hidden => t => (hidden.some(h => h.x === t.x && h.y === t.y) ? null : { name: "Guard" });
    assert.deepEqual(G2.quietSide({ stall, me, watcherAt: seenAt([{ x: 10, y: 11 }]), blocked: () => false }), { x: 10, y: 11, z: 0 });
    assert.equal(G2.quietSide({ stall, me, watcherAt: seenAt([{ x: 10, y: 11 }]), blocked: t => t.y === 11 }), null);
    assert.equal(G2.quietSide({ stall, me, watcherAt: seenAt([]), blocked: () => false }), null);
    assert.equal(G2.quietSide({ stall: null, me, watcherAt: () => null, blocked: () => false }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Gathering\.quietSide\(/);
});

// Live 2026-12-25 (method check): asked for leaping trout, a bot walked to a shop to sell the fishing bait it was to catch them with.
test("what the method it was asked for uses is kept, whatever it likes: its inputs (any of them) and its tools", () => {
    const trout = { name: "Leaping trout", skill: "fishing", kind: "gather", level: 48, tools: [["Barbarian rod"]], inputs: [{ name: "Fishing bait", count: 1, any: ["Fishing bait", "Feather"] }] };
    const of = method => Account.keeps({ world: require("../../../src/World.LivingPlayer.js").fake({ methods: {} }), levels: { fishing: 99 }, rules: { build: "main", trains: () => true }, persona: { likes: {} }, method });
    for (const n of ["Fishing bait", "feather", "Barbarian rod"]) assert.strictEqual(of(trout)(n), "for leaping trout");
    assert.strictEqual(of(trout)("Logs"), null);
    assert.strictEqual(of(null)("Fishing bait"), null);
    assert.match(require("./fixtures/source.cjs").source(), /Account\.keeps\(\{[^}]*\bmethod: /);
});

// Live 2026-12-25: five clicks on Volcanic sulphur, "You'll choke on the fumes if you try to mine without protection."
test("volcanic sulphur is mined with a mask on: it is got like a tool, and put on before the first click", () => {
    const method = G.gatherMethods(world, "mining").find(m => m.name === "Volcanic sulphur");
    assert.ok(method.tools.some(g => g.includes("Facemask") && g.includes("Gas mask")), JSON.stringify(method.tools.at(-1)));
    assert.ok(!G.gatherMethods(world, "mining").find(m => m.name === "Iron rocks" || m.name === "Iron ore").tools.some(g => g.includes("Facemask")));
    const fixture = require("./fixtures/world.json");
    const mine = require("../../../src/World.LivingPlayer.js").fake({ ...fixture, sites: { ...fixture.sites, "Volcanic sulphur": [{ name: "Volcanic sulphur", x: 1445, y: 3863, z: 0 }] } });
    const step = G.next({ world: mine, skill: "mining", pin: "Volcanic sulphur", level: 60, poss: possessions({ inventory: [{ name: "Rune pickaxe", amount: 1 }, { name: "Facemask", amount: 1 }] }), persona: { likes: {} }, here: { x: 1453, y: 3857, z: 0 } });
    assert.equal(step.do, "gather", JSON.stringify(step));
    assert.equal(G.toWear(step, [], [{ name: "Rune pickaxe" }, { name: "Facemask" }]), "Facemask");
    assert.equal(G.toWear(step, [{ name: "Gas mask" }], [{ name: "Facemask" }]), null, "one is on already");
    assert.equal(G.toWear({ do: "gather" }, [], [{ name: "Facemask" }]), null, "a step that asks for nothing");
});

// Live 2026-12-25: the seed and spice stalls offer "Steal from", the skill row says "Steal-from": five misses (not_found) beside them.
test("a stall whose menu writes the option with a space is found, and clicked by its own label", () => {
    const stall = { name: "Seed Stall", distance: 1, x: 3079, y: 3253, z: 0, options: [null, "Steal from"] };
    const sdk = fakeSdk({ self: () => 0, location: () => ({ z: 0 }), getNearbyLocs: () => [stall], canReachObject: () => true });
    assert.equal(G.usableTarget(sdk, /^Seed Stall$/i, "Steal-from", false), stall);
    assert.equal(G.labelOf(stall, "Steal-from"), "Steal from");
    assert.equal(G.labelOf({ options: ["Steal-from"] }, "Steal-from"), "Steal-from");
    assert.equal(G.labelOf({ options: ["Mine"] }, "Steal-from"), null);
});
