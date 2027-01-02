"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const src = path.resolve(__dirname, "../../../src/data/combat");
const { priceOf } = require(path.resolve(__dirname, "../../../src/data/economy/Acquire.LivingPlayer.js"));
const { bestFor, upgrades, canWield } = require(path.join(src, "Equip.LivingPlayer.js"));
const { ladders } = require(path.join(src, "Gear.LivingPlayer.js"));

test("every ladder rises in score and never in easier-first order violations", () => {
    for (const styles of Object.values(ladders)) for (const rungs of Object.values(styles)) {
        for (let i = 1; i < rungs.length; i++) assert.ok(rungs[i].score > rungs[i - 1].score);
        for (let i = 1; i < rungs.length; i++) assert.ok(Object.values(rungs[i].req).reduce((a, b) => a + b, 0) >= Object.values(rungs[i - 1].req).reduce((a, b) => a + b, 0));
    }
});

test("a level-1 character gets only gear with no requirement, a level-99 one the top rung", () => {
    for (const rung of Object.values(bestFor({}, "melee"))) assert.deepEqual(rung.req, {});
    const maxed = Object.fromEntries(["attack", "strength", "defence", "ranged", "magic", "prayer", "hitpoints"].map(s => [s, 99]));
    assert.equal(bestFor(maxed, "melee").body.name, "Oathplate chest");
    assert.equal(upgrades(maxed, "melee").length, 0);
});

test("upgrades name the missing level, and wielding checks every skill", () => {
    const up = upgrades({ defence: 40 }, "melee").find(u => u.slot === "body");
    assert.deepEqual(up.missing, [{ skill: "defence", level: up.item.req.defence }]);
    assert.ok(up.item.req.defence > 40);
    assert.equal(canWield({ req: { ranged: 75, defence: 20 } }, { ranged: 75, defence: 10 }), false);
    assert.throws(() => bestFor({}, "stealth"));
});

test("the gear data stays small enough to bundle", () => {
    assert.ok(JSON.stringify(ladders).length < 60000);
});

test("shopping separates held, bought now and out of reach, and knows owned gear the ladders left out", () => {
    const { shopping, rate } = require(path.join(src, "Equip.LivingPlayer.js"));
    const levels = { attack: 70, strength: 70, defence: 65 };
    const whip = { id: 4151, name: "Abyssal whip" };
    const { slots } = shopping(levels, "melee", { priceOf, owned: [whip, { id: 1127, name: "Rune platebody" }], coins: 20000 });
    assert.equal(slots.weapon.have.name, "Abyssal whip", "an owned item the ladder does not list is still recognised");
    assert.equal(slots.body.have.name, "Rune platebody");
    assert.equal(slots.body.buy, undefined);
    assert.equal(slots.body.dream.tier, "aspirational");
    assert.equal(rate(4151).slot, "weapon");
    assert.equal(rate(-1), null);
    assert.equal(priceOf(11832), 18725640);
    assert.equal(priceOf(4151), null, "an item off the ladders has no runtime price: unknown, not free");
});

test("one wallet funds the whole shopping list: the purchases together fit, after a reserve", () => {
    const { shopping } = require(path.join(src, "Equip.LivingPlayer.js"));
    const levels = { attack: 40, strength: 40, defence: 40 };
    const { slots, budget } = shopping(levels, "melee", { priceOf, owned: [], coins: 20000 });
    const bought = Object.values(slots).filter(s => s.buy);
    assert.ok(bought.length >= 3);
    assert.equal(budget.spent, bought.reduce((n, s) => n + s.buy.price, 0));
    assert.ok(budget.spent <= budget.coins - budget.reserve, "the reserve for food, transport and supplies is kept");
    assert.equal(budget.reserve, 4000);
    assert.equal(budget.left, budget.coins - budget.spent);
    // Each slot alone could afford more than the shared budget lets it: the surplus is deferred, not bought.
    let alone = 0;
    for (const s of Object.values(slots)) alone += (s.buy ?? s.deferred)?.price ?? 0;
    assert.ok(alone > budget.spent, "the per-slot affordable total exceeds what the budget funds");
    assert.ok(Object.values(slots).some(s => s.deferred), "an affordable item the budget does not fund is deferred");
});

test("the budget never buys a two-hander with a weapon or shield, and saves toward the best dream", () => {
    const { shopping } = require(path.join(src, "Equip.LivingPlayer.js"));
    for (const coins of [3000, 20000, 150000, 5000000]) {
        const { slots, budget } = shopping({ attack: 60, strength: 60, defence: 60 }, "melee", { owned: [], coins });
        if (slots["2h"]?.buy) assert.ok(!slots.weapon?.buy && !slots.shield?.buy, "2h with weapon or shield at " + coins);
        assert.ok(budget.spent <= coins - budget.reserve + 0, "overspent at " + coins);
        if (budget.saveFor) assert.ok(budget.saveFor.needed > 0);
    }
    const poor = shopping({ attack: 60, defence: 60 }, "melee", { priceOf, owned: [], coins: 0 });
    assert.equal(poor.budget.spent, 0);
    assert.ok(Object.values(poor.slots).every(s => !s.buy));
    assert.ok(poor.budget.saveFor, "a character with nothing still has something to save for");
});

test("a slot with a better item that has no stored price is unpriced, not free", () => {
    const { shopping } = require(path.join(src, "Equip.LivingPlayer.js"));
    const { slots } = shopping({ attack: 99, strength: 99, defence: 99 }, "melee", { priceOf, owned: [], coins: 1e12 });
    const unpriced = Object.values(slots).filter(s => s.dream?.tier === "unpriced");
    for (const s of unpriced) assert.equal(s.dream.price, null);
    assert.ok(Object.values(slots).every(s => !s.buy || s.buy.price !== null));
});
