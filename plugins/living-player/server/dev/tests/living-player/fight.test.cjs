"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const src = path.resolve(__dirname, "../../../src/data/combat");
const fight = require(path.join(src, "Fight.LivingPlayer.js"));
const mech = require(path.join(src, "Mechanics.LivingPlayer.js"));
const wiki = require(path.join(path.resolve(__dirname, "../.."), "data/wiki-monsters.json"));

test("a monster's least-resisted attack type comes first, and the order covers all seven", () => {
    const order = fight.attackTypes("monsters/vorkath");
    assert.equal(order.length, 7);
    assert.ok(order[0].defence <= order[6].defence);
    assert.equal(order.find(o => o.type === "magic").defence, 240);
    assert.notEqual(order[0].type, "magic");
});

test("plan reports slayer eligibility, weakness, immunities and protection prayers", () => {
    const p = fight.plan("monsters/abyssal-demon", { slayer: 60, attack: 99, strength: 99, defence: 99 }, true);
    assert.equal(p.eligible, false);
    assert.deepEqual(p.missing, [{ skill: "slayer", level: 85 }]);
    assert.deepEqual(p.protect, ["protect_from_melee"]);
    assert.equal(fight.plan("monsters/abyssal-demon", { slayer: 85 }, true).eligible, true);
    const v = fight.plan("monsters/vorkath", {});
    assert.deepEqual(v.spell, { element: "fire", bonusPercent: 40 });
    assert.ok(v.immune.includes("poison"));
    assert.equal(fight.plan("monsters/not-a-monster", {}).known, false);
});

test("the best style needs gear the character can use", () => {
    const p = fight.plan("monsters/abyssal-demon", { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99 });
    assert.ok(["melee", "ranged", "magic"].includes(p.bestStyle));
    assert.ok(Object.keys(p.gear).length > 0);
});

test("the runtime mechanics match the Wiki scan and stay small", () => {
    assert.equal(Object.keys(mech.monsters).length, Object.keys(wiki.monsters).length);
    const v = wiki.monsters["monsters/vorkath"].versions.find(x => x.defence);
    assert.deepEqual(mech.monsters.vorkath.d, mech.defenceOrder.map(k => v.defence[k]));
    assert.ok(JSON.stringify(mech).length < 200000);
});

test("a style the character has not trained is not chosen just because the monster resists it least", () => {
    const melee = { attack: 70, strength: 70, defence: 65, magic: 1, ranged: 1 };
    const p = fight.plan("monsters/abyssal-demon", melee, true);
    assert.equal(p.order[0].style, "magic", "the monster resists magic least");
    assert.equal(p.bestStyle, "melee");
    const mage = fight.plan("monsters/abyssal-demon", { magic: 80, attack: 1, strength: 1 }, true);
    assert.equal(mage.bestStyle, "magic");
});
