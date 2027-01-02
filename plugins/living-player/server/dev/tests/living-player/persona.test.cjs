"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const { seedFor, profile, TRAITS, ACTIVITIES } = require("../../../src/Persona.LivingPlayer.js");

test("the first three traits are unchanged, so saved characters keep their temperament", () => {
    const seed = seedFor("LpFish1");
    const p = profile(seed);
    assert.strictEqual(p.aspiration, ["maxing", "wealth", "specialist"][seed % 3]);
    assert.strictEqual(p.patience, (seed >>> 8) % 101);
    assert.strictEqual(p.thrift, (seed >>> 16) % 101);
});

test("every trait is 0-100 and stable for the same seed", () => {
    const seed = seedFor("Somebody");
    assert.deepStrictEqual(profile(seed), profile(seed));
    for (const t of TRAITS) assert.ok(profile(seed)[t] >= 0 && profile(seed)[t] <= 100, t);
    assert.deepStrictEqual(Object.keys(profile(seed).likes), ACTIVITIES);
});

test("characters differ, opinions are the exception, and nobody loves everything", () => {
    const people = Array.from({ length: 300 }, (_, i) => profile(seedFor("person" + i)));
    for (const t of TRAITS) assert.ok(new Set(people.map(p => p[t])).size > 50, t + " varies");
    const opinions = people.flatMap(p => Object.values(p.likes));
    const neutral = opinions.filter(v => v === 0).length / opinions.length;
    assert.ok(neutral > 0.45 && neutral < 0.65, "about half of opinions are neutral, got " + neutral);
    assert.ok(people.every(p => Object.values(p.likes).some(v => v <= 0)));
    assert.ok(people.filter(p => p.aspiration === "maxing").length < 150, "maxing is one aspiration among several");
});

test("reroll: a new persona and an empty memory once per word; the same word again keeps the note", () => {
    const { notebook, store } = require("../../../src/Memory.LivingPlayer.js");
    const attrs = new Map();
    const sdk = fakeSdk({ self: () => ({}), attribute: (_, k) => attrs.get(k) ?? null, setAttribute: (_, k, v) => (attrs.set(k, v), true) });
    const first = notebook(sdk, "Mid 1", true);
    store(sdk, { journal: [{ kind: "abandoned" }], places: { x: 1 } });
    const kept = notebook(sdk, "Mid 1", true, "");
    assert.strictEqual(kept.persona.seed, first.persona.seed);
    assert.ok(kept.life.journal.length);
    const rolled = notebook(sdk, "Mid 1", true, "test-2");
    assert.strictEqual(rolled.status, "rerolled");
    assert.notStrictEqual(rolled.persona.seed, first.persona.seed);
    assert.strictEqual(rolled.life, undefined);
    store(sdk, { journal: [{ kind: "new" }] });
    const again = notebook(sdk, "Mid 1", true, "test-2");
    assert.deepStrictEqual([again.status, again.persona.seed, again.life.journal[0].kind], ["restored", rolled.persona.seed, "new"]);
    assert.notStrictEqual(notebook(sdk, "Mid 1", true, "test-3").persona.seed, rolled.persona.seed);
});
