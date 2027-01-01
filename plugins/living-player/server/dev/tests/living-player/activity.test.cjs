"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const { STATUS, snapshot, verdict, shouldStop, tally } = require("../../../src/Activity.LivingPlayer.js");

test("a withdrawal after eating measures what arrived and ignores an empty acknowledgement", async () => {
    const A = require("../../../src/Activity.LivingPlayer.js");
    const bag = [{ name: "Shrimps" }];
    const sdk = fakeSdk({ getInventory: () => bag, waitForTicks: async () => {} });
    const same = snapshot({ inventory: bag });
    const empty = await A.received(sdk, "Shrimps", async () => ({ success: true }));
    assert.equal(empty.gained, 0);
    bag.pop();
    const take = await A.received(sdk, "Shrimps", async () => { bag.push({ name: "Shrimps" }); return { success: true }; });
    assert.equal(take.gained, 1);
    assert.equal(verdict({ do: "withdraw", items: ["Shrimps"] }, same, same, { withdrawn: take.gained }).status, STATUS.SUCCESS);
});

test("prevent identical bank reversals while allowing top-ups, notes and different items", () => {
    const { reversal } = require("../../../src/Activity.LivingPlayer.js");
    const step = { do: "withdraw", items: ["Shrimps"] };
    const a = { do: "withdraw", before: {}, after: { shrimps: 1 } };
    const b = { do: "bank", before: a.after, after: {} };
    assert.ok(reversal(step, [a,b]));
    assert.ok(!reversal({ ...step, amounts: { Shrimps: 8 } }, [a,b]));
    assert.ok(!reversal(step, [a,{ ...b, notes: true }]));
    assert.ok(!reversal({ ...step, items: ["Tuna"] }, [a,b]));
});

const inv = (...pairs) => pairs.map(([name, amount]) => ({ name, amount }));
const snap = (items, xp = {}, extra = {}) => snapshot({ inventory: inv(...items), skills: Object.entries(xp).map(([name, experience]) => ({ name, experience })), ...extra });
test("collecting an already paid order needs no second coin deduction", () => {
    const buy = { do: "buy", via: "ge", item: "Shrimps" };
    const result = { ge: { reconciled: true, got: 8 } };
    assert.equal(verdict(buy, snap([]), snap([["Shrimps", 8]]), result).status, STATUS.SUCCESS);
    assert.notEqual(verdict(buy, snap([]), snap([]), { ge: { reconciled: true, got: 0 } }).status, STATUS.SUCCESS);
});

const fish = { do: "fish", method: "net fishing", option: "Net" };

test("a click that changed nothing is never a success", () => {
    const same = snap([["Small fishing net", 1]], { fishing: 0 });
    const v = verdict(fish, same, same, { spot: { x: 1, y: 1 }, shown: "Small Net", walk: "ok", fished: "ok" });
    assert.strictEqual(v.status, STATUS.FAILED);
});

test("a method's own catch counts by its name, raw fish or not", () => {
    const step = { ...fish, option: "Big Net", spotTool: "BIG_NET", catches: ["Oyster"] }, before = snap([["Big fishing net", 1]], { fishing: 0 });
    const v = verdict(step, before, snap([["Big fishing net", 1], ["Oyster", 2], ["Raw cod", 3]], { fishing: 50 }), { spot: {}, shown: "Big Net" });
    assert.deepEqual([v.status, v.why], [STATUS.IN_PROGRESS, "got 2 Oyster, 5 caught"]);
    assert.equal(verdict(step, before, snap([["Big fishing net", 1], ["Raw cod", 3]], { fishing: 50 }), { spot: {}, shown: "Big Net" }).why, "caught 3");
});

test("fish caught is progress; a full load is the activity done, with the XP counted", () => {
    const before = snap([["Small fishing net", 1]], { fishing: 0 });
    const some = snap([["Small fishing net", 1], ["Raw shrimps", 5]], { fishing: 50 });
    assert.strictEqual(verdict(fish, before, some, { spot: {}, shown: "Net" }).status, STATUS.IN_PROGRESS);
    const full = snapshot({ inventory: [{ name: "Small fishing net", amount: 1 }, ...Array(27).fill({ name: "Raw shrimps", amount: 1 })], skills: [{ name: "fishing", experience: 270 }] });
    const v = verdict(fish, before, full, { spot: {}, shown: "Net" });
    assert.strictEqual(v.status, STATUS.SUCCESS);
    assert.strictEqual(v.gained.xp.fishing, 270);
});

test("no route is UNREACHABLE, an unoffered option is MISSING_REQUIREMENTS", () => {
    const s = snap([]);
    assert.strictEqual(verdict(fish, s, s, { spot: {}, walk: "failed: No route" }).status, STATUS.UNREACHABLE);
    assert.strictEqual(verdict(fish, s, s, { spot: {}, walk: "ok", shown: null }).status, STATUS.MISSING_REQUIREMENTS);
});

test("selling counts only when the fish left and the coins arrived", () => {
    const step = { do: "sell", items: ["Raw shrimps"] };
    const before = snap([["Raw shrimps", 27]]);
    assert.strictEqual(verdict(step, before, snap([["Coins", 81]]), {}).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, before, snap([["Raw shrimps", 27]]), { shop: "did not open" }).status, STATUS.FAILED);
    assert.strictEqual(verdict(step, before, snap([["Coins", 81]]), {}).gained.coins, 81);
});

test("banking keeps the tools: success is the catch leaving the inventory", () => {
    const step = { do: "bank", items: ["Raw shrimps"] };
    const before = snap([["Small fishing net", 1], ["Raw shrimps", 27]]);
    assert.strictEqual(verdict(step, before, snap([["Small fishing net", 1]]), { bankAt: {} }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, before, before, { bankAt: null }).status, STATUS.UNREACHABLE);
});

test("buying without coins is UNAFFORDABLE; the Exchange is UNSUPPORTED while disabled", () => {
    const s = snap([]);
    assert.strictEqual(verdict({ do: "buy", item: "Harpoon", via: "shop" }, s, s, {}).status, STATUS.UNAFFORDABLE);
    assert.strictEqual(verdict({ do: "buy", item: "Harpoon", via: "ge", implemented: false }, s, s, {}).status, STATUS.UNSUPPORTED);
    const before = snap([["Coins", 50]]);
    assert.strictEqual(verdict({ do: "buy", item: "Small fishing net", via: "shop" }, before, snap([["Coins", 45], ["Small fishing net", 1]]), {}).status, STATUS.SUCCESS);
});

test("withdrawing from the bank counts the items that arrived", () => {
    const step = { do: "withdraw", from: "bank", items: ["Small fishing net"] };
    assert.strictEqual(verdict(step, snap([]), snap([["Small fishing net", 1]]), { bankAt: {} }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict({ do: "withdraw", from: "group storage", item: "Harpoon" }, snap([]), snap([]), {}).status, STATUS.UNSUPPORTED);
    // Coins are counted apart from items: a withdrawal of coins is judged by the coins carried.
    const coins = { do: "withdraw", from: "bank", items: ["Coins"], amounts: { Coins: 17405 } };
    assert.strictEqual(verdict(coins, snap([["Coins", 5]]), snap([["Coins", 17410]]), { bankAt: {} }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(coins, snap([["Coins", 5]]), snap([["Coins", 5]]), { bankAt: {} }).status, STATUS.FAILED);
});

test("being attacked mid-step is INTERRUPTED", () => {
    const v = verdict(fish, snap([], {}, { inCombat: false }), snap([], {}, { inCombat: true }), { spot: {}, shown: "Net" });
    assert.strictEqual(v.status, STATUS.INTERRUPTED);
});

test("the loop stops after the same failure three times, or an unfixable outcome twice, and not while progressing", () => {
    const f = { do: "fish", status: STATUS.FAILED, why: "nothing caught" };
    assert.strictEqual(shouldStop([f, f]), null);
    assert.match(shouldStop([f, f, f]), /no progress/);
    const p = { do: "fish", status: STATUS.IN_PROGRESS, why: "caught 3" };
    assert.strictEqual(shouldStop([p, p, p, p]), null);
    const u = { do: "buy", status: STATUS.UNSUPPORTED, why: "GE" };
    assert.match(shouldStop([u, f, u]), /stuck/);
});

test("statistics stay one row per activity and add up", () => {
    let stats = {};
    const v = { status: STATUS.SUCCESS, gained: { coins: 0, xp: { fishing: 100 } } };
    stats = tally(stats, fish, v, 1000, 1);
    stats = tally(stats, fish, { status: STATUS.FAILED, gained: { coins: 0, xp: {} } }, 500, 2);
    stats = tally(stats, { do: "sell" }, { status: STATUS.SUCCESS, gained: { coins: 81, xp: {} } }, 200, 3);
    assert.deepStrictEqual(Object.keys(stats).sort(), ["fish:net fishing", "sell"]);
    assert.strictEqual(stats["fish:net fishing"].attempts, 2);
    assert.strictEqual(stats["fish:net fishing"].xp, 100);
    assert.strictEqual(stats.sell.coins, 81);
});

test("death recovery: out of the office is success; the grave counts the items that came back", () => {
    const s = snapshot({ inventory: [] });
    assert.strictEqual(verdict({ do: "recover", from: "death" }, s, s, { left: true }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict({ do: "recover", from: "death" }, s, s, { left: false }).status, STATUS.FAILED);
    const back = snapshot({ inventory: [{ name: "Small fishing net", amount: 1 }] });
    assert.strictEqual(verdict({ do: "recover", from: "grave" }, s, back, { walk: "ok", graveSeen: true }).status, STATUS.SUCCESS);
    assert.match(verdict({ do: "recover", from: "grave" }, s, s, { walk: "ok", graveSeen: false }).why, /no gravestone/);
});

test("a Home Teleport is judged by whether it moved the character", () => {
    const s = snapshot({ inventory: [] });
    const v = result => verdict({ do: "home" }, s, s, result).status;
    assert.strictEqual(v({ home: "teleported" }), "SUCCESS");
    assert.strictEqual(v({ home: "You need to wait before casting this" }), "FAILED");
});

test("handlers reach things through the SDK's walk (its planner opens gates), never by guessing the nearest gate", () => {
    const fs = require("node:fs"), path = require("node:path");
    const dir = path.join(__dirname, "../../../src");
    for (const f of fs.readdirSync(dir).filter(n => n.endsWith(".js"))) {
        const src = fs.readFileSync(path.join(dir, f), "utf8");
        assert.ok(!/findNearbyLoc\??\.?\(\/\^\(gate\|door\)/.test(src), f + " guesses a gate; use approach() (actions.walkTo)");
    }
});


test("a walk longer than the walk_to child's 500 ticks takes the SDK's walk with the whole budget (live 2026-12-19: Mid 4, Tamsin, Bot 7547 ran out at 300 s)", () => {
    const { walkBudget, WALK_TO_TICKS } = require("../../../src/Activity.LivingPlayer.js");
    assert.strictEqual(WALK_TO_TICKS, 500);
    // walkMs for Bot 7547's trip, (3154, 3630) to the Gnome Stronghold (2473, 3438): 60 s + 2 s a tile across 681 tiles.
    const far = 60000 + 2000 * 681;
    assert.deepStrictEqual(walkBudget(far, Infinity), { ticks: Math.ceil(far / 600), child: false });
    assert.ok(walkBudget(far, Infinity).ticks > WALK_TO_TICKS, "the whole trip's budget, not the child's five minutes");
    // A short walk keeps the child (60 s + 20 tiles).
    assert.deepStrictEqual(walkBudget(100000, Infinity), { ticks: 167, child: true });
    // Exactly the child's 500 ticks still fits it; one tick more does not.
    assert.strictEqual(walkBudget(300000, Infinity).child, true);
    assert.strictEqual(walkBudget(300600, Infinity).child, false);
    // Never past the session's end, and at least 50 ticks.
    assert.deepStrictEqual(walkBudget(far, 120000), { ticks: 200, child: true });
    assert.deepStrictEqual(walkBudget(far, 1000), { ticks: 50, child: true });
});

test("two steps trading places with nothing gained is a loop, and a stop", () => {
    const A = require("../../../src/Activity.LivingPlayer.js");
    const h = [];
    for (let i = 0; i < 6; i++) h.push({ do: i % 2 ? "withdraw" : "bank", status: "SUCCESS", why: "x", gained: false });
    assert.match(A.shouldStop(h, 3), /^loop: bank and withdraw/);
    assert.equal(A.shouldStop(h.map((x, i) => (i === 3 ? { ...x, gained: true } : x)), 3), null);
});

test("recovery: a range upstairs is found from another floor, a blocked target tile is walked to by a reachable tile beside it", () => {
    const Cooking = require("../../../src/Cooking.LivingPlayer");
    const up = Cooking.rangesToTry({ here: { x: 3209, y: 3220, z: 2 }, questDone: () => true, sites: [{ name: "Cooking range", id: 114, x: 3212, y: 3215, z: 0 }] });
    assert.ok(up.length > 0, "ranges are found from floor 2");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /async function reachableNear\(plan, tile, blocked = \(\) => false, beside = false\)[\s\S]{0,700}await plan\(/);
    assert.match(src, /tile = await reachableNear\(plan, tile, tileBlocked, tile\.beside === true\);/);
});

test("a blocked tile is never searched for: the map says a tree or a booth is no route's end (live 2026-12-18: 11-27 s per search)", async () => {
    const src = require("./fixtures/source.cjs").source();
    const body = src.match(/async function reachableNear\(plan, tile, blocked = \(\) => false, beside = false\) \{[\s\S]*?\n\}\n/)[0];
    const routeEnd = r => r?.legs?.at?.(-1)?.tiles?.at?.(-1) ?? null;
    const reachableNear = new Function("routeEnd", body + "return reachableNear;")(routeEnd);
    const asked = [];
    // As planTravel answers: a route ends at (11,10), the one open tile, when reach lets it end that far from the target.
    const plan = async (x, y, z, o = {}) => { asked.push(x + "," + y + (o.reach ? "~" + o.reach : ""));
        const r = o.reach ?? 1; return Math.max(Math.abs(11 - x), Math.abs(10 - y)) <= r ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 11, y: 10, z: 0 }] }] } : { result: "no-route" }; };
    const tree = { x: 10, y: 10, z: 0 };
    const blocked = t => (t.x === 10 && t.y === 10) || (t.x === 9 && t.y === 9);
    assert.deepStrictEqual(await reachableNear(plan, tree, blocked), { x: 11, y: 10, z: 0 });
    assert.ok(!asked.includes("10,10") && !asked.includes("9,9"), asked.join(" "));
    // Nothing reachable near (behind a counter): one search within 4, the widest, answers for the narrower one too, not a ring of 12 (live: Bot 7547, 14 searches).
    asked.length = 0;
    await reachableNear(plan, { x: 30, y: 30, z: 0 });
    assert.deepStrictEqual(asked, ["30,30", "30,30~4"]);
    // A booth with the walkway behind its wall three tiles off and the floor in front one tile off: the tile beside it is asked for
    // first, so a route arriving from behind does not stop at the wall (live 2026-12-20: Lumbridge Castle's bank from the north stairs).
    asked.length = 0;
    const booth = { x: 50, y: 21, z: 2 };
    const wall = async (x, y, z, o = {}) => { asked.push("~" + (o.reach ?? "")); const r = o.reach ?? 1;
        return r >= 3 ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 50, y: 24, z: 2 }] }] } : r >= 1 ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 50, y: 20, z: 2 }] }] } : { result: "no-route" }; };
    assert.deepStrictEqual(await reachableNear(wall, booth, t => t.x === 50 && t.y === 21, true), { x: 50, y: 20, z: 2 });
    assert.deepStrictEqual(asked, ["~1"]);
    // Without the map read it searches the tree's own tile first, as before.
    asked.length = 0;
    await reachableNear(plan, tree);
    assert.strictEqual(asked[0], "10,10");
});

test("a fishing spot with no way to it costs one search, not one for every tile round it (22 Dec: 7 new accounts stood in Al Kharid's bank for 40 minutes, 26 of 40 waiting behind them)", async () => {
    const { shoreBeside } = require("./fixtures/source.cjs").player();
    let asked = 0;
    const none = async () => { asked += 1; return { result: "no-route" }; };
    assert.strictEqual(await shoreBeside(none, { x: 10, y: 10 }, 0), null);
    assert.strictEqual(asked, 1);
    // A way that ends beside it: where that route ends is the shore.
    const shore = async (x, y, z, o = {}) => (o.reach === 3 ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 7, y: 10, z: 0 }] }] } : { result: "no-route" });
    assert.deepStrictEqual(await shoreBeside(shore, { x: 10, y: 10 }, 0), { x: 7, y: 10, z: 0 });
    assert.strictEqual(await shoreBeside(null, { x: 10, y: 10 }, 0), null);
    assert.strictEqual(await shoreBeside(async () => { throw new Error("planner"); }, { x: 10, y: 10 }, 0), null);
});

test("route helpers are awaited before their result is used (live 2026-12-17: `await byRoute(...).slice` threw)", () => {
    const src = require("./fixtures/source.cjs").source();
    const helpers = "byRoute|nearestBank|reachableNear|nearestByRoute|shoreBeside";
    // A call's own parentheses closed, then a member: `await helper(...).x` awaits the member, not the helper.
    const misuse = [...src.matchAll(new RegExp("await (" + helpers + ")\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)\\.", "g"))].map(m => m[0].slice(0, 60));
    assert.deepStrictEqual(misuse, []);
    const unawaited = [...src.matchAll(new RegExp("(?<!await |function |async function |\\(await )\\b(" + helpers + ")\\((?!plan, candidates|plan, at|plan, tile|world, plan, here, \\{)", "g"))].map(m => m[0]);
    assert.deepStrictEqual(unawaited, [], "every call is awaited");
});

test("a browse counts only when the diary tab counted it", () => {
    const s = snap([]);
    const browse = { do: "browse", shop: "Thessalia's Fine Clothes.", diary: "diary:varrock:easy:thessalia" };
    assert.strictEqual(verdict(browse, s, s, { keepers: [], diary: { counted: false } }).status, STATUS.MISSING_REQUIREMENTS);
    assert.strictEqual(verdict(browse, s, s, { keepers: ["Thessalia@3204,3417"], shop: "opened Thessalia's Fine Clothes.", diary: { counted: false } }).status, STATUS.FAILED);
    assert.strictEqual(verdict(browse, s, s, { keepers: ["Thessalia@3204,3417"], walk: "failed: no route" }).status, STATUS.UNREACHABLE);
    assert.strictEqual(verdict(browse, s, s, { keepers: ["Thessalia@3204,3417"], diary: { counted: true } }).status, STATUS.SUCCESS);
});

test("a counted diary task is a success even when something attacked during it", () => {
    const before = snap([]), after = snap([], {}, { inCombat: true });
    const browse = { do: "browse", shop: "Sarah's Farming shop.", diary: "diary:falador:easy:sarah" };
    assert.strictEqual(verdict(browse, before, after, { keepers: ["Sarah@3038,3292"], diary: { counted: true } }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(browse, before, after, { keepers: ["Sarah@3038,3292"], diary: { counted: false } }).status, STATUS.INTERRUPTED);
});

test("a gather it left for its safety is unsafe, and the rocks are not blamed (live: Bot 5178, a Jail guard, \"nothing gathered\")", () => {
    const s = snap([]);
    const coal = { do: "gather", products: ["Coal"], area: { name: "Coal rocks" } };
    assert.strictEqual(verdict(coal, s, s, { walk: "ok", gathered: "left: Jail guard" }).status, STATUS.UNSAFE);
    assert.strictEqual(verdict(coal, s, s, { walk: "ok", gathered: "ok" }).status, STATUS.FAILED);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(!result\.fareAsked && !\/\^left: \/\.test\(String\(result\.gathered \?\? ""\)\)\) places = Places\.note\(places, step\.k, got > 0, now\);/);
});

test("a quest talk that completed the quest is a success even when something attacked during it (live: Sheep Shearer at Fred's)", () => {
    const before = snap([]), after = snap([], {}, { inCombat: true });
    const talk = { quest: "sheep_shearer", questName: "Sheep Shearer", do: "talk", npc: "Fred the Farmer" };
    assert.strictEqual(verdict(talk, before, after, { questDone: true }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(talk, before, after, { questDone: false }).status, STATUS.INTERRUPTED);
});

test("use-on-loc is judged by its product: made, unreachable (no route), or failed (live: the Cauldron of Thunder)", () => {
    const step = { do: "use-on-loc", quest: "druidic_ritual", item: "Raw beef", loc: "Cauldron of Thunder", products: ["Enchanted beef"] };
    assert.strictEqual(verdict(step, snap([["Raw beef", 1]]), snap([["Enchanted beef", 1]]), { walk: "ok", used: "made Enchanted beef" }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, snap([["Raw beef", 1]]), snap([["Raw beef", 1]]), { walk: "failed: No route from (3222, 3218, 0) to (2893, 9831, 0)" }).status, STATUS.UNREACHABLE);
    assert.strictEqual(verdict(step, snap([["Raw beef", 1]]), snap([["Raw beef", 1]]), { walk: "ok", used: "Nothing interesting happens." }).status, STATUS.FAILED);
});

test("recover from a grave counts the coins and the loot it reported, not only the bag's item total (live: Bot 1025 'looted 5' judged failed)", () => {
    const step = { do: "recover", from: "grave", tile: { x: 1, y: 1, z: 0 } };
    const coins = (n) => snapshot({ inventory: n ? [{ name: "Coins", amount: n }] : [] });
    assert.strictEqual(verdict(step, coins(0), coins(1156), { walk: "ok", graveSeen: true, loot: "looted" }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, snap([]), snap([]), { walk: "ok", graveSeen: true, loot: "looted 5" }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, snap([]), snap([]), { walk: "ok", graveSeen: false }).status, STATUS.FAILED);
});

test("a shopkeeper or banker facing it is not an attack: the step's attacked check reads monsters only (Danger.threats)", () => {
    const Danger = require("../../../src/Danger.LivingPlayer.js");
    const me = { index: 7 };
    const shopkeeper = { name: "Shop keeper", interactingIndex: 7, options: ["Talk-to", "Trade"], hitpoints: 10 };
    const goblin = { name: "Goblin", interactingIndex: 7, options: ["Attack"], hitpoints: 5 };
    assert.deepStrictEqual(Danger.threats({ npcs: [shopkeeper], me }), [], "trading faces the shopkeeper: not a threat");
    assert.strictEqual(Danger.threats({ npcs: [shopkeeper, goblin], me }).length, 1);
    const fs = require("node:fs"), path = require("node:path");
    const src = require("./fixtures/source.cjs").source();
    // Both snapshots of a step take the monster check, not getPlayer().inCombat (true while it faces anyone, or anyone faces it).
    assert.strictEqual((src.match(/Activity\.snapshot\(\{[^}]*inCombat: underAttack\(\) \}\)/g) ?? []).length, 2);
    assert.doesNotMatch(src, /Activity\.snapshot\(\{[^}]*inCombat: Boolean\(sdk\.client\.read\.getPlayer/);
    assert.match(src, /const underAttack = \(\) => \{ try \{ return Danger\.threats\(/);
});

test("a walk's human jitter comes after the reachable tile is found, and only onto an open tile (live: Varrock East's counter)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /tile = await reachableNear\(plan, tile, tileBlocked, tile\.beside === true\);\n(\s*\/\/.*\n)+\s*if \(tolerance >= 2\) \{ const d = \(\) => Math\.floor\(Math\.random\(\) \* 3\) - 1, moved = [^;]+; if \(!tileBlocked\(moved\)\) tile = moved; \}/);
    assert.strictEqual((src.match(/Math\.floor\(Math\.random\(\) \* 3\) - 1/g) ?? []).length, 1, "no jitter before it");
});

test("a make method that gives no XP (an unfinished potion) is judged by its products (live probe: 13 made, 'no XP seen yet')", () => {
    const make = { do: "make", skill: "herblore", product: "Guam potion (unf)", products: ["Guam potion (unf)"], xp: 0 };
    const before = snap([["Guam leaf", 13], ["Vial of water", 13]], { Herblore: 100 });
    const after = snap([["Guam potion (unf)", 13]], { Herblore: 100 });
    assert.strictEqual(verdict(make, before, after, {}).status, STATUS.SUCCESS);
    // One that gives XP still needs it.
    assert.strictEqual(verdict({ ...make, xp: 25 }, before, after, {}).status, STATUS.IN_PROGRESS);
});

test("a shop buy no keeper of which it can reach is set aside before any walk, decided again, and remembered for 30 minutes", () => {
    const src = require("./fixtures/source.cjs").source();
    // The check uses the buy's own keeper search and route check, before the re-decision for steps that cannot start.
    assert.match(src, /if \(step\.do === "buy" && step\.via === "shop" && \(session\.unreachable \?\? \[\]\)\.includes\(step\.item\)\) step = \{ do: "idle"[^\n]*\n\s+if \(step\.do === "buy" && step\.via === "shop" && step\.keepers\?\.length && \(session\.unreachable \?\? \[\]\)\.length < 6\) \{\n\s+const access = \{\};\n\s+const shops = nearestKeepers\(sdk, step\.keepers, here, places, now, step\.item, policy\.wilderness, undefined, access\);\n\s+const reach = await byRoute\(plan, shops[^\n]*\n\s+if \(!reach\.length\) \{\n\s+const unreachable = \[\.\.\.\(session\.unreachable \?\? \[\]\), step\.item\];\n\s+const next = await live\(ctx, observation, persona, life, account, \{ \.\.\.session, unreachable \}\);[\s\S]{0,3400}\n\s+if \(auto && catalogue && \(step\.do === "idle"/);
    // What it set aside is what buyFailed answers, and the note keeps it.
    assert.match(src, /const buyFailed = \(name, via = "shop"\) => \{ [^;]*; if \(\(session\.unreachable \?\? \[\]\)\.some\(/);
    assert.match(src, /unaffordable: \{ \.\.\.Life\.unaffordableAfter\(life\?\.unaffordable, step\.step, step, Date\.now\(\), v\), \.\.\.Object\.fromEntries\(\(Array\.isArray\(step\.unreachableItems\) \? step\.unreachableItems : \[\]\)\.map\(n => \[String\(n\)\.toLowerCase\(\), \{ price: null, unreachable: true, at: Date\.now\(\) \}\]\)\) \}/);
});

test("the items set aside are a list of their own (unreachableItems), and each set-aside step keeps what TSPS called best and the order tried", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /next\.unreachableItems = \[\.\.\.new Set\(\[\.\.\.\(access\.denied \? \[\] : unreachableToRemember\(\[\], step\.item, reach\)\), \.\.\.\(Array\.isArray\(next\.unreachableItems\) \? next\.unreachableItems : \[\]\)\]\)\];/);
    assert.match(src, /next\.setAside = \[\{ item: step\.item, forMethod: step\.forMethod \?\? null, best: step\.best, tried: step\.tried \}/);
    assert.doesNotMatch(src, /next\.unreachable = /);
});

test("progress is judged over the cycle, not the step: coins taken out and put back, or sold and spent again, is a loop", () => {
    const { record } = require("../../../src/Activity.LivingPlayer.js");
    const step = (name, coins, xp = {}) => record({ do: name }, { status: STATUS.SUCCESS, why: name, gained: { coins, xp } });
    // Coins leaving the bag are not a gain.
    assert.strictEqual(step("bank", -500).gained, false);
    assert.strictEqual(step("withdraw", 500).gained, true);
    // Withdraw 500, bank 500, three times over: every other step "gained", the cycle gained nothing.
    const cycling = [0, 1, 2].flatMap(() => [step("withdraw", 500), step("bank", -500)]);
    assert.match(shouldStop(cycling), /loop: withdraw and bank/);
    // Three steps round: sell, buy, walk, with coins only going down.
    const trading = [0, 1].flatMap(() => [step("sell", 40), step("buy", -60), step("walk", 0)]);
    assert.match(shouldStop(trading), /loop: sell, buy and walk/);
    // The same shapes that earn are no loop: coins up over the cycle, or any XP in it.
    assert.strictEqual(shouldStop([0, 1, 2].flatMap(() => [step("sell", 300), step("bank", -100)])), null);
    assert.strictEqual(shouldStop([0, 1, 2].flatMap(() => [step("withdraw", 0), step("smith", 0, { smithing: 50 })])), null);
    // Different steps in a row with nothing gained yet (a preparation chain) is no loop.
    assert.strictEqual(shouldStop([step("bank", -10), step("withdraw", 0), step("buy", -30), step("walk", 0), step("equip", 0), step("walk", 0)]), null);
});

test("a quest moving on by talk and walk is no loop; the same quest step repeated word for word is", () => {
    const { record } = require("../../../src/Activity.LivingPlayer.js");
    const talk = why => record({ do: "talk", questName: "Cook's Assistant" }, { status: STATUS.IN_PROGRESS, why, gained: { coins: 0, xp: {} } });
    const walk = () => record({ do: "walk", questName: "Cook's Assistant" }, { status: STATUS.SUCCESS, why: "walked", gained: { coins: 0, xp: {} } });
    assert.strictEqual(shouldStop([talk("talked to Cook: 4 lines"), walk(), talk("talked to Millie: 6 lines"), walk(), talk("talked to Cook: 9 lines"), walk()]), null);
    assert.match(shouldStop([0, 1, 2].flatMap(() => [talk("talked to Cook: 1 lines"), walk()])), /loop: talk and walk/);
});

test("preparation that never ends is given up: the same errand for twenty minutes without the thing it prepares for", () => {
    const { record } = require("../../../src/Activity.LivingPlayer.js");
    const min = 60000;
    const prep = (name, at, xp = { fishing: 30 }) => record({ do: name, preparing: "food for combat" }, { status: STATUS.IN_PROGRESS, why: name, gained: { coins: 0, xp } }, at);
    const fight = at => record({ do: "fight" }, { status: STATUS.IN_PROGRESS, why: "fought", gained: { coins: 0, xp: { attack: 40 } } }, at);
    const names = ["fish", "fish", "cook", "bank", "withdraw", "fish", "cook", "fish", "fish", "cook", "bank", "fish"];
    const long = names.map((n, i) => prep(n, i * 2 * min));
    assert.match(shouldStop(long), /preparation not finishing: food for combat/);
    // The same steps in ten minutes are a normal batch.
    assert.strictEqual(shouldStop(names.map((n, i) => prep(n, i * 0.8 * min))), null);
    // A fight in between: the preparation finished once, the clock starts again.
    const withFight = [...long.slice(0, 6), fight(11 * min), ...long.slice(6)];
    assert.strictEqual(shouldStop(withFight), null);
    // Another errand's label is another preparation.
    const other = long.map((h, i) => i < 6 ? { ...h, preparing: "a ranged kit" } : h);
    assert.strictEqual(shouldStop(other), null);
});

test("each decision carries what the panel shows: objective and errand, loadout, food against its targets, recovery state and cooldowns", () => {
    const { diagnostics } = require("../../../src/Activity.LivingPlayer.js");
    const now = 100 * 60000;
    const d = diagnostics({
        step: { do: "fish", preparing: "food for combat", needsWorn: ["Mirror shield"], batch: { target: 12, deficit: 5 } },
        chose: { activity: "combat", key: "skills/attack" }, parents: ["Dragon Slayer I"],
        inventory: [{ name: "Raw trout", amount: 1 }, { name: "Raw trout", amount: 1 }, { name: "Trout", amount: 1 }, { name: "Raw shrimps", amount: 3, noted: true }],
        wielded: "Rune scimitar", foodWant: 5, now,
        life: { stranded: now - 3 * 60000, homeCooldown: now + 4 * 60000, sceneQuiet: { n: 1, at: now - 1000 },
            holds: { mining: { until: now + 20 * 60000, why: "no progress: gather FAILED 3 times", times: 2 }, old: { until: now - 1, why: "x" } },
            unaffordable: { "rune pickaxe": { unreachable: true, at: now - 60000 }, "shark": { price: 900, at: now - 60000 } },
            stats: { fish: { last: now - 2 * 60000, lastStatus: "IN_PROGRESS" }, fight: { last: now - 30 * 60000, lastStatus: "SUCCESS" }, buy: { last: now - 1000, lastStatus: "FAILED" } } },
    });
    assert.deepStrictEqual(d.objective, { activity: "combat", key: "skills/attack", parents: ["Dragon Slayer I"], stage: "preparing: food for combat" });
    assert.deepStrictEqual(d.loadout, { wielded: "Rune scimitar", needs: ["Mirror shield"] });
    assert.deepStrictEqual(d.food, { cooked: 1, raw: 2, want: 5, batch: 12 });
    assert.deepStrictEqual(d.recovery, { stranded: 3, homeCooldown: 4, sceneQuiet: 1 });
    assert.deepStrictEqual(d.cooldowns, [{ what: "mining", minutes: 20, why: "no progress: gather FAILED 3 times", times: 2 }]);
    assert.deepStrictEqual(d.setAside, ["rune pickaxe (unreachable)", "shark (unaffordable)"]);
    assert.strictEqual(d.progressAgo, 2);
    // Nothing wrong: only what is always there, so the journal line stays short.
    const calm = diagnostics({ step: { do: "fish" }, chose: { activity: "fishing" }, inventory: [], now, life: {} });
    assert.deepStrictEqual(Object.keys(calm).sort(), ["food", "loadout", "objective"]);
    assert.strictEqual(calm.objective.stage, "fish");
});

test("opening coin pouches has a verdict: opened is done, none opened is a failure (live: 'no verdict for open-pouches')", () => {
    const snap0 = () => snapshot({ inventory: [], skills: [] });
    const step = { do: "open-pouches" };
    assert.strictEqual(verdict(step, snap0(), snap0(), { step, pouches: "opened 9" }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict(step, snap0(), snap0(), { step, pouches: "opened 0" }).status, STATUS.FAILED);
    assert.strictEqual(verdict(step, snap0(), snap0(), { step }).status, STATUS.FAILED);
});

test("a cook with no range says why the ranges it searched were left out, and none known only when it searched none (live 2026-12-21)", () => {
    const cook = { do: "cook", raw: ["Raw shrimps"], products: ["Shrimps"] };
    const same = snapshot({ inventory: [{ name: "Raw shrimps" }] });
    const v = verdict(cook, same, same, { cookAt: null, rangeSearch: { candidates: 2, dropped: [{ name: "Range", x: 3271, y: 3180, why: "toll" }, { name: "Range", x: 3292, y: 3202, why: "cut short" }] } });
    assert.strictEqual(v.status, STATUS.UNREACHABLE);
    assert.strictEqual(v.why, "no range it can reach: Range 3271,3180 toll, Range 3292,3202 cut short");
    assert.strictEqual(verdict(cook, same, same, { cookAt: null, rangeSearch: { candidates: 0, dropped: [] } }).why, "no range or fire known nearby");
});

test("a quest step that did not move on says what it saw: the menus it answered, how it walked up, the ladder it climbed", () => {
    const snap = { coins: 0, xp: {}, items: [] };
    const step = { do: "qh-npc", helper: { text: "Talk to Alina east of Varrock Square." } };
    const v = verdict(step, snap, snap, { target: "Alina@3243,3415", lines: 3, choices: ["*Yes, I'll help. | No."], approach: "Alina@3243,3415: walked" });
    assert.equal(v.status, STATUS.FAILED);
    assert.match(v.why, /Alina@3243,3415/);
    assert.match(v.why, /3 lines/);
    assert.match(v.why, /\*Yes, I'll help/);
    assert.match(v.why, /walked/);
    assert.match(verdict(step, snap, snap, { target: "x", climbed: "no ladder up in view" }).why, /no ladder up in view/);
});

test("raising a sapling is progress when the next item of the chain appears, failed with the game's reason when not", () => {
    const snap = { coins: 0, xp: {}, items: [] };
    const step = { do: "farm", action: "raise", stage: "sow" };
    assert.equal(verdict(step, snap, snap, { raised: "sowed Acorn" }).status, STATUS.IN_PROGRESS);
    assert.equal(verdict({ ...step, stage: "fill" }, snap, snap, { raised: "filled a plant pot" }).status, STATUS.IN_PROGRESS);
    const v = verdict(step, snap, snap, { raised: "sow: You need a gardening trowel" });
    assert.equal(v.status, STATUS.FAILED);
    assert.match(v.why, /gardening trowel/);
});

test("justTaken: the items the last bank transfers took out", () => {
    const { justTaken } = require("../../../src/Activity.LivingPlayer.js");
    const transfers = [
        { do: "bank", before: { bones: 3 }, after: {} },
        { do: "withdraw", before: {}, after: { plank: 1, "spiked boots": 1 } },
    ];
    assert.deepEqual(justTaken(transfers).sort(), ["plank", "spiked boots"]);
    assert.deepEqual(justTaken([]), []);
    assert.deepEqual(justTaken(undefined), []);
});

// Repair brief F2.
test("F2: a follow step, a lamp and a cooldown wait are judged by what happened, and none is \"unsupported\"", () => {
    const A = require("../../../src/Activity.LivingPlayer.js"), S = A.STATUS;
    const snap = (xp = 0, inventory = []) => A.snapshot({ inventory, skills: [{ name: "Prayer", experience: xp }] });
    const follow = { do: "qh-follow", quest: "a_ruff_situation", questName: "A Ruff Situation" }, v = (step, result, b = snap(), a = snap()) => A.verdict(step, b, a, result).status;
    assert.strictEqual(v(follow, { qhMoved: true }), S.IN_PROGRESS);
    assert.strictEqual(v(follow, { questDone: true }), S.SUCCESS);
    assert.strictEqual(v(follow, { qhWhy: "no NPC 12615 in view to follow" }), S.FAILED);
    const rub = { do: "rub", item: "Lamp", skills: ["prayer"] }, lamp = [{ name: "Lamp" }];
    assert.strictEqual(v(rub, { rewarded: "prayer", rub: "Lamp for prayer" }, snap(0, lamp), snap(500)), S.SUCCESS);
    assert.strictEqual(v(rub, { rewarded: "prayer", rub: "Lamp for prayer" }, snap(0, lamp), snap(0)), S.SUCCESS, "the lamp was used up, its XP not sent yet");
    assert.strictEqual(v(rub, { rewarded: "prayer", rub: "Lamp for prayer" }, snap(0, lamp), snap(0, lamp)), S.FAILED, "the lamp is still there and nothing was gained");
    assert.strictEqual(v(rub, { rewarded: null, rub: "refused (prayer:level)" }, snap(0, lamp), snap(500, lamp)), S.FAILED, "XP from elsewhere makes no refusal a success");
    const wait = { do: "wait", ticks: 100, why: "Home Teleport is cooling down" };
    assert.strictEqual(v(wait, { waited: 100 }), S.IN_PROGRESS);
    assert.strictEqual(v(wait, {}), S.FAILED);
    // Repeated good steps go on; an unknown step still stops after two; a wait that never ends is bounded.
    const row = (step, result, at) => A.record(step, A.verdict(step, snap(), snap(), result), at);
    const run = (n, step, result, gap = 60000) => A.shouldStop(Array.from({ length: n }, (_, i) => row(step, result, i * gap)));
    assert.strictEqual(run(2, follow, { qhMoved: true }), null);
    assert.strictEqual(run(30, wait, { waited: 100 }), null, "the whole cooldown (30 minutes)");
    assert.match(run(60, wait, { waited: 100 }) ?? "", /waited/);
    assert.match(run(2, { do: "qh-dance" }, {}) ?? "", /UNSUPPORTED/);
});

// Repair brief F15.
test("F15: a literal item name matches itself, whole, and nothing like it", () => {
    const { exactly } = require("../../../src/Activity.LivingPlayer.js");
    for (const [name, not] of [["Potion (3)", "Potion 3"], ["Amulet of glory (4)", "Amulet of glory 4"], ["Cake + tea", "Cakee tea"], ["Logs", "Oak logs"], ["Egg", "Red spiders' eggs"], ["Pot", "Pot of flour"]]) {
        assert.ok(exactly(name).test(name.toUpperCase()), name);
        assert.ok(!exactly(name).test(not), name + " is not " + not);
    }
    const { shelfCheck } = require("./fixtures/source.cjs").player();
    const shop = (...items) => ({ items: items.map(([name, count]) => ({ name, count, price: 5 })) });
    const stocked = shelfCheck({ opened: true, shop: shop(["Potion 3", 5], ["Potion (3)", 2]), item: "Potion (3)" });
    assert.deepStrictEqual([stocked.stock.name, stocked.remember], ["Potion (3)", null], "stocked: nothing held against the shop");
    assert.strictEqual(shelfCheck({ opened: true, shop: shop(["Potion (3)", 0]), item: "potion (3)" }).remember, "for a while");
    assert.strictEqual(shelfCheck({ opened: true, shop: shop(["Potion 3", 5]), item: "Potion (3)" }).remember, "never");
    assert.strictEqual(shelfCheck({ opened: false, shop: null, item: "Potion (3)" }).remember, null, "a shop that did not open says nothing about its shelf");
});

// Repair brief F14: the executor, on a bag and a spawn.
const pickup = async ({ bag, item = "Feather", amount, walk = "ok", ground = [], blocked = () => false, sides = {} }) => {
    const { fetchSpawn } = require("./fixtures/source.cjs").player(), A = require("../../../src/Activity.LivingPlayer.js");
    const clicks = [];
    const inventory = () => bag.map(i => ({ ...i }));
    const put = (name, n, stacks) => { const s = stacks && bag.find(i => i.name === name); if (s) s.amount += n; else bag.push({ name, amount: n }); };
    let side = null;
    const actions = fakeSdk({
        pickupItem: async re => { clicks.push("pickup"); const at = ground.findIndex(g => re.test(g.name) && (!g.side || g.side === side)); if (at < 0) return { success: false, message: "none" }; const [g] = ground.splice(at, 1); put(g.gives ?? g.name, g.n ?? 1, g.stacks !== false); return { success: true }; },
        interactLoc: async () => { clicks.push("take"); return { success: false, message: "no object" }; },
        walkTo: async (x, y) => { side = x + "," + y; return { success: true }; },
    });
    const step = { do: "fetch", item, amount, tile: { x: 10, y: 10, z: 0 } }, result = {};
    const before = A.snapshot({ inventory: inventory() });
    await fetchSpawn({ sdk: fakeSdk({ getInventory: inventory, waitForTicks: async () => {} }), actions, step, result, walk: async () => walk, blocked });
    return { result, clicks, verdict: A.verdict(step, before, A.snapshot({ inventory: inventory() }), result).status };
};
test("F14: a spawn pickup is judged by the units gained: a stack that grew is one click and a success", async () => {
    const grew = await pickup({ bag: [{ name: "Feather", amount: 40 }], ground: [{ name: "Feather", n: 5 }, { name: "Feather", n: 5 }] });
    assert.deepStrictEqual([grew.result.got, grew.clicks, grew.verdict], [true, ["pickup"], "SUCCESS"]);
    const same = await pickup({ bag: [{ name: "Feather", amount: 40 }] });
    assert.deepStrictEqual([same.result.got, same.verdict], [false, "FAILED"], "the feathers it had say nothing about the spawn");
    const other = await pickup({ bag: [], ground: [{ name: "Feather", gives: "Bones" }] });
    assert.deepStrictEqual([other.result.got, other.verdict], [false, "FAILED"]);
    const lost = await pickup({ bag: [{ name: "Feather", amount: 40 }], walk: "failed: no route", ground: [{ name: "Feather" }] });
    assert.deepStrictEqual([lost.result.got, lost.clicks, lost.verdict], [false, [], "UNREACHABLE"], "it never got there: no click");
    const two = await pickup({ bag: [], amount: 2, ground: [{ name: "Feather" }, { name: "Feather" }, { name: "Feather" }] });
    assert.deepStrictEqual([two.result.got, two.clicks.length], [true, 2], "asked for two");
    const table = await pickup({ bag: [{ name: "Knife", amount: 1 }], item: "Knife", ground: [{ name: "Knife", side: "9,10", stacks: false }], blocked: t => t.x === 10 && t.y === 10 });
    assert.deepStrictEqual([table.result.got, table.verdict], [true, "SUCCESS"], "from the side of the table that reaches it (live: the Lumbridge kitchen knife, from one side only)");
    const partial = await pickup({ bag: [], item: "Egg", ground: [{ name: "Red spiders' eggs" }] });
    assert.strictEqual(partial.result.got, false);
});

// Repair brief T2: which walk is sent, with controlled places, budgets and recorded calls.
const { sendWalk } = require("./fixtures/source.cjs").player();

// Live 2026-12-23: 43 deaths among 120 new accounts read as "Stuck at (3222, 3218, 0)": the walk went on from the respawn in Lumbridge.
test("a walk that ended in its death says so, and by what", () => {
    const at = { x: 3222, y: 3218, z: 0 }, snap = { xp: {}, coins: 0, items: {}, free: 5, at };
    const judge = more => require("../../../src/Activity.LivingPlayer.js").verdict({ do: "gather", products: ["Tin ore"] }, snap, snap, { walk: "failed: Stuck at (3222, 3218, 0) walking to (2907, 3445, 0)", ...more });
    const v = judge({ died: { x: 2852, y: 3508, z: 0 }, killer: { name: "White wolf", level: 38 } });
    assert.deepStrictEqual([v.status, v.why], ["UNSAFE", "died on the way at 2852,3508 (White wolf, level 38)"]);
    assert.strictEqual(judge({ died: { x: 1, y: 2 } }).why, "died on the way at 1,2");
    assert.strictEqual(judge({}).status, "UNREACHABLE");
});

// Live 2026-12-23: Haunted Mine's way is a charter ship. The bot fetched the fare its walk asked for, and the walk then refused the ship again.
test("a quest's walk whose only way is a charter ship pays for it; any other walk does not", async () => {
    const asked = [];
    const actions = fakeSdk({ walkTo: async (x, y, t, o) => { asked.push(Boolean(o.charters)); return o.charters ? { success: true }
        : { success: false, reason: "needs_requirements", message: "The way to (3441, 9637, 0) is a charter ship to Port Phasmatys (COINS=1300): walkTo pays for it with { charters: true }" }; } });
    const how = { from: 0, to: 0, teleports: false, ticks: 500 }, go = pays => sendWalk({ run: null, actions, through: async () => null }, { tile: { x: 3441, y: 9637, z: 0 }, tolerance: 3, ms: 1e5, how, pays });
    assert.strictEqual(await go(true), "ok");
    assert.deepStrictEqual(asked, [false, true]);
    assert.match(await go(false), /^failed: The way to/);
    assert.strictEqual(asked.length, 3);
    // Live 2026-12-24, Cabin Fever: from close by the walk is the walk_to child's, which knows of no fares: refused for ever, 3,000 coins in the bag.
    const run = async () => "failed: The way to (3678, 3494, 0) is a charter ship to Port Phasmatys (COINS=1300): walkTo pays for it with { charters: true }";
    const child = pays => sendWalk({ run, actions, through: async () => null }, { tile: { x: 3678, y: 3494, z: 0 }, tolerance: 3, ms: 1e5, how: { ...how, child: true }, pays });
    assert.strictEqual(await child(true), "ok");
    assert.deepStrictEqual(asked.slice(3), [true]);
    assert.match(await child(false), /^failed: The way to/);
});
const walked = async ({ at, to, left = Infinity, runes = false, ms, ...rest }) => {
    const A = require("../../../src/Activity.LivingPlayer.js"), calls = [];
    const budget = ms ?? A.walkMs(at, to);
    const run = async (id, args) => { calls.push({ by: id, x: args.tile.x, y: args.tile.y, tolerance: args.tolerance }); return "ok"; };
    const actions = fakeSdk({ walkTo: async (x, y, tolerance, o) => { calls.push({ by: "sdk", x, y, tolerance, z: o.z, ticks: o.timeoutTicks, teleports: Boolean(o.teleports) }); return { success: true }; } });
    const out = await sendWalk({ run, actions, through: async () => null }, { tile: to, tolerance: 3, ms: budget, how: A.walkChoice({ at, to, ms: budget, leftMs: left, runes, ...rest }) });
    return { out, calls };
};
const town = { x: 3222, y: 3218, z: 0 };
test("T2: a short walk on one floor is the walk_to child's, without teleports", async () => {
    const { out, calls } = await walked({ at: town, to: { x: 3240, y: 3230, z: 0 } });
    assert.strictEqual(out, "ok");
    assert.deepStrictEqual(calls, [{ by: "walk_to", x: 3240, y: 3230, tolerance: 3 }]);
    assert.strictEqual((await walked({ at: town, to: { x: 3240, y: 3230, z: 0 }, runes: true })).calls[0].by, "walk_to", "too near for a teleport");
});
test("T2: a trip past the child's 500 ticks, another floor, and a dungeon under the same floor number take the SDK's walk with the step's budget", async () => {
    const far = (await walked({ at: { x: 3154, y: 3630, z: 0 }, to: { x: 2473, y: 3438, z: 0 } })).calls;
    assert.deepStrictEqual(far, [{ by: "sdk", x: 2473, y: 3438, tolerance: 3, z: 0, ticks: Math.ceil((60000 + 2000 * 681) / 600), teleports: false }]);
    const up = (await walked({ at: town, to: { x: 3208, y: 3220, z: 2 } })).calls;
    assert.deepStrictEqual([up.length, up[0].by, up[0].z, up[0].ticks], [1, "sdk", 2, Math.ceil((60000 + 2000 * 14) / 600)]);
    // Taverley Dungeon's cauldron from Taverley: measured to the ladder above it, 30 tiles, not 6,400.
    const down = (await walked({ at: { x: 2893, y: 3401, z: 0 }, to: { x: 2893, y: 9831, z: 0 } })).calls;
    assert.deepStrictEqual([down.length, down[0].by, down[0].y, down[0].ticks], [1, "sdk", 9831, Math.ceil((60000 + 2000 * 30) / 600)]);
    const out = (await walked({ at: { x: 2893, y: 9831, z: 0 }, to: { x: 2893, y: 3401, z: 0 } })).calls;
    assert.strictEqual(out[0].by, "sdk", "and back up");
});
test("T2: a walk never outlasts the session, and teleports only with runes, never from Death's Office or to a grave", async () => {
    const at = { x: 3154, y: 3630, z: 0 }, to = { x: 2473, y: 3438, z: 0 };
    assert.strictEqual((await walked({ at, to, left: 120000 })).calls[0].by, "walk_to", "200 ticks left fit the child");
    assert.deepStrictEqual((await walked({ at: town, to: { x: 3208, y: 3220, z: 2 }, left: 45000 })).calls[0].ticks, 75);
    assert.strictEqual((await walked({ at, to, runes: true })).calls[0].teleports, true);
    for (const not of [{ office: true }, { rush: true }]) assert.strictEqual((await walked({ at, to, runes: true, ...not })).calls[0].teleports, false);
});
test("T2: a door that asked a question is gone through; a walk that ran out of time is not tried twice", async () => {
    const A = require("../../../src/Activity.LivingPlayer.js");
    const go = async (reason) => { let asked = 0; const how = A.walkChoice({ at: town, to: { x: 3208, y: 3220, z: 2 }, ms: 60000, leftMs: Infinity });
        const out = await sendWalk({ run: null, actions: { walkTo: async () => ({ success: false, reason, message: "stopped" }) }, through: async () => { asked += 1; return "ok"; } }, { tile: { x: 3208, y: 3220, z: 2 }, tolerance: 3, ms: 60000, how }); return [asked, out]; };
    assert.deepStrictEqual(await go("blocked"), [1, "ok"]);
    const [asked, out] = await go("timeout");
    assert.strictEqual(asked, 0);
    assert.match(out, /^failed/);
});

// Live 2026-12-26, 30 new accounts: the walk clicked past what Femi says at the Gnome Stronghold's gate, took the gate for shut and looked for
// another way in for 20 minutes; there at last, its five minutes of laps were long over, and the course "gave no Agility XP".
test("a walk stops where a gate asks, at once; laps are timed from the course, and a session that ended on the way is no failure", async () => {
    const A = require("../../../src/Activity.LivingPlayer.js"), Agility = require("../../../src/Agility.LivingPlayer.js");
    const asked = [], how = A.walkChoice({ at: town, to: { x: 2473, y: 3436, z: 0 }, ms: 1200000, leftMs: Infinity });
    await sendWalk({ run: null, actions: { walkTo: async (x, y, t, o) => { asked.push(o.stopOnQuestion); return { success: true }; } }, through: async () => null }, { tile: { x: 2473, y: 3436, z: 0 }, tolerance: 3, ms: 1200000, how });
    assert.deepStrictEqual(asked, [true]);
    let t = 0;
    const clock = Agility.lapClock(300000, () => t, () => 1e9);
    t = 1200000; // the walk
    assert.strictEqual(clock(), false, "arrived: its laps begin now");
    t += 299000; assert.strictEqual(clock(), false);
    t += 2000; assert.strictEqual(clock(), true);
    const late = Agility.lapClock(300000, () => 100, () => 50);
    assert.strictEqual(late(), true, "never past the session");
    const s = A.snapshot({ inventory: [] }), judge = r => A.verdict({ do: "lap", method: "Gnome Stronghold Agility" }, s, s, r).status;
    assert.strictEqual(judge({ walk: "ok", lap: [], laps: 0, lapMisses: 0 }), "IN_PROGRESS");
    assert.strictEqual(judge({ walk: "ok", lap: [], laps: 0, lapMisses: 4 }), "FAILED");
    assert.strictEqual(judge({ walk: "ok", lap: ["lost at obstacle 2"], laps: 0, lapMisses: 0 }), "FAILED");
});

// Live 2026-12-22: "not stocked" at six shops was reported as "no coins", which nothing remembers, so the same tour began again.
test("a buy that failed at the shop says what the shop showed, coins or not", () => {
    const A = require("../../../src/Activity.LivingPlayer.js"), L = require("../../../src/Life.LivingPlayer.js");
    const step = { do: "buy", via: "shop", item: "Pot of flour", amount: 1 }, s = A.snapshot({});
    const judge = result => A.verdict(step, s, s, result);
    const v = judge({ walk: "ok", shop: "not stocked" });
    assert.deepStrictEqual([v.status, v.why], [A.STATUS.FAILED, "not stocked"]);
    assert.strictEqual(L.unaffordableAfter({}, step, { shop: "not stocked" }, 0, v)["pot of flour"].unreachable, true);
    assert.strictEqual(judge({}).status, A.STATUS.UNAFFORDABLE);
});

test("a fishing spot is chosen by one search each, and one no route was found to is passed over for the next", async () => {
    const { reachableSpot } = require("./fixtures/source.cjs").player();
    const spots = [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 4 }], asked = [];
    const answers = { 1: { result: "no-route", reason: "search-limit" }, 2: { result: "needs-requirements" }, 3: { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 3, y: 5, z: 0 }] }] } };
    const plan = async (x, y, z, o) => { asked.push(x + ":" + o.reach); return answers[x] ?? null; };
    const got = await reachableSpot(plan, spots);
    assert.deepStrictEqual([got.spot, got.shore, got.gated, got.missed], [spots[2], { x: 3, y: 5, z: 0 }, [spots[1]], [spots[0]]]);
    assert.deepStrictEqual(asked, ["1:3", "2:3", "3:3"]);
    assert.strictEqual((await reachableSpot(plan, spots.slice(0, 1))).spot, null);
    // Several spots in one pond, their middle in the water (live 2026-12-25: karambwanji, the bank 5 tiles from it): looked for from further off.
    const pond = { x: 9, y: 9, count: 3 }, wide = [], bank = async (x, y, z, o) => { wide.push(o.reach); return o.reach >= 5 ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 9, y: 14, z: 0 }] }] } : { result: "no-route" }; };
    assert.deepStrictEqual([(await reachableSpot(bank, [pond])).shore, wide], [{ x: 9, y: 14, z: 0 }, [3, 6]]);
    assert.strictEqual((await reachableSpot(bank, [{ ...pond, count: 1 }])).spot, null, "one spot is where it is");
    // A planner that cannot answer, or none: the nearest, as before.
    assert.deepStrictEqual([(await reachableSpot(plan, spots.slice(3))).spot, (await reachableSpot(null, spots)).spot], [spots[3], spots[0]]);
});

// Live 2026-12-23: ships' net spots off Draynor (3097,3192) were chosen from Al Kharid; each search for a way flooded the map, 2-3 s.
test("a fishing spot out at sea, for ships, is not one to fish on foot", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    // The sea is everything west of x = 100, and a pond's middle is no sea.
    const pond = t => Math.abs(t.x - 150) <= 2 && Math.abs(t.y - 50) <= 2;
    const row = (x, z = 0) => ({ key: "net", x, y: 50, z, count: 1, distance: 0 });
    const sdk = fakeSdk({ npcClusters: (kind, keys, at) => at.z ? [] : [row(60), row(98), row(150)], water: t => t.x < 100 || pond(t) });
    const xs = (kind, on = sdk) => World.clusters(on, kind, ["net"], { x: 100, y: 50, z: 0 }).map(s => s.x).sort((a, b) => a - b);
    assert.deepStrictEqual(xs("fishingSpots"), [98, 150]);
    assert.deepStrictEqual(xs("names"), [60, 98, 150], "only fishing spots");
    assert.deepStrictEqual(xs("fishingSpots", fakeSdk({ npcClusters: sdk.npcClusters })), [60, 98, 150], "an SDK that cannot tell water: all of them");
});

test("a long walk cut short by its time limit is on the way, not unreachable (22 Dec: ten of twelve quests held at Catherby, half way to Ardougne)", () => {
    const { verdict, STATUS } = require("../../../src/Activity.LivingPlayer.js");
    const at = (x, y) => ({ xp: {}, coins: 0, items: {}, at: { x, y, z: 0 } });
    const cut = "failed: Travel timed out at (2820, 3436, 0), destination (2570, 3245, 0)";
    for (const step of [{ do: "qh-npc", questName: "Clock Tower" }, { do: "talk", quest: "x" }, { do: "gather", skill: "mining" }]) {
        const v = verdict(step, at(3185, 3436), at(2820, 3436), { walk: cut });
        assert.equal(v.status, STATUS.IN_PROGRESS, step.do); assert.match(v.why, /on the way/);
        assert.notEqual(verdict(step, at(2822, 3436), at(2820, 3436), { walk: cut }).status, STATUS.IN_PROGRESS, "it got nowhere");
        assert.notEqual(verdict(step, at(3185, 3436), at(2820, 3436), { walk: "failed: No route from (1, 1, 0) to (2, 2, 0)" }).status, STATUS.IN_PROGRESS);
    }
    assert.equal(verdict({ do: "qh-npc" }, at(3185, 3436), at(2820, 3436), { walk: "failed: Ran out of time walking to (2602, 3336, 0)" }).status, STATUS.IN_PROGRESS);
});

test("the runner's snapshots say where it stood, or no walk is ever a leg of a journey", () => {
    const src = require("./fixtures/source.cjs").source();
    const shots = src.match(/Activity\.snapshot\(\{[^}]*\}\)/g) ?? [];
    assert.ok(shots.length >= 2);
    for (const s of shots) assert.match(s, /at: sdk\.client\.read\.location\(sdk\.client\.read\.self\(\)\)/);
});

// Live 2026-12-23: a questing run ended after 2 to 4 failed steps and was started again within a minute; the new run asked Quest Helper under
// a new session, which had forgotten what it saw and heard (Nature Spirit's stones, Ernest's last talk), and never got past the step.
test("a give-up while questing on the plan's word goes on in the same run, a limited number of times", () => {
    const fs = require("node:fs"), path = require("node:path"), A = require("../../../src/Activity.LivingPlayer.js");
    assert.equal(A.afterGiveUp({ activity: "questing", givenUp: 1, doing: "questing" }), "again");
    assert.equal(A.afterGiveUp({ activity: "questing", givenUp: 9, doing: "questing" }), "again");
    assert.equal(A.afterGiveUp({ activity: "questing", givenUp: 10, doing: "questing" }), "end");
    assert.equal(A.afterGiveUp({ activity: "fishing", givenUp: 1, doing: "fishing" }), "end", "another activity the plan asked for stops as before");
    assert.equal(A.afterGiveUp({ activity: "auto", givenUp: 2, doing: "fishing" }), "hold");
    assert.equal(A.afterGiveUp({ givenUp: 3, doing: "fishing" }), "end");
    assert.equal(A.afterGiveUp({ activity: "auto", givenUp: 1, doing: null }), "end");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Activity\.afterGiveUp\(\{ activity: params\.activity, givenUp: givenUp \+ 1, doing \}\)/);
});

// Free run, 2026-12-23: 13 of 120 new accounts looked in their bank for an egg, found none, and each look counted as a step gone wrong.
test("a look in a bank it has never looked in is done once it has looked, whatever it holds", () => {
    const step = require("../../../src/Helper.LivingPlayer.js").getFrom({ do: "qh-get", item: "Egg", count: 1, quest: "cooks_assistant", questName: "Cook's Assistant" }, { bankSource: "unknown" });
    assert.equal(step.look, true);
    const seen = verdict(step, snap([]), snap([]), { bankAt: { x: 1, y: 1 }, withdraw: ["Egg: No /^Egg$/i in the bank"] });
    assert.deepEqual([seen.status, seen.why], [STATUS.SUCCESS, "looked in its bank: no Egg"]);
    assert.equal(verdict(step, snap([]), snap([]), { bankAt: { x: 1, y: 1 } }).status, STATUS.FAILED, "the bank did not open");
    assert.equal(verdict({ ...step, look: undefined }, snap([]), snap([]), { bankAt: { x: 1, y: 1 }, withdraw: ["Egg: No /^Egg$/i in the bank"] }).status, STATUS.FAILED);
});

test("goods handed over one at a time are progress (Enakhra's Lament, live 2026-12-25: Lazim took a stone each talk, and it gave up on him after three)", () => {
    const step = { do: "qh-npc", quest: "enakhras_lament", option: "Talk-to", helper: { text: "Talk to Lazim again." } };
    const v = verdict(step, snap([["Sandstone (2kg)", 3], ["Shark", 5]]), snap([["Sandstone (2kg)", 2], ["Shark", 5]]), { target: "Lazim@3195,2923", lines: 8 });
    assert.deepEqual([v.status, v.why], [STATUS.IN_PROGRESS, "handed over sandstone (2kg): Talk to Lazim again."]);
    // What it ate, drank, cast or paid is no gift, and nothing gone is none either.
    for (const [had, has] of [[["Shark", 5], ["Shark", 4]], [["Coins", 500], ["Coins", 400]], [["Law rune", 5], ["Law rune", 4]], [["Waterskin(2)", 1], ["Waterskin(1)", 1]], [["Egg", 1], ["Egg", 1]]])
        assert.notEqual(verdict(step, snap([had]), snap([has]), { target: "Lazim", lines: 8 }).why?.startsWith("handed over"), true, had[0]);
});

test("a quest's foe in somebody else's fight is waited for, not failed (Underground Pass, live 2026-12-25: four at Sir Carl, sent home stranded after three tries)", () => {
    const step = { do: "qh-npc", option: "Attack", helper: { text: "Kill Sir Carl and take his badge." } }, same = snap([["Shark", 5]]);
    for (const result of [{ target: "every Sir Carl is somebody else's fight", qhTaken: "every Sir Carl is somebody else's fight" }, { target: "Sir Carl@2424,9717", qhWhy: "Someone else is fighting that." }])
        assert.deepEqual([verdict(step, same, same, result).status, verdict(step, same, same, result).why], [STATUS.IN_PROGRESS, "waits its turn: Kill Sir Carl and take his badge."]);
    assert.equal(verdict(step, same, same, { target: "Sir Carl@2424,9717", qhWhy: "I can't reach that!" }).status, STATUS.FAILED);
});

test("dressing piece by piece is no loop: each thing it buys and puts on is another one; the same one again is", () => {
    const Act = require("../../../src/Activity.LivingPlayer.js");
    const ok = { status: Act.STATUS.SUCCESS, gained: { coins: 0, xp: {} } };
    const dress = items => items.flatMap(item => [Act.record({ do: "buy", item }, { ...ok, why: "bought 1", gained: { coins: -50, xp: {} } }), Act.record({ do: "equip", item }, { ...ok, why: "wields " + item })]);
    assert.equal(Act.shouldStop(dress(["Iron platelegs", "Iron scimitar", "Amulet of power"]), 3), null);
    assert.match(Act.shouldStop(dress(["Iron platelegs", "Iron scimitar", "Iron platelegs"]), 3), /loop: buy and equip/);
});
