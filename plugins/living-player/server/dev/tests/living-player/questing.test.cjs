"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const Q = require("../../../src/Questing.LivingPlayer.js");

const holding = (...names) => n => names.includes(n);
const getItem = (name) => ({ do: "fetch", item: name });

test("Cook's Assistant: the egg first, then a bucket and the milk, then a pot, grain, the mill and the flour, then the Cook", () => {
    assert.deepStrictEqual(Q.next({ has: holding(), getItem }), { do: "fetch", item: "Egg" });
    assert.deepStrictEqual(Q.next({ has: holding("Egg"), getItem }), { do: "fetch", item: "Bucket" });
    assert.strictEqual(Q.next({ has: holding("Egg", "Bucket"), getItem }).do, "milk");
    assert.deepStrictEqual(Q.next({ has: holding("Egg", "Bucket of milk"), getItem }), { do: "fetch", item: "Pot" });
    assert.strictEqual(Q.next({ has: holding("Egg", "Bucket of milk", "Pot"), getItem }).do, "pick");
    assert.strictEqual(Q.next({ has: holding("Egg", "Bucket of milk", "Pot", "Grain"), getItem }).do, "mill");
    assert.strictEqual(Q.next({ has: holding("Egg", "Bucket of milk", "Pot"), getItem, milled: true }).do, "flour");
    const talk = Q.next({ has: holding("Egg", "Bucket of milk", "Pot of flour"), getItem });
    assert.deepStrictEqual([talk.do, talk.npc], ["talk", "Cook"]);
    assert.strictEqual(Q.next({ has: holding(), getItem, done: () => true }), null);
});

test("no item route: it says so instead of looping (idle with a reason)", () => {
    const step = Q.next({ has: holding(), getItem: () => null });
    assert.deepStrictEqual([step.do, step.why], ["idle", "no way found to get an egg"]);
});

test("who quests: one who likes it or a completionist, while a quest is left; one who dislikes it never", () => {
    assert.strictEqual(Q.wantsToQuest({ persona: { likes: { questing: 1 } }, rules: { build: "main" } }), true);
    assert.strictEqual(Q.wantsToQuest({ persona: { likes: {} }, rules: { build: "completionist" } }), true);
    assert.strictEqual(Q.wantsToQuest({ persona: { likes: {} }, rules: { build: "main" } }), false);
    assert.strictEqual(Q.wantsToQuest({ persona: { likes: { questing: -1 } }, rules: { build: "completionist" } }), false);
    assert.strictEqual(Q.wantsToQuest({ persona: { likes: { questing: 1 } }, rules: { build: "main" }, done: () => true }), false);
});

test("dialogue answers: the first preferred phrase found, tags ignored", () => {
    assert.strictEqual(Q.chooseOption(["Can you tell me...", "<col=ff0000>What's wrong?</col>"], ["what's wrong"]), 1);
    assert.strictEqual(Q.chooseOption(["No"], ["yes"]), -1);
});

test("the Grand Exchange is open for anything it can pay (the owner's call, 2026-12-23), but not to an ironman", () => {
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const Account = require("../../../src/Account.LivingPlayer.js");
    const persona = { aspiration: "wealth", patience: 10, thrift: 10, likes: {} };
    const rules = Account.policy({ mode: "none", build: "main", persona });
    const poss = possessions({ inventory: [{ name: "Coins", amount: 5000 }], bankOpen: true, bank: [] });
    const acquire = { plan: () => ({ route: { via: "ge", price: 20 } }) };
    const quest = toolStep({ tool: "Egg", id: 1944, forMethod: "questing", poss, rules, acquire, persona, here: { x: 3222, y: 3218, z: 0 } });
    assert.deepStrictEqual([quest.do, quest.via, quest.implemented], ["buy", "ge", true]);
    const tool = toolStep({ tool: "Bronze axe", id: 1351, forMethod: "woodcutting", poss, rules, acquire, persona, here: { x: 3222, y: 3218, z: 0 } });
    assert.deepStrictEqual([tool.do, tool.via, tool.implemented], ["buy", "ge", true]);
    const dear = { plan: () => ({ route: { via: "ge", price: 90000 } }) };
    assert.strictEqual(toolStep({ tool: "Rune axe", id: 1359, forMethod: "woodcutting", poss, rules, acquire: dear, persona, here: { x: 3222, y: 3218, z: 0 } }), null, "more than it has to spend");
    assert.strictEqual(toolStep({ tool: "Feather", id: 314, amount: 50, forMethod: "fishing", poss, rules, acquire, persona, here: { x: 3222, y: 3218, z: 0 } }).amount, 50);
    const iron = Account.policy({ mode: "ironman", build: "main", persona });
    assert.strictEqual(toolStep({ tool: "Egg", id: 1944, forMethod: "questing", poss, rules: iron, acquire, persona, here: { x: 3222, y: 3218, z: 0 } }), null);
});

test("a quest item lying free is fetched from farther than a gathering tool would be (live: bud at Draynor sold surplus to buy an egg)", () => {
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const Account = require("../../../src/Account.LivingPlayer.js");
    const persona = { aspiration: "wealth", patience: 10, thrift: 10, likes: {} };
    const rules = Account.policy({ mode: "none", build: "main", persona });
    const poss = possessions({ inventory: [], bankOpen: true, bank: [] });
    const acquire = { plan: () => ({ route: { via: "shop", price: 4, keepers: ["Shop keeper"] }, alternatives: [{ via: "spawn", at: [[3016, 3295, 0], [3177, 3296, 0]] }] }) };
    const draynor = { x: 3092, y: 3245, z: 0 };
    const quest = toolStep({ tool: "Egg", id: 1944, forMethod: "questing", poss, rules, acquire, persona, here: draynor });
    assert.deepStrictEqual([quest.do, quest.tile.x], ["fetch", 3016]);
    const errand = p => toolStep({ tool: "Egg", id: 1944, forMethod: "cooking", poss: p, rules, acquire, persona, here: draynor });
    assert.strictEqual(errand(possessions({ inventory: [{ name: "Coins", amount: 60 }], bankOpen: true, bank: [] })).do, "buy", "an ordinary errand buys it before a walk that long");
    assert.deepStrictEqual([errand(poss).do, errand(poss).tile.x], ["fetch", 3016], "no coins and no other way: it walks");
});

test("Druidic Ritual: Kaqemeex, Sanfew, a fight for each raw meat, the cauldron, Sanfew, Kaqemeex, by the quest's varp", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const map = { Kaqemeex: { x: 2925, y: 3486, z: 0 }, Sanfew: { x: 2899, y: 3429, z: 1 }, "Cauldron of Thunder": { x: 2893, y: 9831, z: 0 } };
    const levels = { attack: 20, strength: 20, defence: 20, hitpoints: 20 };
    const fight = (names, item) => F.fightFor({ name: names[0], level: names[0] === "Black bear" ? 19 : 2, levels, rules: { combat: true }, at: { x: 1, y: 1, z: 0 }, need: item });
    const step = (stage, carried = []) => Q.next(fakeSdk({ quest: "druidic_ritual", has: n => carried.includes(n), varp: () => stage, where: n => map[n] ?? null,
        site: n => map[n] ?? null, fight, getItem: () => null }));
    assert.deepStrictEqual([step(0).do, step(0).npc, step(0).room], ["talk", "Kaqemeex", 1]);
    assert.deepStrictEqual([step(1).do, step(1).npc], ["talk", "Sanfew"]);
    const first = step(2);
    assert.deepStrictEqual([first.do, first.target, first.questNeeds], ["fight", "Cow", ["Raw beef"]]);
    assert.deepStrictEqual(first.loot, ["Raw beef"], "it picks up the meat it fights for");
    // One raw meat is not a trip past the prison door's suits of armour: it fights for the next first (the owner: click the door
    // through before the armours reach you; once, with all four).
    assert.deepStrictEqual([step(2, ["Raw beef"]).do, step(2, ["Raw beef"]).target], ["fight", "Giant rat"]);
    const dip = step(2, ["Raw beef", "Raw rat meat", "Raw bear meat", "Raw chicken"]);
    assert.deepStrictEqual([dip.do, dip.item, dip.loc, dip.at.y, dip.products, dip.dash], ["use-on-loc", "Raw beef", "Cauldron of Thunder", 9831, ["Enchanted beef"], true]);
    assert.deepStrictEqual(dip.more, [{ item: "Raw rat meat", product: "Enchanted rat" }, { item: "Raw bear meat", product: "Enchanted bear" }, { item: "Raw chicken", product: "Enchanted chicken" }]);
    // Already dipped some (a trip cut short): the rest in one go.
    assert.deepStrictEqual(step(2, ["Enchanted beef", "Raw rat meat", "Raw bear meat", "Raw chicken"]).item, "Raw rat meat");
    assert.strictEqual(step(2, ["Enchanted beef", "Enchanted rat", "Enchanted chicken"]).target, "Black bear");
    assert.deepStrictEqual([step(2, ["Enchanted beef", "Enchanted rat", "Enchanted bear", "Enchanted chicken"]).npc], ["Sanfew"]);
    assert.deepStrictEqual([step(3).npc], ["Kaqemeex"]);
});

test("Druidic Ritual: a bear too strong for it is not fought; without a way, it says why instead of guessing", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    assert.strictEqual(F.fightFor({ name: "Black bear", level: 19, levels: {}, rules: { combat: true }, at: { x: 1, y: 1 }, need: "Raw bear meat" }), null, "combat level 3 against 19");
    assert.strictEqual(F.fightFor({ name: "Cow", level: 2, levels: {}, rules: { combat: false }, at: { x: 1, y: 1 }, need: "Raw beef" }), null, "a build that does not fight");
    const s = Q.next(fakeSdk({ quest: "druidic_ritual", has: n => ["Enchanted beef", "Enchanted rat", "Enchanted chicken"].includes(n), varp: () => 2, where: () => null, site: () => null, fight: () => null, getItem: () => null }));
    assert.deepStrictEqual([s.do, s.why], ["idle", "no black bear or grizzly bear it may fight for raw bear meat"]);
    const lost = Q.next(fakeSdk({ quest: "druidic_ritual", has: () => false, varp: () => 0, where: () => null, getItem: () => null }));
    assert.deepStrictEqual([lost.do, lost.why], ["idle", "no Kaqemeex known on the map"]);
});

test("a quest talk that the game answers \"I can't reach that!\" walks to the NPC (the planner opens the doors) and asks again", () => {
    const src = require("./fixtures/source.cjs").source();
    const i = src.indexOf("try { talked = await actions.talkTo(");
    const retry = src.slice(i, i + 900);
    // throughDoors: a timeout or "I can't reach that!" walks up (approach) to the NPC it answered with, and asks again.
    assert.match(retry, /talked = await throughDoors\(talked, \(\) => actions\.talkTo\([\s\S]{0,120}talked\?\.npc \?\? sdk\.client\.read\.findNearbyNpc[\s\S]{0,80}\{ timeoutToo: true \}\)/);
    assert.match(src, /cantReach\(click\) \|\| \(timeoutToo[\s\S]{0,120}return click;[\s\S]{0,60}return Questing\.wayTo\(\{ click, redo,[\s\S]{0,200}approach: \(\) => approach\(target\)/);
});

test("The Restless Ghost follows the chain guided live (Ghosty, 2026-12-18): Aereck, Urhney's amulet, worn, the ghost at its opened coffin, the skull, the coffin", () => {
    const where = npc => ({ "Father Aereck": { x: 3243, y: 3208, z: 0 }, "Father Urhney": { x: 3146, y: 3174, z: 0 } })[npc] ?? null;
    const at = (stage, held = [], wearing = []) => Q.next(fakeSdk({ quest: "restless_ghost", varp: v => (v === 107 ? stage : 0), where, has: holding(...held), worn: n => wearing.includes(n), getItem }));
    const s0 = at(0);
    assert.deepStrictEqual([s0.do, s0.npc], ["talk", "Father Aereck"]);
    const s1 = at(1);
    assert.deepStrictEqual([s1.do, s1.npc, s1.prefer[0]], ["talk", "Father Urhney", "father aereck sent me"]);
    assert.deepStrictEqual([at(2, ["Ghostspeak amulet"]).do, at(2, ["Ghostspeak amulet"]).item], ["equip", "Ghostspeak amulet"]);
    const ghost = at(2, [], ["Ghostspeak amulet"]);
    assert.deepStrictEqual([ghost.do, ghost.npc, ghost.opens], ["talk", "Restless ghost", { loc: "Coffin", option: "Open", already: "Search" }]);
    // Lost the amulet after the ghost spoke: Urhney gives another before anything else.
    assert.strictEqual(at(3).npc, "Father Urhney");
    // His menu after stage 2 has no "Father Aereck sent me" (live 2026-12-20: LpFight 2138 clicked "Well, that's friendly." for 14
    // minutes), and a full bag keeps the amulet from it (Corin): the lost-amulet line is preferred and a free slot comes first.
    assert.ok(at(3).prefer.includes("i've lost the amulet of ghostspeak"));
    assert.strictEqual(s1.room, 1);
    assert.strictEqual(at(3).room, 1);
    const altar = at(3, [], ["Ghostspeak amulet"]);
    assert.deepStrictEqual([altar.do, altar.loc, altar.option, altar.at, altar.via.option], ["loc", "Altar", ["Search"], { x: 3120, y: 9566, z: 0 }, "Climb-down"]);
    const coffin = at(4, ["Ghost's skull"], ["Ghostspeak amulet"]);
    assert.deepStrictEqual([coffin.do, coffin.loc, coffin.option], ["loc", "Coffin", ["Open", "Search"]]);
    assert.strictEqual(Q.next(fakeSdk({ quest: "restless_ghost", varp: () => 5, where, has: holding(), getItem, done: n => true })), null);
});

test("a talk that opens a loc first (the ghost's coffin) looks that loc up by the step's own name and option", () => {
    const src = require("./fixtures/source.cjs").source();
    const i = src.indexOf("if (step.opens) {");
    const block = src.slice(i, src.indexOf("\n            }\n", i));
    // Live 2026-12-21: a perf edit made it read an undefined `door`, so every coffin step threw before the coffin opened.
    assert.doesNotMatch(block, /\bdoor\b/);
    assert.match(block, /step\.opens\.loc/);
    assert.match(block, /step\.opens\.option/);
    // Already open (an earlier visit, or the coffin another player left open; live 2026-12-22): Search raises the ghost too.
    assert.match(block, /step\.opens\.already/);
});

test("The Restless Ghost: an amulet in the bank is fetched, not asked of Urhney (live 2026-12-21: 23 bots heard \"you've got it stored somewhere\" on a loop)", () => {
    const where = npc => ({ "Father Urhney": { x: 3146, y: 3174, z: 0 } })[npc] ?? null;
    for (const stage of [2, 3]) {
        const banked = Q.next(fakeSdk({ quest: "restless_ghost", varp: v => (v === 107 ? stage : 0), where, has: holding(), worn: () => false, getItem, stored: n => (n === "Ghostspeak amulet" ? 1 : 0) }));
        assert.deepStrictEqual([banked.do, banked.item], ["fetch", "Ghostspeak amulet"]);
    }
    // At stage 1 Urhney has not given one: a banked amulet (stocked) still needs his talk to move the quest on.
    const start = Q.next(fakeSdk({ quest: "restless_ghost", varp: v => (v === 107 ? 1 : 0), where, has: holding(), worn: () => false, getItem, stored: () => 1 }));
    assert.strictEqual(start.npc, "Father Urhney");
    // No way to fetch it: Urhney, as before.
    const none = Q.next(fakeSdk({ quest: "restless_ghost", varp: v => (v === 107 ? 2 : 0), where, has: holding(), worn: () => false, getItem: () => null, stored: () => 1 }));
    assert.strictEqual(none.npc, "Father Urhney");
});

test("a quest loc step is judged by what it brought or the quest tab; options clicked with nothing yet is progress", () => {
    const A = require("../../../src/Activity.LivingPlayer.js");
    const snap = items => A.snapshot({ inventory: items.map(name => ({ name, amount: 1 })), skills: [] });
    const altar = { do: "loc", loc: "Altar", option: ["Search"], products: ["Ghost's skull"] };
    assert.strictEqual(A.verdict(altar, snap([]), snap(["Ghost's skull"]), { step: altar, clicked: ["Search: ok"] }).status, A.STATUS.SUCCESS);
    const coffin = { do: "loc", loc: "Coffin", option: ["Open", "Search"] };
    assert.strictEqual(A.verdict(coffin, snap(["Ghost's skull"]), snap([]), { step: coffin, questDone: true, quest: "The Restless Ghost" }).status, A.STATUS.SUCCESS);
    assert.strictEqual(A.verdict(coffin, snap([]), snap([]), { step: coffin, clicked: ["Open: ok"] }).status, A.STATUS.IN_PROGRESS);
    assert.strictEqual(A.verdict(coffin, snap([]), snap([]), { step: coffin, clicked: [] }).status, A.STATUS.FAILED);
});

test("the executor plays the new steps: loc in the errands, the ladder before it, the coffin opened before the ghost is talked to", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /\["milk", "pick", "mill", "flour", "talk", "shear", "spin", "loc"\]\.includes\(step\.do\)/);
    assert.match(src, /\} else if \(step\.do === "loc"\) \{[\s\S]{0,400}await climbVia\(\);/);
    assert.match(src, /if \(step\.opens\) \{[\s\S]{0,500}interactLoc\(shut, (step\.opens\.option|opt)/);
    assert.match(src, /worn: n => \(sdk\.client\.read\.getEquipment\?\.\(\) \?\? \[\]\)\.some/);
});

test("underground with its errand on the surface, it climbs out by a ladder offering Climb-up (live: Spook stuck at the altar with the skull)", () => {
    const src = require("./fixtures/source.cjs").source();
    const body = src.slice(src.indexOf("const climbVia = async"), src.indexOf("result.quest = step.questName;"));
    assert.match(body, /Questing\.climbOut\(here, step\.at\)/);
    assert.match(body, /findNearbyLoc\?\.\(\/\^\(ladder\|staircase\|stairs\)\$\/i, \{ radius: 32, option: "Climb-up" \}\)/);
    assert.match(body, /interactLoc\(up, "Climb-up"/);
});

test("asked to quest with a quest as its wish, it plays that quest, not the first unfinished one (live: Spook fetched an egg)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const wishedQuest = params\.activity === "questing" \? Object\.entries\(Questing\.QUESTS\)\.find\(\(\[, q\]\) => q\.key === params\.wish\)/);
    assert.match(src, /if \(!auto\) chose = \{ activity: params\.activity, why: \["asked to"\], \.\.\.\(wishedQuest \? \{ quest: wishedQuest \} : \{\}\), \.\.\.\(helperQuest \? \{ helperQuest \} : \{\}\) \};/);
    assert.match(src, /const helperQuest = helperWish \?\? helperAfter;/);
    // A wish with no walkthrough of its own goes to Quest Helper (Helper.LivingPlayer.js).
    assert.match(src, /const helperWish = params\.activity === "questing" && params\.wish && !wishedQuest \? String\(params\.wish\) : null;/);
    assert.ok(Object.entries(Q.QUESTS).some(([id, q]) => id === "restless_ghost" && q.key === "quests/the-restless-ghost"));
    const step = Q.next(fakeSdk({ quest: "restless_ghost", varp: () => 0, where: () => ({ x: 1, y: 1, z: 0 }), has: holding(), getItem }));
    assert.strictEqual(step.npc, "Father Aereck");
});

test("Romeo & Juliet follows the chain guided live (Rosaline, 2026-12-18): Romeo, Juliet's message, Romeo, Father Lawrence, the bush, the Apothecary, Juliet, Romeo", () => {
    const where = npc => ({ Romeo: { x: 3211, y: 3424, z: 0 }, "Father Lawrence": { x: 3254, y: 3484, z: 0 }, Apothecary: { x: 3195, y: 3404, z: 0 } })[npc] ?? null;
    const site = loc => (loc === "Cadava bush" ? { x: 3271, y: 3367, z: 0 } : null);
    const at = (stage, held = []) => Q.next(fakeSdk({ quest: "romeo_and_juliet", varp: v => (v === 144 ? stage : 0), where, site, has: holding(...held), getItem }));
    assert.deepStrictEqual([at(0).do, at(0).npc, at(0).prefer.at(-1)], ["talk", "Romeo", "ok, thanks."]);
    // Juliet is not on the map's NPC index: her tile is where she was seen, upstairs; she hands over the message, so room for it.
    const juliet = at(10);
    assert.deepStrictEqual([juliet.npc, juliet.at, juliet.room], ["Juliet", { x: 3159, y: 3426, z: 1 }, 1]);
    assert.strictEqual(at(20, ["Message"]).npc, "Romeo");
    assert.strictEqual(at(30).npc, "Father Lawrence");
    const bush = at(40);
    assert.deepStrictEqual([bush.do, bush.loc, bush.option, bush.at, bush.products], ["loc", "Cadava bush", ["Pick-from"], { x: 3271, y: 3367, z: 0 }, ["Cadava berries"]]);
    const apothecary = at(40, ["Cadava berries"]);
    assert.deepStrictEqual([apothecary.npc, apothecary.prefer], ["Apothecary", ["talk about something else", "talk about romeo & juliet"]]);
    assert.strictEqual(at(50, ["Cadava potion"]).npc, "Juliet");
    assert.strictEqual(at(50).loc, "Cadava bush");                         // the potion lost: berries for another
    assert.strictEqual(at(60).npc, "Romeo");
    assert.strictEqual(Q.chooseOption(["How are you?", "Where can I find Father Lawrence?", "Have you heard anything from Juliet?", "Ok, thanks."], Q.QUESTS.romeo_and_juliet.talk.prefer), 3);
});

test("a talk still out of reach opens the nearest shut door or gate and asks again, three at most (live: Juliet behind two doors)", async () => {
    const no = { success: false, message: "I can't reach that!" };
    const play = async (behind, start = no) => { // how many shut doors she is behind
        let opened = 0, clicks = 0;
        const click = await Q.wayTo({ click: start, redo: async () => { clicks += 1; return opened >= behind ? { success: true } : no; }, otherSide: async () => false, approach: async () => true, openBarrier: async () => { opened += 1; return true; }, across: async () => false });
        return [opened, clicks, click.success];
    };
    assert.deepEqual(await play(2), [2, 3, true]);
    assert.deepEqual(await play(9), [3, 4, false], "three at most");
    assert.deepEqual(await play(0, { success: false, reason: "timeout" }), [0, 1, true], "a timeout walks up to her and asks again");
    assert.equal(Q.cantReach({ success: false, reason: "cant_reach" }), true);
    assert.equal(Q.cantReach({ success: false, message: "They are busy" }), false);
});

test("an item used on a loc out of reach opens the shut door before it (live: Hazel at the Cauldron of Thunder's prison door, three times)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /d < 3 && !used[\s\S]{0,200}Places\.blockingDoor[\s\S]{0,1800}openBarrier\(destination\)[\s\S]{0,60}used = await useOn\(step\.item\);/);
    // A prison door is clicked again and again (each Open wakes a suit; then it opens), not run from on the way in, and every meat dipped.
    assert.match(src, /if \(\/prison\/i\.test\(String\(door\.name\)\)\) \{[\s\S]{0,500}casting\.dash = true;\s*for \(let c = 0; c < 4; c\+\+\) \{[\s\S]{0,320}interactLoc\(shut, "Open", \{ timeoutTicks: 4 \}\); await sdk\.client\.actions\.waitForTicks\(1\);/);
    assert.match(src, /for \(const m of step\.more \?\? \[\]\) \{ await useOn\(m\.item\);/);
    assert.match(src, /if \(r === "flee" && !casting\.dash\) \{[\s\S]{0,140}danger\.flee = attacker; continue; \}/);
});

test("low after a fight or a flight with nothing attacking, it eats before its next errand (live: Hazel at 2 of 12 hitpoints with twelve shrimps)", () => {
    const Food = require("../../../src/Food.LivingPlayer.js");
    const hurt = { hp: 2, max: 12, carried: Array(12).fill("Shrimps") };
    assert.ok(Food.eatMore(hurt));
    assert.ok(!Food.eatMore({ ...hurt, attacked: true }));
    assert.ok(!Food.eatMore({ ...hurt, hp: 9 }));
});

test("a talk with lines but no menu is progress, not a failure (live: Benvolio's talks to Juliet and Father Lawrence judged FAILED)", () => {
    const A = require("../../../src/Activity.LivingPlayer.js");
    const snap = () => A.snapshot({ inventory: [], skills: [] });
    const step = { do: "talk", npc: "Father Lawrence", skill: "questing" };
    assert.strictEqual(A.verdict(step, snap(), snap(), { step, said: [], lines: 14 }).status, A.STATUS.IN_PROGRESS);
    assert.strictEqual(A.verdict(step, snap(), snap(), { step, said: [], lines: 0 }).status, A.STATUS.FAILED);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /\} else \{ sdk\.client\.write\.continueDialog\(\); lines \+= 1; \}/);
    assert.match(src, /result\.lines = lines;/);
});

test("a scene is watched, never walked out of (live: Benvolio walked off in the crypt's pause and stood there with no line to continue)", async () => {
    const src = require("./fixtures/source.cjs").source();
    // Continue only, until quiet; options by the quest's own preferences, else an accepting answer (Questing.answerFor).
    assert.match(src, /Questing\.readScene\(\{ sdk, actions, result, most, quiet, prefer, quiz: step\.quiz \?\? \[\], unless: step\.unless \?\? \[\], heard, tries, ear, full: \(\) => noRoom\(sdk, since\), text: step\.why \?\? "",\s+struck: /);
    // The game said the bag is full: the scene ends there (live 2026-12-22: A Ruff Situation stage 40 replayed its scene for hours).
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const pauses = ["a", null, null, null, "b", null]; let at = 0; const said = [], result = {};
    const sdk = fakeSdk({ getDialog: () => (pauses[at] ? { kind: "npc", text: pauses[at] } : null), continueDialog: () => said.push(pauses[at]), waitForTicks: async () => { at += 1; } });
    assert.strictEqual(await Q.readScene({ sdk, result, quiet: 18 }), 2);
    assert.deepStrictEqual(said, ["a", "b"]);
    at = 0; said.length = 0;
    assert.strictEqual(await Q.readScene({ sdk, result, quiet: 18, full: () => true }), 1);
    assert.strictEqual(result.noRoom, true);
    // A quest talk waits out a pause before walking off; a talk refused in a scene ("no NPC options") watches instead of throwing.
    assert.match(src, /if \(!d\) \{ if \(step\.questName && lines \+ said\.length > 0\) result\.watched = \(result\.watched \?\? 0\) \+ await watchScene\(40, 18, step\.prefer\); break; \}/);
    assert.match(src, /catch \(e\) \{ if \(!\/no NPC options\/i\.test\(String\(e\?\.message\)\)\) throw e; result\.watched = await watchScene\(40, 18, step\.prefer\)/);
    // Put in an instance copy that is not Death's office: a watch step.
    assert.match(src, /if \(inDeathsOffice\(sdk\)\) step = Danger\.deathStep\(life\);\n[\s\S]{0,500}else if \(\(here\?\.x \?\? 0\) >= Questing\.INSTANCE_X && step\.do !== "construct"\) step = Questing\.inInstance\(/);
    const A = require("../../../src/Activity.LivingPlayer.js");
    const snap = () => A.snapshot({ inventory: [], skills: [] });
    const watch = { do: "watch", questName: "Romeo & Juliet" };
    assert.strictEqual(A.verdict(watch, snap(), snap(), { step: watch, questDone: true }).status, A.STATUS.SUCCESS);
    assert.strictEqual(A.verdict(watch, snap(), snap(), { step: watch, watched: 6 }).status, A.STATUS.IN_PROGRESS);
    assert.strictEqual(A.verdict(watch, snap(), snap(), { step: watch, watched: 0, sceneOver: false }).status, A.STATUS.FAILED);
    const talk = { do: "talk", npc: "Romeo" };
    assert.strictEqual(A.verdict(talk, snap(), snap(), { step: talk, said: [], watched: 4 }).status, A.STATUS.IN_PROGRESS);
});

test("a full bag of raw fish is banked before the Duke replaces the talisman (live 2026-12-19: Fresh 2 asked 2,000 times)", () => {
    const { makeRoom } = require("../../../src/Fighting.LivingPlayer.js");
    const step = { do: "talk", npc: "Duke Horacio", quest: "rune_mysteries", questName: "Rune Mysteries", room: 1 };
    const bag = ["Iron axe", "Tinderbox", "Coins", "Small fishing net", ...Array(24).fill("Raw shrimps")];
    const room = Q.roomForGift(step, bag, { bank: true }, makeRoom);
    assert.strictEqual(room?.do, "bank", "it banks first");
    assert.ok(room.items.includes("Raw shrimps"), "the raw fish goes: it is not about to cook");
    assert.ok(!room.items.includes("Iron axe") && !room.items.includes("Small fishing net"), "its tools stay");
    assert.strictEqual(room.questName, "Rune Mysteries");
    // An Ultimate Ironman drops instead; a bag with a free slot, or a step that hands nothing over, needs nothing.
    assert.strictEqual(Q.roomForGift(step, bag, { bank: false }, makeRoom).do, "drop");
    assert.strictEqual(Q.roomForGift(step, bag.slice(1), { bank: true }, makeRoom), null);
    assert.strictEqual(Q.roomForGift({ ...step, room: undefined }, bag, { bank: true }, makeRoom), null);
    // The quest's own items stay even in a full bag.
    assert.strictEqual(Q.roomForGift(step, Array(28).fill("Bucket of milk"), { bank: true }, makeRoom), null);
});

test("raw meat a started quest needs is not a catch to bank or cook (live 2026-12-20: Stress 4 idled 38 times on 'nothing it may bank (Raw beef, Raw rat meat)')", () => {
    const I = require("../../../src/Inventory.LivingPlayer.js");
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const druidic = Object.entries(Q.QUESTS).find(([, q]) => /druidic ritual/i.test(q.name))?.[1];
    assert.ok(druidic, "Druidic Ritual is a quest it plays");
    const open = I.questItems(Q.QUESTS, (k, q) => q === druidic);
    for (const meat of ["raw beef", "raw rat meat", "raw bear meat", "raw chicken"]) assert.ok(open.has(meat), meat);
    assert.equal(I.questItems(Q.QUESTS, () => false).has("raw beef"), false, "no quest open: raw beef is a catch again");
    // The plugin's raw list (the catch Life.next banks or cooks) leaves those out.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const questRaw = Inventory\.questItems\(Questing\.QUESTS, \(k, q\) => Boolean\(life\?\.questsStarted\?\.\[q\.key\]\)[^\n]*\n\s+const raw = \[\.\.\.new Set\(inv\.filter\(item => \/\^raw \/i\.test\(item\.name\) && !questRaw\.has\(item\.name\.toLowerCase\(\)\)\)/);
});

test("a quest item the economy has no route for is bought where the game's shop list stocks it, from every coin it has (Bot 7947: shears, 2026-12-20)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /\?\? Gathering\.shopFor\(\{ world, poss: \{ \.\.\.poss, coins: \{ \.\.\.poss\.coins, spendable: \(poss\.coins\.carried \?\? 0\) \+ \(poss\.coins\.banked \?\? 0\) \} \}, name, forMethod: "questing" \}\) \}\)/);
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const world = fakeSdk({ shops: () => [{ currency: "coins", keepers: [{ name: "Shop keeper" }] }], item: () => ({ value: 1 }), itemId: () => 1735 });
    const poss = { coins: { carried: 2, banked: 0, spendable: 2 } };
    assert.deepStrictEqual(G.shopFor({ world, poss, name: "Shears", forMethod: "questing" }), { do: "buy", item: "Shears", amount: 1, via: "shop", keepers: ["Shop keeper"], forMethod: "questing" });
    assert.strictEqual(G.shopFor({ world, poss: { coins: { carried: 2, banked: 0, spendable: 0 } }, name: "Shears", forMethod: "questing" }), null); // why the reserve is lifted
});

test("Quest Helper says what unfinished quests need: one quest asked at a time, every half hour; unmet items are kept and looted (owner, 2026-12-20)", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const cat = [
        { questKey: "imp_catcher", supported: true, status: "NOT_STARTED", eligibility: { eligible: true, difficulty: 0, length: 1 } },
        { questKey: "sheep_shearer", supported: true, status: "IN_PROGRESS", eligibility: { eligible: true, difficulty: 0, length: 1 } },
        { questKey: "cooks_assistant", supported: true, status: "COMPLETE", eligibility: { eligible: true } },
        { questKey: "dragon_slayer_i", supported: true, status: "NOT_STARTED", eligibility: { eligible: false } },
        { questKey: "unsupported", supported: false, status: "NOT_STARTED", eligibility: { eligible: true } },
    ];
    assert.strictEqual(Q.helperDue(cat, {}, 0), "sheep_shearer");                                        // begun first
    assert.strictEqual(Q.helperDue(cat, { sheep_shearer: { at: 0 } }, 1000), "imp_catcher");
    assert.strictEqual(Q.helperDue(cat, { sheep_shearer: { at: 0 }, imp_catcher: { at: 0 } }, 1000), null); // nothing due within the half hour
    assert.strictEqual(Q.helperDue(cat, { sheep_shearer: { at: 0 }, imp_catcher: { at: 0 } }, Q.HELPER_TTL + 1), "sheep_shearer");
    // Asking about another quest closes the one being played, and the helper forgets what it heard: Clock Tower's rats were poisoned again
    // and again (wave 7, 2026-12-23).
    assert.strictEqual(Q.helperDue(cat, {}, 0, false, true), null, "not while it plays a quest from the panel");
    assert.match(require("./fixtures/source.cjs").source(), /const playing = activity === "questing" && Boolean\(chose\?\.helperQuest\);[\s\S]{0,900}helperDue\(catalog, qhCache, Date\.now\(\), membersWorld\(\), playing\) : playing \? null/);
    // The reply as Quest Helper sent it live (Imp Catcher's overview): ids and quantities kept.
    const reply = { questKey: "imp_catcher", status: "NOT_STARTED", overview: { itemRequirements: [
        { name: "1 x Black bead", ids: [1474], quantity: 1 }, { name: "1 x Red bead", ids: [1470], quantity: 1 }, { name: "20 x Balls of wool", ids: [1759], quantity: 20 }, { name: "Some coins" }] } };
    const entry = Q.helperEntry(reply, 5);
    assert.deepStrictEqual(entry, { at: 5, done: false, items: [{ id: 1474, quantity: 1 }, { id: 1470, quantity: 1 }, { id: 1759, quantity: 20 }] });
    const names = { 1474: "Black bead", 1470: "Red bead", 1759: "Ball of wool" };
    const held = n => ({ "Red bead": 1, "Ball of wool": 7 })[n] ?? 0;
    assert.deepStrictEqual(Q.helperNeeds({ imp_catcher: entry }, id => names[id], held), ["Black bead", "Ball of wool"]);
    assert.deepStrictEqual(Q.helperNeeds({ imp_catcher: { ...entry, done: true } }, id => names[id], held), []);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /questNeeds: \[\.\.\.\(step\.questNeeds \?\? \[\]\), \.\.\.helperNeeds\],/);             // looted
    assert.match(src, /\.\.\.helperNeeds\]\)\];/);                                                           // kept (Account.keeps)
    assert.match(src, /if \(!r\?\.success && \/select a quest\/i\.test\(String\(r\?\.message \?\? ""\)\)\) r = await actions\.questHelper\(key, \{ timeoutTicks: 30 \}\);/);
    assert.match(src, /questHelper: step\.questHelper \?\? life\?\.questHelper \?\? \{\},/);
});

test("Quest Helper asks are spread out and a failed ask is retried within minutes, not half an hour (fifty timed out at start-up, 2026-12-20)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /typeof actions\.questHelper === "function" && Math\.random\(\) < 0\.25\)/);
    assert.match(src, /\{ at: Date\.now\(\) - Questing\.HELPER_TTL \+ \(3 \+ Math\.random\(\) \* 5\) \* 60000, done: false, items: \[\], failed:/);
});

test("Sheep Shearer started without shears and no way to get them: earns coins (idle 'no way found'), never talks to Fred again", () => {
    const Questing = require("../../../src/Questing.LivingPlayer");
    const src = require("fs").readFileSync(require("path").join(__dirname, "../../../src/QuestCore.LivingPlayer.js"), "utf8");
    assert.match(src, /getItem\("Shears", ID\.Shears\) \?\? \{ \.\.\.base, do: "idle", why: "no way found to obtain Shears", item: "Shears" \}/);
    const s = require("./fixtures/source.cjs").source();
    assert.match(s, /Fighting\.FOOD\.test\(n\) && \(\(names\.get/);
    assert.match(s, /TOOL\.test\(name\) \? 0 : poss\.holds/);
    assert.match(s, /if \(withdrawing\.length && inv\.length >= 28\) \{/);
});

test("an instance is a scene only while it speaks: a quest step that plays there is played, a silent one is left (Rosaline at 8192,1600)", () => {
    const here = { x: 8192, y: 1600, z: 0 };
    const errand = { do: "fish", why: "fishing" };
    // A dialogue up: watched, whatever it meant to do.
    assert.strictEqual(Q.inInstance({ here, step: errand, dialog: { text: "..." } }).do, "watch");
    // No dialogue yet, first looks: still a scene (bounded).
    assert.strictEqual(Q.inInstance({ here, step: errand, quiet: 0 }).do, "watch");
    assert.strictEqual(Q.inInstance({ here, step: errand, quiet: 1 }).do, "watch");
    // The quest's own step, its NPC in view or its tile in the instance: played, not watched.
    const talk = { do: "talk", npc: "Rosaline", questName: "A quest" };
    assert.strictEqual(Q.inInstance({ here, step: talk, npcs: [{ name: "Rosaline", x: 8195, y: 1602 }] }), talk);
    const walk = { do: "qh", questName: "A quest", at: { x: 8200, y: 1610, z: 0 } };
    assert.strictEqual(Q.inInstance({ here, step: walk }), walk);
    // The same step with its target back in the world is not playable from here.
    assert.strictEqual(Q.inInstance({ here, step: { ...walk, at: { x: 3200, y: 3200, z: 0 } }, quiet: 0 }).do, "watch");
    // Silent twice: it leaves by an exit in view, else Home Teleport; an unrelated errand is never tried in the instance.
    const out = Q.inInstance({ here, step: errand, quiet: 2, locs: [{ name: "Crate", options: ["Search"], x: 8190, y: 1600 }, { name: "Door", options: ["Open", "Exit"], x: 8194, y: 1598, distance: 3 }] });
    assert.deepStrictEqual([out.do, out.exit.name, out.exit.option], ["leave-scene", "Door", "Exit"]);
    assert.strictEqual(Q.inInstance({ here, step: errand, quiet: 2, locs: [{ name: "Crate", options: ["Search"] }] }).do, "home");
    // The count of silent watches: up on a watch with no line, cleared by a line, the scene ending or leaving, and forgotten after 10 minutes.
    const w = { do: "watch" };
    assert.strictEqual(Q.sceneQuietAfter(null, w, { watched: 0 }, 1000).n, 1);
    assert.strictEqual(Q.sceneQuietAfter({ n: 1, at: 1000 }, w, { watched: 0 }, 2000).n, 2);
    assert.strictEqual(Q.sceneQuietAfter({ n: 2, at: 1000 }, w, { watched: 3 }, 2000), null);
    assert.strictEqual(Q.sceneQuietAfter({ n: 2, at: 1000 }, w, { sceneOver: true }, 2000), null);
    assert.strictEqual(Q.sceneQuietAfter({ n: 2, at: 1000 }, { do: "home" }, { home: "teleported" }, 2000), null);
    assert.strictEqual(Q.sceneQuiet({ n: 2, at: 1000 }, 1000 + 11 * 60000), 0);
    assert.strictEqual(Q.sceneQuiet({ n: 2, at: 1000 }, 2000), 2);
    // Verdicts: leaving is progress when it is out; a silent watch is not a failure of the errand it interrupted.
    const A = require("../../../src/Activity.LivingPlayer.js");
    const snap = () => A.snapshot({ inventory: [], skills: [] });
    const leave = { do: "leave-scene" };
    assert.strictEqual(A.verdict(leave, snap(), snap(), { step: leave, sceneOver: true }).status, A.STATUS.SUCCESS);
    assert.strictEqual(A.verdict(leave, snap(), snap(), { step: leave, sceneOver: false, left: "nothing happened" }).status, A.STATUS.FAILED);
});

test("answerFor: the helper's choice first; else an accepting answer, never a refusal; a menu seen again gets its next answer", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const menu = ["What are you doing here?", "No thanks.", "Yes, I'll help you.", "Nevermind."];
    assert.equal(Q.answerFor(menu, ["what are you doing"]), 0, "the helper's choice");
    assert.equal(Q.answerFor(menu, []), 2, "an accepting answer when the helper names none (live 2026-12-20: 16 bots on Alina, option 0 each time)");
    const seen = new Map();
    const first = Q.answerFor(menu, [], seen), second = Q.answerFor(menu, [], seen), third = Q.answerFor(menu, [], seen);
    assert.deepEqual([first, second, third], [2, 0, 2], "the same menu again: the next answer that is not a refusal, then round again");
    assert.equal(Q.answerFor(["No.", "Leave."], []), 0, "only refusals: the first");
    assert.equal(Q.answerFor(["Tell me about the town.", "Bye."], []), 0, "nothing accepting: the first that is not a goodbye");
});

test("climbOut: underground with its target on the surface, or a route that failed from under the map, climbs up first", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    assert.equal(Q.climbOut({ x: 3104, y: 9571, z: 0 }, { x: 3253, y: 3402, z: 0 }), true, "the Wizards' Tower basement to Varrock (live: No route from 3104,9571)");
    assert.equal(Q.climbOut({ x: 3222, y: 3218, z: 0 }, { x: 3253, y: 3402, z: 0 }), false);
    assert.equal(Q.climbOut({ x: 3104, y: 9571, z: 0 }, { x: 3110, y: 9575, z: 0 }), false, "both underground: walk");
    assert.equal(Q.climbOut({ x: 2650, y: 6439, z: 0 }, { x: 2606, y: 6359, z: 0 }), false, "the Undercity lies on both sides of y 6400 (27 Dec: two bots up Ketla's ladder for good)");
});

test("quest log: each quest step's outcome is kept (tries, failures, the last failure's step and reason), a finished quest is done", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const talk = { do: "qh-npc", quest: "ernest_the_chicken", questName: "Ernest the Chicken", helper: { kind: "NpcStep", text: "Talk to Veronica outside of Draynor Manor." } };
    let log = Q.questLogAfter({}, { step: talk }, { status: "FAILED", why: "I can't reach that!" }, 1000, "p1");
    log = Q.questLogAfter(log, { step: talk }, { status: "SUCCESS", why: "talked" }, 2000, "p1");
    assert.deepEqual(log.ernest_the_chicken, { name: "Ernest the Chicken", tries: 2, fails: 1, at: 2000,
        last: { at: 1000, status: "FAILED", why: "I can't reach that!", step: "Talk to Veronica outside of Draynor Manor.", do: "qh-npc" },
        rounds: { seen: ["Talk to Veronica outside of Draynor Manor."], n: 1 }, trail: ["qh-npc FAILED: I can't reach that!", "qh-npc SUCCESS: talked"] });
    log = Q.questLogAfter(log, { step: { do: "idle", qh: "complete", questDone: true, quest: "ernest_the_chicken" } }, { status: "SUCCESS" }, 3000, "p1");
    assert.equal(log.ernest_the_chicken.done, 3000);
    assert.deepEqual(Q.questLogAfter({}, { step: { do: "gather" } }, { status: "FAILED" }, 1, "p1"), {}, "not a quest step");
});

test("quest log: a step the executor cannot play holds the quest until the executor changes or a day passes; a detour counts too", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const result = { step: { do: "fish" }, detours: [{ activity: "questing", quest: "children_of_the_sun", questName: "Children of the Sun", qh: "unsupported", why: "cannot play a \"follow\" step yet: Follow the guard" }] };
    const log = Q.questLogAfter({}, result, { status: "SUCCESS" }, 1000, "p1");
    assert.deepEqual(log.children_of_the_sun.hold, { at: 1000, plays: "p1", why: "cannot play a \"follow\" step yet: Follow the guard" });
    assert.equal(Q.questHeld(log, "children_of_the_sun", 2000, "p1"), true);
    assert.equal(Q.questHeld(log, "children_of_the_sun", 2000, "p2"), false, "the executor changed");
    assert.equal(Q.questHeld(log, "children_of_the_sun", 1000 + 25 * 3600000, "p1"), false, "a day later it looks again");
    assert.equal(Q.questHeld(log, "cooks_assistant", 2000, "p1"), false);
    const Helper = require("../../../src/Helper.LivingPlayer.js");
    assert.match(Helper.PLAYS, /^[0-9a-z]+$/, "a fingerprint of what the step executor plays");
});

test("the chooser does not offer a held quest", () => {
    const Choices = require("../../../src/Choices.LivingPlayer.js");
    const catalog = [{ questKey: "children_of_the_sun", name: "Children of the Sun", supported: true, status: "NOT_STARTED" }];
    const keyFor = k => k;
    assert.ok(Choices.helperAdapter(catalog, keyFor).offers({ key: "children_of_the_sun" }));
    assert.equal(Choices.helperAdapter(catalog, keyFor, { held: k => k === "children_of_the_sun" }).offers({ key: "children_of_the_sun" }), null);
});

// Live 2026-12-21 (dedi quest stress): 50 maxed bots with an Egg in the bank tried to buy one for Cook's Assistant, found no shop they
// could reach and gave the quest up: the own walkthroughs' items came by spawns and shops only.
test("an own walkthrough's item comes out of the bank first, and only then from a spawn or a shop", () => {
    const fs = require("node:fs"), path = require("node:path");
    const src = require("./fixtures/source.cjs").source();
    const line = src.split("\n").find(l => /getItem: \(name, id(, quest = \{\})?\) =>/.test(l) && /forMethod: "questing"/.test(l));
    assert.ok(line, "the questing getItem");
    assert.ok(line.indexOf("Helper.getFrom(") >= 0 && line.indexOf("Helper.getFrom(") < line.indexOf("Life.toolStep("), line);
    const H = require("../../../src/Helper.LivingPlayer.js");
    const step = H.getFrom({ do: "qh-get", item: "Egg", count: 1, quest: "cooks_assistant", questName: "Cook's Assistant" }, { bankSource: "remembered", holds: () => ({ banked: 1 }) });
    assert.deepEqual([step.do, step.items], ["withdraw", ["Egg"]]);
});

test("Cook's Assistant takes the milk and flour it has banked instead of making them, and its bank steps name the quest", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const asked = [];
    const getItem = (name, id, base) => { asked.push([name, base?.questName]); return { do: "withdraw", item: name, questName: base?.questName }; };
    const holding = (...names) => n => names.includes(n);
    const stored = n => (["Bucket of milk", "Pot of flour"].includes(n) ? 1 : 0);
    assert.deepStrictEqual(Q.next({ quest: "cooks_assistant", has: holding("Egg"), getItem, stored }), { do: "withdraw", item: "Bucket of milk", questName: "Cook's Assistant" });
    assert.deepStrictEqual(Q.next({ quest: "cooks_assistant", has: holding("Egg", "Bucket of milk"), getItem, stored }).item, "Pot of flour");
    assert.strictEqual(Q.next({ quest: "cooks_assistant", has: holding("Egg", "Bucket"), getItem }).do, "milk", "none banked: it milks the cow as before");
    assert.ok(asked.every(([, q]) => q === "Cook's Assistant"));
});

test("quest log: a quest the quest tab shows complete is marked done, though the bot moved on (live 2026-12-21: Cook's Assistant)", () => {
    const log = { cooks_assistant: { name: "Cook's Assistant", tries: 4, fails: 0, at: 1000, hold: { at: 1000, plays: "p1", why: "x" } } };
    const out = Q.questLogAfter(log, { step: { do: "shear", quest: "sheep_shearer", questName: "Sheep Shearer", helperQuest: true } }, { status: "SUCCESS" }, 5000, "p1", ["Cook's Assistant"]);
    assert.strictEqual(out.cooks_assistant.done, 5000);
    assert.strictEqual(out.cooks_assistant.hold, undefined);
    assert.strictEqual(out.sheep_shearer.done, undefined);
    // Already done keeps its first time.
    assert.strictEqual(Q.questLogAfter(out, {}, {}, 9000, "p1", ["Cook's Assistant"]).cooks_assistant.done, 5000);
});

test("shearing: a sheep that got away is skipped for the nearest other (live 2026-12-21: Quest 01 clicked one sheep for 11 minutes)", () => {
    const npcs = [
        { index: 7, name: "Sheep", options: ["Shear"], distance: 1 },
        { index: 9, name: "Sheep", options: ["Shear"], distance: 4 },
        { index: 3, name: "Sheep", options: ["Examine"], distance: 2 },
        { index: 5, name: "Ram", options: ["Shear"], distance: 2 },
    ];
    assert.strictEqual(Q.nextSheep(npcs, new Set()).index, 7);
    assert.strictEqual(Q.nextSheep(npcs, new Set([7])).index, 9);
    assert.strictEqual(Q.nextSheep(npcs, new Set([7, 9])), null);
});

test("shearing: the quest's Thing, learned from 'The... whatever it is... manages to get away', is never chosen again (by its NPC id)", () => {
    const npcs = [{ index: 7, id: 731, name: "Sheep", options: ["Shear"], distance: 1 }, { index: 9, id: 2786, name: "Sheep", options: ["Shear"], distance: 5 }];
    assert.strictEqual(Q.nextSheep(npcs, new Set(), [731]).index, 9);
    assert.strictEqual(Q.thingGotAway(["The... whatever it is... manages to get away from you!"]), true);
    assert.strictEqual(Q.thingGotAway(["The sheep manages to get away from you!"]), false);
});

test("a Quest Helper step with a full bag banks first, keeping what the quest needs (live 2026-12-22: stage 40 of A Ruff Situation, 28/28, \"You don't have room to take the stray puppy\" forever)", () => {
    const { makeRoom } = require("../../../src/Fighting.LivingPlayer.js");
    const step = { do: "qh-npc", helperQuest: true, quest: "a_ruff_situation", questName: "A Ruff Situation", npc: "Stray dog", keep: ["Needle", "Thread"] };
    const bag = ["Needle", "Thread", "Bronze axe", ...Array(25).fill("Logs")];
    const room = Q.roomForGift(step, bag, { bank: true }, makeRoom);
    assert.strictEqual(room?.do, "bank");
    assert.ok(room.items.includes("Logs"));
    assert.ok(!room.items.includes("Needle") && !room.items.includes("Thread"), "what the step needs stays");
    assert.strictEqual(room.questName, "A Ruff Situation");
    for (const d of ["qh-loc", "qh-take", "qh-use", "qh-follow"]) assert.strictEqual(Q.roomForGift({ ...step, do: d }, bag, { bank: true }, makeRoom)?.do, "bank", d);
    // A free slot, or a step that goes somewhere or fetches an item, needs nothing.
    assert.strictEqual(Q.roomForGift(step, bag.slice(1), { bank: true }, makeRoom), null);
    assert.strictEqual(Q.roomForGift({ ...step, do: "qh-walk" }, bag, { bank: true }, makeRoom), null);
    assert.strictEqual(Q.roomForGift({ ...step, do: "qh-get" }, bag, { bank: true }, makeRoom), null);
});

test("the quest it plays is asked with a client's whole scene: Family Crest's levers stand 41 tiles apart", () => {
    const src = require("./fixtures/source.cjs").source();
    // A client's scene reaches 48 tiles or more each way; the SDK's own default is 32, and a lever out of it reads as not pulled.
    // Family Crest's levers: the one in the north room, 49 tiles from the one in the south, drawn there too (a client's scene is 104 across).
    // Never past its edge: 52 everywhere made the guide fail outright ("Index 104 out of bounds for length 104", wave 47).
    for (let x = 3200; x < 3208; x++) for (let y = 3400; y < 3408; y++) {
        const r = Q.scene({ x, y }), base = t => ((t >> 3) - 6) * 8;
        for (const t of [x, y]) assert.ok(t - r >= base(t) && t + r < base(t) + 104, x + "," + y + ": " + r);
        assert.ok(r >= 48);
    }
    assert.deepEqual([Q.scene({ x: 3203, y: 3404 }), Q.scene({ x: 3185, y: 3436 }), Q.scene(null)], [51, 49, 48]);
    assert.match(src, /actions\.questHelper\(key, \{ timeoutTicks: 60, radius: Questing\.scene\(here\) \}\)/);
    assert.match(src, /actions\.questHelper\(step\.quest, \{ timeoutTicks: 60, radius: Questing\.scene\(sdk\.client\.read\.location\(sdk\.client\.read\.self\(\)\)\), events: ear\.events\(\) \}\)/);
});

test("an item it needs that lies in view is picked up, by its id (Death Plateau's stone balls); not tried over and over", () => {
    const step = { do: "qh-get", item: "Stone ball", ids: [3109], why: "needs 1 x Stone ball", quest: "death_plateau" };
    const ground = [{ id: 3110, name: "Stone ball", x: 2893, y: 3564, z: 0, distance: 1 }, { id: 3109, name: "Stone ball", x: 2893, y: 3565, z: 0, distance: 2 }];
    const s = Q.lying({ step, ground });
    assert.deepStrictEqual([s.do, s.ids, s.at, s.quest], ["qh-take", [3109], { x: 2893, y: 3565, z: 0 }, "death_plateau"]);
    assert.strictEqual(Q.lying({ step, ground: ground.slice(0, 1) }), null);
    assert.strictEqual(Q.lying({ step, ground, fails: 3 }), null, "one it cannot reach is got another way");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const seen = Questing\.lying\(\{ step: s, ground: sdk\.client\.read\.getGroundItems\?\.\(\{ radius: 15 \}\) \?\? \[\], fails: Questing\.failsAt\(life\?\.questLog, s\) \}\);\s+if \(seen \|\| s\.exact\) return seen;/);
    assert.match(src, /actions\.useItemOnLoc\(ready \?\? lit \?\? Activity\.exactly\(step\.item\), loc/);
});
