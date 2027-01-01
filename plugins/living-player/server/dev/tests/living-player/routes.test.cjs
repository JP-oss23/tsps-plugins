"use strict";
// What one character remembers of the routes it asked for (Routes.LivingPlayer).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fakeSdk } = require("./fixtures/sdk.cjs");
const Routes = require("../../../src/Routes.LivingPlayer.js");

/** A character of its own: a new memory for each. */
const planner = (search, here, now = () => 1000, means = null) => Routes.remembering({ search, memory: Routes.memory(), here, now, means });

// Live 2026-12-23: the way to Keldagrim was checked for monsters along a charter ship's route, which the walk never takes: it went over White
// Wolf Mountain instead, and new accounts died there.
test("a route is planned as the walk goes it: without the charter ships, unless asked for", async () => {
    const seen = [], plan = Routes.planner(fakeSdk({ self: () => 0, location: () => ({ x: 3222, y: 3218, z: 0 }), planRoute: async (x, y, z, o) => { seen.push(o); return { result: "planned", legs: [] }; } }), Routes.memory());
    await plan(2855, 10161, 0);
    await plan(2855, 10162, 0, { reach: 2 });
    await plan(2855, 10164, 0, { avoid: [] });
    assert.deepStrictEqual(seen, [{ avoid: ["charter_ships"] }, { avoid: ["charter_ships"], reach: 2 }, { avoid: [] }]);
});

test("a route that is not there is remembered, a search-limit answer is not: it says nothing", async () => {
    let searches = 0;
    const go = planner(async x => { searches += 1; return x === 1 ? { result: "no-route", reason: "search-limit" } : { result: "no-route" }; }, () => ({ x: 3222, y: 3218, z: 0 }), () => 0);
    await go(2, 0, 0); await go(2, 0, 0);
    assert.strictEqual(searches, 1, "the no-route is remembered");
    await go(1, 0, 0); await go(1, 0, 0);
    assert.strictEqual(searches, 3, "a search-limit answer is asked again");
});

test("the memory is the character's: its next run knows, another character does not", async () => {
    let searches = 0, clock = 0;
    const search = async x => { searches += 1; return { result: x === 1 ? "planned" : "needs-requirements" }; }, here = () => ({ x: 3222, y: 3218, z: 0 });
    const pip = Routes.memory(), run = (memory = pip) => Routes.remembering({ search, memory, here, now: () => clock });
    const first = run();
    await first(2, 0, 0); await run()(2, 0, 0);
    assert.strictEqual(searches, 1, "the next run remembers it");
    await run()(1, 0, 0); await run()(1, 0, 0);
    assert.strictEqual(searches, 2, "a planned route is not searched twice within the minute from the same tile");
    await run(Routes.memory())(2, 0, 0);
    assert.strictEqual(searches, 3, "another character has its own");
    clock = Routes.FAILED_MS + 1; await run()(2, 0, 0);
    assert.strictEqual(searches, 3, "a gate outlives the failed-route memory");
    clock = Routes.GATED_MS + 1; await run()(2, 0, 0);
    assert.strictEqual(searches, 4, "forgotten after a while");
    assert.deepStrictEqual([first.stats.searched, first.stats.failed], [1, 1]);
});

test("a destination with no route from two different areas is not searched again from a third (the Tutorial Island bank)", async () => {
    let searches = 0, at = { x: 3222, y: 3218, z: 0 };
    const planRoute = async (x, y) => { searches += 1; return x === 3120 ? { result: "no-route" } : { result: "planned", legs: [] }; };
    const go = planner(planRoute, () => at);
    await go(3120, 3124, 0);
    at = { x: 3100, y: 3250, z: 0 };
    await go(3120, 3124, 0);
    assert.strictEqual(searches, 2, "searched from each of the first two areas");
    at = { x: 2960, y: 3380, z: 0 };
    assert.strictEqual((await go(3120, 3124, 0)).result, "no-route");
    assert.strictEqual(searches, 2, "not searched from a third area");
    assert.strictEqual((await go(3200, 3200, 0)).result, "planned", "other destinations still searched");
    // needs-requirements is not a dead end (a quest may open it).
    const gated = planner(async () => { searches += 1; return { result: "needs-requirements" }; }, () => at);
    for (const p of [{ x: 1, y: 1 }, { x: 100, y: 100 }, { x: 300, y: 300 }]) { at = { ...p, z: 0 }; await gated(2900, 3500, 0); }
    assert.strictEqual(searches, 6, "each area asks again for a gate");
});

test("a gate on the way is remembered by region and destination tile, whatever the reach (live: 12-17 s a search)", async () => {
  let searches = 0, t = 1000, at = { x: 3014, y: 3224, z: 0 };
  const plan = async (x) => { searches += 1; return x === 3359 ? { result: "needs-requirements", requirements: ["Shantay pass"] } : { result: "planned" }; };
  const route = planner(plan, () => at, () => t);
  assert.equal((await route(3359, 2987, 0, { reach: 2 })).result, "needs-requirements");
  // From the next tile (another 8x8 area), with another reach: not searched again.
  at = { x: 3013, y: 3223, z: 0 };
  assert.equal((await route(3359, 2987, 0, { reach: 4 })).result, "needs-requirements");
  assert.equal((await route(3359, 2987, 0)).result, "needs-requirements");
  assert.equal(searches, 1);
  // Another tile (outside a guild's door, in the same block) is searched; a planned route is never kept; another region, or
  // after Routes.GATED_MS, searches again.
  assert.equal((await route(3356, 2990, 0)).result, "planned");
  at = { x: 3300, y: 3100, z: 0 };
  await route(3359, 2987, 0);
  assert.equal(searches, 3);
  at = { x: 3014, y: 3224, z: 0 }; t += Routes.GATED_MS + 1;
  await route(3359, 2987, 0, { reach: 9 });
  assert.equal(searches, 4);
});

test("a remembered gate goes stale when what it asked for changes (a pass bought, a level gained)", async () => {
    let searches = 0, bag = "Coins x5", level = 10;
    const needs = [{ name: "Shantay pass", unmet: ["items SHANTAY_PASS=1"] }];
    const planRoute = async () => { searches += 1; return /Shantay pass/.test(bag) ? { result: "planned", legs: [] } : { result: "needs-requirements", needs }; };
    const means = { items: () => bag, skills: () => String(level), quests: () => "0" };
    const go = planner(planRoute, () => ({ x: 3300, y: 3120, z: 0 }), () => 1000, means);
    assert.strictEqual((await go(3304, 3110, 0)).result, "needs-requirements");
    assert.strictEqual((await go(3304, 3110, 0)).result, "needs-requirements");
    assert.strictEqual(searches, 1, "remembered while nothing changed");
    level = 11;
    await go(3304, 3110, 0);
    assert.strictEqual(searches, 1, "a level is not what this gate asked for");
    bag = "Coins x0|Shantay pass x1";
    assert.strictEqual((await go(3304, 3110, 0)).result, "planned", "searched again with the pass");
    assert.strictEqual(searches, 2);
});

test("what two characters could not reach is no answer for a third: each one's failed searches are its own", async () => {
    let clock = 1000;
    const searched = [];
    const traveller = (name, result) => planner(async () => { searched.push(name); clock += 60000; return result; }, () => ({ x: 3100, y: 3100, z: 0 }), () => clock);
    const [one, two, three] = [traveller("Slow one", { result: "no-route" }), traveller("Slow two", { result: "no-route" }), traveller("Third", { result: "planned", legs: [] })];
    assert.equal((await one(2800, 2800, 0)).result, "no-route");
    assert.equal((await two(2800, 2800, 0)).result, "no-route");
    assert.equal((await three(2800, 2800, 0)).result, "planned");
    await one(2800, 2800, 0);
    assert.deepEqual(searched, ["Slow one", "Slow two", "Third"], "its own failure is remembered");
});

const standing = { self: () => 0, location: () => ({ x: 3300, y: 3120, z: 0 }) };

test("a gate remembered for want of a varbit or varp is asked again once that value changes, through the player's own SDK", async () => {
    for (const [label, name] of [["varbit", "getVarbit"], ["varp", "getVarp"]]) {
        let searches = 0; const vars = { 538: 0, 77: 0 };
        const planRoute = async () => { searches += 1; return vars[538] === 1 ? { result: "planned", legs: [] } : { result: "needs-requirements", needs: [{ name: "Gate", unmet: [label + " 538=1 (is " + vars[538] + ")"] }] }; };
        const plan = Routes.planner(fakeSdk({ ...standing, [name]: id => vars[id], planRoute }), Routes.memory());
        assert.strictEqual((await plan(3304, 3110, 0)).result, "needs-requirements");
        vars[77] = 5;
        await plan(3304, 3110, 0);
        assert.strictEqual(searches, 1, label + ": another value is not what this gate asked for");
        vars[538] = 1;
        assert.strictEqual((await plan(3304, 3110, 0)).result, "planned", label + ": the gate is open now");
        assert.strictEqual(searches, 2);
    }
});

test("a gate whose varbit or varp cannot be read is asked again every time; a value of 0 is a value", async () => {
    const reads = { failing: () => { throw new Error("not sent"); }, nothing: () => undefined, zero: () => 0 };
    for (const [label, name] of [["varbit", "getVarbit"], ["varp", "getVarp"]]) for (const [kind, value] of Object.entries(reads)) {
        let searches = 0;
        const planRoute = async () => { searches += 1; return { result: "needs-requirements", needs: [{ name: "Gate", unmet: [label + " 538=1 (is 0)"] }] }; };
        const plan = Routes.planner(fakeSdk({ ...standing, [name]: value, planRoute }), Routes.memory());
        await plan(3304, 3110, 0); await plan(3304, 3110, 0);
        assert.strictEqual(searches, kind === "zero" ? 1 : 2, [label, kind].join(" "));
    }
});

test("a route already planned from this tile is not searched again for a minute (five banks ranked every decision), and is counted", async () => {
    let searches = 0, clock = 1000, at = { x: 3222, y: 3218, z: 0 };
    const known = Routes.memory();
    const go = Routes.remembering({ search: async (x, y) => { searches += 1; return { result: "planned", legs: [{ kind: "walk", tiles: [{ x, y }] }], cost: 10 }; }, memory: known, here: () => at, now: () => clock });
    const first = await go(3208, 3220, 2, { reach: 2 });
    const again = await go(3208, 3220, 2, { reach: 2 });
    assert.strictEqual(searches, 1);
    assert.deepStrictEqual(again, first);
    assert.strictEqual(go.stats.reused, 1);
    // Other options, another destination, another tile and a minute later are each a new search.
    await go(3208, 3220, 2, { exact: true });
    await go(3092, 3243, 0, { reach: 2 });
    at = { x: 3223, y: 3218, z: 0 };
    await go(3208, 3220, 2, { reach: 2 });
    assert.strictEqual(searches, 4);
    clock += Routes.PLANNED_MS + 1;
    await go(3208, 3220, 2, { reach: 2 });
    assert.strictEqual(searches, 5);
    // `avoid` (a transport that just failed) is part of the question, so a re-plan around it is searched.
    await go(3208, 3220, 2, { reach: 2, avoid: ["stairs"] });
    assert.strictEqual(searches, 6);
    // Kept small per player.
    for (let i = 0; i < 100; i++) await go(3000 + i, 3000, 0);
    assert.ok(known.planned.size <= 40);
});

// Live 2026-12-22: Fresh 26 and 30 at Al Kharid's bank, 738 s in one fishing step: five searches for one spot no route leads to (reach 2, 1,
// 4, 3 and the spot itself), each run to the planner's limit in turns with 40 others.
test("a long search that found nothing is not run again for the same place, nor for a nearer reach of it", async () => {
    let clock = 0, at = { x: 3270, y: 3166, z: 0 }; const asked = [];
    const traveller = who => planner(async (x, y, z, o) => { asked.push(who + ">" + x + ":" + (o.reach ?? 1)); clock += x === 3101 ? 150000 : 100; return x === 3101 ? { result: "no-route", reason: "search-limit" } : { result: "planned", legs: [] }; }, () => at, () => clock);
    const a = traveller("Long A");
    assert.strictEqual((await a(3101, 3091, 0, { reach: 3 })).reason, "search-limit");
    for (const o of [{ reach: 3 }, { reach: 2 }, {}, { exact: true }]) assert.strictEqual((await a(3101, 3091, 0, o)).reason, "search-limit", "still said to be unsure");
    at = { x: 3275, y: 3140, z: 0 }; await a(3101, 3091, 0, { reach: 2 });
    assert.deepStrictEqual(asked, ["Long A>3101:3"]);
    await a(3101, 3091, 0, { reach: 4 });
    assert.strictEqual(asked.length, 2, "a wider reach may be reached");
    // Another player looks for itself. From another part of the world it is asked again.
    const b = traveller("Long B"), c = traveller("Long C");
    await b(3101, 3091, 0, { reach: 4 }); await c(3101, 3091, 0, { reach: 3 }); await c(3101, 3091, 0, { reach: 3 });
    assert.deepStrictEqual(asked.slice(2), ["Long B>3101:4", "Long C>3101:3"]);
    at = { x: 3100, y: 3100, z: 0 }; await c(3101, 3091, 0, { reach: 3 });
    assert.strictEqual(asked.length, 5);
    assert.strictEqual(asked.at(-1), "Long C>3101:3");
    // It is forgotten after a while, and a way round a named door is its own question.
    at = { x: 3270, y: 3166, z: 0 }; await a(3101, 3091, 0, { reach: 2, avoid: ["gate"] });
    assert.strictEqual(asked.at(-1), "Long A>3101:2");
    clock += 31 * 60000; const n = asked.length; await a(3101, 3091, 0, { reach: 2 });
    assert.strictEqual(asked.length, n + 1);
});

test("two spots of one closed-off place do not make the rest of the world a dead end", async () => {
    let at = { x: 3094, y: 3255, z: 3 }, roof = true;
    const go = planner(async () => (roof ? { result: "no-route" } : { result: "planned", legs: [] }), () => at);
    await go(3208, 3221, 2); at = { x: 3103, y: 3261, z: 3 }; await go(3208, 3221, 2);
    roof = false; at = { x: 3103, y: 3279, z: 0 };
    assert.strictEqual((await go(3208, 3221, 2)).result, "planned");
});
