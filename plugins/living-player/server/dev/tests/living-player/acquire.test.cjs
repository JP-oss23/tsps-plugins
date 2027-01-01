"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const pkg = id => path.resolve(__dirname, "../../../src/data", id);
const src = pkg("economy");
const { routes, plan, slug } = require(path.join(src, "Acquire.LivingPlayer.js"));
const { obtain } = require(path.join(pkg("knowledge"), "Route.LivingPlayer.js"));
const data = require(path.join(src, "AcquireData.LivingPlayer.js"));
const { ladders } = require(path.join(pkg("combat"), "Gear.LivingPlayer.js"));

test("routes name every known way to get an item and mark what the sources cannot say", () => {
    const r = routes(11832, "Bandos chestplate");
    assert.ok(r.some(x => x.via === "ge" && x.price === 18725640));
    const dropped = r.find(x => x.via === "drop");
    assert.ok(dropped && /rate not in the sources/.test(dropped.note));
    for (const x of r) assert.ok(x.note, x.via + " needs a caveat");
    assert.deepEqual(routes(-1, "Nothing"), [], "an unknown item has no routes, not a free one");
});

test("a spender pays the Exchange when the coins cover it; a frugal character prefers to make or shop", () => {
    const rich = plan(1161, "Adamant full helm", { coins: 100000, persona: { thrift: 10, patience: 20 } });
    assert.equal(rich.route.via, "ge");
    const frugal = plan(1161, "Adamant full helm", { coins: 100000, levels: { smithing: 90 }, persona: { thrift: 90, patience: 80 }, obtain });
    assert.notEqual(frugal.route.via, "ge");
    assert.match(frugal.reason, /prefers to make or shop|no cheaper/);
});

test("a route the levels do not allow is set aside and an unaffordable Exchange price is not a plan", () => {
    const broke = plan(11832, "Bandos chestplate", { coins: 10, persona: { thrift: 10, patience: 10 } });
    assert.notEqual(broke.route?.via, "ge");
    assert.ok(broke.alternatives.some(x => x.via === "ge"), "the Exchange stays listed as out of reach");
    const none = plan(-1, "Nothing", { coins: 1e9 });
    assert.equal(none.route, null);
    assert.equal(plan(4151, "Abyssal whip", { owned: true }).route.via, "owned");
});

test("the acquisition data covers ladder items and the tool ids, and stays small", () => {
    const ladder = new Set(Object.values(ladders).flatMap(s => Object.values(s).flatMap(r => r.map(x => x.id))));
    // Fishing, woodcutting, mining, firemaking and fletching tools; the smith's hammer; Cook's Assistant's items and their sources.
    const tools = new Set([301, 303, 305, 307, 309, 311, 313, 314, 590, 946, 1265, 1351, 2347, 1944, 1925, 1927, 1931, 1933, 1947,
        ...require("../../../src/Fighting.LivingPlayer.js").WEAPONS.map(w => w.id)]);
    for (const id of Object.keys(data.items)) assert.ok(ladder.has(Number(id)) || tools.has(Number(id)) || data.items[id].tool, id);
    assert.ok(JSON.stringify(data).length < 20000);
    assert.equal(slug("Rune platebody"), "rune_platebody");
});

// Live 2026-12-23: 53 sold-out shops on the free server and no bot tried the Exchange for an iron axe: the stored quotes have 183 items.
test("the guide price the game shows opens the Exchange for an item with no stored quote, after the shops and the ground", () => {
    const { guided } = require(path.join(src, "Acquire.LivingPlayer.js"));
    const spender = { coins: 500, persona: { thrift: 10, patience: 10 } };
    const all = p => [p.route, ...p.alternatives];
    assert.ok(!all(plan(1353, "Steel axe", spender)).some(r => r?.via === "ge"));
    const known = guided(require(path.join(src, "Acquire.LivingPlayer.js")), id => ({ 1353: 210, 1161: 5 })[id] ?? null);
    const p = known.plan(1353, "Steel axe", spender);
    assert.deepEqual(all(p).filter(r => r.via === "ge").map(r => [r.price, r.guide]), [[210, true]]);
    assert.notEqual(known.plan(1511, "Logs", { coins: 0, persona: spender.persona }).route?.via, "ge");
    assert.equal(all(known.plan(1161, "Adamant full helm", { coins: 1e6 })).find(r => r.via === "ge").guide, undefined, "a stored quote stays as it was");
    assert.ok(!all(known.plan(99999, "Pet rock", spender)).some(r => r?.via === "ge"), "no market, no route");
});
