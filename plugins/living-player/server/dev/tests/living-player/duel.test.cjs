"use strict";
// What a fight will be like, before it is fought: damage a tick, ticks a kill, damage taken a kill, by the game's own formulas (Wiki: Damage
// per second/Melee, /Ranged, /Magic; Accuracy) from what a player can look up: its levels, what it wears and the monster's stat block.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../../../src/Duel.LivingPlayer.js");

const giant = { name: "Hill Giant", hitpoints: 35, maxHit: 4, attackSpeed: 6, attackTypes: ["crush"], levels: { attack: 18, strength: 22, defence: 26, magic: 1, ranged: 1 },
    bonuses: { attack: 18, magic: 0, ranged: 0, defence: { stab: 0, slash: 0, crush: 0, magic: 0, light: 0, standard: 0, heavy: 0 } }, elementalWeakness: { element: "earth", percent: 25 } };
const scimitar = { equipSlot: 3, attackSpeed: 4, weaponInterface: "SCIMITAR", bonuses: [7, 45, -2, 0, 0, 0, 1, 0, 0, 0, 44, 0, 0, 0] };
const sword2h = { equipSlot: 3, attackSpeed: 7, weaponInterface: "TWO_HANDED_SWORD", bonuses: [-4, 69, 50, -4, 0, 0, 0, 0, 0, -1, 70, 0, 0, 0] };
const body = { equipSlot: 4, bonuses: [0, 0, 0, -15, -10, 63, 72, 78, -3, 65, 0, 0, 0, 0] };
const levels = { attack: 40, strength: 40, defence: 40, hitpoints: 40, ranged: 40, magic: 40 };

test("melee: accuracy and max hit from levels and bonuses, damage a tick by the weapon's speed", () => {
    const d = D.duel({ levels, worn: [scimitar], style: "melee", monster: giant });
    // Effective levels 48; attack roll 48 x 109 = 5232, defence roll 35 x 64 = 2240; max hit floor((48 x 108 + 320) / 640) = 8.
    assert.equal(d.maxHit, 8);
    assert.ok(Math.abs(d.accuracy - (1 - 2242 / (2 * 5233))) < 1e-9);
    assert.ok(Math.abs(d.perTick - d.accuracy * 8 / 2 / 4) < 1e-9);
    const slow = D.duel({ levels, worn: [sword2h], style: "melee", monster: giant });
    assert.ok(slow.maxHit > d.maxHit && slow.perTick < d.perTick, "a harder, slower swing does less");
    assert.ok(slow.ticks > d.ticks);
});

test("what it takes: the monster's own rolls against its armour; the worst of its attack types; none past a protection prayer", () => {
    const bare = D.duel({ levels, worn: [scimitar], style: "melee", monster: giant }), clad = D.duel({ levels, worn: [scimitar, body], style: "melee", monster: giant });
    assert.ok(clad.taken < bare.taken && clad.taken > 0);
    const caster = { ...giant, attackTypes: ["crush", "magic"], levels: { ...giant.levels, magic: 80 }, bonuses: { ...giant.bonuses, magic: 60 } };
    assert.ok(D.duel({ levels, worn: [scimitar, body], style: "melee", monster: caster }).taken > clad.taken, "metal armour does nothing for magic");
    assert.equal(D.duel({ levels, worn: [scimitar], style: "melee", monster: giant, protect: true }).taken, 0);
});

test("a stronger monster costs more; its food and kills a trip follow from it", () => {
    const easy = D.duel({ levels, worn: [scimitar, body], style: "melee", monster: giant });
    const hard = D.duel({ levels, worn: [scimitar, body], style: "melee", monster: { ...giant, hitpoints: 111, maxHit: 11, levels: { ...giant.levels, attack: 65, defence: 65 } } });
    assert.ok(hard.taken > 3 * easy.taken);
    const trip = D.trip(easy, { hitpoints: 40, food: 12, heal: 12 });
    assert.ok(trip.kills > D.trip(hard, { hitpoints: 40, food: 12, heal: 12 }).kills);
    assert.ok(Math.abs(trip.foodPerKill - easy.taken / 12) < 1e-9);
    assert.equal(D.trip({ ...easy, taken: 0 }, { hitpoints: 40, food: 12, heal: 12 }).kills, Infinity);
    assert.ok(D.trip({ ...hard, burst: 60 }, { hitpoints: 40, food: 12, heal: 12 }).risky, "one hit could kill it from full health");
});

test("ranged by its ammunition, magic by its spell; a monster nobody knows is not guessed at", () => {
    const bow = { equipSlot: 3, attackSpeed: 4, weaponInterface: "SHORTBOW", ranged: { ammo: [1] }, bonuses: [0, 0, 0, 0, 47, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    const arrows = { equipSlot: 13, bonuses: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 31, 0, 0] };
    const shot = D.duel({ levels, worn: [bow, arrows], style: "ranged", monster: giant });
    assert.equal(shot.maxHit, Math.floor((48 * (64 + 31) + 320) / 640));
    assert.ok(D.duel({ levels, worn: [bow], style: "ranged", monster: giant }).maxHit < shot.maxHit);
    const bolt = D.duel({ levels, worn: [], style: "magic", monster: giant, spell: { maxHit: 11, element: "earth" } });
    assert.ok(bolt.maxHit > 11, "it is weak to earth");
    assert.equal(D.duel({ levels, worn: [scimitar], style: "melee", monster: { name: "?" } }), null);
    assert.equal(D.duel({ levels, worn: [], style: "magic", monster: giant }), null, "no spell, nothing to say");
});

test("judge: whether a monster is worth a trip in what it wears now, and the health it must eat at; no view on one it cannot look up", () => {
    const rows = { "hill giant": [{ ...giant, combatLevel: 28 }, { ...giant, combatLevel: 90, maxHit: 30 }], brute: [{ ...giant, combatLevel: 28, maxHit: 30, attackSpeed: 4, levels: { ...giant.levels, attack: 90 } }], blank: [{ name: "Blank", combatLevel: 5 }] };
    const judge = D.judge({ levels, worn: [scimitar, body], style: "melee", food: 12, heal: 12, monstersOf: name => rows[name.toLowerCase()] ?? [] });
    const easy = judge({ name: "Hill Giant", level: 28 }), hard = judge({ name: "Brute", level: 28 });
    assert.ok(easy.fit && easy.kills >= 5 && easy.perTick > 0, "the row of the level it would meet, not the level 90 one");
    assert.equal(easy.eatAt, 5 / 40, "one more than its best hit");
    assert.ok(!hard.fit, "a hit of 30 on 40 hitpoints");
    assert.equal(judge({ name: "Blank", level: 5 }), null);
    assert.equal(judge({ name: "Nobody", level: 5 }), null);
});

// Live 2026-12-23: level 20 archers took on what the estimate gave them five to seven kills a trip of, and got two; a fifth of the kills of level 40.
test("a trip must hold ten kills by the estimate; a monster whose hardest hit is not known is not called harmless", () => {
    const archer = { attack: 28, strength: 28, defence: 20, hitpoints: 21, ranged: 21, magic: 28 };
    const worn = [{ equipSlot: 3, attackSpeed: 4, weaponInterface: "SHORTBOW", bonuses: [0, 0, 0, 0, 20] }, { equipSlot: 13, bonuses: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 22] }, { equipSlot: 4, bonuses: [0, 0, 0, -10, 20, 30, 34, 40, 16, 32] }];
    const row = (combatLevel, hitpoints, maxHit, level) => ({ ...giant, combatLevel, hitpoints, maxHit, levels: { attack: level, strength: level, defence: level, magic: 1, ranged: 1 }, bonuses: { ...giant.bonuses, attack: 0 } });
    const rows = { hobgoblin: [row(28, 33, 4, 24)], goblin: [row(13, 13, 2, 12)], unknown: [{ ...row(13, 13, 2, 12), maxHit: null }] };
    const judge = D.judge({ levels: archer, worn, style: "ranged", food: 8, heal: 9, monstersOf: name => rows[name] });
    const hard = judge({ name: "hobgoblin", level: 28 });
    assert.ok(hard.kills >= 5 && hard.kills < 10, String(hard.kills));
    assert.equal(hard.fit, false);
    assert.equal(judge({ name: "goblin", level: 13 }).fit, true);
    assert.equal(judge({ name: "unknown", level: 13 }), null);
});

test("judgeFor: reads the worn items, the monster's facts and the spell's hardest hit through the SDK; no view where the SDK has none", () => {
    const items = { 1: scimitar, 2: body, 3: { equipSlot: 3, attackSpeed: 5, weaponInterface: "STAFF", bonuses: [] } }, facts = [{ ...giant, combatLevel: 28 }];
    const world = fakeSdk({ item: id => items[id] ?? null, monsters: () => facts, methods: () => [{ kind: "cast", name: "Wind Bolt", maxHit: 9 }, { kind: "cast", name: "Fire Bolt" }] });
    const wearing = (...ids) => (fakeSdk({ getEquipment: () => ids.map(id => ({ id, name: "x" })) })), m = { name: "Hill Giant", level: 28 };
    const view = D.judgeFor({ sdk: wearing(1, 2), world, levels, food: 12, foods: ["Trout", "Lobster"] })(m);
    assert.deepEqual(view, D.judge({ levels, worn: [scimitar, body], style: "melee", food: 12, heal: 12, monstersOf: () => facts })(m));
    assert.ok(D.judgeFor({ sdk: wearing(3), world, levels, style: "magic", spell: "Wind Bolt", food: 12 })(m).perTick > 0);
    assert.equal(D.judgeFor({ sdk: wearing(3), world, levels, style: "magic", spell: "Fire Bolt", food: 12 })(m), null);
    assert.equal(D.judgeFor({ sdk: wearing(1), world: fakeSdk({ ...world, monsters: () => [{ name: "Hill Giant", combatLevel: 28, maxHit: 4 }] }), levels })(m), null, "an older SDK");
});
