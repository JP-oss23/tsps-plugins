const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const { tryBarrier, reachOrWalk, reachableTarget, clickJitter, stepGap } = require("./fixtures/source.cjs").player();

// The SDK's actions keep private fields, so the wrapper must call methods on the real object.
class Actions {
    #clicks = 0;
    constructor(sdk) { this.sdk = sdk; }
    async interactLoc() { this.#clicks++; await this.sdk.waitForTicks(30); return { success: true, message: "settled after 30 ticks" }; }
    async walkTo() { this.#clicks++; return { success: true, clicks: this.#clicks }; }
}
test("a delayed attack checks the refreshed NPC and its line of sight before clicking", async () => {
    const sdk = reachSdk(), calls = [];
    const original = { name: "Imp", index: 7, id: 1, x: 1, y: 0, options: ["Attack"] };
    let next;
    Object.assign(sdk, fakeSdk({ self: () => 1, location: () => ({ x: 0, y: 0 }), getPlayer: () => ({ index: 9 }),
        getNearbyNpcs: () => sdk.tick ? [next] : [original], attackReach: () => ({ style: "ranged", distance: 5 }),
        projectileClear: (_, from, to) => to.x !== 3 }));
    const wrapped = reachOrWalk(fakeSdk({ attack: async n => { calls.push(n); return { success: true }; } }), sdk, () => null, () => 1);
    for (const delta of [{ x: 3 }, { x: 6 }, { id: 4 }, { hitpoints: 0 }, { interactingIndex: 8 }, { options: [] }]) {
        next = { ...original, ...delta };
        assert.equal((await wrapped.attack(original)).success, false);
    }
    next = { ...original, x: 4 };
    assert.equal((await wrapped.attack(original)).success, true);
    assert.deepStrictEqual(calls, [next]);
});

test("a gate click needs a visible change, backs off after failure, and can proceed through distinct doors", async () => {
    const sdk = reachSdk(), gate = { name: "Gate", x: 1, y: 0, options: ["Open"] };
    let doors = [gate], works = false;
    Object.assign(sdk, fakeSdk({ self: () => 1, location: () => ({ x: 0, y: 0 }), getNearbyLocs: () => doors }));
    const calls = [], places = {}, triedDoors = new Set();
    const open = () => tryBarrier({ sdk, target: { x: 5, y: 0 }, result: {}, places, triedDoors,
        failed: key => { places[key] = { lastFail: Date.now() }; },
        actions: { interactLoc: async d => { calls.push(d.x); if (works) doors = doors.filter(l => l !== d); return { success: true }; } } });
    assert.equal(await open(), false);
    assert.equal(await open(), false);
    triedDoors.clear();
    assert.equal(await open(), false);
    assert.deepStrictEqual(calls, [1]);
    Object.values(places)[0].lastFail -= 61000;
    triedDoors.clear();
    works = true;
    doors.push({ ...gate, x: 3 });
    assert.equal(await open(), true);
    assert.equal(await open(), true);
    assert.equal(await open(), false);
    assert.deepStrictEqual(calls, [1, 1, 3]);
});

test("dangerous approaches expire and remain specific to origin, destination and floor", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const from = { x: 100, y: 90 }, to = { x: 400, y: 240 };
    const seen = P.note({}, P.crossing(from,to), false, 100);
    assert.ok(P.unsafeApproach(seen, from, to, 101));
    assert.ok(!P.unsafeApproach(seen, from, { ...to,z:1 }, 101));
    assert.ok(!P.unsafeApproach(seen, { ...from,x:300 }, to, 101));
    assert.ok(!P.unsafeApproach(seen, from, to, 300100));
});

test("launches spread across ticks and repeated map lookups share only the same character's cache", () => {
    const { openingDelay } = require("./fixtures/source.cjs").player();
    const W = require("../../../src/World.LivingPlayer.js");
    const delays = Array.from({length: 50}, (_, i) => openingDelay("Bot " + i));
    assert.ok(new Set(delays).size >= 10);
    const here = { x: 70, y: 60, z: 0 };
    let reads = 0;
    const sdk = fakeSdk({ npcClusters: (_, keys, p) => { reads++; return [p]; } });
    const world = W.of(sdk);
    world.npcsNamed(["Cow"], here)[0].x = 0;
    assert.equal(world.npcsNamed(["Cow"], here)[0].x, 70);
    assert.equal(reads, 4);
    W.of(fakeSdk({ ...sdk })).npcsNamed(["Cow"], here);
    assert.equal(reads, 8);
});

function reachSdk() {
    const chat = [{ serial: 1, text: "old" }];
    const sdk = fakeSdk({ tick: 0, chat, getChat: () => chat, waitForTicks: async n => { for (let i = 0; i < n; i++) { sdk.tick++; await new Promise(r => setImmediate(r)); } } });
    return sdk;
}

test("a click that cannot reach returns the tick the game says so, not after the server's 30-tick walk-to-interact (live: bud's 18 s stands)", async () => {
    const sdk = reachSdk();
    const actions = reachOrWalk(new Actions(sdk), sdk);
    // The game says so on the second tick, by the fake clock: a real timer raced it.
    const wait = sdk.waitForTicks;
    sdk.waitForTicks = async n => { if (sdk.tick >= 1 && sdk.chat.length < 2) sdk.chat.push({ serial: 2, text: "I can't reach that!" }); return wait(n); };
    const r = await actions.interactLoc(/cow/, "Milk");
    assert.deepStrictEqual([r.success, r.reason], [false, "cant_reach"]);
    assert.ok(sdk.tick < 10, "returned after " + sdk.tick + " ticks");
    const w = await actions.walkTo(1, 2, 1);
    assert.strictEqual(w.success, true, "other methods still reach the real object's private fields");
});

test("a click that works returns the SDK's own answer", async () => {
    const sdk = reachSdk();
    const r = await reachOrWalk(new Actions(sdk), sdk).interactLoc(/cow/, "Milk");
    assert.deepStrictEqual([r.success, r.message], [true, "settled after 30 ticks"]);
});

test("a target named by pattern is the nearest one it can walk to, not the nearest behind a fence (live: bud's cow and wheat)", async () => {
    const sdk = reachSdk();
    const behind = { name: "Dairy cow", x: 1, y: 1, id: 8689, options: ["Milk"], distance: 1 }, open = { name: "Dairy cow", x: 5, y: 5, id: 8689, options: ["Milk"], distance: 4 };
    Object.assign(sdk, fakeSdk({ self: () => "me", getNearbyLocs: () => [open, behind], canReachObject: (me, l) => l === open,
        getNearbyNpcs: () => [{ name: "Sheep", index: 7, options: ["Shear"], distance: 1 }, { name: "Sheep", index: 9, options: ["Shear"], distance: 3 }],
        npcsNear: () => ["h7", "h9"], index: h => Number(h.slice(1)), canReachEntity: (me, h) => h === "h9" }));
    const clicked = [];
    const actions = reachOrWalk(fakeSdk({ interactLoc: async t => { clicked.push(t); return { success: true }; }, interactNpc: async t => { clicked.push(t); return { success: true }; } }), sdk);
    await actions.interactLoc(/^dairy cow$/i, "Milk");
    await actions.interactNpc(/^sheep$/i, "Shear");
    assert.strictEqual(clicked[0], open);
    assert.strictEqual(clicked[1].index, 9);
    assert.strictEqual(reachableTarget(sdk, "loc", /^dairy cow$/i, "Milk"), open);
    sdk.canReachObject = () => false;
    assert.ok(reachableTarget(sdk, "loc", /^dairy cow$/i, "Milk") instanceof RegExp, "none reachable: the SDK picks as before (and the caller walks round)");
});

test("each character clicks at its own pace: a less attentive one waits a tick more often, never more than two", () => {
    const seq = n => { let i = 0; return () => (i++ % n) / n; };
    const count = persona => { const j = clickJitter(persona, seq(100)); const out = Array.from({ length: 100 }, () => j()); return { late: out.filter(t => t > 0).length, max: Math.max(...out) }; };
    const focused = count({ attention: 100 }), dreamy = count({ attention: 0 });
    assert.ok(focused.late < dreamy.late, focused.late + " vs " + dreamy.late);
    assert.ok(focused.late >= 5 && dreamy.late <= 35, JSON.stringify({ focused, dreamy }));
    assert.ok(dreamy.max <= 2);
});

test("opening a shop the keeper cannot be reached for returns when the game says so (no 30-tick wait)", async () => {
    const sdk = reachSdk();
    class Shop { async openShop() { sdk.chat.push({ serial: 2, text: "I can't reach that!" }); await sdk.waitForTicks(30); return { success: false, reason: "timeout" }; } }
    const r = await reachOrWalk(new Shop(), sdk, () => null, () => 1).openShop(/shop keeper/i);
    assert.strictEqual(r.reason, "cant_reach");
    assert.ok(sdk.tick < 10, "returned after " + sdk.tick + " ticks");
});

test("the pause before the next step is 1 to 3 ticks, longer more often for a less attentive character (RSProx 371: 1 to 3 ticks)", () => {
    const seq = () => { let i = 0; return () => (i++ % 100) / 100; };
    const gaps = persona => { const r = seq(); return Array.from({ length: 100 }, () => stepGap(persona, r)); };
    const sum = a => a.reduce((n, g) => n + g, 0);
    const focused = gaps({ attention: 100 }), dreamy = gaps({ attention: 0 });
    for (const g of [...focused, ...dreamy]) assert.ok(g >= 1 && g <= 3);
    assert.ok(sum(focused) < sum(dreamy));
    assert.ok(focused.filter(g => g === 1).length >= 80, "an attentive character mostly reacts on the next tick");
});

// Live 2026-12-22, from the map (Fight Arena's chest, the Wizards' Tower staircase, Sir Vyvin's cupboard): the walk ended within a tile
// of the thing, behind a wall. x < 5 is this side; the door at 5,9 leads to the other, where the chest at 5,0 is clicked from 6,0.
function walled({ door = true, reach = null } = {}) {
    const me = { x: 4, y: 0, z: 0 }, asked = [], walks = [];
    const sdk = fakeSdk({ self: () => 1, location: () => ({ ...me }), tileBlocked: (_, t) => t.x === 5 && t.y === 0,
        canReachObject: reach ?? (() => me.x >= 5), waitForTicks: async () => {} });
    const plan = async (x, y, z, opts) => {
        asked.push([x, y, opts?.reach]);
        const from = { ...me }, cross = (x >= 5) !== (from.x >= 5);
        if (cross && !door) return { result: "no-route" };
        return { result: "planned", legs: cross ? [{ kind: "walk", tiles: [from, { x: 4, y: 9, z }] }, { kind: "transport", transport: { type: "map-door" }, arrive: { x: 5, y: 9, z } }, { kind: "walk", tiles: [{ x: 5, y: 9, z }, { x, y, z }] }]
            : x === from.x && y === from.y ? [] : [{ kind: "walk", tiles: [from, { x, y, z }] }] };
    };
    const actions = fakeSdk({ walkTo: async (x, y, tolerance) => { walks.push([x, y, tolerance]); Object.assign(me, { x, y }); return { success: true }; } });
    return { sdk, plan, actions, me, asked, walks };
}
test("a thing one tile off behind a wall is walked round to by the door, exactly, not called reached", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const w = walled(), chest = { name: "Chest", id: 75, x: 5, y: 0, z: 0, options: ["Search"] }, result = {};
    assert.equal(await otherSide({ ...w, target: chest, result }), true);
    assert.equal(w.walks.length, 1);
    assert.ok(w.me.x >= 5, "it stands on the chest's side");
    assert.equal(w.walks[0][2], 0, "to the very tile: within one tile is the wrong side again");
    assert.ok(w.asked.every(a => a[2] === 0), "planned to the very tile");
    assert.match(result.otherSide, /^Chest@5,0 from \d+,-?\d+$/);
});
// The Giant Dwarf, 2026-12-23: the Left boot lies on a table just inside Dromund's wall and his door stands open, so no way round goes
// "through a door"; four bots took it from the street 140 times.
test("an item behind a wall is taken from a tile with nothing between, the door standing open or not", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const boot = { name: "Left boot", id: 5062, x: 5, y: 0, z: 0 }, ground = w => { w.sdk.canReachObject = () => true; w.sdk.projectileClear = (_, a, b) => (a.x >= 5) === (b.x >= 5); w.sdk.tileBlocked = (_, t) => t.x === 5 && t.y === 0; return w; };
    const plain = async () => ({ result: "planned", legs: [{ kind: "walk", tiles: [] }] });
    const w = ground(walled()), result = {};
    assert.equal(await otherSide({ ...w, plan: plain, target: boot, result }), true);
    assert.deepEqual([w.walks.length, w.me.x >= 5, w.walks[0][2]], [1, true, 0]);
    assert.match(result.otherSide, /^Left boot@5,0 from /);
    const inside = ground(walled()); Object.assign(inside.me, { x: 5, y: 1 });
    assert.equal(await otherSide({ ...inside, plan: plain, target: boot, result: {} }), false, "nothing between already: another refusal");
    assert.equal(inside.walks.length, 0);
});
test("no way round, or a thing it can already click, sends no walk and few searches", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const chest = { name: "Chest", id: 75, x: 5, y: 0, z: 0 };
    const shut = walled({ door: false });
    assert.equal(await otherSide({ ...shut, target: chest, result: {} }), false);
    assert.equal(shut.walks.length, 0);
    assert.ok(shut.asked.filter(a => a[0] >= 5).length <= 2, "two searches that find nothing are enough: each may take seconds");
    const open = walled({ reach: () => true });
    assert.equal(await otherSide({ ...open, target: chest, result: {} }), false);
    assert.deepEqual([open.walks.length, open.asked.length], [0, 0]);
});
// Real map, 2026-12-22: the Arceuus church stairs (3x2) are climbed from their west side's second tile, which was never asked about.
test("the far tile of a larger thing's side is tried too", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const w = walled(); w.me.x = 2;
    w.sdk.canReachObject = () => w.me.x === 4 && w.me.y === 1;
    w.sdk.tileBlocked = (_, t) => t.x >= 5 && t.x <= 7 && t.y >= 0 && t.y <= 1 || t.x === 4 && t.y === 0 || t.y < 0;
    const plan = async (x, y) => x === 4 && y === 1 ? { result: "planned", legs: [{ kind: "transport", transport: { type: "map-door" } }] } : { result: "planned", legs: [] };
    assert.equal(await otherSide({ ...w, plan, target: { name: "Stairs", id: 1, x: 5, y: 0, z: 0 }, result: {} }), true);
});
// Temple of Ikov, 2026-12-23: the gate back to the entry room, shown turned open by somebody else, was walked through to be clicked from
// its other side, and the click took the bot back in.
test("walked through the very gate the step points at: that was the step, however its leaf stands", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const gate = { name: "Gate", id: 89, type: 0, orientation: 1, x: 5, y: 9, z: 0, options: ["Open"] };
    const go = async (target, door) => {
        const w = walled(); w.me.y = 9;
        const plan = async (x, y) => ({ result: "planned", legs: x >= 6 ? [{ kind: "transport", transport: { type: "map-door", object: door }, arrive: door }] : [] });
        w.sdk.tileBlocked = () => false; w.sdk.canReachObject = () => w.me.x >= 6;
        return otherSide({ ...w, plan, target, result: {} });
    };
    assert.equal(await go(gate, { x: 5, y: 10, z: 0 }), "through", "its other leaf");
    assert.equal(await go(gate, { x: 5, y: 20, z: 0 }), true, "another door further off: the gate is still to be clicked");
    assert.equal(await go({ ...gate, name: "Chest" }, { x: 5, y: 10, z: 0 }), true, "a chest behind a door");
});

// Real map, 2026-12-22: at a quest's locked door (Guidor, Witch's House, the Mourners' trapdoor) every side planned through the same
// door, and it was tried up to eight times, up to a minute for one click.
test("a locked door is tried twice at most, not once for every side of the thing behind it", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player();
    const w = walled(), walks = [];
    const actions = fakeSdk({ walkTo: async (x, y) => { walks.push([x, y]); return { success: false, reason: "cant_reach" }; } });
    assert.equal(await otherSide({ ...w, actions, target: { name: "Chest", id: 75, x: 5, y: 0, z: 0 }, result: {} }), false);
    assert.equal(walks.length, 2);
});
test("a click the game says it cannot reach walks to the other side first, then clicks again", async () => {
    const { wayTo } = require("../../../src/Questing.LivingPlayer.js");
    const did = [], step = (name, answer) => async () => { did.push(name); return answer; };
    const click = await wayTo({ click: { success: false, reason: "cant_reach" }, near: true, redo: step("click", { success: true }), otherSide: step("other side", true), approach: step("walk", true), openBarrier: step("door", true), across: step("across", true) });
    assert.deepEqual([did, click.success], [["other side", "click"], true]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /otherSide: \(\) => otherSide\(\{ sdk, actions, plan, target, result \}\)/);
});

test("a barred way: the obstacle in view is crossed, as a player does (22 Dec: Porcine's Blockage, the Corsair ship's gangplank, Khazard's crumbled wall)", async () => {
    const { pastObstacle } = require("./fixtures/source.cjs").player();
    const P = require("../../../src/Places.LivingPlayer.js");
    const here = { x: 3158, y: 9713, z: 0 }, cave = { x: 3164, y: 9676, z: 0 };
    const block = { name: "Blockage", id: 40331, x: 3156, y: 9704, z: 0, options: ["Climb-over"] };
    const rope = { name: "Rope", id: 40330, x: 3158, y: 9714, z: 0, options: ["Climb-up"] };
    const crate = { name: "Crate", id: 1, x: 3158, y: 9710, z: 0, options: ["Search"] };
    assert.equal(P.obstacle([rope, crate, block], here, cave, new Set()), block, "a way across, not a way up or a thing to search");
    assert.equal(P.obstacle([block], here, cave, new Set(["3156,9704,0"])), null, "each once");
    // The way in is on the far side (Tree Gnome Village: a locked door by the ladder at 2503,3252, the crumbled wall at 2509,3253).
    const wall = { name: "Crumbled wall", x: 2509, y: 3253, z: 0, options: ["Climb-over"] };
    assert.equal(P.obstacle([wall], { x: 2502, y: 3250, z: 0 }, { x: 2503, y: 3252, z: 0 }, new Set()), wall, "a few tiles round");
    assert.equal(P.obstacle([{ ...block, x: 3158, y: 9728 }], here, cave, new Set()), null, "not one that leads away from it");
    let at = here;
    const sdk = fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: () => [rope, crate, block], getDialog: () => null, waitForTicks: async () => {} });
    const clicks = [], tried = new Set(), result = {};
    const actions = fakeSdk({ interactLoc: async (l, option) => { clicks.push(l.name + ":" + option); at = { x: 3156, y: 9702, z: 0 }; return { success: true }; } });
    assert.equal(await pastObstacle({ sdk, actions, target: cave, tried, result }), true);
    assert.deepEqual([clicks, result.obstacles], [["Blockage:Climb-over"], ["Blockage@3156,9704"]]);
    assert.equal(await pastObstacle({ sdk, actions, target: cave, tried, result }), false, "none left to try");
});

test("a door that asks first is answered and crossed: the banquet hall's guard (Black Knights' Fortress, 22 Dec)", async () => {
    const door = { name: "Door", x: 3020, y: 3515, z: 0, options: ["Open"] };
    let at = { x: 3019, y: 3515, z: 0 }, asked = null, read = 0;
    const sdk = fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: () => [door], getChat: () => [], getDialog: () => asked, waitForTicks: async () => {} });
    const actions = fakeSdk({ interactLoc: async () => { asked = { options: ["I don't care. I'm going in anyway."] }; return { success: true }; } });
    const talkOn = async () => { read += 1; asked = null; at = { x: 3021, y: 3515, z: 0 }; };
    assert.equal(await tryBarrier({ sdk, actions, target: { x: 3022, y: 3518, z: 0 }, triedDoors: new Set(), places: {}, result: {}, failed: () => {}, talkOn }), true);
    assert.equal(read, 1);
});

test("a door whose Yes takes a few ticks to let the player in counts as crossed (Fight Arena, 23 Dec)", async () => {
    const door = { name: "Door", x: 2606, y: 3152, z: 0, options: ["Open"] };
    let at = { x: 2607, y: 3151, z: 0 }, asked = null, said = false, waited = 0;
    const sdk = fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: () => [door], getChat: () => [], getDialog: () => asked,
        waitForTicks: async n => { if (said) { waited += n; if (waited >= 5) at = { x: 2602, y: 3154, z: 0 }; } } });
    const actions = fakeSdk({ interactLoc: async () => { asked = { options: ["Yes.", "No."] }; return { success: true }; } });
    const talkOn = async () => { asked = null; said = true; };
    const failed = [];
    assert.equal(await tryBarrier({ sdk, actions, target: { x: 2602, y: 3153, z: 0 }, triedDoors: new Set(), places: {}, result: {}, failed: k => failed.push(k), talkOn }), true);
    assert.deepEqual(failed, []);
});

test("an NPC that shows nothing to click is tried through the door between (Fight Arena's Sammy, 23 Dec)", async () => {
    const { behindDoor } = require("./fixtures/source.cjs").player();
    const sammy = { name: "Sammy Servil", x: 2602, y: 3153, options: [] }, opened = [];
    const openBarrier = async t => { opened.push(t.name); return true; };
    assert.equal((await behindDoor({ npc: sammy, wanted: "Talk-to", openBarrier })).success, true);
    const shop = { name: "Baker", x: 1, y: 1, options: ["Trade", "Examine"] };
    const no = await behindDoor({ npc: shop, wanted: "Talk-to", openBarrier });
    assert.equal(no.success, false);
    assert.match(no.message, /no Talk-to on Baker \(Trade, Examine\)/);
    assert.deepEqual(opened, ["Sammy Servil"], "an NPC with other options is not behind a door");
    assert.equal((await behindDoor({ npc: sammy, wanted: "Talk-to", openBarrier: async () => false })).success, false);
});

test("a door round the corner of a small room is tried when none stands in line (Sea Slug's cabin)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const door = { name: "Door", x: 2767, y: 3285, z: 1, options: ["Open"] }, here = { x: 2768, y: 3288, z: 1 }, kennith = { x: 2766, y: 3288, z: 1 };
    assert.equal(P.blockingDoor([door], here, kennith, new Set()), door);
    assert.equal(P.blockingDoor([door], here, kennith, new Set(["2767,3285,1"])), null);
    assert.equal(P.blockingDoor([door], here, { x: 2700, y: 3288, z: 1 }, new Set()), null, "only for a thing close by");
});

test("with no route there, the doors of a maze are tried from further off, and one that lets it through and shuts again counts (Ernest the Chicken's levers)", async () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const door = { name: "Door", x: 3108, y: 9758, z: 0, options: ["Open"] }, lever = { x: 3118, y: 9752, z: 0 };
    let at = { x: 3112, y: 9758, z: 0 };
    assert.equal(P.blockingDoor([door], at, lever, new Set()), null, "not for any far thing");
    assert.equal(P.blockingDoor([door], at, lever, new Set(), { maze: true }), door);
    const chat = [], failed = [];
    const sdk = fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: () => [door], getChat: () => chat, getDialog: () => null, waitForTicks: async () => {} });
    const run = (to, says) => tryBarrier({ sdk, target: lever, maze: true, triedDoors: new Set(), places: {}, result: {}, failed: k => failed.push(k),
        actions: { interactLoc: async () => { at = to; if (says) chat.push({ serial: 1, type: "game", text: says }); return { success: true }; } } });
    assert.equal(await run({ x: 3108, y: 9757, z: 0 }), true);
    assert.deepEqual(failed, []);
    at = { x: 3112, y: 9758, z: 0 };
    assert.equal(await run({ x: 3108, y: 9759, z: 0 }, "The door is locked firmly in place."), false, "walked up to, but locked");
    assert.equal(failed.length, 1);
});

test("a wall to push is a way across, other things to push are not (Black Knights' Fortress: the room over the cauldron, 23 Dec)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const here = { x: 3027, y: 3508, z: 1 }, amik = { x: 2956, y: 3339, z: 0 };
    const wall = { name: "Wall", id: 2341, x: 3030, y: 3510, z: 1, options: ["Push"] }, stone = { name: "Boulder", x: 3028, y: 3508, z: 1, options: ["Push"] };
    assert.equal(P.obstacle([stone, wall], here, amik, new Set()), wall);
    assert.equal(P.acrossOption(wall), "Push");
    assert.equal(P.obstacle([stone], here, amik, new Set()), null);
});

test("a maze is walked door by door, the one nearest the goal of those it can click first, until the goal is in reach (Ernest the Chicken's lever E, 23 Dec)", async () => {
    const { throughMaze } = require("./fixtures/source.cjs").player();
    const lever = { name: "Lever E", id: 150, x: 3097, y: 9767, z: 0, options: ["Pull"] };
    const door = (x, y) => ({ name: "Door", x, y, z: 0, options: ["Open"] });
    // The rooms and the doors between them, as they stand with only lever D down; the others are locked.
    const rooms = { south: { x: 3108, y: 9745 }, empty: { x: 3102, y: 9760 }, west: { x: 3098, y: 9760 }, north: { x: 3097, y: 9766 } };
    const doors = [{ d: door(3108, 9758), of: ["south", "cd"], locked: true }, { d: door(3100, 9755), of: ["south", "sw"], locked: true }, { d: door(3102, 9758), of: ["south", "empty"] },
        { d: door(3102, 9763), of: ["empty", "north2"], locked: true }, { d: door(3100, 9760), of: ["empty", "west"] }, { d: door(3097, 9763), of: ["west", "north"] }];
    let room = "south"; const clicked = [], chat = [];
    const sdk = fakeSdk({ self: () => 1, location: () => ({ ...rooms[room], z: 0 }), getChat: () => chat, getDialog: () => null, waitForTicks: async () => {},
        getNearbyLocs: () => [lever, ...doors.map(e => e.d)],
        canReachObject: (_, l) => l === lever ? room === "north" : doors.find(e => e.d === l).of.includes(room) });
    const actions = fakeSdk({ interactLoc: async l => {
        const e = doors.find(x => x.d === l); clicked.push(l.x + "," + l.y);
        if (e.locked) chat.push({ serial: clicked.length, type: "game", text: "The door is locked." }); else room = e.of.find(r => r !== room);
        return { success: true };
    } });
    const go = goal => throughMaze({ sdk, actions, target: goal, triedDoors: new Set(), places: {}, result: {}, failed: () => {} });
    assert.equal(await go(lever), true);
    assert.deepEqual(clicked, ["3102,9758", "3102,9763", "3100,9760", "3097,9763"]);
    // Across the map is no maze.
    room = "south"; clicked.length = 0;
    assert.equal(await go({ x: 2956, y: 3339, z: 0 }), false);
    assert.deepEqual(clicked, []);
});

test("in a maze, a door that opens though the client's reach rule says it cannot be clicked is tried too, the nearest first (Ernest the Chicken, wave 24)", async () => {
    const { throughMaze } = require("./fixtures/source.cjs").player();
    const lever = { name: "Lever E", id: 150, x: 3097, y: 9767, z: 0, options: ["Pull"] };
    const door = (x, y, options = ["Open"]) => ({ name: "Door", x, y, z: 0, options });
    const near = door(3102, 9758), west = door(3100, 9760), north = door(3097, 9763);
    let at = { x: 3108, y: 9745 }; const clicked = [];
    const after = new Map([[near, { x: 3102, y: 9762 }], [west, { x: 3098, y: 9760 }], [north, { x: 3097, y: 9766 }]]);
    const sdk = fakeSdk({ self: () => 1, location: () => ({ ...at, z: 0 }), getChat: () => [], getDialog: () => null, waitForTicks: async () => {},
        getNearbyLocs: () => [lever, door(3100, 9755, []), near, west, north], canReachObject: (_, l) => l === lever && at.y === 9766 });
    const actions = fakeSdk({ interactLoc: async l => { clicked.push(l.x + "," + l.y); at = after.get(l); return { success: true }; } });
    assert.equal(await throughMaze({ sdk, actions, target: lever, triedDoors: new Set(), places: {}, result: {}, failed: () => {} }), true);
    assert.deepEqual(clicked, ["3102,9758", "3100,9760", "3097,9763"]);
});

// Live 2026-12-23: Tale of the Righteous's cave: "No route" to the altar from the rope, 28 tiles from the Magic Gate the way leads through.
// Live 2026-12-23: Mountain Daughter's pool: the flat stone takes a plank, and Jump-across does nothing.
test("an obstacle its click does not cross takes what the step has it carry (Mountain Daughter's plank)", async () => {
    const { pastObstacle } = require("./fixtures/source.cjs").player();
    const stone = { name: "Flat stone", id: 5850, x: 2775, y: 3691, z: 0, options: ["Jump-across"] }, pool = { x: 2781, y: 3689, z: 0 };
    const run = async (keep, names) => {
        let at = { x: 2773, y: 3691, z: 0 }; const used = [];
        const sdk = fakeSdk({ self: () => 1, location: () => ({ ...at }), waitForTicks: async () => {}, getDialog: () => null, getNearbyLocs: () => [stone], getInventory: () => names.map((name, slot) => ({ name, slot })) });
        const actions = fakeSdk({ interactLoc: async () => ({ success: true }), useItemOnLoc: async (item, loc) => { used.push(item.name); if (item.name === "Plank") at = { x: 2779, y: 3690, z: 0 }; return { success: true }; } });
        return [await pastObstacle({ sdk, actions, target: pool, tried: new Set(), result: {}, keep }), used];
    };
    assert.deepEqual(await run(["A staff or a pole", "Any plank"], ["Rope", "Pole", "Plank", "Coins"]), [true, ["Pole", "Plank"]]);
    assert.deepEqual(await run([], ["Rope", "Plank"]), [false, []], "only what the step names");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /talkOn: answer, back, keep: step\?\.keep \}\)/);
});

test("a gate that offers only Pass is a way across, seen from as far as the rope down (Tale of the Righteous)", async () => {
    const { pastObstacle } = require("./fixtures/source.cjs").player();
    const gate = { name: "Magic Gate", id: 32507, x: 1171, y: 9946, z: 0, options: ["Pass"] }, altar = { x: 1172, y: 9929, z: 0 };
    let at = { x: 1169, y: 9973, z: 0 }; const clicked = [];
    const sdk = fakeSdk({ self: () => 1, location: () => ({ ...at }), waitForTicks: async () => {}, getDialog: () => null, getNearbyLocs: ({ radius }) => (Math.max(Math.abs(gate.x - at.x), Math.abs(gate.y - at.y)) <= radius ? [gate] : []) });
    const actions = fakeSdk({ interactLoc: async (l, option) => { clicked.push(option); at = { x: 1171, y: 9945, z: 0 }; return { success: true }; } });
    assert.equal(await pastObstacle({ sdk, actions, target: altar, tried: new Set(), result: {} }), true);
    assert.deepEqual(clicked, ["Pass"]);
});

test("a rope swing with no route known is a way off an island (Watchtower's Grew, wave 22)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const swing = { name: "Ropeswing", id: 23570, x: 2511, y: 3090, z: 0, options: ["Swing-on"] };
    assert.equal(P.obstacle([swing], { x: 2511, y: 3085, z: 0 }, { x: 2544, y: 3112, z: 0 }, new Set()), swing);
    assert.equal(P.acrossOption(swing), "Swing-on");
    assert.equal(P.acrossOption({ name: "Barbarian", options: ["Swing"] }), null);
});

test("a maze's doors are tried for as far across as its rooms are gone through (Ernest the Chicken's way out, wave 25)", () => {
    const P = require("../../../src/Places.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js");
    const door = { name: "Door", x: 3100, y: 9755, z: 0, options: ["Open"] }, here = { x: 3092, y: 9755, z: 0 };
    const target = Q.barredBy({ seen: [], here, walk: "failed: No route", step: { ids: [132], at: { x: 3118, y: 9754, z: 0 } } });
    assert.ok(target, "26 across is one maze");
    assert.equal(P.mazeDoor([door], here, target, new Set()), door);
    assert.equal(P.mazeDoor([door], here, { x: 3122, y: 9785, z: 0 }, new Set()), door, "its far corner");
    assert.equal(P.mazeDoor([door], here, { x: 3130, y: 9754, z: 0 }, new Set()), null, "too far to be a maze");
});

test("the one way on is this quest's own reward: back across what it came over, then the walk again (Watchtower's gap)", async () => {
    const { pastObstacle } = require("./fixtures/source.cjs").player();
    const P = require("../../../src/Places.LivingPlayer.js");
    const refused = "failed: The way to (2553, 3033, 0) needs: Climb Crumbling wall (quest Watchtower)";
    assert.equal(P.shutOff(refused, "Watchtower"), true);
    assert.equal(P.shutOff("failed: No route from (1, 1, 0) to (2, 2, 0)", "Watchtower"), true);
    assert.equal(P.shutOff("failed: The way to (1, 1, 0) needs: Boat (quest The Grand Tree)", "Watchtower"), false, "another quest's gate stays one");
    assert.equal(P.shutOff("ok", "Watchtower"), false);
    const here = { x: 2545, y: 3032, z: 0 }, cave = { x: 2554, y: 3035, z: 0 };
    const gap = { name: "Gap", id: 2831, x: 2531, y: 3029, z: 0, options: ["Jump-Over"] };
    assert.equal(P.obstacle([gap], here, cave, new Set()), null);
    assert.equal(P.obstacle([gap], here, cave, new Set(), { back: true }), gap);
    let at = here; const radii = [];
    const sdk = fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: ({ radius }) => { radii.push(radius); return radius >= 20 ? [gap] : []; }, getDialog: () => null, waitForTicks: async () => {} });
    const actions = fakeSdk({ interactLoc: async () => { at = { x: 2531, y: 3026, z: 0 }; return { success: true }; } });
    assert.equal(await pastObstacle({ sdk, actions, target: cave, tried: new Set(), result: {} }), false);
    const result = {};
    assert.equal(await pastObstacle({ sdk, actions, target: cave, tried: new Set(), result, back: true }), true);
    assert.deepEqual(result.obstacles, ["Gap@2531,3029"]);
    const walks = P.gatedWalks(); walks.note(cave, refused); walks.forget();
    assert.equal(walks.known(cave), null, "asked again from the other side");
});

test("a gate with a name of its own is a gate too (Watchtower's City gate: shut in the ogre city, the cave 24 tiles off)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const gate = name => ({ id: 2787, name, x: 2549, y: 3028, z: 0, options: ["Open"] });
    const here = { x: 2530, y: 3029, z: 0 }, cave = { x: 2554, y: 3035, z: 0 };
    for (const name of ["City gate", "Large door", "Gate", "Prison door"]) assert.equal(P.mazeDoor([gate(name)], here, cave, new Set())?.name, name);
    for (const name of ["Trapdoor", "Gatehouse", "Door mat"]) assert.equal(P.mazeDoor([gate(name)], here, cave, new Set()), null, name);
    assert.equal(P.mazeDoor([{ ...gate("City gate"), options: ["Close"] }], here, cave, new Set()), null);
});

test("a wall that opens is a door (Elemental Workshop's odd looking wall, 23 Dec)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const wall = { name: "Odd looking wall", x: 2709, y: 3495, z: 0, options: ["Open"] }, plain = { ...wall, name: "Wall", options: [] };
    assert.equal(P.blockingDoor([plain, wall], { x: 2709, y: 3495, z: 0 }, { x: 2710, y: 3497, z: 0 }, new Set()), wall);
});

test("rocks to jump between are hopped until the target can be clicked, new ones first (Ghosts Ahoy's island, 23 Dec)", async () => {
    const { overRocks } = require("./fixtures/source.cjs").player();
    const rock = (x, y) => ({ name: "Rock", id: 16115, x, y, z: 0, options: ["Jump-To"] });
    const rocks = [rock(3604, 3550), rock(3602, 3550), rock(3597, 3552), rock(3595, 3556), rock(3601, 3564)], chest = { name: "Closed chest", x: 3606, y: 3564, z: 0 };
    // What is a jump away from each rock; any other is out of reach.
    const next = { "3604,3550": ["3602,3550"], "3602,3550": ["3597,3552", "3604,3550"], "3597,3552": ["3595,3556", "3602,3550"], "3595,3556": ["3601,3564", "3597,3552"], "3601,3564": ["3595,3556"] };
    let at = { x: 3604, y: 3550, z: 0 };
    const landed = [], sdk = fakeSdk({ self: () => 1, location: () => ({ ...at }), waitForTicks: async () => {}, getNearbyLocs: () => rocks, canReachObject: () => at.x === 3601 });
    const actions = fakeSdk({ interactLoc: async l => { if (!next[at.x + "," + at.y].includes(l.x + "," + l.y)) return { success: false, reason: "cant_reach" }; at = { x: l.x, y: l.y, z: 0 }; landed.push(l.x); return { success: true }; } });
    const result = {};
    assert.equal(await overRocks({ sdk, actions, target: chest, result }), true);
    assert.equal(landed.at(-1), 3601);
    assert.ok(landed.length <= 8, "it does not go back and forth: " + landed);
    assert.equal(result.hops, landed.length);
    assert.equal(await overRocks({ sdk: fakeSdk({ ...sdk, canReachObject: () => false, getNearbyLocs: () => [] }), actions, target: chest, result: {} }), false, "no rocks to jump to");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /across: async \(\) => await overRocks\(\{ sdk, actions, target, result \}\) \|\| across\(target\)/);
});

test("a ladder that only says Climb is a way across to someone a few tiles off (Horror from the Deep's Jossik, 23 Dec)", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const ladder = { name: "Iron ladder", id: 4485, x: 2515, y: 4630, z: 0, options: ["Climb"] }, here = { x: 2515, y: 4629, z: 0 }, jossik = { x: 2518, y: 4633, z: 0 };
    assert.equal(P.obstacle([ladder], here, jossik, new Set()), ladder);
    assert.equal(P.acrossOption(ladder), "Climb");
    assert.equal(P.obstacle([ladder], here, { x: 2518, y: 4690, z: 0 }, new Set()), null, "far off it may lead anywhere");
    const over = { name: "Rubble", x: 2512, y: 4631, z: 0, options: ["Climb-over"] };
    assert.equal(P.obstacle([ladder, over], here, jossik, new Set()), over, "a plain way across first");
});

test("a quest's attack on a taken target says so, not that it is out of reach; in multi it goes on; a refusal after the click fails it", async () => {
    const world = ({ facing = null, multi = false, says = null }) => {
        const chat = [], clicked = [], bat = { id: 2827, name: "Bat", index: 1, x: 1, y: 0, z: 0, distance: 1, hitpoints: 8, options: ["Attack"], interactingIndex: facing };
        const sdk = fakeSdk({ getPlayer: () => ({ index: 7 }), self: () => "me", location: () => ({ x: 0, y: 0, z: 0 }), waitForTicks: async () => {}, attackReach: () => ({ style: "melee", distance: 1 }),
            npcsNear: () => [1], index: h => h, canReachEntity: () => true, canReachObject: () => true, inMulti: () => multi, getNearbyNpcs: () => [bat], getNearbyLocs: () => [], getChat: () => chat });
        const actions = reachOrWalk(fakeSdk({ interactNpc: async n => { clicked.push(n.index); if (says) chat.push({ serial: 1, text: says }); return { success: true }; } }), sdk);
        return { clicked, go: () => actions.interactNpc(bat, "Attack") };
    };
    const taken = world({ facing: 40 }), no = await taken.go();
    assert.deepEqual([no.success, no.reason, taken.clicked], [false, "taken", []]);
    assert.match(no.message, /someone else is fighting/i);
    const shared = world({ facing: 40, multi: true });
    assert.deepEqual([(await shared.go()).success, shared.clicked], [true, [1]]);
    const late = await world({ says: "Someone else is fighting that." }).go();
    assert.deepEqual([late.success, late.message], [false, "Someone else is fighting that."]);
    assert.equal((await world({}).go()).success, true);
});

test("landing beside the far edge of a gap is across it when no way leads back (Watchtower, live 2026-12-23: Gu'Tanoth's toll paid 14 times, jumping back each time)", async () => {
    const { pastObstacle } = require("./fixtures/source.cjs").player();
    let at = { x: 2530, y: 3026, z: 0 }, asked = 0;
    const gap = { id: 2831, name: "Gap", options: ["Jump-over"], x: 2531, y: 3029, z: 0 };
    const sdk = back => (fakeSdk({ self: () => 1, location: () => at, getNearbyLocs: () => [gap], waitForTicks: async () => {}, getDialog: () => null, routeExists: () => (++asked < 3 ? undefined : back) }));
    const actions = fakeSdk({ interactLoc: async () => { at = { x: 2530, y: 3029, z: 0 }; } }), target = { x: 2554, y: 3035, z: 0 };
    assert.equal(await pastObstacle({ sdk: sdk(false), actions, target, tried: new Set(), result: {} }), true);
    at = { x: 2530, y: 3026, z: 0 };
    assert.equal(await pastObstacle({ sdk: sdk(true), actions, target, tried: new Set(), result: {} }), false, "it only walked round to it");
});
// Live 2026-12-23, Holy Grail: the walk to the whistle room's door went through it, and the click after it led straight out again, for ever.
test("a door gone through on the way to its other side is not clicked again", async () => {
    const { otherSide } = require("./fixtures/source.cjs").player(), { wayTo } = require("../../../src/Questing.LivingPlayer.js");
    const w = walled(), door = { name: "Door", id: 22, type: 0, orientation: 0, x: 5, y: 0, z: 0, options: ["Open"] };
    assert.equal(await otherSide({ ...w, target: door, result: {} }), "through");
    let clicks = 0;
    const click = await wayTo({ click: { success: false, reason: "cant_reach" }, redo: async () => { clicks += 1; return { success: true }; }, otherSide: async () => "through", approach: async () => false, openBarrier: async () => false, across: async () => false });
    assert.deepEqual([click.success, clicks], [true, 0]);
});

test("a wall that takes the player through and shuts again is open: not its other leaf, which takes them back out (Elemental Workshop's odd wall)", async () => {
    const wall = x => ({ id: 26115, name: "Odd-looking wall", x, y: 3495, z: 0, options: ["Open"] }), stairs = { x: 2710, y: 3497, z: 0 };
    const run = async (from, over) => {
        let at = { ...from, z: 0 };
        const triedDoors = new Set(), failed = [];
        const sdk = fakeSdk({ getNearbyLocs: () => [wall(2709), wall(2710)], location: () => at, self: () => 0, waitForTicks: async () => {}, getChat: () => [] });
        const actions = fakeSdk({ interactLoc: async () => { at = { ...at, ...over(at) }; return { success: true }; } });
        const opened = await tryBarrier({ sdk, actions, target: stairs, triedDoors, places: {}, result: {}, failed: k => failed.push(k) });
        return [opened, failed.length, at.y];
    };
    const swap = at => ({ y: at.y >= 3496 ? 3495 : 3496 });
    assert.deepEqual(await run({ x: 2710, y: 3495 }, swap), [true, 0, 3496]);
    assert.deepEqual(await run({ x: 2710, y: 3493 }, () => ({ y: 3496 })), [true, 0, 3496], "walked up to first");
    assert.deepEqual(await run({ x: 2710, y: 3493 }, () => ({ y: 3494 })), [false, 1, 3494], "walked up to, and still shut");
    assert.deepEqual(await run({ x: 2710, y: 3495 }, () => ({})), [false, 1, 3495]);
});

test("a boulder on a planned way is mined or pushed off it, one that is only in view is not (live: Tale of the Righteous, four bots stuck behind one)", async () => {
    const { clearWay } = require("./fixtures/source.cjs").player();
    const P = require("../../../src/Places.LivingPlayer.js");
    assert.deepEqual(P.stuckAt("failed: Stuck at (1169, 9973, 0) walking to (1199, 9970, 0)"), { x: 1199, y: 9970, z: 0 });
    assert.equal(P.stuckAt("failed: No route from (1, 1, 0) to (2, 2, 0)"), null);
    assert.equal(P.stuckAt("ok"), null);
    const stuck = "failed: Stuck at (1169, 9973, 0) walking to (1199, 9970, 0)";
    const world = (locs, { goes = true } = {}) => {
        const clicks = [];
        let left = locs, due = null;
        return { clicks,
            sdk: fakeSdk({ self: () => 1, location: () => ({ x: 1169, y: 9973, z: 0 }), getNearbyLocs: () => left,
                waitForTicks: async n => { if (due && goes && (due.in -= n) <= 0) { left = left.filter(l => l !== due.loc); due = null; } } }),
            actions: { interactLoc: async (l, o) => { clicks.push(o + " " + l.x + "," + l.y); due = { loc: l, in: 6 }; return { success: true }; } } };
    };
    const boulder = { id: 32503, name: "Boulder", options: ["Mine"], x: 1180, y: 9972, z: 0 };
    const w = world([{ id: 1, name: "Iron rocks", options: ["Mine"], x: 1175, y: 9972, z: 0 }, boulder]), result = {}, tried = new Set();
    assert.equal(await clearWay({ ...w, walk: stuck, tried, result }), true, "gone after its swing: the way is open");
    assert.deepEqual(w.clicks, ["Mine 1180,9972"], "ore rocks are not in the way");
    assert.deepEqual(result.obstacles, ["Boulder@1180,9972"]);
    const push = world([{ id: 32504, name: "Boulder", options: ["Push"], x: 1182, y: 9970, z: 0 }]);
    assert.equal(await clearWay({ ...push, walk: stuck, tried: new Set(), result: {} }), true);
    const stays = world([boulder], { goes: false }), once = new Set();
    assert.equal(await clearWay({ ...stays, walk: stuck, tried: once, result: {} }), false, "it still stands there");
    assert.equal(await clearWay({ ...stays, walk: stuck, tried: once, result: {} }), false);
    assert.equal(stays.clicks.length, 1, "each once a step");
    const behind = world([{ ...boulder, x: 1160 }]);
    assert.equal(await clearWay({ ...behind, walk: stuck, tried: new Set(), result: {} }), false, "not one behind it");
    const free = world([boulder]);
    assert.equal(await clearWay({ ...free, walk: "ok", tried: new Set(), result: {} }), false);
    assert.equal(free.clicks.length + behind.clicks.length, 0);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /clearWay\(\{ sdk, actions, walk: result\.walk[\s\S]{0,200}result\.walk = await walkTile\(step\.at/, "a quest step's walk asks for it, then walks again");
});

// Live 2026-12-25, His Faithful Servants: at the chest room's door under the Barrows "The door is locked with a strange puzzle." and a window with
// three pictures of a row and three to choose from (group 25). Nothing answered it: 40 clicks at the door, and the chest never reached.
test("the Barrows' puzzle door: the picture that starts the row is chosen, then the door is clicked again", async () => {
    for (const [first, options] of [[6716, [6714, 6713, 6715]], [6734, [6732, 6733, 6731]]]) {
        const door = { id: 1, name: "Door", x: 3545, y: 9695, z: 0, options: ["Open"] }, clicks = [], chat = [];
        let open = false, solved = false, x = 3540, serial = 0;
        const events = [];
        const sdk = fakeSdk({ self: () => ({}), location: () => ({ x, y: 9695, z: 0 }), getNearbyLocs: () => [door], waitForTicks: async () => {}, getChat: () => chat,
            isInterfaceOpen: g => g === 25 && open,
            getClientEvents: ({ method }) => events.filter(e => e.method === method),
            clickComponent: uid => { clicks.push(uid); open = false; const at = [12, 14, 16].indexOf(uid - 25 * 65536); if (options[at] === first - 3) { solved = true; chat.push({ serial: ++serial, text: "You hear the doors' locking mechanism grind open." }); } } });
        const actions = fakeSdk({ interactLoc: async () => {
            if (solved) { x = 3546; return { success: true }; }
            x = 3544; open = true; chat.push({ serial: ++serial, text: "The door is locked with a strange puzzle." });
            const show = (part, model) => events.push({ serial: ++serial, method: "sendInterfaceRawModel", args: [25 * 65536 + part, model] });
            show(3, 1); show(13, 2); // an older puzzle's
            [3, 5, 7].forEach((p, i) => { show(p, first + i); show([13, 15, 17][i], options[i]); });
            return { success: true }; } });
        const failed = [];
        assert.equal(await tryBarrier({ sdk, actions, target: { x: 3551, y: 9695, z: 0 }, triedDoors: new Set(), places: {}, result: {}, failed: k => failed.push(k), maze: true }), true);
        assert.equal(clicks.length, 1); assert.equal(solved, true); assert.equal(x, 3546); assert.deepEqual(failed, []);
    }
});
