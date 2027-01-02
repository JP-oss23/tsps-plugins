"use strict";
// Before/after integration (plan item 6): the chooser given the registry's activities decides exactly as it did with the hardcoded
// list, on the same profiles and observations, with no extra SDK call (the registry is built once per world).
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../../../src/Choices.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const K = require("../../../src/data/knowledge/World.LivingPlayer.js");
const Fighting = require("../../../src/Fighting.LivingPlayer.js");
const Questing = require("../../../src/Questing.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");

let calls = 0;
const fixture = require("./fixtures/world.json");
const world = require("../../../src/World.LivingPlayer.js").fake(fixture);
const counted = { ...world, methods: (...a) => { calls += 1; return world.methods(...a); } };
const catalogue = K.catalogue();
const before = C.adapters({ gathering: ["fishing", "woodcutting", "mining", "firemaking", "fletching", "smithing"], quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
const after = C.adapters({ gathering: R.activities(R.forWorld(counted)), quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
const levels = { attack: 1, strength: 1, defence: 1, hitpoints: 10 };
const PROFILES = [
    [{ name: "a" }, "main"], [{ name: "fisher", likes: { fishing: 1 } }, "main"], [{ name: "q", likes: { questing: 1 } }, "completionist"],
    [{ name: "w", aspiration: "wealth" }, "wealth"], [{ name: "s", likes: { mining: 1 } }, "skiller"], [{ name: "f", likes: { combat: 1 }, competitiveness: 80 }, "main"],
    [{ name: "m", aspiration: "maxing" }, "main"], [{ name: "p" }, "pure"], [{ name: "c" }, "combat-only"], [{ name: "z", likes: { woodcutting: 1 } }, "def10"],
];

test("same profiles, same decisions before and after the registry replaces the hardcoded list", () => {
    for (const [persona, build] of PROFILES) {
        const ctx = registry => ({ persona, rules: Account.policy({ persona, build }), levels, done: () => false, combatLevel: 3, registry, seed: persona.name });
        const a = C.choose(catalogue, ctx(before)), b = C.choose(catalogue, ctx(after));
        // Skills the registry plays that the old list did not (Herblore, by its Clean rows; Agility's laps): each moves from unsupported
        // to playable, for a build that trains it. The only decision that may change: a maxing character trains a newly playable skill
        // as its weakest (Agility at level 1, live 2026-12-18), and a character with no pull draws from a longer list (Thieving once the
        // SDK lists the stalls, TSPS #8534); every other decision is the same.
        const added = R.activities(R.forWorld(counted)).filter(s => !["fishing", "woodcutting", "mining", "firemaking", "fletching", "smithing"].includes(s));
        if (b.activity !== a.activity) assert.ok(added.includes(b.activity) && (b.why.includes("its weakest skill") || b.why.includes("nothing pulls it elsewhere")), persona.name + "/" + build + ": " + b.activity + " " + b.why);
        // The same activity may now be reached by a newly playable skill's entry (a wealth character fishes for money by "skills/fishing"
        // where it went by "skills/cooking", now Cooking is an activity of its own, 2026-12-20).
        else if (b.key !== a.key) assert.ok([a.key, b.key].some(k => added.includes(String(k).replace(/^skills\//, ""))), persona.name + "/" + build + ": " + a.key + " -> " + b.key);
        else assert.deepEqual([b.activity, b.key, b.why], [a.activity, a.key, a.why], persona.name + "/" + build);
        // What leaves "unsupported" becomes "playable", at most one per added skill the build trains (some, Cooking, were playable
        // already through what feeds them); nothing forbidden or blocked moves.
        const gained = a.left.unsupported - b.left.unsupported;
        assert.ok(gained >= 0 && gained <= added.filter(s => Account.policy({ persona, build }).trains(s)).length, persona.name + "/" + build + ": gained " + gained);
        assert.deepEqual([b.playable, b.left.forbidden, b.left.blocked], [a.playable + gained, a.left.forbidden, a.left.blocked], persona.name + "/" + build);
    }
});

test("the registry reads each skill once per world, however many decisions follow", () => {
    const first = calls;
    for (let i = 0; i < 50; i += 1) R.activities(R.forWorld(counted));
    assert.equal(calls, first);
});
