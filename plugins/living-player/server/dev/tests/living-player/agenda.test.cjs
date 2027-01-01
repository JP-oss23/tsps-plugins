"use strict";
const test = require("node:test");
const assert = require("node:assert");
const A = require("../../../src/Agenda.LivingPlayer.js");

test("a patient character who does not mind repetition can grind all session", () => {
    const s = A.session({ persona: { patience: 80, likes: { repetition: 1 } } });
    assert.strictEqual(s.kind, "grind");
    assert.strictEqual(A.bored(s, 500), false);
});

test("an impatient one, or one who dislikes repetition, wants a change sooner", () => {
    const s = A.session({ persona: { patience: 10, likes: {} } });
    assert.strictEqual(s.kind, "short");
    assert.ok(A.bored(s, 30));
    assert.ok(!A.bored(A.session({ persona: { patience: 50, likes: {} } }), 30));
});

test("money sessions for a wealth-minded character short of coins; supplies for an ironman", () => {
    assert.strictEqual(A.session({ persona: { aspiration: "wealth", patience: 50, likes: {} }, coins: 10 }).kind, "money");
    assert.strictEqual(A.session({ persona: { patience: 50, likes: {} }, policy: { mode: "ironman" } }).kind, "supplies");
});

test("near the end it puts its things away; an Ultimate has no bank to use", () => {
    assert.deepStrictEqual(A.wrapUp({ left: 3, items: ["Logs"], policy: { bank: true } }).do, "bank");
    assert.strictEqual(A.wrapUp({ left: 30, items: ["Logs"], policy: { bank: true } }), null);
    assert.strictEqual(A.wrapUp({ left: 3, items: [], policy: { bank: true } }), null);
    assert.strictEqual(A.wrapUp({ left: 3, items: ["Logs"], policy: { bank: false } }), null);
});

// How long one step runs comes from the character, not a fixed ten minutes (owner, 2026-12-21: "tasks should be set depending on what
// the bot wants to do"). A grinder keeps at it until its bag fills, it stops getting anything or its session ends; others until they
// would get bored of it, longer for an activity they like, shorter for one they dislike.
test("a grinder's step has no length of its own: it runs until the bag, the progress or the session stops it", () => {
    const grind = A.session({ persona: { patience: 80, likes: { repetition: 1 } } });
    assert.strictEqual(A.stepLength({ agenda: grind, onActivity: 0 }), Infinity);
});

test("an ordinary character works until it would be bored, less the time it has already spent on the activity", () => {
    const ordinary = A.session({ persona: { patience: 50, likes: {} } });
    assert.strictEqual(ordinary.boredAfter, 70);
    assert.strictEqual(A.stepLength({ agenda: ordinary, onActivity: 0 }), 70);
    assert.strictEqual(A.stepLength({ agenda: ordinary, onActivity: 50 }), 20);
});

test("liking an activity stretches a step and disliking it shortens it", () => {
    const ordinary = A.session({ persona: { patience: 50, likes: {} } });
    assert.strictEqual(A.stepLength({ agenda: ordinary, onActivity: 0, liking: 1 }), 105);
    assert.strictEqual(A.stepLength({ agenda: ordinary, onActivity: 0, liking: -1 }), 35);
});

test("a bored character still gets a short last step rather than none", () => {
    const short = A.session({ persona: { patience: 10, likes: {} } });
    assert.strictEqual(A.stepLength({ agenda: short, onActivity: 500 }), A.LAST_STEP_MINUTES);
});

test("a task-sized step (a diary lap, one log) keeps its own length", () => {
    const grind = A.session({ persona: { patience: 80, likes: { repetition: 1 } } });
    assert.strictEqual(A.stepLength({ agenda: grind, task: 5 }), 5);
    assert.strictEqual(A.stepLength({ agenda: grind, task: 1 }), 1);
});

// One clock (21 Dec): the chooser kept a goal 20 + patience x 0.3 minutes while a step ran to the agenda's boredom, so the two disagreed.
test("a completionist rotates: bored of an activity after half an hour, whatever its patience (the old per-build session length)", () => {
    const s = A.session({ persona: { patience: 90, likes: { repetition: 1 } }, policy: { build: "completionist" } });
    assert.deepStrictEqual([s.kind, s.boredAfter], ["rotation", 30]);
});

test("it keeps to the goal it chose until it would be bored of it; a grinder for the rest of its session", () => {
    assert.strictEqual(A.commitment({ agenda: A.session({ persona: { patience: 50 } }), left: 200 }), 70);
    assert.strictEqual(A.commitment({ agenda: { kind: "grind", boredAfter: null }, left: 200 }), 200);
    assert.strictEqual(A.commitment({ agenda: { kind: "grind", boredAfter: null }, left: 2 }), A.LAST_STEP_MINUTES);
    assert.strictEqual(A.commitment({ agenda: { kind: "grind", boredAfter: null }, left: Infinity }), null, "no end known: kept for the session");
});
