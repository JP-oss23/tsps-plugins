"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const P = require("../../../src/Places.LivingPlayer.js");

const k = P.key("spawn", 3244, 3159);
const MIN = 60 * 1000;

test("a place only heard about is worth trying", () => assert.strictEqual(P.status({}, k, 0), "heard"));

test("one failure is recent, then expires", () => {
    const places = P.note({}, k, false, 0);
    assert.strictEqual(P.status(places, k, 10 * MIN), "recently-empty");
    assert.ok(P.avoid(places, k, 10 * MIN));
    assert.strictEqual(P.status(places, k, 31 * MIN), "heard");
    assert.ok(!P.avoid(places, k, 31 * MIN));
});

test("repeated failures make a place unreliable for hours, not forever", () => {
    let places = {};
    for (let i = 0; i < 3; i++) places = P.note(places, k, false, i * 40 * MIN);
    const last = 80 * MIN;
    assert.strictEqual(P.status(places, k, last + 60 * MIN), "unreliable");
    assert.strictEqual(P.status(places, k, last + 7 * 60 * MIN), "heard");
});

test("a place that worked stays good; one later failure only pauses it", () => {
    let places = P.note({}, k, true, 0);
    assert.strictEqual(P.status(places, k, 5 * MIN), "good");
    assert.strictEqual(P.rank(places, k, 5 * MIN), 0);
    places = P.note(places, k, false, 10 * MIN);
    for (let i = 0; i < 4; i++) places = P.note(places, k, false, (11 + i) * MIN);
    assert.strictEqual(P.status(places, k, 20 * MIN), "recently-empty", "never unreliable once it has worked");
    assert.strictEqual(P.status(places, k, 50 * MIN), "good");
});

test("old empty-spawn lists migrate to one failure each, and the memory stays bounded", () => {
    const places = P.migrate({ noSpawn: [{ x: 3244, y: 3159 }] }, 1000);
    assert.strictEqual(P.status(places, k, 1000 + MIN), "recently-empty");
    let many = {};
    for (let i = 0; i < 100; i++) many = P.note(many, P.key("spot", i, i), true, i);
    assert.strictEqual(Object.keys(many).length, 60);
    assert.ok(many[P.key("spot", 99, 99)], "the newest are kept");
});

test("an empty spawn that once worked is waited at three times at most (live: eight empty visits in a row)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const k = P.key("spawn", 1, 2);
    let places = P.note({}, k, true, 0);
    for (let i = 1; i <= 3; i++) places = P.note(places, k, false, i);
    assert.strictEqual(P.streak(places, k), 3);
    assert.strictEqual(P.status(places, k, 4), "recently-empty", "never unreliable: it worked once");
    assert.strictEqual(P.streak(P.note(places, k, true, 5), k), 0);
    assert.strictEqual(P.streak({ [k]: { ok: 1, fail: 2, lastOk: 0, lastFail: 9 } }, k), 1, "an old note counts as one");
});

test("byDistanceAndMemory: a spot that worked is preferred only when about as near, not across the map", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const here = { x: 2620, y: 3297 };
    const lumbridge = { x: 3243, y: 3150 }, catherby = { x: 2837, y: 3431 }, near = { x: 2650, y: 3300 };
    const key = s => P.key("spot", s.x, s.y, "net");
    const places = P.note({}, key(lumbridge), true, 1000);
    assert.deepStrictEqual(P.byDistanceAndMemory([lumbridge, catherby], key, here, places, 2000)[0], catherby, "Catherby, not Lumbridge Swamp");
    const knownNear = P.note({}, key(catherby), true, 1000);
    const close = { x: 2837, y: 3431 - 40 };
    assert.deepStrictEqual(P.byDistanceAndMemory([close, catherby], key, here, knownNear, 2000)[0], catherby, "a known spot 40 tiles further still wins");
    assert.deepStrictEqual(P.byDistanceAndMemory([catherby, near], key, here, {}, 2000)[0], near);
});

test("never: what an open shop's list showed is out for LONG at once, not 30 minutes", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const k = P.key("shop", 2957, 3386, "steel axe");
    const p = P.never({}, k, 0);
    assert.strictEqual(P.status(p, k, 31 * 60000), "unreliable");
    assert.strictEqual(P.status(p, k, P.LONG + 1), "heard");
    assert.strictEqual(P.status(P.note({}, k, false, 0), k, 31 * 60000), "heard", "an ordinary failure is only recent");
});

test("itemNeeds: a gate asking only an item is a thing to buy, not a gate; a level or a quest is still a gate", () => {
    assert.deepStrictEqual(P.itemNeeds("Go-through Shantay pass (items SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1)"), [{ name: "Shantay pass", amount: 1 }]);
    assert.deepStrictEqual(P.itemNeeds("Go-through Shantay pass (items SHANTAY_PASS=1|COINS=5); Go-through Shantay pass (items SHANTAY_PASS=1)"), [{ name: "Shantay pass", amount: 1 }]);
    assert.strictEqual(P.itemNeeds("Jump-to Stepping stone (66 Agility)"), null);
    assert.strictEqual(P.itemNeeds("Open Bamboo Gate (items WORN_4024=1|WORN_4025=1)"), null, "something to wear is no item called Worn 4024");
    // Live 2026-12-24, Mage Arena I: no blade for the webs, and "Slash" is no item to buy.
    assert.deepStrictEqual(P.itemNeeds("Slash Web (items SLASH=1); Slash Web (items SLASH=1)"), [{ name: "Knife", amount: 1 }]);
    assert.strictEqual(P.itemNeeds("Grapple Broken Raft (items CROSSBOW=1, 39 Agility)"), null, "an item with a level is a gate");
    assert.strictEqual(P.itemNeeds("Grapple Broken Raft (items CROSSBOW=1, items MITH_GRAPPLE=1)"), null, "two items are gear, not a toll");
    assert.strictEqual(P.itemNeeds("Open Door (quest Death to the Dorgeshuun)"), null);
    // Several, each said to be in its bank: the fare among them is what it brings (live 2026-12-22: Jungle Potion, 20 refusals).
    assert.deepStrictEqual(P.itemNeeds("Paddle Canoe Canoe Station (items AXE=1|UNLOCK_CANOE_AXE=1 (in bank)); Brimhaven Captain Barnaby (items COINS=30 (in bank))"), [{ name: "Coins", amount: 30 }]);
    assert.strictEqual(P.itemNeeds("Paddle Canoe (items AXE=1 (in bank)); Climb (70 Agility); Barnaby (items COINS=30 (in bank))"), null, "a level on the way is still a gate");
    // Live 2026-12-25 (Desert Treasure I's ice queen, past a rock slide): "Pickaxe" is no item to buy.
    assert.deepStrictEqual(P.itemNeeds("Paddle Canoe Canoe Station (items AXE=1|UNLOCK_CANOE_AXE=1); Mine Rock slide (items PICKAXE=1)"), [{ name: "Bronze pickaxe", amount: 1 }]);
    // Live 2026-12-24 (Mage Arena I, its blade lost with it): a canoe is a shorter way, the web is the one it has to cut.
    assert.deepStrictEqual(P.itemNeeds("Paddle Canoe Canoe Station (items AXE=1|UNLOCK_CANOE_AXE=1); Slash Web (items SLASH=1); Slash Web (items SLASH=1)"), [{ name: "Knife", amount: 1 }]);
    assert.deepStrictEqual(P.itemNeeds("Paddle Canoe Canoe Station (items AXE=1|UNLOCK_CANOE_AXE=1)"), [{ name: "Bronze axe", amount: 1 }], "alone it is what the way takes");
    assert.strictEqual(P.itemNeeds(""), null);
});

test("tripNeeds: the desert's warnings ask for waterskins", () => {
    assert.deepStrictEqual(P.tripNeeds([{ text: "You should get a waterskin for any travelling in the desert." }]), [{ name: "Waterskin(4)", amount: 3 }]);
    assert.deepStrictEqual(P.tripNeeds([{ text: "You start dying of thirst while you're in the desert." }]), [{ name: "Waterskin(4)", amount: 3 }]);
    assert.deepStrictEqual(P.tripNeeds([{ text: "You catch a shrimp." }]), []);
});

test("a walk's refusal keeps every requirement it names: a boat fare with a grove's doors behind it is a gate, not a toll (live: LpAlkh 3661, teak)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const live = "The way to (2828, 3079, 0) needs: Musa Point Captain Tobias (items COINS=30); Grapple Strong Tree (53 Agility, 42 Ranged, 21 Strength, items CROSSBOW=1, items MITH_GRAPPLE=1); Grapple Strong Tree (53 Agility, 42 Ranged, 21 Strength, items CROSSBOW=1, items MITH_GRAPPLE=1); Open Hardwood Grove Doors (items UNLOCK_KARAMJA_ELITE=1||6306=100)";
    const walk = P.walkFailure(live);
    assert.ok(walk.startsWith("failed: The way to") && walk.endsWith("6306=100)"), "not cut short");
    assert.strictEqual(P.itemNeeds(/needs: (.*)$/.exec(walk)[1]), null, "not only an item: gated");
    // The fare alone is still a toll it can pay.
    assert.deepStrictEqual(P.itemNeeds(/needs: (.*)$/.exec(P.walkFailure("The way to (2956, 3146, 0) needs: Musa Point Captain Tobias (items COINS=30)"))[1]), [{ name: "Coins", amount: 30 }]);
    // Any other failure stays a short line.
    assert.ok(P.walkFailure("x".repeat(500)).length <= 88);
    // Within one step, a refusal with requirements answers every further walk into the same region; elsewhere it walks.
    const seen = P.gatedWalks();
    assert.strictEqual(seen.known({ x: 2828, y: 3079 }), null);
    seen.note({ x: 2828, y: 3079 }, walk);
    assert.strictEqual(seen.known({ x: 2827, y: 3088 }), walk);
    assert.strictEqual(seen.known({ x: 3093, y: 3243 }), null);
    seen.note({ x: 3093, y: 3243 }, "failed: timeout");
    assert.strictEqual(seen.known({ x: 3093, y: 3243 }), null, "only a refusal that names requirements");
});

// Live 2026-12-21: "No /Sarah/i to trade with nearby" for hours. The memory was per item, so the next item sent it back to the same empty tile.
test("a keeper who was not there is not walked to again for another item, until it expires or is seen", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const at = { x: 3038, y: 3292, z: 0 };
    const sdk = fakeSdk({ npcClusters: (kind, keys, near) => keys.includes("sarah") && near.z === 0 ? [{ ...at }] : [] });
    const find = (places, item, now) => nearestKeepers(sdk, ["Sarah"], { x: 3040, y: 3290, z: 0 }, places, now, item).length;
    assert.strictEqual(find({}, "Rake", 0), 1);
    const gone = P.keeperSeen({}, "Sarah", at, { success: false, reason: "not_found", message: "No /^Sarah$/i to trade with nearby" }, 0);
    assert.strictEqual(find(gone, "Rake", MIN), 0);
    assert.strictEqual(find(gone, "Bucket", MIN), 0);
    assert.strictEqual(find(gone, "Bucket", 31 * MIN), 1);
    // A shop that did not open for another reason says nothing about its keeper; one that opened clears the memory.
    assert.deepStrictEqual(P.keeperSeen({}, "Sarah", at, { success: false, message: "I can't reach that!" }, 0), {});
    assert.deepStrictEqual(P.keeperSeen({}, "Sarah", at, { success: true }, 0), {});
    assert.strictEqual(find(P.keeperSeen(gone, "Sarah", at, { success: true }, 2 * MIN), "Bucket", 3 * MIN), 1);
});

// Live 2026-12-24 (Wanted!, Contact!): four kinds of light, four trips to the one lamp shop behind Dorgesh-Kaan's door, each refused on the way.
test("a keeper behind a way it may not take is not walked to for the next item either", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const at = { x: 2723, y: 5321, z: 0 }, shut = "failed: The way to (2724, 5320, 0) needs: Open Door (quest Death to the Dorgeshuun)";
    const sdk = fakeSdk({ npcClusters: (kind, keys, near) => keys.includes("miltog") && near.z === 0 ? [{ ...at }] : [] });
    const find = (places, item, now) => nearestKeepers(sdk, ["Miltog"], { x: 3164, y: 3487, z: 0 }, places, now, item).length;
    const past = P.keeperPast({}, "Miltog", at, shut, 0);
    assert.strictEqual(find({}, "Oil lamp", 0), 1);
    assert.strictEqual(find(past, "Oil lamp", MIN), 0);
    assert.strictEqual(find(past, "Oil lamp", 31 * MIN), 1);
    // A thing to bring for the way, or a walk that was only slow: nothing about the shop.
    for (const walk of ["failed: timeout", "ok", null, "failed: The way to (1, 2, 0) needs: Go-through Shantay pass (items SHANTAY_PASS=1)"]) assert.deepStrictEqual(P.keeperPast({}, "Miltog", at, walk, 0), {});
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Places\.keeperPast\(Places\.note\(places, k, false, now\), keeper, at, result\.walk, now\); continue;/);
});

// Live 2026-12-22 (17 of 40 new accounts): Khazard's store sells flour and its keeper is a "Shop keeper", so every general store of the game
// was toured for it, Lumbridge to Rimmington, none of which stocks it. The shop list says which shops do; the map says where those stand.
test("a buy goes only to the shops that stock the item, not to every keeper of the same name", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const LUMBRIDGE = { x: 3211, y: 3246, z: 0 }, KHAZARD = { x: 2566, y: 3150, z: 0 }, WYDIN = { x: 3014, y: 3205, z: 0 };
    const LIST = [{ name: "Lumbridge General Store", currency: "coins", keepers: [{ id: 1, name: "Shop keeper" }], stock: ["Bucket"] },
        { name: "Khazard General Store", currency: "coins", keepers: [{ id: 2, name: "Shop keeper" }], stock: ["Pot of flour"] },
        { name: "Food Store", currency: "coins", keepers: [{ id: 3, name: "Wydin" }], stock: ["Pot of flour"] }];
    const AT = { names: { "shop keeper": [LUMBRIDGE, KHAZARD], wydin: [WYDIN] }, shops: { "lumbridge general store": [LUMBRIDGE], "khazard general store": [KHAZARD], "food store": [WYDIN] } };
    const make = (kinds = AT) => (fakeSdk({ shops: ({ item }) => LIST.filter(s => s.stock.some(i => i.toLowerCase() === String(item).toLowerCase())),
        npcClusters: (kind, keys, near) => near.z === 0 ? keys.flatMap(k => kinds[kind]?.[k] ?? []).map(a => ({ ...a })) : [] }));
    const find = (sdk, names, item) => nearestKeepers(sdk, names, { x: 3222, y: 3218, z: 0 }, {}, 0, item).map(k => k.keeper + "@" + k.at.x);
    assert.deepStrictEqual(find(make(), ["Shop keeper", "Wydin"], "Pot of flour"), ["Wydin@3014", "Shop keeper@2566"], "nearest first, and Lumbridge's has none");
    assert.deepStrictEqual(find(make(), ["Shop keeper"], "Bucket"), ["Shop keeper@3211"]);
    // Selling, and an item the list does not know, keep the keepers by name; so does a map that cannot place shops.
    assert.deepStrictEqual(find(make(), ["Shop keeper"], "sell"), ["Shop keeper@3211", "Shop keeper@2566"]);
    assert.deepStrictEqual(find(make({ names: AT.names }), ["Wydin"], "Pot of flour"), ["Wydin@3014"]);
});

test("no shop is out of reach for its distance: only the route planner says so (Shantay's waterskins from the Grand Exchange, 504 tiles)", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const at = { shantay: [{ x: 3304, y: 3123, z: 0 }], sarah: [{ x: 3040, y: 3290, z: 0 }] };
    const sdk = fakeSdk({ npcClusters: (kind, keys, near) => kind === "names" && near.z === 0 ? keys.flatMap(k => at[k] ?? []) : [] }), here = { x: 3164, y: 3487, z: 0 };
    const find = names => nearestKeepers(sdk, names, here, {}, 0, "Waterskin(4)").map(k => k.keeper);
    assert.deepEqual(find(["Shantay"]), ["Shantay"]);
    assert.deepEqual(find(["Shantay", "Sarah"]), ["Sarah", "Shantay"], "the nearest first");
});

// Live 23 Dec 2026: Nurmof's pickaxe shop under Falador counted as 6,400 tiles away (its map is drawn that far north), so 20 of 120 new
// accounts set out for Varlamore for an iron pickaxe.
test("a shop underground is as far as the ground above it", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const at = { nurmof: [{ x: 2998, y: 9844, z: 0 }], toothy: [{ x: 1452, y: 3858, z: 0 }] };
    const sdk = fakeSdk({ npcClusters: (kind, keys, near) => kind === "names" && near.z === 0 ? keys.flatMap(k => at[k] ?? []) : [] });
    const found = nearestKeepers(sdk, ["Toothy", "Nurmof"], { x: 3222, y: 3218, z: 0 }, {}, 0, "Iron pickaxe");
    assert.deepEqual(found.map(k => [k.keeper, k.d]), [["Nurmof", 224 + 226], ["Toothy", 1770 + 640]]);
    assert.equal(found[0].at.y, 9844, "it still walks to the shop itself");
    assert.equal(nearestKeepers(sdk, ["Nurmof"], { x: 3010, y: 9840, z: 0 }, {}, 0, "Iron pickaxe")[0].d, 12 + 4, "from down there too");
});

// Live 23 Dec 2026: 23 of 120 went to Varrock's Sarah to browse Sarah's Farming shop, which is the other Sarah's.
test("browsing a shop goes to the keeper of that shop, not to the nearest of the same name", () => {
    const { nearestKeepers } = require("./fixtures/source.cjs").player();
    const VARROCK = { x: 3235, y: 3383, z: 0 }, FARM = { x: 3038, y: 3292, z: 0 };
    const at = { names: { sarah: [VARROCK, FARM] }, shops: { "sarah's farming shop.": [FARM] } }, here = { x: 3204, y: 3417, z: 0 };
    const make = kinds => (fakeSdk({ npcClusters: (kind, keys, near) => near.z === 0 ? keys.flatMap(k => kinds[kind]?.[k] ?? []) : [] }));
    const find = kinds => nearestKeepers(make(kinds), ["Sarah"], here, {}, 0, "browse", true, here, { shop: "Sarah's Farming shop." }).map(k => k.at.x);
    assert.deepEqual(find(at), [FARM.x]);
    assert.deepEqual(find({ names: at.names }), [VARROCK.x, FARM.x], "a map that cannot place the shop: by name");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /nearestKeepers\(sdk, step\.keepers, here, places, now, "browse", policy\.wilderness, undefined, \{ shop: step\.shop \}\)/);
});

test("a boat fare on the way to a place of work: out of the bank before it sets off, kept in the bag for the way (live 2026-12-25: Port Roberts' stalls, 'items COINS=3400', given up with 19,000 in the bank)", () => {
    const Life = require("../../../src/Life.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js");
    const stall = { x: 1863, y: 3292, z: 0 }, walk = "failed: The way to (1863, 3292, 0) needs: Charter Trader Crewmember (items COINS=3400)", now = 1000;
    assert.deepEqual(Life.fareAsked(walk, stall, { carried: 500, banked: 19000 }), { x: 1863, y: 3292, amount: 3400 });
    assert.equal(Life.fareAsked(walk, stall, { carried: 500, banked: 5000 }), null, "not most of what it has");
    assert.equal(Life.fareAsked("failed: The way to (1, 1, 0) needs: Charter Trader Crewmember (50 Sailing, items COINS=3400)", stall, { banked: 90000 }), null, "its level is short too");
    assert.equal(Life.fareAsked("failed: No route", stall, { banked: 90000 }), null);
    const fares = Life.faresAfter([], { x: 1863, y: 3292, amount: 3400 }, now), step = { do: "gather", area: { x: 1866, y: 3288, z: 0 } };
    const far = { x: 3200, y: 3200, z: 0 }, go = (s, here, carried, banked = 19000, t = now) => Life.withFare(s, fares, { here, carried, banked, now: t });
    const out = go(step, far, 500);
    assert.deepEqual([out.do, out.items, out.amounts], ["withdraw", ["Coins"], { Coins: 6300 }], "there and back");
    assert.deepEqual(go(step, far, 6800), { ...step, fare: 6800 });
    assert.equal(go(step, far, 3500).fare, 6800, "enough to go");
    assert.equal(go(step, { x: 1870, y: 3300, z: 0 }, 100), step, "it is there");
    const other = { ...step, area: { x: 3000, y: 3000 } };
    assert.equal(go(other, far, 0), other);
    assert.equal(go(step, far, 0, 100), step, "nothing to pay it with: the walk says so again");
    assert.equal(go(step, far, 0, 19000, now + 3 * 3600 * 1000), step, "old news");
    assert.equal(Q.purseFor({ ...step, fare: 6800 }), 6800);
    assert.equal(Q.purseFor(step), 0);
    const source = require("./fixtures/source.cjs").source();
    assert.match(source, /result\.fareAsked = Life\.fareAsked\(walk, area/);
    assert.match(source, /fares: Life\.faresAfter\(life\?\.fares, step\.fareAsked, /);
    assert.equal((source.match(/!result\.fareAsked && /g) ?? []).length + (source.match(/cutOff && !result\.fareAsked\)/g) ?? []).length, 3, 'its place is not given up on');
    assert.match(source, /step = Life\.withFare\(step, life\?\.fares, /);
});

test("a quest's way refused for several reasons still gets the one item it asks for", () => {
    // Live 2026-12-25: Eadgar's Ruse, its climbing boots lost in a death, was refused the same way 126 times and never fetched a pair.
    const walk = "The way to (2852, 10061, 1) needs: Manoeuvre-past Tight-gap (varbit 4462=1 (is 0)); Climb Rocks (items CLIMBING_BOOTS=1)";
    assert.deepStrictEqual(P.questWayItems(/needs: (.*)$/.exec(walk)[1]), [{ name: "Climbing boots", amount: 1 }]);
    assert.deepStrictEqual(P.questWayItems("Barnaby (items COINS=30)"), [{ name: "Coins", amount: 30 }], "one toll alone as before");
    assert.strictEqual(P.questWayItems("Open Door (quest Swan Song); Grapple Raft (items CROSSBOW=1, 39 Agility)"), null, "an item with a level is still a gate");
    assert.strictEqual(P.questWayItems("Open Door (varbit 2573=320 (is 65))"), null);
    assert.strictEqual(P.questWayItems("A (varbit 1=1); B (items KNIFE=1); C (items ROPE=1)"), null, "two different items: gear, not one errand");
});

test("a quest step's refused way is read with questWayItems", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const fare = Places\.questWayItems\(/);
});
