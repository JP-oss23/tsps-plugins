"use strict";
// scripts/living-quests.cjs: a fleet's quest outcomes summed from the saves' quest logs.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../scripts/living-quests.cjs");
const Q = require("../../../src/Questing.LivingPlayer.js");

test("the report sums quest logs per quest: characters, done, holding, the commonest failure and its step", () => {
    const talk = { do: "qh-npc", quest: "ernest_the_chicken", questName: "Ernest the Chicken", helper: { text: "Talk to Veronica outside of Draynor Manor." } };
    const a = Q.questLogAfter({}, { step: talk }, { status: "FAILED", why: "I can't reach that! (at 3109,3330)" }, 1, "p");
    const b = Q.questLogAfter({}, { step: talk }, { status: "FAILED", why: "I can't reach that! (at 3110,3331)" }, 1, "p");
    const c = Q.questLogAfter({}, { step: { do: "idle", qh: "complete", questDone: true, quest: "ernest_the_chicken" } }, {}, 2, "p");
    const save = life => ({ attributes: { "script:living-player": JSON.stringify({ version: 1, life: JSON.stringify(life) }) } });
    const rows = R.summarise([a, b, c].map(questLog => R.lifeOf(save({ questLog }))));
    assert.equal(rows.length, 1);
    const [q] = rows;
    assert.deepEqual([q.name, q.characters, q.done, q.fails], ["Ernest the Chicken", 3, 1, 2]);
    assert.deepEqual(q.reasons, [["I can't reach that! (at #,#)", 2]], "coordinates do not split a reason");
    assert.deepEqual(q.steps, [["Talk to Veronica outside of Draynor Manor.", 2]]);
    assert.equal(R.lifeOf({ attributes: {} }), null);
});
