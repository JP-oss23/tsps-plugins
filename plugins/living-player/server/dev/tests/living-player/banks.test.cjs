"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const { banksToTry } = require("../../../src/Banks.LivingPlayer.js");
const Places = require("../../../src/Places.LivingPlayer.js");
// What the player SDK answers on TSPS (scripts/living-world-fixture.cjs): booths, chests, deposit boxes as the map places them.
const world = require("../../../src/World.LivingPlayer.js").fake({ ...require("./fixtures/world.json"),
    // NPCs offering Bank as npcClusters("options") finds them: Draynor's bankers behind the counter, the ghost banker in Port Phasmatys.
    offering: { bank: [{ name: "Banker", x: 3090, y: 3243, z: 0 }, { name: "Ghost banker", x: 3688, y: 3466, z: 0 }] } });

test("from Rimmington: the Crafting Guild chest is nearest on the map; once it fails (the guild's door), Draynor's booths", () => {
    const here = { x: 2957, y: 3214, z: 0 };
    const [first] = banksToTry({ world, here });
    assert.deepStrictEqual([first.kind, first.x, first.y], ["bank", 2936, 3280]);
    const [next] = banksToTry({ world, here, places: Places.note({}, first.k, false, 0), now: 1000 });
    assert.deepStrictEqual([next.x >> 3, next.y >> 3], [3091 >> 3, 3242 >> 3]);
    assert.ok(banksToTry({ world, here: { x: 2957, y: 3214, z: 0 }, kinds: ["bank", "deposit"] }).some(b => b.kind === "deposit"), "boxes when it only deposits");
});

test("booths and bankers at one counter are one bank", () => {
    const draynor = banksToTry({ world, here: { x: 3093, y: 3247, z: 0 }, radius: 10 });
    assert.strictEqual(draynor.length, 1, JSON.stringify(draynor));
});

test("from Lumbridge, the castle bank upstairs counts only when floors count", () => {
    const lumbridge = { x: 3222, y: 3218, z: 0 };
    assert.ok(!banksToTry({ world, here: lumbridge }).some(b => b.z === 2));
    const first = banksToTry({ world, here: lumbridge, planes: true })[0];
    // 27291 at 3209,3221 is a multiloc whose default look is a booth (the SDK lists it since TSPS #8412), one tile nearer than 18491.
    assert.deepStrictEqual([first.x, first.y, first.z], [3209, 3221, 2]);
    // The courtyard's Bush-or-Bank-chest (10586, sdk.read.objectSites `variant`) is no bank a player sees (TSPS #8531).
    assert.ok(!banksToTry({ world, here: lumbridge, planes: true }).some(b => b.x === 3220 && b.y === 3217), "the variant chest is skipped");
});

test("Wilderness banks only when the character goes there", () => {
    const edge = { x: 3130, y: 3640, z: 0 };
    const wild = require("../../../src/World.LivingPlayer.js").fake({ sites: { "Bank chest": [{ name: "Bank chest", x: 3130, y: 3632, z: 0 }] } });
    assert.strictEqual(banksToTry({ world: wild, here: edge }).length, 0);
    assert.strictEqual(banksToTry({ world: wild, here: edge, wilderness: true })[0].y, 3632);
});

test("a bank that just failed is skipped, then tried again later", () => {
    const here = { x: 2957, y: 3214, z: 0 };
    const draynor = banksToTry({ world, here })[0];
    const places = Places.note({}, draynor.k, false, 0);
    assert.notStrictEqual(banksToTry({ world, here, places, now: 60 * 1000 })[0]?.k, draynor.k);
    assert.strictEqual(banksToTry({ world, here, places, now: 31 * 60 * 1000 })[0].k, draynor.k);
});

test("a route through the Al Kharid gate is closed to a character without the 10-coin toll, and dearer for one with it", () => {
    const { routeCost } = require("../../../src/Banks.LivingPlayer.js");
    const walk = [{ kind: "walk", tiles: [] }];
    const gate = [...walk, { kind: "transport", transport: { type: "door", menu: "Open Gate", from: [3267, 3227, 0], to: [3268, 3227, 0] }, arrive: { x: 3268, y: 3227, z: 0 } }, ...walk];
    const ladder = [...walk, { kind: "transport", transport: { menu: "Climb-up Ladder", from: [3100, 3200, 0], to: [3100, 3200, 1] }, arrive: { x: 3100, y: 3200, z: 1 } }];
    assert.strictEqual(routeCost(50, walk, 0), 50);
    assert.strictEqual(routeCost(50, ladder, 0), 100);
    assert.strictEqual(routeCost(50, gate, 9), Infinity);
    assert.ok(routeCost(50, gate, 10) > routeCost(50, ladder, 10));
    // Coins unknown: as if it could pay.
    assert.ok(Number.isFinite(routeCost(50, gate)));
});

test("the player's bank picker considers banks on other floors (Lumbridge Castle's is on floor 2; live: bud walked past it)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Banks\.banksToTry\(\{ world, here(: World\.surface\(here\))?, kinds, places, now, wilderness, radius, planes: true \}\)/);
});

// Owner, 2026-12-21: "bots should always roughly know their bank or check it".
test("a character that has never looked in its bank looks first, whatever it meant to do; then it knows", () => {
    const { lookFirst } = require("../../../src/Banks.LivingPlayer.js");
    const step = { do: "gather", why: "chops willows" };
    const look = lookFirst({ step, bankSource: "unknown", hasBank: true, attacked: false, now: 1e6 });
    assert.deepStrictEqual([look?.do, look?.look, look?.items], ["bank", true, []]);
    assert.match(look.why, /chops willows/, "it says what it will do after");
    assert.strictEqual(lookFirst({ step, bankSource: "remembered", hasBank: true, now: 1e6 }), null, "a bank it remembers: on with the step");
    assert.strictEqual(lookFirst({ step, bankSource: "unknown", hasBank: false, now: 1e6 }), null, "no bank (Ultimate Ironman)");
    assert.strictEqual(lookFirst({ step, bankSource: "unknown", hasBank: true, attacked: true, now: 1e6 }), null, "not while something attacks it");
    for (const d of ["flee", "recover", "bank", "withdraw", "leave-scene"]) assert.strictEqual(lookFirst({ step: { do: d }, bankSource: "unknown", hasBank: true, now: 1e6 }), null, d + " already opens a bank or must not wait");
    assert.strictEqual(lookFirst({ step, bankSource: "unknown", hasBank: true, now: 1e6, lastLook: 1e6 - 60_000 }), null, "a look that just failed is not retried every step");
    assert.ok(lookFirst({ step, bankSource: "unknown", hasBank: true, now: 1e6 + 31 * 60_000, lastLook: 1e6 }), "but is after a while");
});

test("a look in the bank is judged by whether it saw the bank, not by what it put in", () => {
    const { verdict, STATUS } = require("../../../src/Activity.LivingPlayer.js");
    const before = { items: {}, coins: 0, xp: {} }, after = { items: {}, coins: 0, xp: {} };
    assert.strictEqual(verdict({ do: "bank", look: true, items: [] }, before, after, { bankAt: {}, bankSeen: 412 }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict({ do: "bank", look: true, items: [] }, before, after, { bankAt: {}, bank: "could not open: busy" }).status, STATUS.FAILED);
});

// Owner, 2026-12-21: "before a travel if close to a bank the bot will check for stuff that will help it get there faster".
test("before a long trip, near a bank, it takes out the runes of a teleport that lands near where it is going", () => {
    const { travelKit } = require("../../../src/Supplies.LivingPlayer.js");
    const w = require("./fixtures/world.json");
    const spells = w.methods.magic.filter(m => m.at?.teleport);
    const lumbridge = { x: 3222, y: 3218, z: 0 }, faladorPark = { x: 2990, y: 3380, z: 0 };
    const bank = { "law rune": 50, "air rune": 500, "water rune": 100, "fire rune": 100, "earth rune": 100 };
    const has = m => n => m[String(n).toLowerCase()] ?? 0;
    const base = { from: lumbridge, to: faladorPark, magic: 60, carried: () => 0, banked: has(bank), bankAt: { d: 12 }, spells };
    const kit = travelKit(base);
    assert.strictEqual(kit?.spell, "Falador Teleport");
    assert.deepStrictEqual(kit.amounts, { "Law rune": 2, "Air rune": 6, "Water rune": 2 }, "two casts' worth: there and once more");
    assert.match(kit.why, /Falador Teleport/);
    assert.strictEqual(travelKit({ ...base, magic: 30 }), null, "no teleport it can cast lands near enough (Varrock is no nearer)");
    assert.strictEqual(travelKit({ ...base, bankAt: { d: 40 } }), null, "the bank is not on the way: not worth the detour");
    assert.strictEqual(travelKit({ ...base, bankAt: null }), null, "no bank near");
    assert.strictEqual(travelKit({ ...base, banked: () => null }), null, "a bank it has not seen (it looks in it first, lookFirst)");
    assert.strictEqual(travelKit({ ...base, banked: has({ "law rune": 1, "air rune": 500, "water rune": 100 }) }), null, "not enough in the bank for a cast there and back");
    assert.strictEqual(travelKit({ ...base, carried: has({ "law rune": 5, "air rune": 20, "water rune": 5 }) }), null, "it carries them already: the walk casts it");
    assert.deepStrictEqual(travelKit({ ...base, carried: has({ "law rune": 2, "air rune": 1 }) })?.amounts, { "Air rune": 5, "Water rune": 2 }, "only what it lacks");
    assert.strictEqual(travelKit({ ...base, worn: [{ name: "Staff of air" }] })?.amounts["Air rune"], undefined, "a staff supplies the air");
    assert.strictEqual(travelKit({ ...base, to: { x: 3240, y: 3260, z: 0 } }), null, "a short trip: no detour");
});

test("a bank remembered only in part is looked in again, and a quest item missing from it is looked for there before it is bought", () => {
    const { lookFirst } = require("../../../src/Banks.LivingPlayer.js");
    const H = require("../../../src/Helper.LivingPlayer.js");
    assert.ok(lookFirst({ step: { do: "gather" }, bankSource: "partial", hasBank: true, now: 1e6 }));
    const get = { do: "qh-get", item: "Egg", count: 1, quest: "cooks_assistant", questName: "Cook's Assistant" };
    assert.equal(H.getFrom(get, { bankSource: "partial", holds: () => ({ banked: 0, known: true }) })?.do, "withdraw");
});

// Repair brief F8.
test("F8: no rune detour on a banking step, or when the runes would not fit the bag", () => {
    const { travelKit } = require("../../../src/Supplies.LivingPlayer.js");
    const spells = require("./fixtures/world.json").methods.magic.filter(m => m.at?.teleport);
    const has = m => n => m[String(n).toLowerCase()] ?? 0;
    const base = { from: { x: 3222, y: 3218, z: 0 }, to: { x: 2990, y: 3380, z: 0 }, magic: 60, carried: () => 0, banked: has({ "law rune": 50, "air rune": 500, "water rune": 100 }), bankAt: { d: 12 }, spells };
    assert.strictEqual(travelKit({ ...base, free: 3 })?.items.length, 3);
    for (const free of [0, 1, 2]) assert.strictEqual(travelKit({ ...base, free }), null, free + " free slots for three new stacks");
    const stacks = has({ "law rune": 1, "air rune": 1, "water rune": 1 });
    assert.strictEqual(travelKit({ ...base, free: 0, carried: stacks })?.items.length, 3, "onto stacks it carries: no room needed");
    assert.strictEqual(travelKit({ ...base, free: 0, carried: has({ "law rune": 1, "air rune": 1 }) }), null);
    for (const doing of ["bank", "withdraw"]) assert.strictEqual(travelKit({ ...base, free: 28, doing }), null, doing);
    assert.ok(travelKit({ ...base, free: 28, doing: "gather" }));
});

// Repair brief F9: the decisions of successive steps, on one small bag and bank.
test("F9: a full bag and a purchase paid from the bank: it makes room, takes the coins out once, and buys", () => {
    const S = require("../../../src/Supplies.LivingPlayer.js"), I = require("../../../src/Inventory.LivingPlayer.js");
    const persona = { thrift: 50 }, cost = 5000;
    const play = (bag, coins, bank) => {
        const did = [];
        for (let i = 0; i < 10; i++) {
            const names = [...bag, ...(coins ? ["Coins"] : [])], free = 28 - names.length;
            const slots = S.buySlots({ cost, carried: coins, banked: bank, persona });
            const ready = free < slots ? I.readyFor("buy", { carried: names, room: slots, bank: true, price: () => null }) : null;
            if (ready) {
                did.push("bank");
                for (const n of ready.items) for (let k = 0; k < (ready.amounts?.[n] ?? 28); k++) { const at = bag.indexOf(n); if (at >= 0) bag.splice(at, 1); }
                const put = S.cashToBank({ carried: coins, need: cost, persona }); coins -= put; bank += put;
                continue;
            }
            const take = S.cashFor({ carried: coins, banked: bank, need: cost, persona });
            if (take > 0) { did.push("withdraw"); coins += take; bank -= take; assert.ok(bag.length + 1 <= 28, "the coins had a slot"); continue; }
            did.push(coins >= cost ? "buy" : "cannot pay"); if (coins >= cost) { coins -= cost; bag.push("Rune axe"); } break;
        }
        assert.ok(bag.length + (coins ? 1 : 0) <= 28);
        return { did, coins, bank };
    };
    const logs = n => Array(n).fill("Oak logs");
    assert.deepStrictEqual(play(logs(28), 0, 20000).did, ["bank", "withdraw", "buy"]);
    assert.deepStrictEqual(play(logs(27), 0, 20000).did, ["bank", "withdraw", "buy"], "the coins take the last slot: room for both at once");
    assert.deepStrictEqual(play(logs(27), 6000, 0).did, ["bank", "buy"], "coins already out stay out");
    const end = play(logs(28), 0, 20000);
    assert.strictEqual(end.coins + end.bank, 20000 - cost);
    assert.strictEqual(play(logs(20), 0, 100).did.at(-1), "cannot pay");
    assert.ok(!play(logs(20), 0, 100).did.includes("withdraw"));
});

// Repair brief, hardcoded values: three rules share the number 6400 or sit beside it.
test("map geometry: a dungeon folds onto the ground above it by y, an instance is told by x, and a floor costs the same everywhere", () => {
    const W = require("../../../src/World.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js"), C = require("../../../src/Construction.LivingPlayer.js");
    const town = { x: 2893, y: 3431, z: 0 }, dungeon = { x: 2893, y: 9831, z: 0 }, copy = { x: 6500, y: 3400, z: 0 };
    assert.deepStrictEqual([town, dungeon, copy].map(W.underground), [false, true, false]);
    assert.deepStrictEqual(W.surface(dungeon), town);
    assert.strictEqual(W.surface(copy), copy);
    assert.deepStrictEqual([Q.climbOut(dungeon, town), Q.climbOut(dungeon, dungeon), Q.climbOut(town, dungeon), Q.climbOut(copy, town)], [true, false, false, false]);
    assert.deepStrictEqual([C.inHouse(copy), C.inHouse(dungeon)], [true, false]);
    assert.strictEqual(W.floorCost({ ...town, z: 1 }, town), W.FLOOR_TILES);
});

// Witch's Potion (wave 7, 2026-12-23): in Rimmington the nearest bank was the Crafting Guild's, behind a door that wants a brown apron; the
// step ended there and the quest with it, with Falador's bank up the road.
test("a bank behind something it lacks is passed over for the next one in the same step", () => {
    const { tryAnother } = require("../../../src/Banks.LivingPlayer");
    const guild = "failed: The way to (2936, 3280, 0) needs: Open Guild Door (items BROWN_APRON=1|MAX_CAPE=1|MAX_HOOD=1)";
    assert.strictEqual(tryAnother({ message: guild, tries: 0 }), true);
    assert.strictEqual(tryAnother({ message: guild, tries: 2 }), true);
    assert.strictEqual(tryAnother({ message: guild, tries: 3 }), false, "not for ever");
    assert.strictEqual(tryAnother({ message: "I can't reach that!", tries: 0 }), true, "as before: the other side of the counter, once");
    assert.strictEqual(tryAnother({ message: "I can't reach that!", tries: 1 }), false);
    assert.strictEqual(tryAnother({ message: "failed: danger on the way (Black Knight near 1,2)", tries: 0 }), false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Banks\.tryAnother\(\{ message: opened\?\.message, tries \}\)/);
});

// The same Rimmington trip (wave 8): a way that ends two tiles from the guild's chest ends outside its wall, so the guild was "reachable", and the
// walk then searched for the tile beside it, minutes in the route planner's queue, before it said the door wants an apron.
test("a bank that is a booth or chest is one it can stand beside, not two tiles from over a wall", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const asked = [];
    const plan = async (x, y, z, options) => { asked.push([x, y, options?.reach]); return x === 2936 && options.reach < 2 ? { result: "needs-requirements" } : { result: "planned", legs: [], cost: 100 }; };
    const missed = [], bank = await nearestBank(world, plan, { x: 2968, y: 3206, z: 0 }, { missed });
    assert.deepStrictEqual(asked[0], [2936, 3280, 1]);
    assert.notStrictEqual(bank.x, 2936);
    assert.ok(missed.length > 0, "remembered, so the next trip passes it over too");
});

test("where the map's NPCs stand is asked once for everybody, wherever they are", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    let asked = 0;
    const row = z => ({ key: "k" + z, x: 3200, y: 3200, z, count: 2, distance: 999 });
    // As on a server: each character has an SDK of its own over the one game cache.
    const character = () => {
        const sdk = fakeSdk({ data: { cache: { obj: () => null } }, npcClusters: (kind, keys, from) => { asked++; return from.z === 0 ? [row(0)] : []; }, npcClusterKeys: () => ["40", "90"] });
        return { sdk, world: World.of(sdk, sdk.data) };
    };
    const [a, b] = [character(), character()];
    assert.strictEqual(World.clusters(a.sdk, "names", ["shared test monster"], { x: 3210, y: 3200, z: 0 })[0].distance, 10);
    const once = asked;
    assert.strictEqual(World.clusters(b.sdk, "names", ["shared test monster"], { x: 2500, y: 3200, z: 0 })[0].distance, 700);
    assert.strictEqual(asked, once, "names, from another town");
    a.world.monstersNear({ x: 3205, y: 3200, z: 0 }, 33);
    const strong = asked;
    assert.deepStrictEqual(b.world.monstersNear({ x: 3190, y: 3200, z: 0 }, 33).map(c => c.distance), [10]);
    assert.deepStrictEqual(b.world.monstersNear({ x: 2190, y: 3200, z: 0 }, 33), []);
    assert.strictEqual(asked, strong, "strong monsters near a place");
});
