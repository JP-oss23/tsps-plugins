"use strict";

// Lamps and experience books are used, the experience put where it helps, within the build's rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../../src/Rewards.LivingPlayer.js");

const LEVELS = { attack: 40, defence: 1, strength: 50, hitpoints: 45, cooking: 30, herblore: 3, prayer: 20, agility: 25, woodcutting: 60, slayer: 1 };

test("carried: lamps and books of knowledge, not light sources or skipped ones", () => {
    const inv = [{ name: "Antique lamp", slot: 4 }, { name: "Oil lamp", slot: 5 }, { name: "Bullseye lantern", slot: 6 }, { name: "Lamp", slot: 7 }, { name: "Book of knowledge", slot: 8 }];
    assert.deepEqual(R.carried(inv).map(r => [r.name, r.option]), [["Antique lamp", "Rub"], ["Lamp", "Rub"], ["Book of knowledge", "Read"]]);
    assert.deepEqual(R.carried(inv, n => n === "Antique lamp").map(r => r.name), ["Lamp", "Book of knowledge"]);
});

test("skills: the goal's skill first, then slow skills lowest first, then the rest; never one its build may not train", () => {
    assert.deepEqual(R.skills({ levels: LEVELS, goal: "Cooking" }).slice(0, 5), ["cooking", "slayer", "herblore", "prayer", "agility"]);
    const pure = (s, l) => !(s === "defence");
    assert.equal(R.skills({ levels: LEVELS, trains: pure }).includes("defence"), false);
    assert.equal(R.skills({ levels: LEVELS, goal: "defence", trains: pure })[0], "slayer", "a pure's Defence goal is ignored");
    assert.equal(R.skills({ levels: { ...LEVELS, herblore: 99 } }).includes("herblore"), false);
    assert.equal(R.skills({ levels: LEVELS, goal: "questing" })[0], "slayer", "an activity that is not a skill is no goal");
});

test("next: a rub step with its skills in order; nothing without a reward", () => {
    const step = R.next({ inventory: [{ name: "Antique lamp", slot: 2 }], levels: LEVELS, goal: "woodcutting" });
    assert.deepEqual([step.do, step.item, step.slot, step.option, step.skills[0]], ["rub", "Antique lamp", 2, "Rub", "woodcutting"]);
    assert.equal(R.next({ inventory: [{ name: "Logs", slot: 0 }], levels: LEVELS }), null);
});

test("coin pouches: opened outside a pickpocketing trip, at its own count on one, or when the game refuses; Open-all clicked", () => {
    const R = require("../../../src/Rewards.LivingPlayer.js");
    const inv = n => [{ name: "Coin pouch", slot: 3, amount: n, options: ["Open-all", "Open", null, null, "Drop"] }];
    assert.deepStrictEqual(R.pouches(inv(5)), { slot: 3, count: 5, option: 1 });
    assert.strictEqual(R.pouchAt({ patience: 0 }), 8);
    assert.strictEqual(R.pouchAt({ patience: 100 }), 28);
    assert.ok(R.openPouches({ inventory: inv(1) }), "one held after the trip is opened");
    assert.strictEqual(R.openPouches({ inventory: inv(5), persona: { patience: 100 }, thieving: true }), null, "a patient thief lets them pile up");
    assert.ok(R.openPouches({ inventory: inv(28), persona: { patience: 100 }, thieving: true }), "at the cap");
    assert.ok(R.openPouches({ inventory: inv(2), persona: { patience: 100 }, thieving: true, refused: true }), "the game said to empty them");
    assert.strictEqual(R.openPouches({ inventory: [{ name: "Coins", amount: 9 }] }), null);
});
