"use strict";
// A new character's first login (Onboarding.LivingPlayer), against a fake client that follows TSPS's Tutorial Island flow
// (areas/tutorialisland/Leave.TutorialIsland.js): designer, past-experience screen 929, the Gielinor Guide's skip prompt, the Ironman
// question, then the island's exit (varp 281 = 1000). Simulated client only; the live check is a fresh fleet on slot 5.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const O = require("../../../src/Onboarding.LivingPlayer.js");

/** A fake client. `misses`: clicks that do not land the first time (by name), to prove it reads again and repeats. */
function client({ start = 1, misses = [], ironman = true } = {}) {
    const g = { varp: start, open: start === 1 ? new Set([679]) : new Set(), dialog: null, sent: [], talks: 0, misses: [...misses], tick: 0 };
    const miss = name => { const i = g.misses.indexOf(name); if (i < 0) return false; g.misses.splice(i, 1); return true; };
    const sdk = fakeSdk({
        getVarp: id => (id === 281 ? g.varp : 0),
        isInterfaceOpen: id => g.open.has(id),
        getDialog: () => g.dialog,
        send: m => {
            g.sent.push(m);
            if (miss("experience")) return;
            if (m.type === "dialogue_continue" && m.widgetId === ((929 << 16) | 4) && g.open.has(929)) { g.open.delete(929); g.varp = 2; g.answer = m.childIndex; }
        },
        clickDialog: i => {
            const o = g.dialog?.options?.[i];
            if (miss("dialog")) return;
            if (o === "Yes, skip") g.dialog = ironman ? { kind: "options", options: ["Yes, show me the Ironman modes.", "No, thanks."] } : (g.varp = 1000, null);
            else if (o === "No, thanks.") { g.dialog = null; g.varp = 1000; g.kit = true; }
            else if (o === "Yes, show me the Ironman modes.") { g.dialog = null; g.ironmanSetup = true; }
        },
        continueDialog: () => { g.dialog = null; },
    });
    const actions = fakeSdk({
        waitForTicks: async n => { g.tick += n; },
        skipTutorial: async () => { if (miss("design")) return; if (g.open.delete(679)) g.open.add(929); },
        talkTo: async () => { g.talks += 1; if (miss("talk")) return { success: false }; g.dialog = { kind: "options", options: ["Yes, skip", "No, continue"] }; return { success: true }; },
        dismissBlockingUI: async () => { g.dismissed = true; },
    });
    return { g, sdk, actions };
}

test("a new account answers every first-login screen as a player and leaves the island with the starter kit, not as an Ironman", async () => {
    const { g, sdk, actions } = client();
    const r = await O.firstLogin(sdk, actions, { seed: 0 });
    assert.equal(r.done, true);
    assert.deepEqual(r.steps, ["design", "experience: experienced", "talk to the Gielinor Guide", "skip the island", "not an Ironman"]);
    assert.equal(g.answer, O.ANSWERS.experienced);
    assert.equal(g.kit, true);
    assert.equal(g.ironmanSetup, undefined, "never opens the Ironman setup");
    assert.equal(g.dismissed, true, "the welcome box and quest scroll are clicked away");
});

test("a click that does not land is made again on the next turn", async () => {
    const { g, sdk, actions } = client({ misses: ["design", "experience", "talk", "dialog"] });
    const r = await O.firstLogin(sdk, actions, { seed: 0 });
    assert.equal(r.done, true);
    assert.equal(g.talks, 2);
    assert.equal(g.kit, true);
});

test("an account that finished, or never started, the island has nothing to do; one past the Gielinor Guide says why it stops", async () => {
    assert.equal(await O.firstLogin(client({ start: 1000 }).sdk, client().actions), null);
    assert.equal(await O.firstLogin(client({ start: 0 }).sdk, client().actions), null);
    const r = await O.firstLogin(client({ start: 70 }).sdk, client().actions);
    assert.equal(r.done, false);
    assert.match(r.why, /in progress \(step 70\)/);
});

test("a world with no Ironman modes ends the skip at once", async () => {
    const { g, sdk, actions } = client({ ironman: false });
    const r = await O.firstLogin(sdk, actions, { seed: 0 });
    assert.equal(r.done, true);
    assert.equal(g.varp, 1000);
});

test("it gives up after its turns with where it was, instead of waiting forever", async () => {
    const { sdk, actions } = client({ misses: Array(200).fill("talk"), start: 2 });
    const r = await O.firstLogin(sdk, actions, { turns: 5 });
    assert.equal(r.done, false);
    assert.match(r.why, /after 5 turns \(step 2\)/);
});

test("the past-experience answer comes from the character's seed: mostly experienced, some returning, a few new", () => {
    const counts = { new: 0, returning: 0, experienced: 0 };
    for (let s = 0; s < 200; s++) counts[O.experienceOf(s)] += 1;
    assert.ok(counts.experienced > counts.returning && counts.returning > counts.new && counts.new > 0, JSON.stringify(counts));
});

test("a first login that did not finish is in the journal, counted on one entry, and each retry waits longer (capped)", () => {
    const first = { done: false, steps: ["talk to the Gielinor Guide", "skip the island"], why: "still on the first-login screens after 60 turns (step 2)" };
    let life = {};
    const waits = [];
    for (let n = 0; n < 12; n++) {
        const r = O.afterFailure(life, first, { now: 1000 + n, at: { x: 3092, y: 3107, z: 0 } });
        life = { ...life, journal: r.journal };
        waits.push(r.waitTicks);
    }
    assert.equal(life.journal.length, 1, "one entry, not twelve");
    const [e] = life.journal;
    assert.equal(e.kind, "abandoned");
    assert.equal(e.activity, "onboarding");
    assert.equal(e.text, first.why);
    assert.equal(e.times, 12);
    assert.deepEqual(e.where, { x: 3092, y: 3107, z: 0 });
    assert.ok(waits.every((w, i) => i === 0 || w >= waits[i - 1]), "never shorter: " + waits);
    assert.ok(waits[0] >= 50 && waits.at(-1) <= 1000, "from about half a minute to at most ten minutes: " + waits);
    assert.ok(waits.at(-1) > waits[0]);
});

test("a first login that finished leaves the journal as it was and does not wait", () => {
    const life = { journal: [{ at: 1, kind: "level", text: "Mining 2" }] };
    const r = O.afterFailure(life, { done: true, steps: [] }, { now: 5 });
    assert.deepEqual(r.journal, life.journal);
    assert.equal(r.waitTicks, 0);
});

test("a tutorial step left behind on an account that plays elsewhere holds nothing up (260 method probes stood still for it, 2026-12-25)", async () => {
    const { sdk, actions } = client({ start: 671 });
    const at = (x, y) => O.firstLogin(fakeSdk({ ...sdk, self: () => 0, location: () => ({ x, y, z: 0 }) }), actions, {});
    for (const [x, y] of [[3222, 3218], [3105, 3250], [1644, 3672]]) assert.equal(await at(x, y), null);
    for (const [x, y] of [[3094, 3107], [3140, 3087], [3104, 9506]]) assert.equal((await at(x, y)).done, false, "on the island");
});
