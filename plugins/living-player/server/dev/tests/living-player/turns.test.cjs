"use strict";
// Many characters that would all decide on the same tick are spread over the next ones (Timing.turnToDecide).
const test = require("node:test");
const assert = require("node:assert/strict");
const { turnToDecide } = require("../../../src/Timing.LivingPlayer.js");

/** Ticks that pass when the test says so, for any number of callers. `from`: each test its own, as the turns are counted by tick. */
function clock(from) {
    let tick = from, waiting = [];
    const sdk = { client: { read: { tick: () => tick }, actions: { waitForTicks: n => new Promise(resolve => waiting.push({ at: tick + n, resolve })) } } };
    const settle = () => new Promise(resolve => setImmediate(resolve));
    return { sdk, settle, now: () => tick - from, next: async () => { await settle(); tick++; const due = waiting.filter(w => w.at <= tick); waiting = waiting.filter(w => w.at > tick); due.forEach(w => w.resolve()); await settle(); } };
}
/** 200 characters that ask at once: who decided on which tick. */
function crowd(time, options, urgent = () => false) {
    const decided = new Map();
    for (let i = 0; i < 200; i++) turnToDecide(time.sdk, () => urgent(i), { name: "Living" + i, ...options }).then(may => { if (may) decided.set(i, time.now()); });
    return decided;
}
const busiest = decided => Math.max(...Object.values(Object.groupBy(decided.values(), tick => tick)).map(all => all.length));

test("200 who ask at once: nobody is let through because the wait ran out, and everybody has a turn in the end", async () => {
    const time = clock(1e6), decided = crowd(time, {});
    for (let i = 0; i < 25; i++) await time.next();
    assert.equal(decided.size, 50, "two a tick, on the tick the wait runs out too");
    for (let i = 0; i < 400 && decided.size < 200; i++) await time.next();
    assert.equal(decided.size, 200);
    assert.equal(busiest(decided), 2);
});

test("one who is attacked decides at once, in the line and while it stands a while longer", async () => {
    const time = clock(2e6), decided = crowd(time, {}, i => (i === 199 && time.now() >= 10) || (i === 198 && time.now() >= 27));
    for (let i = 0; i < 30; i++) await time.next();
    assert.deepEqual([decided.get(199), decided.get(198)], [10, 27]);
});

test("with 200 playing as many go a tick as it takes for all to have a turn within the wait", async () => {
    const time = clock(3e6), decided = crowd(time, { population: 200 });
    for (let i = 0; i < 25; i++) await time.next();
    assert.deepEqual([decided.size, busiest(decided), Math.max(...decided.values())], [200, 8, 24]);
});

test("one whose time is up decides nothing", async () => {
    const time = clock(4e6);
    assert.equal(await turnToDecide(time.sdk, () => false, { until: 0 }), false);
    assert.match(require("./fixtures/source.cjs").source(), /if \(params\.act && !await turnToDecide\([^\n]*\) break;/);
});
