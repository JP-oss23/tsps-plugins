"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { resolve, chain } = require("../../../src/Goals.LivingPlayer.js");

test("a need chain ends at something it can do now", () => {
    const needs = { "better weapon": ["coins"], coins: ["fishing"], fishing: ["fishing rod"], "fishing rod": ["check bank"], "check bank": [] };
    const r = resolve("better weapon", { needs: g => needs[g] ?? [] });
    assert.deepStrictEqual(r.chain, ["better weapon", "coins", "fishing", "fishing rod", "check bank"]);
});

test("a need already met is skipped", () => {
    const needs = { "better weapon": ["coins"], coins: ["fishing"] };
    assert.deepStrictEqual(resolve("better weapon", { needs: g => needs[g] ?? [], done: g => g === "coins" }).chain, ["better weapon"]);
});

test("a circular need is blocked, not followed forever", () => {
    const needs = { coins: ["fishing"], fishing: ["rod"], rod: ["coins"] };
    const r = resolve("coins", { needs: g => needs[g] ?? [] });
    assert.match(r.blocked, /circular: coins -> fishing -> rod -> coins/);
});

test("an endless chain of new needs stops at the depth limit", () => {
    const r = resolve("g0", { needs: g => ["g" + (Number(g.slice(1)) + 1)], depth: 5 });
    assert.match(r.blocked, /too deep/);
});

test("the six levels, and an unfinished milestone is resumed next session", () => {
    const persona = { aspiration: "wealth", likes: {} };
    const step = { do: "fetch", item: "Small fishing net", tile: { x: 3244, y: 3159 } };
    const first = chain({ persona, coins: 50, step });
    assert.deepStrictEqual([first.ambition, first.objective, first.milestone, first.session, first.activity, first.action],
        ["wealth", "save 10,000 coins", "earn 100 coins", "fishing", "fetching", "walk to 3244,3159"]);
    const later = chain({ persona, coins: 70, step, saved: { milestone: "earn 100 coins" } });
    assert.strictEqual(later.milestone, "earn 100 coins");
    assert.strictEqual(later.resumed, true);
    assert.notStrictEqual(chain({ persona, coins: 150, step, saved: { milestone: "earn 100 coins" } }).milestone, "earn 100 coins");
});

test("a maxing character aims at its lowest gathering skill; a specialist at its favourite", () => {
    const levels = { fishing: 10, cooking: 3, woodcutting: 5, mining: 7, attack: 1 };
    assert.strictEqual(chain({ persona: { aspiration: "maxing" }, levels }).milestone, "cooking 4");
    assert.strictEqual(chain({ persona: { aspiration: "specialist", likes: { mining: 1 } }, levels }).milestone, "mining 12");
});
