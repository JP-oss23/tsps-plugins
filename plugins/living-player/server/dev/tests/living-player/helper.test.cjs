"use strict";

// Quest Helper's steps turned into Living Player steps. The step shapes are real answers from the slot-5 server's Quest Helper
// (quest_helper, 2026-12-20): Cook's Assistant's first step, Another Slice of Ham's basement, Sleeping Giants' tile.
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../../../src/Helper.LivingPlayer.js");

const cooks = {
    status: "active",
    activeStep: {
        id: "com.questhelper.steps.NpcStep:f1c8add3", text: ["Purchase a bucket from the Lumbridge General Store."],
        targets: [{ kind: "npc", x: 3212, y: 3246, plane: 0, id: 2813, roam: 48, ids: [2813, 2814] }],
        requirements: [{ name: "2 x Coins", met: false, state: "fail", ids: [995, 8890, 6964], quantity: 2 }],
        dialogueChoices: [], inventoryHighlights: [],
    },
};

test("an NPC step: go to the NPC and click what the words ask (buy is Trade, kill is Attack, else Talk-to with the choices)", () => {
    const s = H.stepFor(cooks, { questKey: "cooks_assistant", questName: "Cook's Assistant" });
    assert.deepEqual([s.do, s.option, s.ids, s.at], ["qh-npc", "Trade", [2813, 2814], { x: 3212, y: 3246, z: 0 }]);
    assert.equal(s.helper.kind, "NpcStep");
    const talk = H.stepFor({ status: "active", activeStep: { ...cooks.activeStep, text: ["Talk to the Cook in Lumbridge Castle."], requirements: [], dialogueChoices: ["What's wrong?", { text: "I'm always happy to help a cook in distress." }] } }, { questKey: "cooks_assistant" });
    assert.deepEqual([talk.option, talk.prefer], ["Talk-to", ["what's wrong?", "i'm always happy to help a cook in distress."]]);
    assert.equal(H.stepFor({ status: "active", activeStep: { ...cooks.activeStep, text: ["Kill a giant rat."], requirements: [] } }).option, "Attack");
});

test("a requirement the bag lacks is fetched first; coins are not (the shop asks for them)", () => {
    const needs = { status: "active", activeStep: { ...cooks.activeStep, text: ["Talk to the Cook."], requirements: [{ name: "Bucket of milk", met: false, ids: [1927], quantity: 1 }, { name: "2 x Coins", met: false, ids: [995] }] } };
    const s = H.stepFor(needs, { questKey: "cooks_assistant", has: () => false });
    assert.deepEqual([s.do, s.item, s.ids, s.count], ["qh-get", "Bucket of milk", [1927], 1]);
    assert.equal(H.stepFor(needs, { has: n => n === "Bucket of milk" }).do, "qh-npc");
});

test("an item it has banked is taken out of the bank, not bought; one it lacks is left to the usual ways", () => {
    const poss = { holds: n => ({ banked: n === "Bucket of milk" ? 3 : 0 }) };
    const get = { do: "qh-get", item: "Bucket of milk", count: 1, quest: "cooks_assistant", questName: "Cook's Assistant" };
    assert.deepEqual([H.getFrom(get, poss).do, H.getFrom(get, poss).items, H.getFrom(get, poss).amounts], ["withdraw", ["Bucket of milk"], { "Bucket of milk": 1 }]);
    assert.deepEqual(H.getFrom({ ...get, count: 4 }, poss).amounts, { "Bucket of milk": 3 }, "fewer banked than it lacks: what is there comes out (audit 2026-12-20)");
    assert.equal(H.getFrom({ ...get, item: "Egg" }, poss), null);
    assert.equal(H.getFrom(get, poss, { bank: false }), null, "no bank");
});

test("a bank it has never seen is tried first: a quest account stocked at creation must not buy what it owns", () => {
    const unseen = { bankSource: "unknown", holds: () => ({ banked: null, known: false }) };
    const get = { do: "qh-get", item: "Bucket of milk", count: 2, quest: "cooks_assistant", questName: "Cook's Assistant" };
    const s = H.getFrom(get, unseen);
    assert.deepEqual([s?.do, s?.from, s?.items, s?.amounts], ["withdraw", "bank", ["Bucket of milk"], { "Bucket of milk": 2 }]);
    assert.match(s.why, /never looked/);
    assert.equal(H.getFrom(get, { bankSource: "remembered", holds: () => ({ banked: 0, known: true }) }), null, "a bank it has seen without it: the usual ways");
    assert.equal(H.getFrom(get, unseen, { bank: false }), null, "no bank");
});

test("before a quest starts it gets the overview's items, from the bank first; a skill or quest it lacks blocks it; started: no prep", () => {
    const result = { questProgress: [{ questKey: "cooks_assistant", status: "NOT_STARTED" }], overview: {
        generalRequirements: [],
        itemRequirements: [{ name: "Egg", met: false, ids: [1944], quantity: 1 }, { name: "Bucket of milk", met: false, ids: [1927], quantity: 1 }, { name: "Pot of flour", met: true, ids: [1933] }, { name: "5 x Coins", met: false, ids: [995] }],
    } };
    const ctx = { questKey: "cooks_assistant", questName: "Cook's Assistant" };
    assert.deepEqual([H.prep(result, ctx).do, H.prep(result, ctx).item, H.prep(result, ctx).prep], ["qh-get", "Egg", true]);
    assert.equal(H.prep(result, { ...ctx, has: n => n === "Egg" }).item, "Bucket of milk");
    assert.equal(H.prep(result, { ...ctx, skip: n => n === "Egg" }).item, "Bucket of milk", "an item it found no way to get is passed over");
    assert.equal(H.prep(result, { ...ctx, has: () => true }), null, "ready");
    const blocked = H.prep({ ...result, overview: { generalRequirements: [{ name: "32 Agility", met: false }, { name: "Started Recruitment Drive", met: true }] } }, ctx);
    assert.deepEqual([blocked.do, blocked.blocked, blocked.needs], ["idle", "requirements", ["32 Agility"]]);
    assert.equal(H.prep({ ...result, questProgress: [{ questKey: "cooks_assistant", status: "IN_PROGRESS" }] }, ctx), null, "started: the steps say what they need");
    // The panel leaves out that its cave opens only to who has been in Creature of Fenkenstrain (live 2026-12-25: 30 pushes at the memorial).
    const bones = { questProgress: [{ questKey: "rag_and_bone_man_ii", status: "NOT_STARTED" }], overview: { generalRequirements: [], itemRequirements: [] } };
    const two = done => H.prep(bones, { questKey: "rag_and_bone_man_ii", questName: "Rag and Bone Man II", done: n => done.includes(n) });
    assert.deepEqual([two([])?.blocked, two([])?.needs], ["requirements", ["Finished Creature of Fenkenstrain"]]);
    assert.equal(two(["Creature of Fenkenstrain"]), null);
});

test("an object step clicks the option its words ask for, from what the object offers", () => {
    const ham = { status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:1", text: ["Enter the Lumbridge Castle basement."], targets: [{ kind: "object", id: 14880, x: 3209, y: 3216, plane: 0 }] } };
    const s = H.stepFor(ham, { questKey: "another_slice_of_ham" });
    assert.deepEqual([s.do, s.ids, s.at], ["qh-loc", [14880], { x: 3209, y: 3216, z: 0 }]);
    assert.equal(H.optionFor(s.text, ["Climb-down", "Examine"]), "Climb-down");
    assert.equal(H.optionFor("Search the crate for a key.", ["Examine", "Search"]), "Search");
    assert.equal(H.optionFor("Drink from the Bottle on the shore.", ["Drink", "Examine"]), "Drink");
    assert.equal(H.optionFor("Go and look at the thing.", ["Examine", "Open"]), "Open", "no verb it knows: the first option that is not Examine");
});

test("a tile step walks there; a finished quest, no step or an unknown kind is an idle with the reason", () => {
    const giants = { status: "active", activeStep: { id: "com.questhelper.steps.DetailedQuestStep:9", text: ["Go to the Desert Plateau east of Al Kharid to start the quest."], targets: [{ kind: "tile", x: 3360, y: 3150, plane: 0 }] } };
    assert.deepEqual([H.stepFor(giants).do, H.stepFor(giants).at], ["qh-walk", { x: 3360, y: 3150, z: 0 }]);
    assert.equal(H.stepFor({ status: "complete" }, { questName: "Rune Mysteries" }).questDone, true);
    assert.equal(H.stepFor({ status: "active", activeStep: null }).qh, "no-step");
    const puzzle = H.stepFor({ status: "active", activeStep: { id: "com.questhelper.steps.PuzzleWrapperStep:2", text: ["Solve the puzzle."], targets: [] } });
    assert.deepEqual([puzzle.do, puzzle.qh], ["idle", "unsupported"]);
    assert.match(puzzle.why, /PuzzleWrapperStep/);
});

test("a use step uses the highlighted item on the target", () => {
    const s = H.stepFor({ status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:3", text: ["Use the grain on the hopper."], inventoryHighlights: [{ name: "Grain" }], targets: [{ kind: "object", id: 24961, x: 3166, y: 3307, plane: 2 }] } });
    assert.deepEqual([s.do, s.item, s.kind, s.ids], ["qh-use", "Grain", "loc", [24961]]);
});

test("the helper's key for a quest, by key or by name", () => {
    const catalog = [{ questKey: "cooks_assistant", name: "Cook's Assistant" }, { questKey: "alfred-grimhands-barcrawl", name: "Alfred Grimhand's Barcrawl" }];
    assert.equal(H.keyFor("quests/cooks-assistant", catalog), "cooks_assistant");
    assert.equal(H.keyFor("Alfred Grimhand's Barcrawl", catalog), "alfred-grimhands-barcrawl");
    assert.equal(H.keyFor("Dragon Slayer I", catalog), null);
});

// The verdict of a Quest Helper step: the helper moving on is progress, the quest finished is success, the same step is a failure.
test("a Quest Helper step's verdict: complete, moved on, or stuck on the same step", () => {
    const { verdict, STATUS } = require("../../../src/Activity.LivingPlayer.js");
    const step = { do: "qh-npc", questName: "Cook's Assistant", helper: { kind: "NpcStep", text: "Talk to the Cook." } };
    const v = result => verdict(step, { xp: {}, coins: 0 }, { xp: {}, coins: 0 }, result).status;
    assert.equal(v({ questDone: true }), STATUS.SUCCESS);
    assert.equal(v({ qhMoved: true, qhNext: "Get an egg." }), STATUS.IN_PROGRESS);
    assert.equal(v({ qhMoved: false, target: "no NPC 4626 in view" }), STATUS.FAILED);
    assert.equal(v({ walk: "failed: no route" }), STATUS.UNREACHABLE);
});

// A quest item is got as Production gets a material: the bank, a spawn, shop or the Exchange, gathered, then a monster that drops it.
test("a quest item it cannot buy or gather is fought for: the nearest monster it can fight that drops it", () => {
    const src = require("./fixtures/source.cjs").source();
    const getting = src.slice(src.indexOf("const getting = s => {"), src.indexOf("let ready = asked?.success"));
    const order = ["Helper.getFrom(", "Life.toolStep(", "gatherFor(", "droppedBy(", "fightForItem("].map(s => getting.indexOf(s));
    assert.ok(order.every(i => i > 0), "every way is tried: " + order);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "in that order");
    assert.match(getting, /policy\.combat === false \? \[\]/, "one that does not fight does not fight for it");
    assert.match(src, /helperStep\.do === "qh-get"; i\+\+\) \{\s+const got = getting\(helperStep\);/, "a step's own need goes the same way");
});

test("a step's NPC by the name its words give when none in view has Quest Helper's ids (live: Archmage Sedridor, 2026-12-20)", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const at = { x: 3104, y: 9571, z: 0 };
    const seen = [{ id: 5034, name: "Archmage Sedridor", x: 3103, y: 9572 }, { id: 3010, name: "Wizard", x: 3104, y: 9570 }, { id: 1, name: "Sedridor", x: 3200, y: 9572 }];
    assert.strictEqual(H.named(seen, "Bring the notes to Sedridor in the Wizard Tower's basement.", at).id, 5034, "a distinctive word of its name, near where it points");
    assert.strictEqual(H.named(seen.slice(1), "Bring the notes to Sedridor in the Wizard Tower's basement.", at)?.id, 3010, "only what is near: the far Sedridor is not it; Wizard is named");
    assert.strictEqual(H.named([{ id: 9, name: "Cook", x: 3208, y: 3214 }, { id: 8, name: "Hans", x: 3209, y: 3214 }], "Talk to the Cook in Lumbridge Castle.", { x: 3208, y: 3214 }).id, 9, "a whole name");
    assert.strictEqual(H.named([{ id: 8, name: "Hans", x: 3209, y: 3214 }], "Talk to the Cook.", { x: 3208, y: 3214 }), null, "nobody the words name");
    assert.strictEqual(H.named([], "Talk to the Cook.", null), null);
});

test("a Quest Helper click the game answers \"I can't reach that!\" walks up, opens doors and clicks again (live: Mid 4 at Father Urhney's shack)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const throughDoors = async \(click, redo, target, \{ timeoutToo = false \} = \{\}\) => \{/);
    assert.match(src, /result\.click = await throughDoors\(await actions\.interactNpc\(npc, option, \{ timeoutTicks: 30 \}\), \(\) => actions\.interactNpc\(again\(\), option/);
    assert.match(src, /const go = \(\) => Questing\.walkedTo\(\{ sdk, actions, act: \(\) => actions\.interactLoc\(loc, option, \{ timeoutTicks: 30 \}\), loc \}\);[^\n]*\n\s*result\.click = await throughDoors\(await go\(\), go, loc\)/);
    // The hand-written talks share it.
    assert.match(src, /talked = await throughDoors\(talked, \(\) => actions\.talkTo\(/);
});

test("quest item quantities: one Clay carried and five banked meet a need for six by withdrawing five (audit 2026-12-20)", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const result = { status: "in_progress", activeStep: { id: "NpcStep:1", text: ["Bring six clay to Doric."], targets: [{ id: 3893, x: 2951, y: 3451, plane: 0 }],
        requirements: [{ name: "6 x Clay", quantity: 6, ids: [434], met: false }] } };
    const bag = { Clay: 1 };
    const step = H.stepFor(result, { questKey: "dorics_quest", questName: "Doric's Quest", count: n => bag[n] ?? 0 });
    assert.deepStrictEqual([step.do, step.item, step.count, step.want], ["qh-get", "Clay", 5, 6]);
    const poss = { holds: n => ({ banked: n === "Clay" ? 5 : 0 }) };
    assert.deepStrictEqual(H.getFrom(step, poss).amounts, { Clay: 5 });
    // The bank holds fewer than it lacks: what is there comes out, the rest is got the usual ways.
    assert.deepStrictEqual(H.getFrom(step, { holds: () => ({ banked: 2 }) }).amounts, { Clay: 2 });
    assert.strictEqual(H.getFrom(step, { holds: () => ({ banked: 0 }) }), null);
    // All six held (one of them worn counts through `count`): on to the NPC.
    assert.strictEqual(H.stepFor(result, { questKey: "dorics_quest", count: () => 6 }).do, "qh-npc");
    // Without a count, presence still decides (older callers).
    assert.strictEqual(H.stepFor(result, { questKey: "dorics_quest", has: () => true }).do, "qh-npc");
});

test("an instruction that is not a click is named and left, never turned into Talk-to; only an option the NPC shows is clicked (audit 2026-12-20)", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const npcStep = text => ({ status: "in_progress", activeStep: { id: "NpcStep:1", text: [text], targets: [{ id: 12615, x: 3224, y: 3426, plane: 0 }] } });
    const follow = H.stepFor(npcStep("Follow the guard, hiding behind the market stalls so he does not see you."), { questKey: "children_of_the_sun", questName: "Children of the Sun" });
    assert.deepStrictEqual([follow.do, follow.unseen, follow.quest], ["qh-follow", true, "children_of_the_sun"], "from further behind (Questing.tail)");
    assert.strictEqual(H.stepFor(npcStep("Hide behind the crates."), { questKey: "q" }).unsupported, "hide");
    // A plain follow is played: stay near the NPC as it walks (live 2026-12-22: A Ruff Situation's stray dog, which walks on only
    // while its player is within 10 tiles). A follow with hiding in it, from further behind, as above.
    const dog = H.stepFor(npcStep("Follow the stray dog to the house just west of Thessalia's Fine Clothes. If she isn't there, return to the bank."), { questKey: "a_ruff_situation", questName: "A Ruff Situation" });
    assert.deepStrictEqual([dog.do, dog.ids, dog.quest, dog.unseen], ["qh-follow", [12615], "a_ruff_situation", undefined]);
    assert.strictEqual(H.stepFor(npcStep("Follow the thief without being seen."), { questKey: "q" }).unseen, true);
    // Ordinary instructions are still clicks.
    assert.strictEqual(H.stepFor(npcStep("Talk to Alina east of Varrock Square."), { questKey: "q" }).option, "Talk-to");
    assert.strictEqual(H.stepFor(npcStep("Kill the guard."), { questKey: "q" }).option, "Attack");
    // The click itself: what the NPC shows.
    assert.strictEqual(H.npcOption("Talk-to", ["Talk-to", "Trade"]), "Talk-to");
    assert.strictEqual(H.npcOption("Talk-to", ["Talk", "Examine"]), "Talk");
    assert.strictEqual(H.npcOption("Talk-to", ["Examine"]), null, "no Talk-to on this NPC: no click");
    // Stage 50 of A Ruff Situation: "Talk to the stray dog", its only option Interact (live 2026-12-22: Q06, Q39 stuck). The one
    // option it shows is what a player clicks; an NPC with several and no Talk-to still gets no guess.
    assert.strictEqual(H.npcOption("Talk-to", ["Interact", "Examine"], "Talk to the stray dog."), "Interact");
    assert.strictEqual(H.npcOption("Talk-to", ["Pickpocket", "Trade", "Examine"], "Talk to the man."), null);
    assert.strictEqual(H.npcOption("Attack", ["Talk-to"]), null, "a fight is not swapped for a chat");
    assert.strictEqual(H.npcOption("Pickpocket", undefined), "Pickpocket", "no option list from the client: the step's own");
    assert.strictEqual(H.npcOption("Talk-to", [], "Talk to Renu."), null, "the client shows it with no options (17 quest NPCs, 2026-12-22): no click");
    assert.strictEqual(H.npcOption("Attack", []), null);
    // The step's own verb when the NPC shows it (live 2026-12-22: "Interact with the stray dog", its only option Interact; Talk-to was guessed).
    assert.strictEqual(H.npcOption("Talk-to", ["Interact", "Examine"], "Interact with the stray dog barking at a guard"), "Interact");
    assert.strictEqual(H.npcOption("Talk-to", ["Talk-to", "Pet"], "Pet the dog"), "Pet");
    // The option in quotation marks (Skippy and the Mogres, live 2026-12-23: talked to over and over).
    assert.strictEqual(H.npcOption("Talk-to", ["Talk-to", "Sober-up"], "Right-click 'sober-up' on Skippy."), "Sober-up");
    assert.strictEqual(H.npcOption("Talk-to", ["Talk-to", "Sober-up"], "Right-click \"Sober-up\" on Skippy."), "Sober-up");
    assert.strictEqual(H.npcOption("Talk-to", ["Talk-to", "Trade"], "Speak to Aubury"), "Talk-to", "no verb on show: the talk");
    assert.strictEqual(H.npcOption("Attack", ["Interact"], "Interact with the dog"), null, "a fight is never swapped");
});

// 21 Dec, 100 bots: 2.6% of all CPU was keyFor scanning Quest Helper's list three times for every quest on every decision.
test("keyFor indexes a catalog once and answers from the index, with the same precedence as before", () => {
    const catalog = [
        { questKey: "cooks_assistant", name: "Cook's Assistant" }, { questKey: "COOKS-ASSISTANT", name: "Other" },
        { questKey: "rune_mysteries", name: "Rune Mysteries" }, { questKey: "x1", name: "Sheep Shearer" },
    ];
    const expect = [["quests/cooks_assistant", "cooks_assistant"], ["cooks-assistant", "COOKS-ASSISTANT"], ["cooksassistant", "cooks_assistant"], ["Rune Mysteries", "rune_mysteries"],
        ["quests/sheep-shearer", "x1"], ["dragon slayer", null]];
    for (const [ask, key] of expect) assert.strictEqual(H.keyFor(ask, catalog), key, ask);
    catalog.find = () => { throw new Error("scanned again"); };
    for (const [ask, key] of expect) assert.strictEqual(H.keyFor(ask, catalog), key, "from the index: " + ask);
});

test("a Quest Helper follow step walks after the NPC while it moves and stops once it has stood still a while (A Ruff Situation's dog)", () => {
    const src = require("./fixtures/source.cjs").source();
    const i = src.indexOf('if (step.do === "qh-follow") {');
    assert.ok(i > 0, "the executor plays qh-follow");
    const body = src.slice(i, i + 7000);
    assert.match(body, /actions\.walkTo\(\w+\.x, \w+\.y/);
    assert.match(body, /still < FOLLOW_STILL/);
    assert.match(body, /sdk\.client\.read\.getDialog\?\.\(\)/, "a scene or a line on the way ends the follow (watched)");
    // Where it stopped, it is clicked (its first option that is not Examine): live 2026-12-22, the dog stood at the den's door and Quest
    // Helper still showed the follow until the player interacted with her.
    assert.match(body, /stoppedStill[\s\S]{0,400}actions\.interactNpc\(/);
    // A dog that never moved is clicked and then followed in the same step (live 2026-12-22: she walks only while her player is near).
    assert.match(body, /for \(let round = 0; round < 3; round\+\+\)[\s\S]{0,2600}nudged \+= 1; result\.click = await actions\.interactNpc\(/);
    // Not in view where Quest Helper points (live 2026-12-22, after a restart the dog stood at the den, 22 tiles from the bank): it
    // looks around, walking a ring of points about 16 tiles out, before it gives up.
    assert.match(body, /FOLLOW_SEARCH/);
    assert.match(body, /!seen && looked < FOLLOW_SEARCH\.length/);
    // It never moved: the step's own fallback, "If she isn't there, return to the guard" (live 2026-12-22, after a restart the dog
    // stood at the bank and only the guard's line starts her walk again): talk to the NPC it names.
    assert.match(body, /!moved && back/);
    const H = require("../../../src/Helper.LivingPlayer.js");
    assert.strictEqual(H.returnTo("Follow the stray dog to the house just west of Thessalia's Fine Clothes. If she isn't there, return to the guard just south of the western Varrock bank."), "guard");
    assert.strictEqual(H.returnTo("Follow the stray dog to the house."), null);
});

test("a step's ids match a multi-loc by the variant the player sees (displayId), as Quest Helper matches its impostor", () => {
    // Live 2026-12-22, A Ruff Situation stage 25: the den's chewed box is loc 62489, shown as 62491 by the quest's varbit;
    // the step names 62491, so a match on the base id never found it.
    const box = { id: 62489, displayId: 62491, name: "Chewed box" };
    assert.equal(H.showsAs(box, [62491]), true);
    assert.equal(H.showsAs(box, [62489]), true, "the base id still matches");
    assert.equal(H.showsAs({ id: 5, name: "Crate" }, [62491]), false);
    assert.equal(H.showsAs({ id: 5 }, [5]), true);
});

test("a follow step with ids follows only that NPC, never another of the same name (live 2026-12-22: 40 bots trailed Varrock's own stray dog, id 2922)", () => {
    const scene = [{ id: 2922, name: "Stray dog", x: 3168, y: 3442, distance: 2 }, { id: 16504, name: "Stray dog", x: 3198, y: 3427, distance: 19 }];
    assert.equal(H.followTarget(scene, [16504, 16505], "Follow the stray dog from the den").id, 16504);
    assert.equal(H.followTarget(scene.slice(0, 1), [16504, 16505], "Follow the stray dog from the den"), null);
    assert.equal(H.followTarget(scene.slice(0, 1), [], "Follow the stray dog").id, 2922, "no ids: by the step's words");
});

test("a followed NPC out of view is looked for where it was last seen first, then around where Quest Helper points", () => {
    const spots = H.followSearch({ x: 3198, y: 3427, z: 0 }, { x: 3146, y: 3456, z: 0 });
    assert.deepEqual(spots[0], { x: 3198, y: 3427, z: 0 });
    assert.deepEqual(spots[1], { x: 3146, y: 3440, z: 0 });
    assert.equal(spots.length, 9);
    assert.equal(H.followSearch(null, { x: 10, y: 10, z: 0 }).length, 8);
});

test("a followed NPC not near the point is looked for further out, ring by ring, as far as Quest Helper says it roams (A Ruff Situation's dog at the den, 62 tiles from it)", () => {
    const at = { x: 3146, y: 3456, z: 0 }, den = { x: 3197, y: 3414 };
    const spots = H.followSearch(null, at, 100);
    assert.ok(spots.length > 8 && spots.length <= 48, String(spots.length));
    assert.ok(spots.some(s => Math.max(Math.abs(s.x - den.x), Math.abs(s.y - den.y)) <= 15), "one spot sees the den");
    assert.ok(spots.every(s => Math.max(Math.abs(s.x - at.x), Math.abs(s.y - at.y)) <= 100));
    assert.equal(H.followSearch(null, at).length, 8, "no roam: the near ring only");
    const { stepFor } = H;
    const step = stepFor({ status: "active", activeStep: { id: "com.questhelper.steps.NpcStep:x", text: ["Follow the stray dog from the den until a cutscene triggers."], targets: [{ kind: "npc", x: 3146, y: 3456, plane: 0, id: 16504, roam: 100, ids: [16504, 16505] }] } }, { questKey: "a_ruff_situation" });
    assert.equal(step.do, "qh-follow");
    assert.equal(step.roam, 100);
});

test("a Quest Helper item is looked for under each of its items' own names, not only the requirement's (Needle or costume needle)", () => {
    // Live 2026-12-22, A Ruff Situation stage 60: "no way found to get Needle or costume needle"; general and crafting shops sell a Needle.
    const names = { 1733: "Needle", 29920: "Costume needle" };
    assert.deepEqual(H.itemNames({ item: "Needle or costume needle", ids: [1733, 29920] }, id => names[id]), ["Needle", "Costume needle", "Needle or costume needle"]);
    assert.deepEqual(H.itemNames({ item: "Grain", ids: [1947] }, () => "Grain"), ["Grain"]);
    // The kinds the words name come first (Family Crest, live 2026-12-23: Johnathon was offered an Anti-venom+, first in the guide's list, for good).
    const cures = { 12913: "Anti-venom+(4)", 2448: "Superantipoison(4)", 5952: "Antidote++(4)", 2446: "Antipoison(4)" };
    assert.deepEqual(H.itemNames({ item: "At least one dose of antipoison or superantipoison", ids: [12913, 2448, 5952, 2446] }, id => cures[id]).slice(0, 2), ["Superantipoison(4)", "Antipoison(4)"]);
    assert.deepEqual(H.itemNames({ item: "Antipoison", ids: [12913, 2446] }, id => cures[id]), ["Antipoison(4)", "Anti-venom+(4)", "Antipoison"]);
    assert.deepEqual(H.itemNames({ item: "Fur", ids: [] }, () => null), ["Fur"]);
});

test("an item Quest Helper accepts in several kinds is taken out of the bank as any of them (live 2026-12-22: Quest 50 had Bear fur banked and looked for a shop selling \"Fur\")", () => {
    const names = { 948: "Bear fur", 958: "Grey wolf fur", 6814: "Fur" };
    const poss = { bankSource: "remembered", holds: n => ({ banked: n === "Bear fur" ? 4 : 0 }) };
    const get = { do: "qh-get", item: "Fur", ids: [6814, 948, 958], count: 1, quest: "a_ruff_situation", questName: "A Ruff Situation" };
    const out = H.getFrom(get, poss, {}, id => names[id]);
    assert.deepEqual([out?.do, out?.items, out?.amounts], ["withdraw", ["Bear fur"], { "Bear fur": 1 }]);
    // Without names it can only ask by the step's own name, as before; with none of them banked it is left to the usual ways.
    assert.equal(H.getFrom(get, poss), null);
    assert.equal(H.getFrom(get, { bankSource: "remembered", holds: () => ({ banked: 0 }) }, {}, id => names[id]), null);
});

test("a followed NPC is looked for where the quest's last step was before the rings, and the rings stop at 48 tiles (live 2026-12-22: 10 bots at A Ruff Situation's stage 35 searched to Edgeville for 2 hours while the dog waited at the den)", () => {
    const at = { x: 3146, y: 3456, z: 0 }, den = { x: 3197, y: 3413, z: 0 };
    const spots = H.followSearch(null, at, 100, den);
    assert.deepEqual(spots[0], den, "the den first");
    assert.ok(spots.every(s => Math.max(Math.abs(s.x - at.x), Math.abs(s.y - at.y)) <= 62), "nothing past 48 tiles of the point but the den");
    assert.ok(spots.length <= 26, String(spots.length));
    assert.deepEqual(H.followSearch({ x: 1, y: 2, z: 0 }, at, 0, den).slice(0, 2), [{ x: 1, y: 2, z: 0 }, den], "last seen, then the last step's spot");
    // Where it last acted for a quest: its own note, else the spot its quest log's last step names ("Torn newspaper@3197,3413").
    assert.deepEqual(H.lastAt({ helperAt: { a_ruff_situation: den } }, "a_ruff_situation"), den);
    assert.deepEqual(H.lastAt({ questLog: { a_ruff_situation: { last: { why: "Torn newspaper@3197,3413 (); 2 lines" } } } }, "a_ruff_situation"), { x: 3197, y: 3413, z: 0 });
    assert.equal(H.lastAt({}, "a_ruff_situation"), null);
    // Each Quest Helper step with a spot is remembered for its quest; a follow step's own point (where the NPC ends up) is not.
    assert.deepEqual(H.helperAtAfter({}, { do: "qh-loc", quest: "a_ruff_situation", at: den }), { a_ruff_situation: den });
    assert.deepEqual(H.helperAtAfter({ a_ruff_situation: den }, { do: "qh-follow", quest: "a_ruff_situation", at }), { a_ruff_situation: den });
    assert.deepEqual(H.helperAtAfter(undefined, { do: "bank" }), {});
});

// Audit 2026-12-22: Quest Helper highlights the rope by its id (954), and the bot looked for an item named "954" every cycle (Mountain
// Daughter, A Porcine of Interest, A Soul's Bane): it is named from the cache, and fetched first when the bag lacks it.
test("a highlighted item given by its id is named from the cache, and fetched first when the bag lacks it", () => {
    const rope = { status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:9", text: ["Use a rope on the Strange Hole east of Draynor Manor."], inventoryHighlights: [954], targets: [{ kind: "object", id: 40341, x: 3168, y: 3362, plane: 0 }] } };
    const nameOf = (id) => (id === 954 ? "Rope" : null);
    const held = H.stepFor(rope, { nameOf, count: (name) => (name === "Rope" ? 1 : 0) });
    assert.deepEqual([held.do, held.item, held.kind, held.ids], ["qh-use", "Rope", "loc", [40341]]);
    const lacking = H.stepFor(rope, { nameOf, count: () => 0 });
    assert.deepEqual([lacking.do, lacking.item, lacking.ids, lacking.count], ["qh-get", "Rope", [954], 1]);
    for (const form of [{ id: 954 }, { name: "954" }]) {
        const s = H.stepFor({ ...rope, activeStep: { ...rope.activeStep, inventoryHighlights: [form] } }, { nameOf, count: (name) => (name === "Rope" ? 1 : 0) });
        assert.equal(s.item, "Rope", JSON.stringify(form));
    }
});

// Repair brief F10.
test("F10: two follow objectives each keep where they last saw their own NPC, across cycles and a saved note", () => {
    const dog = { quest: "a_ruff_situation", why: "Follow the stray dog" }, guide = { quest: "other_quest", why: "Follow the guide" };
    let notes = null;
    notes = H.followSeenAfter(notes, { step: dog, followSeen: { x: 3198, y: 3427, z: 0 } }, 1);
    notes = H.followSeenAfter(notes, { step: guide, followSeen: { x: 2500, y: 3100, z: 1 } }, 2);
    notes = JSON.parse(JSON.stringify(H.followSeenAfter(notes, { step: { do: "bank" } }, 3)));
    assert.deepStrictEqual(H.followSeenAt(notes, dog), { x: 3198, y: 3427, z: 0 });
    assert.deepStrictEqual(H.followSeenAt(notes, guide), { x: 2500, y: 3100, z: 1 });
    assert.strictEqual(H.followSeenAt(notes, { ...dog, quest: "third" }), null, "the same words in another quest");
    // Not in view this time: the last sighting stays. The quest done: forgotten. The other's is untouched.
    notes = H.followSeenAfter(notes, { step: dog }, 4);
    assert.ok(H.followSeenAt(notes, dog));
    notes = H.followSeenAfter(notes, { step: dog, questDone: true }, 5);
    assert.strictEqual(H.followSeenAt(notes, dog), null);
    assert.ok(H.followSeenAt(notes, guide));
    // A save from before (one sighting by its words) still answers for those words; the list stays short.
    assert.deepStrictEqual(H.followSeenAt({ why: dog.why, x: 1, y: 2, z: 0 }, dog), { x: 1, y: 2, z: 0 });
    for (let i = 0; i < 40; i++) notes = H.followSeenAfter(notes, { step: { quest: "q" + i, why: "w" }, followSeen: { x: i, y: i, z: 0 } }, 10 + i);
    assert.ok(Object.keys(notes).length <= 12);
    assert.ok(H.followSeenAt(notes, { quest: "q39", why: "w" }));
});

test("the step moved on only when Quest Helper shows another: the item it was played with is not asked for again (22 Dec: Clock Tower, 146 false moves)", () => {
    const shown = (text, at = [2586, 9654], extra = {}) => ({ status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:1", text: [text], inventoryHighlights: [{ name: "Rat poison" }],
        requirements: [{ name: "Rat poison", ids: [24], quantity: 1, met: false }], targets: [{ kind: "object", id: 40, x: at[0], y: at[1], plane: 0 }], ...extra } });
    const ctx = { questKey: "clock_tower", questName: "Clock Tower" };
    const step = H.stepFor(shown("Use the rat poison on the food trough."), { ...ctx, has: () => true });
    assert.equal(step.do, "qh-use");
    assert.equal(H.movedOn(step, shown("Use the rat poison on the food trough."), ctx).moved, false, "the same step, its item used up");
    assert.deepEqual(H.movedOn(step, shown("Go through the gate."), ctx), { moved: true, done: false, next: "Go through the gate." });
    assert.equal(H.movedOn(step, shown("Use the rat poison on the food trough.", [2573, 3457]), ctx).moved, true, "the next of several alike (Dwarf Cannon's railings, which have no words)");
    assert.deepEqual([H.movedOn(step, { status: "complete" }, ctx).moved, H.movedOn(step, { status: "complete" }, ctx).done], [true, true]);
    const npc = (x, y) => ({ status: "active", activeStep: { id: "com.questhelper.steps.NpcStep:2", text: ["Prod one of the sheep."], targets: [{ kind: "npc", id: 1, x, y, plane: 0 }] } });
    assert.equal(H.movedOn(H.stepFor(npc(1, 1), ctx), npc(5, 5), ctx).moved, false, "an NPC walks about");
});

test("a step still shown that brought an item did some of its work", () => {
    const { verdict, STATUS } = require("../../../src/Activity.LivingPlayer.js");
    const step = { do: "qh-loc", questName: "Tower of Life", helper: { kind: "ObjectStep", text: "Get 4 Valve wheels." } };
    const bag = (...names) => ({ xp: {}, coins: 0, items: Object.fromEntries(names.map(name => [name, 1])) });
    assert.equal(verdict(step, bag("Hammer"), bag("Hammer", "Valve wheel"), {}).status, STATUS.IN_PROGRESS);
    assert.equal(verdict(step, bag("Hammer"), bag("Hammer"), {}).status, STATUS.FAILED);
    assert.equal(verdict(step, bag("Rat poison"), bag(), {}).status, STATUS.FAILED, "an item used up is not");
});

// Goblin Diplomacy (wave 8, 2026-12-23): it dyed one of its three goblin mails blue, the overview still listed three, and it went off to
// kill goblins for another, over and over. What is still missing later is got at the step that needs it (stepFor).
test("once the quest has been made something of what it brought, the kit is not got ready again", () => {
    const result = { questProgress: [{ questKey: "goblin_diplomacy", status: "NOT_STARTED" }], overview: { itemRequirements: [{ ids: [288], name: "3 x Goblin mail", quantity: 3, met: false }] } };
    const ctx = { questKey: "goblin_diplomacy", questName: "Goblin Diplomacy", count: () => 2 };
    assert.equal(H.prep(result, ctx)?.do, "qh-get");
    assert.equal(H.prep(result, { ...ctx, made: ["Blue goblin mail"] }), null);
    assert.match(require("./fixtures/source.cjs").source(), /Helper\.prep\(asked\.result, \{ made: life\?\.questLog\?\.\[key\]\?\.made,/);
});

// Death Plateau's five stones, all named "Stone ball" and told apart by their ids alone, lie beside the mechanism (aq1, 2026-12-23: four
// accounts stood there for the whole run on "needs 1 x Stone ball", a step no handler plays).
test("the lit item is matched by its id: another of the same name is not it, and one it cannot get does not hold the step", () => {
    const red = { status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:7", text: ["Use the red stone on the mechanism."], inventoryHighlights: [{ id: 3109, name: "3109" }],
        requirements: [{ name: "Red stone", ids: [3109], quantity: 1, met: false }], targets: [{ kind: "object", id: 3676, x: 2894, y: 3563, plane: 0 }] } };
    const nameOf = id => (id >= 3109 && id <= 3113 ? "Stone ball" : null);
    const bag = (...ids) => ({ questKey: "death_plateau", questName: "Death Plateau", nameOf, countId: id => ids.filter(i => i === id).length, count: n => (n === "Stone ball" ? ids.length : 0), has: n => n === "Stone ball" && ids.length > 0 });
    const none = H.stepFor(red, bag());
    assert.deepEqual([none.do, none.ids], ["qh-get", [3109]]);
    const other = H.stepFor(red, bag(3110));
    assert.deepEqual([other.do, other.ids, other.exact], ["qh-get", [3109], true], "it holds the blue one");
    const held = H.stepFor(red, bag(3110, 3109));
    assert.deepEqual([held.do, held.itemId], ["qh-use", 3109]);
    assert.equal(H.stepFor(red, { ...bag(), without: () => true }).do, "qh-use", "no way to get it: the step is played, not fetched for ever");
    const kinds = { ...red, activeStep: { ...red.activeStep, requirements: [{ name: "Any stone", ids: [3109, 3110], quantity: 1, met: true }] } };
    assert.equal(H.stepFor(kinds, bag(3110)).do, "qh-use", "another kind the step takes is as good");
});

test("the item to use is named after the way there too (Dragon Slayer's magic door, live 2026-12-23: the silk was held, the door clicked)", () => {
    const door = text => ({ status: "active", activeStep: { id: "com.questhelper.steps.ObjectStep:8", text: [text], targets: [{ kind: "object", id: 25115, x: 3050, y: 9840, plane: 0 }], requirements: [{ name: "Silk", ids: [950], met: true, quantity: 1 }] } });
    const ctx = { questKey: "dragon_slayer_i", has: n => n === "Silk", nameOf: () => "Silk" };
    const s = H.stepFor(door("Go to the north east of the Dwarven Mines and use the silk on the magic door."), ctx);
    assert.deepEqual([s.do, s.item], ["qh-use", "Silk"]);
    assert.equal(H.stepFor(door("Go down the ladder and use the lever on the wall."), ctx).do, "qh-loc", "a thing there, not one it holds");
});

// aq4, 2026-12-24, Icthlarin's Little Helper: one skin bought, two drinks taken on the way, "Bring me a full waterskin and a tinderbox."
test("what the guide says to bring a few of is bought with some to spare, and one left is enough", () => {
    const skin = { name: "Waterskin(4), bring a few to avoid drinking it", ids: [1823], met: false, quantity: 1 };
    const ctx = held => ({ questKey: "ictlharins_little_helper", count: n => (n === "Waterskin(4)" ? held : 0), nameOf: () => "Waterskin(4)", stacks: () => false });
    const step = { status: "active", activeStep: { id: "com.questhelper.steps.NpcStep:8", text: ["Talk to the Wanderer again with the required items."], targets: [{ kind: "npc", id: 4194, x: 3316, y: 2849, plane: 0 }], requirements: [skin] } };
    const s = H.stepFor(step, ctx(0));
    assert.deepEqual([s.do, s.item, s.count, s.want], ["qh-get", "Waterskin(4)", 3, 3]);
    assert.equal(H.stepFor(step, ctx(1)).do, "qh-npc", "the full one left is what the step asks for");
    const ready = held => H.prep({ questProgress: [{ questKey: "ictlharins_little_helper", status: "NOT_STARTED" }], overview: { itemRequirements: [skin] } }, ctx(held));
    assert.equal(ready(0).count, 3);
    assert.equal(ready(1), null);
});

// aq3, 2026-12-24, The Giant Dwarf: one Air rune a trip to the bank, for a grab that Dromund spoils half the time.
test("the runes of a grab that may fail are taken for several casts, and one cast's are enough to go on", () => {
    const rune = { name: "Air rune", ids: [556], met: false, quantity: 1 };
    const step = text => ({ status: "active", activeStep: { id: "com.questhelper.steps.DetailedQuestStep:8", text: [text], targets: [], requirements: [rune] } });
    const grab = "Take the Right boot from outside his window when he isn't looking using Telekinetic Grab.";
    const ctx = held => ({ questKey: "the_giant_dwarf", count: n => (n === "Air rune" ? held : 0), nameOf: () => "Air rune", stacks: () => true });
    const s = H.stepFor(step(grab), ctx(0));
    assert.deepEqual([s.do, s.item, s.count, s.want], ["qh-get", "Air rune", 10, 10]);
    assert.notEqual(H.stepFor(step(grab), ctx(1)).do, "qh-get");
    assert.equal(H.stepFor(step("Give the wizard an air rune."), ctx(0)).count, 1);
});

test("an NPC to sneak past is clicked by the one option it shows (Eagles' Peak's Eagle: Walk-past)", () => {
    assert.strictEqual(H.npcOption("Talk-to", ["Walk-past"], "Go through the feather door and sneak past the Eagle whilst wearing your eagle disguise."), "Walk-past");
    assert.strictEqual(H.npcOption("Talk-to", ["Walk here", "Examine"]), null);
});

// Live 26 Dec, Desert Treasure II: "needs You must be on the Ancient spellbook", 220 rounds on each of four accounts that could have prayed for it.
test("a quest that wants another spellbook has it prayed for at that book's altar, before it starts or at the step that needs it", () => {
    const wants = b => ({ name: "You must be on the " + b + " spellbook.", met: false, ids: [] }), ctx = { questKey: "desert_treasure_ii", questName: "Desert Treasure II", book: "normal" };
    const at = (status, general, step = []) => ({ questProgress: [{ questKey: "desert_treasure_ii", status }], overview: { generalRequirements: general, itemRequirements: [] }, activeStep: { text: "x", requirements: step } });
    const go = H.prep(at("NOT_STARTED", [wants("Ancient")]), ctx);
    assert.deepEqual([go.do, go.ids, go.at, go.quest], ["qh-loc", [6552], { x: 3232, y: 9311, z: 0 }, "desert_treasure_ii"]);
    assert.match(go.text, /^Pray/);
    assert.equal(H.prep(at("NOT_STARTED", [wants("Ancient"), { name: "75 Magic", met: false }]), ctx).do, "idle", "the level comes first");
    assert.deepEqual(H.forBook(at("IN_PROGRESS", [], [wants("Lunar")]), ctx).ids, [34771]);
    assert.deepEqual(H.forBook(at("IN_PROGRESS", [], [wants("Normal")]), { ...ctx, book: "ancient" }).ids, [6552], "its own altar gives the old book back");
    assert.equal(H.forBook(at("IN_PROGRESS", [wants("Ancient")]), ctx), null, "only the step's own word once it has started");
    assert.equal(H.forBook(at("IN_PROGRESS", [], [wants("Ancient")]), { ...ctx, book: "ancient" }), null, "on it already");
    assert.equal(H.forBook(at("IN_PROGRESS", [], [wants("Normal")]), { ...ctx, book: null }), null, "a book it cannot tell");
});

// Beneath Cursed Sands (live 2026-12-26): in the Champion's rooms, a copy of the tomb, four bots teleported home for an Antipoison each time
// they stood before the door to the fight.
test("in a quest's copy a potion the step lists is gone without; anywhere else it is got first", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const copy = { x: 9165, y: 1632, z: 2 }, out = { x: 3445, y: 9248, z: 2 };
    const result = { status: "active", activeStep: { type: "ObjectStep", text: ["Prepare to fight the Champion of Scabaras, and open the door to start the fight."], targets: [{ kind: "object", id: 44070, x: 3421, y: 9248, plane: 2 }],
        requirements: [{ name: "Antipoison(4)", ids: [2446], quantity: 1, met: false }] } };
    const step = (here, more = {}) => H.stepFor(result, { questKey: "beneath_cursed_sands", has: () => false, count: () => 0, nameOf: id => id === 2446 ? "Antipoison(4)" : null, without: (n, item) => H.goesWithout({ here, name: n, item, ...more }) }).do;
    assert.equal(step(out), "qh-get");
    assert.equal(step(copy), "qh-loc");
    assert.equal(H.goesWithout({ here: copy, name: "Rusty key", item: "Rusty key" }), false, "what is no potion may be what opens it");
    assert.equal(H.goesWithout({ here: copy, name: "Rusty key", item: "Rusty key", cooling: true }), true, "no way home for now");
    assert.equal(H.goesWithout({ here: out, name: "Rusty key", item: "Rusty key", cooling: true }), false);
    assert.equal(H.goesWithout({ here: out, name: "Rusty key", lost: new Set(["Rusty key"]) }), true);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /without: \(n, item\) => Helper\.goesWithout\(\{ here, name: n, item, lost, cooling: /);
});
