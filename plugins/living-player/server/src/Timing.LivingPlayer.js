"use strict";

// When a character acts: the pause before a click, between steps and at the start, and its turn to decide among many.

// Each character clicks at its own pace: now and then a tick later than it could (a player glancing away), more often the less attentive
// it is, so living players near each other do not all click on the same tick. Pure: `rand` is injectable for tests. Ticks to wait.
function clickJitter(persona, rand = Math.random) {
    const attention = Math.max(0, Math.min(100, persona?.attention ?? 50));
    const rate = 0.08 + (100 - attention) / 100 * 0.22;
    return () => { const r = rand(); return r < rate * 0.25 ? 2 : r < rate ? 1 : 0; };
}
// The pause before the next thing it does: 1 to 3 ticks, as a player reacts a tick or two after the last thing ended (RSProx recording
// 371: the next attack 1 to 3 ticks after the chicken died). Mostly 1 for an attentive character, more often 2 or 3 for a dreamy one.
// Stagger initial journal scans without sharing any state across accounts.
function openingDelay(name) {
    let bucket = 0;
    for (const ch of String(name)) bucket = (bucket * 31 + ch.charCodeAt(0)) % 12;
    return bucket;
}
function stepGap(persona, rand = Math.random) {
    const attention = Math.max(0, Math.min(100, persona?.attention ?? 50));
    const slow = 0.15 + (100 - attention) / 100 * 0.35, r = rand();
    return r < slow * 0.3 ? 3 : r < slow ? 2 : 1;
}
// Spread heavy step decisions across game ticks so a large fleet (50-100+ bots) does not pile dozens of synchronous
// `live()` decisions onto the same event-loop turn. Immediate reactions (under attack) bypass the gate. As many a tick as lets
// everyone who plays (`population`) through within the wait. It spreads the work; it is no budget for the server.
const DECIDES_PER_TICK = 2, DECIDE_MAX_WAIT_TICKS = 25;
const decidesPerTick = population => Math.max(DECIDES_PER_TICK, Math.ceil((population || 0) / DECIDE_MAX_WAIT_TICKS));
const decideGate = { slot: -1, used: 0 };
/** Waits for its turn on the coming ticks: true when it may decide, false when none came in time. */
async function waitForDecideSlot(sdk, urgent, population = 0) {
    if (typeof sdk?.client.actions.waitForTicks !== "function") return true;
    for (let waited = 0; waited < DECIDE_MAX_WAIT_TICKS; waited++) {
        if (urgent?.()) return true;
        const slot = (() => { try { const t = sdk.client.read.tick?.(); return Number.isFinite(t) ? t : Math.floor(Date.now() / 600); } catch { return Math.floor(Date.now() / 600); } })();
        if (decideGate.slot !== slot) { decideGate.slot = slot; decideGate.used = 0; }
        if (decideGate.used < decidesPerTick(population)) { decideGate.used += 1; return true; }
        await sdk.client.actions.waitForTicks(1);
    }
    return false;
}
/**
 * Waits until it may decide what to do next. A character whose turn did not come stands a while longer, each its own number of ticks, and
 * asks again; an attack ends any wait. False when its time (`until`) is up first: it decides nothing then.
 */
async function turnToDecide(sdk, urgent, { name = "", population = 0, until = Infinity } = {}) {
    while (Date.now() < until) {
        if (await waitForDecideSlot(sdk, urgent, population)) return true;
        for (let ticks = 1 + openingDelay(name); ticks > 0 && !urgent?.(); ticks--) await sdk.client.actions.waitForTicks(1);
    }
    return false;
}

module.exports = { clickJitter, openingDelay, stepGap, turnToDecide };
