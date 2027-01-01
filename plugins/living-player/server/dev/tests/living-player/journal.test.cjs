"use strict";
const test = require("node:test");
const assert = require("node:assert");
const J = require("../../../src/Journal.LivingPlayer.js");
const { snapshot } = require("../../../src/Activity.LivingPlayer.js");

const snap = items => snapshot({ inventory: items.map(([name, amount]) => ({ name, amount })) });

test("level-ups, first catches and a sale go in the journal, with the price learned", () => {
    let life = {};
    life = { ...life, ...J.record(life, { step: { do: "fish" }, levels: { before: { fishing: 1 }, after: { fishing: 2 } }, snaps: { before: snap([]), after: snap([["Raw shrimps", 3]]) }, now: 1 }) };
    assert.deepStrictEqual(life.journal.map(e => e.kind), ["level", "first"]);
    const sell = { do: "sell", items: ["Raw shrimps"] };
    life = { ...life, ...J.record(life, { step: sell, result: { keeper: "Gerrant" }, verdict: { status: "SUCCESS", gained: { coins: 9 } }, snaps: { before: snap([["Raw shrimps", 3]]), after: snap([["Coins", 9]]) }, now: 2 }) };
    assert.strictEqual(life.journal.at(-1).kind, "sold");
    assert.strictEqual(J.priceOf(life, "Raw shrimps", 3).sell, 3);
    assert.strictEqual(J.priceOf(life, "Raw shrimps", 3).confidence, "fresh");
    assert.strictEqual(J.priceOf(life, "Raw shrimps", 2 + 25 * 3600 * 1000).confidence, "stale");
    // A second catch of the same fish is not "first" again.
    life = { ...life, ...J.record(life, { step: { do: "fish" }, snaps: { before: snap([]), after: snap([["Raw shrimps", 1]]) }, now: 4 }) };
    assert.strictEqual(life.journal.filter(e => e.kind === "first").length, 1);
});

test("a shop price is remembered from a visit, even when nothing was bought", () => {
    const r = J.record({}, { step: { do: "buy", item: "Harpoon" }, result: { price: 5, keeper: "Gerrant" }, verdict: { status: "UNAFFORDABLE", gained: { coins: 0 } }, snaps: { before: snap([]), after: snap([]) }, now: 1 });
    assert.strictEqual(J.priceOf(r, "harpoon", 2).buy, 5);
});

test("giving up is remembered for a while, with the reason", () => {
    const r = J.record({}, { step: { do: "fish" }, stop: "no progress: fish FAILED 3 times", snaps: {}, now: 0 });
    assert.match(J.recentlyAbandoned(r, "fishing", 60 * 1000).text, /no progress/);
    assert.strictEqual(J.recentlyAbandoned(r, "fishing", 2 * 3600 * 1000), null);
});

test("the journal and the price list stay bounded", () => {
    let life = {};
    for (let i = 0; i < 200; i++) life = { ...life, ...J.record(life, { step: { do: "buy", item: "Item" + i }, result: { price: i }, levels: { before: { fishing: i }, after: { fishing: i + 1 } }, snaps: {}, now: i }) };
    assert.strictEqual(life.journal.length, J.KEEP);
    assert.strictEqual(Object.keys(life.prices).length, J.PRICES);
    assert.ok(life.prices.item199 && !life.prices.item0);
});

test("giving up while idle (no tool to be had) abandons the session's activity, not 'idle'", () => {
    const J = require("../../../src/Journal.LivingPlayer.js");
    const step = { do: "idle", why: "no way found to obtain a Bronze pickaxe" };
    const v = { status: "MISSING_REQUIREMENTS", why: step.why, gained: { coins: 0, xp: {} } };
    const out = J.record({}, { step, result: { step, goal: { session: "mining" } }, verdict: v, levels: {}, snaps: {}, stop: "MISSING_REQUIREMENTS twice", now: 1000 });
    assert.ok(J.recentlyAbandoned({ journal: out.journal }, "mining", 2000));
});

test("a step's new journal and prices replace the note's old ones (the note is merged under them, not over them)", () => {
    const { mergeLife } = require("../../../src/Memory.LivingPlayer.js");
    const old = { journal: [{ kind: "first" }], prices: { logs: { sell: 1 } }, places: { a: 1 }, ambition: "maxing" };
    const merged = mergeLife(old, { journal: [{ kind: "first" }, { kind: "abandoned", activity: "mining" }], prices: { logs: { sell: 2 } } });
    assert.strictEqual(merged.journal.length, 2);
    assert.strictEqual(merged.prices.logs.sell, 2);
    assert.deepStrictEqual(merged.places, { a: 1 });
});

test("cornered while fleeing is noted, and the activity it was on is not given up (live 2026-12-18: Roofer gave up three in six seconds)", () => {
    const r = J.record({}, { step: { do: "flee" }, result: { goal: { session: "smithing" } }, stop: "no progress: flee UNSAFE 3 times (still under attack)", snaps: {}, now: 0 });
    assert.strictEqual(J.recentlyAbandoned(r, "smithing", 60 * 1000), null);
    assert.strictEqual(J.recentlyAbandoned(r, "flee", 60 * 1000), null);
    assert.match(r.journal.at(-1).kind, /^cornered$/);
    const src = require("./fixtures/source.cjs").source();
    // The run still counts it (three give-ups end it), but neither drops the activity for the session nor holds it.
    assert.match(src, /givenUp \+= 1;[\s\S]{0,400}if \(preview\.life\.step\?\.do !== "flee"\) \{\s*if \(!Activity\.toolStop\(stop\)\) boredOf\.add\(doing\);/);
});

test("an abandoned entry records where the bot stood", () => {
    const at = { x: 3094, y: 3255, z: 3 };
    const r = J.record({}, { step: { do: "fight" }, stop: "no progress: fight UNREACHABLE 3 times (No route from (1, 2, 0) to (3, 4, 0))", snaps: { after: { ...snap([]), at } }, now: 5 });
    const e = r.journal.at(-1);
    assert.strictEqual(e.kind, "abandoned");
    assert.deepStrictEqual(e.where, at);
});

test("a cornered entry records where the bot stood", () => {
    const r = J.record({}, { step: { do: "flee" }, stop: "no progress: flee UNSAFE 3 times (still under attack)", snaps: { after: { ...snap([]), at: { x: 10, y: 20 } } }, now: 6 });
    const e = r.journal.at(-1);
    assert.strictEqual(e.kind, "cornered");
    assert.deepStrictEqual(e.where, { x: 10, y: 20, z: 0 });
});

test("no position means no where key", () => {
    const r = J.record({}, { step: { do: "fight" }, stop: "stuck: idle MISSING_REQUIREMENTS (x)", snaps: { after: snap([]) }, now: 7 });
    assert.strictEqual("where" in r.journal.at(-1), false);
});

// Live 2026-12-21: an idling bot wrote one "abandoned" entry every 70 s and pushed every real memory out of the 40-entry journal.
test("the same give-up again is counted on the last entry, not written again; a different one is a new entry", () => {
    let life = {};
    const quit = (why, now, activity = "fishing") => { life = { ...life, ...J.record(life, { step: { do: "fish" }, result: { goal: { session: activity } }, stop: why, now }) }; };
    life = { ...life, ...J.record(life, { step: { do: "fish" }, levels: { before: { fishing: 1 }, after: { fishing: 2 } }, now: 1 }) };
    for (let i = 0; i < 50; i++) quit("the spot was empty", 10 + i);
    assert.deepStrictEqual(life.journal.map(e => e.kind), ["level", "abandoned"], "the level-up is still remembered");
    const e = life.journal.at(-1);
    assert.deepStrictEqual([e.times, e.first, e.at], [50, 10, 59], "how often, since when, and the latest for recentlyAbandoned");
    assert.strictEqual(J.recentlyAbandoned(life, "fishing", 60).at, 59);
    quit("no net", 70);
    quit("the spot was empty", 80);
    quit("the spot was empty", 90, "mining");
    assert.deepStrictEqual(life.journal.slice(1).map(e => [e.text, e.activity, e.times ?? 1]), [["the spot was empty", "fishing", 50], ["no net", "fishing", 1], ["the spot was empty", "fishing", 1], ["the spot was empty", "mining", 1]]);
});
