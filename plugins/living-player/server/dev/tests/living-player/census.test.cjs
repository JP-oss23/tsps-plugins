"use strict";
const test = require("node:test");
const assert = require("node:assert");
const C = require("../../../src/Census.LivingPlayer.js");

test("the census keeps where a character started and how it went: level, wealth, choices, changes, stuck time, quests, gear", () => {
    const sk = (att, wc) => [{ name: "Attack", baseLevel: att }, { name: "Woodcutting", baseLevel: wc }];
    let c = C.update(null, { now: 0, skills: sk(1, 1), wealth: 0, step: { do: "idle" }, v: { status: "MISSING_REQUIREMENTS" }, chose: { activity: "woodcutting", why: "likes it" }, ms: 60000 });
    c = C.update(c, { now: 60000, skills: sk(1, 5), wealth: 12, step: { do: "sell" }, v: { status: "SUCCESS" }, chose: { activity: "woodcutting" }, ms: 30000 });
    c = C.update(c, { now: 120000, skills: sk(3, 5), wealth: 12, step: { do: "fight" }, v: { status: "SUCCESS" }, chose: { activity: "combat", why: "wants to prove itself" },
        encounter: { retreated: true }, worn: ["Bronze scimitar"], ms: 30000 });
    c = C.update(c, { now: 180000, skills: sk(3, 5), wealth: 13, step: { do: "talk", questName: "Cook's Assistant" }, v: { status: "SUCCESS", why: "Cook's Assistant complete" }, chose: { activity: "questing", why: "wants to finish a quest" }, ms: 1000 });
    const s = C.summary(c, { places: { a: 1, b: 2 }, monsters: { cow: {} } });
    assert.strictEqual(s.total, "2 -> 8");
    assert.strictEqual(s.wealth, "0 -> 13");
    assert.deepStrictEqual(s.trained, { attack: 2, woodcutting: 4 });
    assert.deepStrictEqual(s.chose, { woodcutting: 2, combat: 1, questing: 1 });
    assert.strictEqual(s.changes, 2);
    assert.strictEqual(s.retreats, 1);
    assert.strictEqual(s.idleMin, 1);
    assert.strictEqual(s.stuckMin, 1);
    assert.deepStrictEqual(s.quests, ["Cook's Assistant"]);
    assert.deepStrictEqual(s.gear, ["Bronze scimitar"]);
    assert.deepStrictEqual(s.memories, { places: 2, monsters: 1, prices: 0 });
    assert.strictEqual(s.lastDecisions.at(-1).why, "wants to finish a quest");
});

test("a death in any step is counted once, and where it fell is noted as dangerous before the note is saved (live 2026-12-18: Corin died cutting trees with no trace)", () => {
    const sk = [{ name: "Woodcutting", baseLevel: 20 }];
    let c = C.update(null, { now: 0, skills: sk, step: { do: "gather" }, v: { status: "SUCCESS" }, died: true, ms: 1000 });
    assert.strictEqual(c.deaths, 1);
    c = C.update(c, { now: 1000, skills: sk, step: { do: "fight" }, v: { status: "SUCCESS" }, encounter: { died: { x: 1, y: 1 } }, died: true, ms: 1000 });
    assert.strictEqual(c.deaths, 2);
    c = C.update(c, { now: 2000, skills: sk, step: { do: "gather" }, v: { status: "SUCCESS" }, ms: 1000 });
    assert.strictEqual(c.deaths, 2);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /died: Boolean\(step\.died\)/);
    assert.match(src, /if \(death && result\.died && !result\.thirst\) places = Places\.note\(places, Danger\.areaKey\(result\.died/);
    // The places the note saves are fixed only after the flee and death notes, or both are lost.
    const fixed = src.indexOf('Object.defineProperty(result, "places"');
    const after = (line, why) => { const at = src.indexOf(line); assert.ok(at > 0, "gone: " + line); assert.ok(fixed > at, why); };
    after("if (death && result.died && !result.thirst) places =", "places fixed before the death note");
    after("places = Places.note(places, Danger.areaKey(met, Places), false, now)", "places fixed before the flee note");
});
