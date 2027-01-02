const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const D = require("../../../src/Danger.LivingPlayer.js");
const Places = require("../../../src/Places.LivingPlayer.js");
const { reachOrWalk } = require("./fixtures/source.cjs").player();

const me = { index: 4 };
const goblin = { name: "Goblin", index: 20, combatLevel: 5, interactingIndex: 4, options: ["Attack"], hitpoints: 5, x: 10, y: 10 };

test("threats: only an NPC in view that targets it and offers Attack (a guard talking to it is not one)", () => {
    const talker = { ...goblin, index: 21, options: ["Talk-to"] }, other = { ...goblin, index: 22, interactingIndex: 9 };
    assert.deepStrictEqual(D.threats({ npcs: [talker, other, goblin], me }).map(n => n.index), [20]);
    assert.deepStrictEqual(D.threats({ npcs: [goblin], me: {} }), []);
});

test("respond: a low level leaves, a clearly stronger healthy fighter fights back, a hardcore or non-fighting account always leaves", () => {
    assert.strictEqual(D.respond({ attacker: goblin, level: 3, hp: 1, rules: { combat: true } }), "flee");
    assert.strictEqual(D.respond({ attacker: goblin, level: 20, hp: 1, rules: { combat: true } }), "fight");
    assert.strictEqual(D.respond({ attacker: goblin, level: 20, hp: 0.3, rules: { combat: true } }), "flee", "hurt: leave");
    assert.strictEqual(D.respond({ attacker: goblin, level: 40, rules: { combat: true, fleeWhenAttacked: true } }), "flee");
    assert.strictEqual(D.respond({ attacker: goblin, level: 40, rules: { combat: false } }), "flee");
    assert.strictEqual(D.respond({ attacker: goblin, level: 3, doing: "fight" }), "ignore");
    assert.strictEqual(D.respond({ attacker: goblin, level: 6, hp: 1, rules: { combat: true }, persona: { bravery: 80 } }), "fight", "a brave one needs no margin");
    assert.strictEqual(D.respond({ attacker: goblin, level: 8, hp: 1, rules: { combat: true }, persona: { bravery: 10 } }), "flee", "a timid one wants a wide margin");
});

test("the place it was attacked is remembered and avoided, longer each time it happens again", () => {
    const at = { x: 3205, y: 3245 }, k = D.areaKey(at, Places);
    assert.strictEqual(k, D.areaKey({ x: 3201, y: 3247 }, Places), "one 8x8 area");
    let places = Places.note({}, k, false, 1000);
    assert.ok(Places.avoid(places, k, 2000));
    for (let i = 0; i < 3; i++) places = Places.note(places, k, false, 3000 + i);
    assert.ok(Places.streak(places, k) >= 3);
    const away = D.awayFrom({ x: 100, y: 100, z: 0 }, { x: 98, y: 101 });
    assert.ok(away.x > 100 && away.y < 100, "walks away from the attacker");
});

test("while it is leaving no new click goes out: gather, walk and the rest refuse and the step ends", async () => {
    const sdk = fakeSdk({ getChat: () => [], waitForTicks: async () => {} });
    let stop = null, clicks = 0;
    const actions = reachOrWalk(fakeSdk({ gather: async () => { clicks++; return { success: true }; }, walkTo: async () => { clicks++; return { success: true }; } }), sdk, () => stop);
    assert.strictEqual((await actions.gather(/^tree$/i, "Chop down")).success, true);
    stop = "leaving: Goblin";
    const g = await actions.gather(/^tree$/i, "Chop down"), w = await actions.walkTo(1, 1, 1);
    assert.deepStrictEqual([g.reason, w.reason, clicks], ["fleeing", "fleeing", 1]);
});

test("where it must be (a quest NPC), an even match is fought rather than left again and again (live: Bot 5178 and a Dark wizard)", () => {
    const wizard = { name: "Dark wizard", combatLevel: 7 };
    assert.strictEqual(D.respond({ attacker: wizard, level: 7, hp: 1, rules: { combat: true }, doing: "gather" }), "flee");
    assert.strictEqual(D.respond({ attacker: wizard, level: 7, hp: 1, rules: { combat: true }, doing: "talk" }), "fight");
    assert.strictEqual(D.respond({ attacker: wizard, level: 7, hp: 0.4, rules: { combat: true }, doing: "talk" }), "flee", "not when hurt");
    assert.strictEqual(D.respond({ attacker: wizard, level: 6, hp: 1, rules: { combat: true }, doing: "talk" }), "flee", "not when weaker");
    assert.strictEqual(D.respond({ attacker: wizard, level: 7, hp: 1, rules: { combat: true, fleeWhenAttacked: true }, doing: "talk" }), "flee", "a hardcore account still leaves");
});

test("respond: a low-level skiller fights a far weaker attacker (a level-2 Giant spider), the margin a share of the attacker's level", () => {
    const spider = { name: "Giant spider", combatLevel: 2 };
    assert.strictEqual(D.respond({ attacker: spider, level: 3, hp: 1, rules: { combat: true }, doing: "smelt" }), "fight");
    assert.strictEqual(D.respond({ attacker: spider, level: 2, hp: 1, rules: { combat: true }, doing: "smelt" }), "flee", "an even match is still left");
    assert.strictEqual(D.respond({ attacker: spider, level: 3, hp: 0.3, rules: { combat: true }, doing: "smelt" }), "flee", "not when hurt");
    // At higher levels the margins are as before: two levels over a level-20 monster.
    assert.strictEqual(D.respond({ attacker: { combatLevel: 20 }, level: 21, hp: 1, rules: { combat: true } }), "flee");
    assert.strictEqual(D.respond({ attacker: { combatLevel: 20 }, level: 22, hp: 1, rules: { combat: true } }), "fight");
});

test("died: the game's death lines say it died and whether a gravestone holds its items (TSPS respawns at once, no Death's Office)", () => {
    assert.strictEqual(D.died([{ text: "You smelt the copper and tin together in the furnace." }]), null);
    assert.deepStrictEqual(D.died([{ text: "Oh dear, you are dead!" }, { text: "Some of your dropped items are being held in a gravestone, near where you died." }]), { kept: true });
    assert.deepStrictEqual(D.died(["Oh dear, you are dead!"]), { kept: false });
});

test("a death during a step leaves a grave to go back to, and the recover step loots TSPS's Grave NPC", () => {
    const src = require("./fixtures/source.cjs").source().replace(/\r\n/g, "\n");
    // Where it last stood alive, frozen at the respawn jump.
    // The tile before the LAST jump (the respawn), not the first (a ladder down to a dungeon is a jump too).
    assert.match(src, /if \(lastAlive && Math\.max\(Math\.abs\(me\.x - lastAlive\.x\), Math\.abs\(me\.y - lastAlive\.y\)\) > 30\) beforeJump = lastAlive;/);
    assert.match(src, /result\.died = fell \? \{ \.\.\.fell \} : beforeJump \? \{ \.\.\.beforeJump \} : lastAlive/);
    // Where its hitpoints first read 0 comes first: a death 20 tiles from the respawn is no jump (live: Bot 1025, the Lumbridge oaks).
    assert.match(src, /if \(me\.hitpoints === 0 && !fell\) fell = \{ x: me\.x, y: me\.y, z: me\.z \?\? 0 \};/);
    assert.doesNotMatch(src, /jumped = true/);
    assert.match(src, /const death = Danger\.died\(World\.gameSays\(sdk, 30\)\.filter\(m => \(m\.serial \?\? 0\) > stepSince\)\);/);
    const recover = src.slice(src.indexOf('} else if (step.do === "recover") {'), src.indexOf('} else if (step.do === "gather") {'));
    assert.match(recover, /sdk\.client\.read\.findNearbyNpc\?\.\(\/\^grave\$\/i\)/);
    assert.match(recover, /actions\.interactNpc\(\/\^grave\$\/i, "Loot"/);
});

test("at its own grave it stays for the Loot click while healthy, and the grave is kept until it is looted or gone", () => {
    const scorpion = { name: "Scorpion", combatLevel: 14 };
    assert.strictEqual(D.respond({ attacker: scorpion, level: 3, hp: 0.8, rules: { combat: true }, doing: "recover" }), "ignore");
    assert.strictEqual(D.respond({ attacker: scorpion, level: 3, hp: 0.3, rules: { combat: true }, doing: "recover" }), "flee", "not when hurt");
    assert.strictEqual(D.respond({ attacker: scorpion, level: 3, hp: 0.8, rules: { combat: true, fleeWhenAttacked: true }, doing: "recover" }), "flee", "a hardcore account still leaves");
    const src = require("./fixtures/source.cjs").source().replace(/\r\n/g, "\n");
    assert.match(src, /result\.graveDone = !grave \|\| \/\^looted\/\.test\(String\(result\.loot \?\? ""\)\);/);
});

test("after a kill the fight waits for the drop to land before looting, and still loots a kill it leaves at low health when nothing fights it (live: Bot 7547 got no beef from three cows)", async () => {
    const src = require("./fixtures/source.cjs").source().replace(/\r\n/g, "\n");
    assert.match(src, /if \(result\.left && !\(outcome\.killed && !sdk\.client\.read\.getPlayer\?\.\(\)\?\.inCombat\)\) break;/);
    assert.match(src, /if \(bagItems\(sdk\)\.length >= 28 \|\| result\.left\) break;/);
    const block = src.match(/            if \(outcome\.killed\) \{\n[\s\S]*?\n            \}\n/)[0];
    // A fake client: an old bone already lies there; the beef appears three ticks after the kill.
    let tick = 0;
    const sdk = fakeSdk({
        waitForTicks: async () => { tick += 1; },
        getGroundItems: () => [{ name: "Bones", x: 1, y: 1 }, ...(tick >= 3 ? [{ name: "Raw beef", x: 2, y: 2 }] : [])],
    });
    await new Function("sdk", "outcome", "return (async () => {\n" + block + "})();")(sdk, { killed: true });
    assert.strictEqual(tick, 3);
    tick = 0;
    await new Function("sdk", "outcome", "return (async () => {\n" + block + "})();")(fakeSdk({ ...sdk, getGroundItems: () => [] }), { killed: true });
    assert.strictEqual(tick, 8, "gives up after 8 ticks when nothing drops");
    tick = 0;
    await new Function("sdk", "outcome", "return (async () => {\n" + block + "})();")(sdk, { killed: false });
    assert.strictEqual(tick, 0, "no wait without a kill");
});

test("at a quest's loc with food in the bag it eats and stays; without food, or nearly dead, it still leaves (live: Bot 5178 killed by a Skeleton at the Cauldron of Thunder)", () => {
    const Danger = require("../../../src/Danger.LivingPlayer.js");
    const skeleton = { name: "Skeleton", combatLevel: 22 };
    assert.strictEqual(Danger.respond({ attacker: skeleton, level: 13, hp: 0.6, doing: "use-on-loc", food: 4 }), "ignore");
    assert.strictEqual(Danger.respond({ attacker: skeleton, level: 13, hp: 0.6, doing: "use-on-loc", food: 0 }), "flee");
    assert.strictEqual(Danger.respond({ attacker: skeleton, level: 13, hp: 0.2, doing: "use-on-loc", food: 4 }), "flee");
    assert.strictEqual(Danger.respond({ attacker: skeleton, level: 13, hp: 0.6, doing: "gather", food: 4 }), "flee", "only where it must be");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(food && \(me\.hitpoints \?\? maxHp\) \/ maxHp < 0\.5\) \{ try \{ await actions\.eatFood\(Fighting\.FOOD\); \} catch \{ \} \}/);
});

test("a quest errand where monsters of its level or above live takes food first, from the map's monster spawns (static, as the wiki shows)", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    const world = World.fake({ monsters: [{ x: 2890, y: 9828, z: 0, level: 22 }, { x: 3000, y: 9828, z: 0, level: 40 }] });
    assert.strictEqual(world.monstersNear({ x: 2893, y: 9831, z: 0 }, 13).length, 1);
    assert.strictEqual(world.monstersNear({ x: 2893, y: 9831, z: 0 }, 30).length, 0, "the level-40 is 107 tiles away");
    assert.strictEqual(world.monstersNear({ x: 2893, y: 9831, z: 1 }, 13).length, 0, "another floor");
    // The real one asks the SDK for every combat level at or above its own and keeps clusters within the radius.
    const calls = [];
    const real = World.of(fakeSdk({ npcClusterKeys: () => ["2", "13", "22"], npcClusters: (kind, keys, at) => { calls.push([kind, keys, at]); return [{ x: 2890, y: 9828, z: 0, count: 6, distance: 3 }, { x: 2950, y: 9828, z: 0, count: 4, distance: 57 }]; } }));
    assert.deepStrictEqual(real.monstersNear({ x: 2893, y: 9831, z: 0 }, 13).map(c => c.distance), [3]);
    assert.deepStrictEqual(calls[0], ["combatLevels", ["13", "22"], { x: 2893, y: 9831, z: 0 }]);
    assert.deepStrictEqual(real.monstersNear({ x: 2893, y: 9831, z: 0 }, 50), []);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(\(step\.do === "use-on-loc" \|\| step\.do === "talk"\) && step\.at && policy\.combat !== false\) \{/);
    assert.match(src, /world\.monstersNear\?\.\(step\.at, Fighting\.combatLevel\(lvAll\)\)/);
    assert.match(src, /preparing: "food for " \+ \(step\.questName \?\? "an errand"\)/);
});

test("getting food with a full bag banks everything but the food (live: Bot 7547 withdrew 2 fish and banked them again, over and over)", () => {
    const Inventory = require("../../../src/Inventory.LivingPlayer.js");
    const carried = [...Array(24).fill("Willow logs"), "Shrimps", "Shrimps", "Raw beef", "Small fishing net"];
    const ready = Inventory.readyFor("fight", { carried, lootRoom: 6, bank: true, questItems: new Set(["raw beef"]), price: () => null });
    assert.strictEqual(ready.do, "bank");
    assert.deepStrictEqual(ready.items, ["Willow logs"]);
    // The step that gets food (Inventory.gettingFood): a fishing trip with a full bag banks the logs first and keeps its purpose...
    const ctx = { carried, bank: true, questItems: new Set(["raw beef"]), price: () => null };
    const fish = Inventory.gettingFood({ do: "fish", preparing: "food for combat" }, ctx);
    assert.deepStrictEqual([fish.do, fish.items, fish.preparing], ["bank", ["Willow logs"], "food for combat"]);
    // ...cooking in place still works, but a full bag needs room before withdrawing (live: Bot 5178 banked a Clue geode four times instead of cooking)...
    const cook = { do: "cook", preparing: "food for combat" }, take = { do: "withdraw", items: ["Raw shrimps"], preparing: "food for combat" };
    assert.strictEqual(Inventory.gettingFood(cook, ctx), cook);
    assert.deepStrictEqual(Inventory.gettingFood(take, ctx).items, ["Willow logs"]);
    // ...a bank step never puts the food away...
    const banked = Inventory.gettingFood({ do: "bank", items: ["Shrimps", "Willow logs"], preparing: "food for combat" }, ctx);
    assert.ok(!banked.items.includes("Shrimps"), JSON.stringify(banked));
    // ...except the one that banks noted food to get it back as food: that deposit is the point (audit 2026-12-20).
    const notes = { do: "bank", items: ["Monkfish"], notes: true, preparing: "food for an errand" };
    assert.strictEqual(Inventory.gettingFood(notes, { carried: ["Monkfish"], bank: true, price: () => null }), notes);
    // Any other step is not this rule's.
    const fight = { do: "fight" };
    assert.strictEqual(Inventory.gettingFood(fight, ctx), fight);
});

test("a quest errand that killed it makes that quest need the killer's combat level; the planner trains first and the quest waits (live: Bot 5178 died twice at the Cauldron of Thunder)", () => {
    const { questCombatAfter, withQuestCombat } = require("./fixtures/source.cjs").player();
    const Questing = require("../../../src/Questing.LivingPlayer.js");
    const Progression = require("../../../src/Progression.LivingPlayer.js");
    const died = { died: { x: 2888, y: 9830, z: 0 }, killer: { name: "Skeleton", level: 22 }, step: { do: "use-on-loc", quest: "druidic_ritual" } };
    assert.deepStrictEqual(questCombatAfter({}, died), { "quests/druidic-ritual": 22 });
    assert.deepStrictEqual(questCombatAfter({ "quests/druidic-ritual": 25 }, died), { "quests/druidic-ritual": 25 }, "never lowered");
    assert.deepStrictEqual(questCombatAfter({ x: 1 }, { ...died, died: null }), { x: 1 }, "no death, no change");
    assert.deepStrictEqual(questCombatAfter({}, { ...died, step: { do: "gather" } }), {}, "only a quest's step");
    assert.deepStrictEqual(questCombatAfter({}, { ...died, killer: null }), {}, "a killer it never saw teaches nothing");
    // A quest Quest Helper plays: its step carries the catalogue entry (live: Quest Helper quests never learned they were too weak).
    const qh = { ...died, killer: { name: "Elvarg", level: 83 }, step: { do: "qh-npc", quest: "dragon_slayer_i", entry: "quests/dragon-slayer-i", helperQuest: true } };
    assert.deepStrictEqual(questCombatAfter({}, qh), { "quests/dragon-slayer-i": 83 });
    assert.deepStrictEqual(questCombatAfter({}, { ...qh, step: { ...qh.step, do: "fight" } }), { "quests/dragon-slayer-i": 83 }, "an errand for its item counts too");
    const entry = { key: "quests/druidic-ritual", family: "quests", name: "Druidic Ritual", requires: { skills: [] } };
    assert.strictEqual(withQuestCombat(entry, { "quests/druidic-ritual": 22 }).requires.combat, 22);
    assert.strictEqual(withQuestCombat(entry, {}), entry);
    // The planner sees a combat need before the quest.
    const expanded = Progression.expand({ lookup: k => k === entry.key ? withQuestCombat(entry, { [entry.key]: 22 }) : null, requirementsOf: () => [] }, entry.key, { combat: 13 });
    assert.ok(expanded.needs.some(n => n.kind === "combat" && n.level === 22), JSON.stringify(expanded));
    // Questing.next passes over a quest it is too weak for.
    const step = Questing.next(fakeSdk({ quest: "druidic_ritual", skip: (id) => id === "druidic_ritual", done: () => false, has: () => false, getItem: () => null, where: () => null, site: () => null, varp: () => 0, fight: () => null }));
    assert.notStrictEqual(step?.quest, "druidic_ritual");
});

test("it does not go back to a grave where something far stronger killed it (live: Bot 7547, combat 5, died twice to a level-27 Suit of armour)", () => {
    assert.strictEqual(D.tooStrong(27, 5), true);
    assert.strictEqual(D.tooStrong(8, 5), false);
    assert.strictEqual(D.tooStrong(null, 5), false, "a killer it never saw does not stop it");
    // It dies there; the note keeps the grave with its killer; the next step leaves it, and a stronger character goes back.
    const grave = D.graveAfter({}, { step: { do: "fight" }, died: { x: 2888, y: 9830, z: 0 }, graveKept: true, killer: { level: 27 } }, 1000);
    const fish = { do: "fish" };
    assert.strictEqual(D.graveFirst(fish, grave, { now: 2000, level: 5 }), fish);
    assert.strictEqual(D.graveFirst(fish, grave, { now: 2000, level: 22 }).do, "recover");
});

test("a banker or booth is reached with one reach-2 search, not a dozen that run to the cap (live: five no-route searches from Port Sarim, ~75 s)", async () => {
    const { reachableNear, byRoute } = require("./fixtures/source.cjs").player();
    const calls = [];
    // The banker's own tile (3090,3243) is behind the booth: only a reach of 2 arrives, at 3092,3243.
    const plan = async (x, y, z, options = {}) => {
        calls.push([x, y, options.reach ?? null]);
        if (x === 3090 && y === 3243) return options.reach >= 2 ? { result: "planned", legs: [{ kind: "walk", tiles: [{ x: 3050, y: 3240, z: 0 }, { x: 3092, y: 3243, z: 0 }] }], cost: 50 } : { result: "no-route" };
        return { result: "no-route" };
    };
    const tile = await reachableNear(plan, { x: 3090, y: 3243, z: 0 }, () => true);
    assert.deepStrictEqual(tile, { x: 3092, y: 3243, z: 0 });
    assert.deepStrictEqual(calls, [[3090, 3243, 2]], "one search, with reach");
    calls.length = 0;
    const ranked = await byRoute(plan, [{ x: 3090, y: 3243, z: 0, d: 45, name: "Banker" }], 0);
    assert.strictEqual(ranked.length, 1);
    assert.deepStrictEqual(calls, [[3090, 3243, 2]]);
});

test("fishing walks to the spot's own floor, not the floor it stands on (live: Bot 5178 on the castle's floor 2 planned 26 routes to the swamp on floor 2)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const spotZ = spot\.z \?\? 0;\n\s+result\.walk = result\.shore \? await walkTile\(result\.shore, 1, walkMs\(result\.shore\)\) : await walkTile\(\{ x: spot\.x, y: spot\.y, z: spotZ \}/);
    assert.doesNotMatch(src, /\{ x: spot\.x, y: spot\.y, z: here\.z/);
});

test("choosing a bank stops searching once a nearer bank's route beats the next one's straight-line distance, and plans to the tile beside its booth (live: 107 s for the Tutorial Island bank)", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const World = require("../../../src/World.LivingPlayer.js");
    const world = World.fake({ sites: { "Bank booth": [{ name: "Bank booth", x: 3208, y: 3220, z: 0 }, { name: "Bank booth", x: 3120, y: 3124, z: 0 }] } });
    const asked = [];
    const plan = async (x, y, z, options) => { asked.push([x, y, options?.reach ?? null]); return { result: "planned", legs: [{ kind: "walk", tiles: [] }], cost: 30 }; };
    const bank = await nearestBank(world, plan, { x: 3222, y: 3218, z: 0 }, {});
    assert.strictEqual(bank.x, 3208);
    assert.deepStrictEqual(asked, [[3208, 3220, 1]], "the far bank is never searched");
});

test("byRoute does not search a keeper whose half distance cannot beat a route it already planned (live: desert and Morytania shops from Lumbridge)", async () => {
    const { byRoute } = require("./fixtures/source.cjs").player();
    const asked = [];
    const plan = async (x, y) => { asked.push(x + "," + y); return x === 3211 ? { result: "planned", legs: [], cost: 30 } : { result: "needs-requirements" }; };
    const near = { x: 3211, y: 3247, z: 0, d: 32 }, desert = { x: 3359, y: 2987, z: 0, d: 384 }, mid = { x: 3240, y: 3250, z: 0, d: 50 };
    const ranked = await byRoute(plan, [near, desert, mid], 100);
    assert.deepStrictEqual(asked, ["3211,3247", "3240,3250"], "the desert shop (384 tiles, at least 192) is not searched; one 50 away (at least 25) is");
    assert.deepStrictEqual(ranked, [near]);
});

test("low health means flee only when a monster faces it: a banker or guard facing it is no attack", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const attackers = Danger\.threats\(\{ npcs: sdk\.client\.read\.getNearbyNpcs\?\.\(\{ radius: 10 \}\) \?\? \[\], me \}\)/);
    assert.match(src, /const attacked = attackers\.length > 0;/);
    assert.match(src, /const lowHealth = attacked && /);
    assert.doesNotMatch(src, /const (lowHealth|attacked) = Boolean\(me\.inCombat\)/);
    // The threat check itself (live 2026-12-18, Falador west bank): bankers facing it are none, a monster facing it is one.
    const me = { index: 7, inCombat: true };
    const banker = { name: "Banker", options: ["Talk-to", "Bank", "Collect"], interactingIndex: 7 };
    const rat = { name: "Giant rat", options: ["Attack"], interactingIndex: 7 };
    assert.equal(D.threats({ npcs: [banker], me }).length, 0);
    assert.equal(D.threats({ npcs: [banker, rat], me }).length, 1);
});

test("a better-paying shop is worth a walk only 100 tiles past the nearest general store (live: desert fish shops from Port Sarim)", () => {
    const { worthTheWalk } = require("./fixtures/source.cjs").player();
    const here = { x: 3012, y: 3224 };
    const keepers = [{ keeper: "Gerrant", d: 2 }, { keeper: "Ali Morrisane", d: 1 + 347 + 237 }, { keeper: "Nardah fish", d: 402 + 318 }, { keeper: "Draynor", d: 90 }];
    const stores = [{ x: 3014, y: 3247 }, { x: 2955, y: 3387 }];
    assert.deepStrictEqual(worthTheWalk(keepers, stores, here).map(k => k.keeper), ["Gerrant", "Draynor"]);
    assert.strictEqual(worthTheWalk(keepers, [], here).length, 4, "no store known: every keeper as before");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const allKeepers = nearestKeepers\(sdk, step\.keepers, here, places, now, "sell", policy\.wilderness\);\s+const keepers = worthTheWalk\(allKeepers, generalStores, here\);/);
});

test("what no general store buys goes to the shops that stock it further off, nearest first (live: Roofer's 185 feathers)", () => {
    const { worthTheWalk, furtherKeepers } = require("./fixtures/source.cjs").player();
    const here = { x: 3180, y: 3290 };
    const all = [{ keeper: "Nardah fish", d: 700 }, { keeper: "Gerrant", d: 230 }, { keeper: "Catherby", d: 420 }];
    const near = worthTheWalk(all, [{ x: 3211, y: 3247 }], here);
    assert.deepStrictEqual(near, [], "every fishing shop is past the walk a general store saves");
    assert.deepStrictEqual(furtherKeepers(all, near).map(k => k.keeper), ["Gerrant", "Catherby"]);
    assert.deepStrictEqual(furtherKeepers(all, [all[1]]).map(k => k.keeper), ["Catherby", "Nardah fish"], "not the ones it tried already");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(leftToSell\(\)\) \{\s+const far = await byRoute\(plan, furtherKeepers\(allKeepers, keepers\)/, "the sell step tries them after the general stores");
});

test("a bank with no way there is noted in Places, so the next choice skips it, after a restart too (live: the Tutorial Island bank again)", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const World = require("../../../src/World.LivingPlayer.js");
    const Places = require("../../../src/Places.LivingPlayer.js");
    const world = World.fake({ sites: { "Bank booth": [{ name: "Bank booth", x: 3120, y: 3124, z: 0 }, { name: "Bank booth", x: 3122, y: 3124, z: 0 }, { name: "Bank booth", x: 3092, y: 3245, z: 0 }] } });
    const asked = [];
    const plan = async (x) => { asked.push(x); return x === 3120 || x === 3122 ? { result: "no-route" } : { result: "planned", legs: [{ kind: "walk", tiles: [] }], cost: 110 }; };
    const here = { x: 3145, y: 3150, z: 0 }, now = 1e9, missed = [];
    assert.strictEqual((await nearestBank(world, plan, here, { now, missed })).x, 3092);
    assert.ok(missed.includes(Places.cutKey(3120, 3124)), "the island's block, not only the booth");
    let places = {};
    for (const k of missed) places = Places.note(places, k, false, now);
    asked.length = 0;
    assert.strictEqual((await nearestBank(world, plan, here, { places, now: now + 60000 })).x, 3092);
    assert.deepStrictEqual(asked, [3092], "no booth of the island is searched again");
    // A search that hit its limit says nothing about the bank.
    const limited = [];
    await nearestBank(world, async x => (x === 3120 || x === 3122 ? { result: "no-route", reason: "search-limit" } : { result: "planned", legs: [], cost: 110 }), here, { now, missed: limited });
    assert.deepStrictEqual(limited, []);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /kinds: deposit \? \["bank", "deposit"\] : \["bank"\], missed \}\); \} \}\);\s+if \(climbed\) result\.climbed = climbed;\s+for \(const k of missed\) places = Places\.note\(places, k, false, now\);/);
});

test("a grave Loot cannot reach is tried again from right beside it, sides first, nearest first (live 2026-12-18, 3252,3234)", () => {
    const Danger = require("../../../src/Danger.LivingPlayer.js");
    // The map round budx's grave (x 3248..3257, rows 3236 down to 3232; # blocked, G the grave).
    const rows = { 3236: ".##.......", 3235: ".##...##.#", 3234: "#...G.##.#", 3233: "...##..##.", 3232: "#..##.####" };
    const blocked = t => (rows[t.y]?.[t.x - 3248] ?? "#") === "#";
    const tiles = Danger.besideGrave({ x: 3252, y: 3234, z: 0 }, { x: 3253, y: 3232 }, blocked);
    assert.deepEqual(tiles.slice(0, 3), [{ x: 3253, y: 3234, z: 0 }, { x: 3251, y: 3234, z: 0 }, { x: 3252, y: 3235, z: 0 }]);
    assert.ok(!tiles.some(t => t.x === 3252 && t.y === 3233), "the blocked side below is never a place to stand");
    assert.ok(tiles.every(t => !blocked(t)));
    // The recover step does it: on "can't reach" it walks beside the grave and clicks Loot again, not again from the same spot.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Danger\.besideGrave\(grave,[^)]*\)[\s\S]{0,200}actions\.walkTo\(side\.x, side\.y[\s\S]{0,200}looted = await loot\(\)/);
});

test("selling skips a store where something attacked it lately (live 2026-12-18: Bot 5178, a Jail guard at 2948,3215)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /generalStoreKeepers", \["keeper"\], here\) \?\? \[\]\)\.filter\(a => \(policy\.wilderness \|\| !WILD\(sdk, a\)\) && !Danger\.dangerNear\(places, a, Places, now\)\)/);
    assert.match(src, /const nearestKeepers = [\s\S]{0,600}!Danger\.dangerNear\(places, k\.at, Places, now\)/);
    // And the area noted on fleeing is the one dangerNear finds at the store's tile.
    const at = { x: 2948, y: 3215 }, now = 1000, places = Places.note({}, D.areaKey(at, Places), false, now);
    assert.ok(D.dangerNear(places, { x: 2948, y: 3217 }, Places, now));
    assert.ok(!D.dangerNear(places, { x: 3014, y: 3205 }, Places, now), "Port Sarim's store is not");
});

test("a low-health flee does not run to a bank the attacker can reach: away from it, and the area noted (live 2026-12-18: Hazel and a Dark wizard at Draynor's bank)", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const wizard = { x: 3094, y: 3247 };
    assert.strictEqual(D.inReachOf({ x: 3092, y: 3244 }, wizard), true);
    assert.strictEqual(D.inReachOf({ x: 3185, y: 3436 }, wizard), false);
    const away = D.awayFrom({ x: 3092, y: 3244, z: 0 }, wizard, 20);
    assert.strictEqual(D.inReachOf(away, wizard), false);
    const src = require("./fixtures/source.cjs").source();
    const flee = src.slice(src.indexOf('} else if (step.do === "flee") {'), src.indexOf('} else if (step.do === "recover" && step.from === "death")'));
    assert.match(flee, /if \(attacker\) places = Places\.note\(places, Danger\.areaKey\(here, Places\), false, now\);/);
    assert.match(flee, /bank && !\(attacker && Danger\.inReachOf\(bank, attacker\)\) && !Danger\.onRoute\(\[bank\], remembered\) \? bank : ways\.find\(clear\)/);
});

test("danger memory: what attacked or killed it, where and how strong; repeats merge, and it fades (30 min an attack, 3 h a death)", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    let m = D.remember([], { name: "Giant spider", level: 27, at: { x: 3200, y: 3240, z: 0 }, now: 0 });
    m = D.remember(m, { name: "Giant spider", level: 27, at: { x: 3203, y: 3242, z: 0 }, now: 1000 });
    assert.deepStrictEqual(m.map(d => [d.name, d.count, d.died]), [["giant spider", 2, false]]);
    m = D.rememberAfter(m, { died: { x: 3100, y: 3300, z: 0 }, killer: { name: "Dark wizard", level: 20 } }, 2000);
    assert.deepStrictEqual(m.map(d => [d.name, d.died]), [["giant spider", false], ["dark wizard", true]]);
    m = D.rememberAfter(m, { fled: { name: "Scorpion", level: 14, at: { x: 3300, y: 3300, z: 0 } } }, 3000);
    assert.strictEqual(m.length, 3);
    // Two attacks: an hour; a death: three hours.
    assert.deepStrictEqual(D.remember(m, { now: 2 * 3600000 }).map(d => d.name), ["dark wizard"]);
    assert.deepStrictEqual(D.remember(m, { now: 4 * 3600000 }), []);
});

test("toAvoid keeps 15 tiles from what it would not fight and 20 from where it died; a weak monster it would fight is not avoided", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const m = [{ name: "giant spider", level: 27, x: 0, y: 0, z: 0, died: false, count: 1, at: 0 }, { name: "rat", level: 1, x: 50, y: 0, z: 0, died: false, count: 1, at: 0 },
        { name: "dark wizard", level: 7, x: 100, y: 0, z: 0, died: true, count: 1, at: 0 }];
    assert.deepStrictEqual(D.toAvoid(m, { level: 20, now: 1 }).map(d => [d.name, d.radius]), [["giant spider", 15], ["dark wizard", 20]]);
    assert.deepStrictEqual(D.toAvoid(m, { level: 20, persona: { bravery: 10 }, now: 1 }).map(d => d.radius), [20, 25]);
});

test("a route that passes a remembered danger is found, and the detours lie off to either side beyond its radius", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const d = { name: "giant spider", x: 3220, y: 3240, z: 0, radius: 15 };
    const straight = Array.from({ length: 60 }, (_, i) => ({ x: 3220, y: 3210 + i, z: 0 }));
    assert.strictEqual(D.onRoute(straight, [d]), d);
    assert.strictEqual(D.onRoute(straight.map(t => ({ ...t, x: t.x + 30 })), [d]), null);
    assert.ok(D.nearWay({ x: 3220, y: 3210 }, { x: 3220, y: 3270, z: 0 }, [d]));
    assert.ok(!D.nearWay({ x: 3000, y: 3000 }, { x: 3010, y: 3000, z: 0 }, [d]));
    const ways = D.detours({ x: 3220, y: 3210 }, { x: 3220, y: 3270, z: 0 }, d);
    assert.strictEqual(ways.length, 2);
    for (const w of ways) assert.ok(Math.abs(w.x - d.x) > d.radius && w.y === d.y, JSON.stringify(w));
});

test("the walk goes around remembered dangers, and the memory is kept after each step", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const walkTile = async \(tile, tolerance, ms, depth = 0, rush = null\)[\s\S]{0,4000}Danger\.toAvoid\(life\?\.dangers[\s\S]{0,2500}Danger\.detours\(at, tile, hit\)[\s\S]{0,900}walkTile\(by, 3, ms, depth \+ 1, rush\)[\s\S]{0,300}if \(refuse\(hit\)\) return "failed: danger on the way/);
    assert.match(src, /result\.fled = \{ name:/);
    assert.match(src, /dangers: Danger\.beaten\(Danger\.rememberAfter\(life\?\.dangers, step, Date\.now\(\)\), step\.step, step\)/);
});

test("to its gravestone it goes straight in (the danger round the grave is neither avoided nor refused), and once looted it runs off", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /open = d => !Danger\.onRoute\(\[at\], \[d\]\) && !\(rush && Danger\.onRoute\(\[rush\], \[d\]\)\);/);
    assert.match(src, /const met = Danger\.toAvoid\([^\n]*\.filter\(open\);/);
    assert.match(src, /const packs = [^\n]*filter\(d => open\(d\) && /);
    assert.match(src, /step\.do === "recover"\) \{[\s\S]{0,2500}walkTile\(step\.tile, 6, walkMs\(step\.tile\), 0, step\.tile\)/);
    assert.match(src, /result\.graveDone = [\s\S]{0,600}if \(\/\^looted\/[\s\S]{0,400}Danger\.toAvoid[\s\S]{0,600}ctx\.actions\.walkTo\(off\.x, off\.y, 3, \{[^}]*run: true \}\)/);
});

test("escapes: straight away from the attacker first, then half aside, then at right angles; the flee runs past remembered danger", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const ways = D.escapes({ x: 100, y: 100, z: 0 }, { x: 99, y: 100 }, 20);
    assert.deepStrictEqual(ways[0], { x: 120, y: 100, z: 0 });
    assert.strictEqual(ways.length, 5);
    assert.ok(ways.every(w => w.x >= 100 || w.y !== 100), "never back toward the attacker");
    assert.strictEqual(new Set(ways.map(w => w.x + "," + w.y)).size, 5);
    // Draynor (live 2026-12-20: Lapper): the flee picks a way clear of remembered danger and walks with no danger refusal (depth 2).
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /ways\.find\(clear\)/);
    assert.match(src, /result\.walk = await Danger\.runFrom\(\{ first: tile, here, attacker, blocked: tileBlocked, walk: t => walkTile\(t, 3, 90000, 2\) \}\);/);
});

test("bank choice: a reachable sixth bank is found past five gated ones, and more left to search is not 'stranded' (audit 2026-12-20)", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const World = require("../../../src/World.LivingPlayer.js");
    const Places = require("../../../src/Places.LivingPlayer.js");
    const booths = [0, 1, 2, 3, 4, 5].map(i => ({ name: "Bank booth", x: 3200 + i * 20, y: 3220, z: 0 }));
    const world = World.fake({ sites: { "Bank booth": booths } });
    const here = { x: 3190, y: 3220, z: 0 }, now = 1e9;
    const gated = async x => x === booths[5].x ? { result: "planned", legs: [{ kind: "walk", tiles: [] }], cost: 150 } : { result: "needs-requirements", needs: [{ menu: "Open Gate", unmet: ["quest"] }] };
    const missed = [];
    assert.strictEqual((await nearestBank(world, gated, here, { now, missed }))?.x, booths[5].x);
    // The gated ones are remembered by their own keys, so the next search starts past them.
    let places = {};
    for (const k of missed) places = Places.note(places, k, false, now);
    const asked = [];
    await nearestBank(world, async x => { asked.push(x); return gated(x); }, here, { now, places });
    assert.deepStrictEqual(asked, [booths[5].x]);
    // Ten banks, none of the first eight reachable: null, with the rest still to look at.
    const many = World.fake({ sites: { "Bank booth": Array.from({ length: 10 }, (_, i) => ({ name: "Bank booth", x: 3200 + i * 20, y: 3220, z: 0 })) } });
    const none = [];
    assert.strictEqual(await nearestBank(many, async () => ({ result: "no-route", reason: "search-limit" }), here, { now, missed: none }), null);
    assert.strictEqual(none.more, 2);
});

test("bank choice: a cheaper bank upstairs is not pruned by the climb's weight, and banks on two floors are remembered apart (audit 2026-12-20)", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const World = require("../../../src/World.LivingPlayer.js");
    const Banks = require("../../../src/Banks.LivingPlayer.js");
    const Places = require("../../../src/Places.LivingPlayer.js");
    const world = World.fake({ sites: { "Bank booth": [{ name: "Bank booth", x: 3208, y: 3220, z: 0 }, { name: "Bank booth", x: 3203, y: 3220, z: 2 }] } });
    const here = { x: 3200, y: 3220, z: 0 };
    // Ground floor: 8 tiles but a route of 40 (round a wall); upstairs: 3 tiles and a route of 12.
    const plan = async (x, y, z) => ({ result: "planned", legs: [{ kind: "walk", tiles: [] }], cost: z === 2 ? 12 : 40 });
    assert.strictEqual((await nearestBank(world, plan, here, {})).z, 2);
    const two = World.fake({ sites: { "Bank booth": [{ name: "Bank booth", x: 3202, y: 3202, z: 0 }, { name: "Bank booth", x: 3202, y: 3202, z: 1 }] } });
    const [a, b] = Banks.banksToTry({ world: two, here: { x: 3200, y: 3200, z: 0 }, planes: true });
    assert.notStrictEqual(a.k, b.k);
    const left = Banks.banksToTry({ world: two, here: { x: 3200, y: 3200, z: 0 }, planes: true, places: Places.note({}, a.k, false, 1e9), now: 1e9 });
    assert.deepStrictEqual(left.map(x => x.z), [b.z], "one floor's failure leaves the other");
});

test("a keeper search the limit stopped, or that threw, is unknown: the item is set aside for this decision, not remembered as unreachable", async () => {
    const { byRoute, unreachableToRemember } = require("./fixtures/source.cjs").player();
    const keeper = { x: 3014, y: 9718, z: 0, d: 300 };
    const limited = await byRoute(async () => ({ result: "no-route", reason: "search-limit" }), [keeper], 0);
    assert.deepStrictEqual([limited.length, limited.unsure], [0, true]);
    const threw = await byRoute(async () => { throw new Error("planner"); }, [keeper], 0);
    assert.deepStrictEqual([threw.length, threw.unsure], [0, true]);
    const budget = await byRoute(async () => ({ result: "no-route", reason: "route search budget spent" }), [keeper], 0);
    assert.strictEqual(budget.unsure, true);
    const none = await byRoute(async () => ({ result: "no-route" }), [keeper], 0);
    assert.deepStrictEqual([none.length, Boolean(none.unsure)], [0, false]);
    const gate = await byRoute(async () => ({ result: "needs-requirements", needs: [] }), [keeper], 0);
    assert.strictEqual(Boolean(gate.unsure), false);
    assert.deepStrictEqual(unreachableToRemember(["Rune pickaxe"], "Bronze longsword", none), ["Rune pickaxe", "Bronze longsword"]);
    assert.deepStrictEqual(unreachableToRemember(["Rune pickaxe"], "Bronze longsword", limited), ["Rune pickaxe"]);
});

test("the Wilderness is also under the ground (Lava Maze Dungeon 3030,10270), and TSPS's own rule decides when the SDK offers it", () => {
    const Banks = require("../../../src/Banks.LivingPlayer.js");
    const WILD = at => Banks.WILD(null, at), ruled = rule => ({ client: { queries: { wildernessTile: rule } } });
    assert.strictEqual(WILD({ x: 3030, y: 10270, z: 0 }), true, "Lava Maze Dungeon");
    assert.strictEqual(WILD({ x: 3090, y: 3600, z: 0 }), true, "the surface");
    assert.strictEqual(WILD({ x: 3096, y: 9867, z: 0 }), false, "Edgeville Dungeon south of the gate");
    assert.strictEqual(WILD({ x: 3222, y: 3218, z: 0 }), false);
    const world = { sites: () => [{ name: "Bank chest", x: 3030, y: 10270, z: 0 }, { name: "Bank booth", x: 3094, y: 9860, z: 0 }], npcsOffering: () => [] };
    const pick = wilderness => Banks.banksToTry({ world, here: { x: 3090, y: 9870, z: 0 }, wilderness, radius: 2000 }).map(b => b.y);
    assert.deepStrictEqual(pick(false), [9860]);
    assert.deepStrictEqual(pick(true).sort(), [10270, 9860]);
    // The SDK's rule (sdk.queries.wildernessTile, static) replaces the rectangle; a rule that throws falls back to it.
    const one = ruled(t => t.x === 1 && t.y === 1);
    assert.deepStrictEqual([Banks.WILD(one, { x: 1, y: 1 }), Banks.WILD(one, { x: 3090, y: 3600 })], [true, false]);
    assert.strictEqual(Banks.WILD(ruled(() => { throw new Error("no map"); }), { x: 3090, y: 3600 }), true);
});

test("each character asks its own SDK about the Wilderness, whoever else plays between its steps", () => {
    const Banks = require("../../../src/Banks.LivingPlayer.js"), { worldOf } = require("../../../src/Options.LivingPlayer.js");
    const asked = [], booth = { name: "Bank booth", x: 3094, y: 3492, z: 0 };
    const character = (name, wild) => ({ sdk: fakeSdk({ objectSites: () => [booth], npcClusters: () => [], wildernessTile: () => { asked.push(name); return wild; } }) });
    const a = character("A", true), b = character("B", false);
    const banks = ctx => Banks.banksToTry({ world: worldOf(ctx), here: { x: 3090, y: 3490, z: 0 } }).length;
    worldOf(a); worldOf(b);
    assert.deepStrictEqual([banks(a), banks(b), banks(a)], [0, 1, 0]);
    assert.deepStrictEqual([Banks.WILD(a.sdk, booth), Banks.WILD(b.sdk, booth)], [true, false]);
    assert.deepStrictEqual(asked, ["A", "B", "A", "A", "B"]);
});

test("a monster that attacks during a fight with something else is dealt with: fought when it can be beaten, left when it cannot (live: a giant rat at the frogs)", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const frog = { index: 1, name: "Frog", combatLevel: 5 }, rat = { index: 2, name: "Giant rat", combatLevel: 3 }, moss = { index: 3, name: "Moss giant", combatLevel: 42 };
    const isTarget = n => /^frog$/i.test(n.name);
    const ask = (attackers, extra = {}) => D.intruder({ attackers, isTarget, level: 20, hp: 0.9, rules: { combat: true }, persona: {}, food: 5, ...extra });
    assert.strictEqual(ask([frog]), null, "its own target hitting back is the fight");
    assert.deepStrictEqual([ask([frog, rat]).do, ask([frog, rat]).npc.name], ["fight", "Giant rat"]);
    assert.deepStrictEqual([ask([moss]).do, ask([moss]).npc.name], ["flee", "Moss giant"]);
    // Hurt but with food in the bag it still turns on a weak attacker (the fight loop eats); without food and under half it leaves.
    assert.strictEqual(ask([rat], { hp: 0.4 }).do, "fight");
    assert.strictEqual(ask([rat], { hp: 0.4, food: 0 }).do, "flee");
    // The strongest attacker decides.
    assert.strictEqual(ask([rat, moss]).npc.name, "Moss giant");
    // An account that never fights back leaves.
    assert.strictEqual(ask([rat], { rules: { combat: true, fleeWhenAttacked: true } }).do, "flee");
});

test("byRoute says why each place it searched was left out (live 2026-12-21: Kestrel 2282 near Lumbridge, 'no range or fire known nearby' with three ranges searched and none failed)", async () => {
    const { byRoute } = require("./fixtures/source.cjs").player();
    const toll = { kind: "transport", transport: { name: "Open Gate", from: [3267, 3227, 0] } };
    const answers = {
        "3271,3180": { result: "planned", cost: 108, legs: [{ kind: "walk" }, toll, { kind: "walk" }] },
        "3212,3215": { result: "no-route", reason: "unreachable" },
        "3292,3202": null,
    };
    const plan = async (x, y) => answers[x + "," + y];
    const ranked = await byRoute(plan, [{ name: "Range", x: 3271, y: 3180, d: 27 }, { name: "Cooking range", x: 3212, y: 3215, d: 32 }, { name: "Range", x: 3292, y: 3202, d: 48 }], 7);
    assert.strictEqual(ranked.length, 0);
    assert.deepStrictEqual(ranked.dropped, [
        { name: "Range", x: 3271, y: 3180, why: "toll" },
        { name: "Cooking range", x: 3212, y: 3215, why: "no-route unreachable" },
        { name: "Range", x: 3292, y: 3202, why: "cut short" },
    ]);
});

test("looming: an aggressive monster in view it would not fight, close and still aggressive to its level, is left before it attacks (owner 2026-12-21: players see their screens)", () => {
    const at = { index: 4, x: 100, y: 100 };
    const rat = { name: "Giant rat", id: 2510, index: 30, combatLevel: 26, interactingIndex: -1, options: ["Attack"], hitpoints: 25, x: 104, y: 100 };
    const aggressive = n => n.id === 2510;
    // Level 10: a level-26 rat is aggressive to it (10 <= 52) and too strong; it is 4 tiles away.
    assert.strictEqual(D.looming({ npcs: [rat], me: at, level: 10, aggressive })?.index, 30);
    // A passive monster (a guard) of the same level is no threat until it attacks.
    assert.strictEqual(D.looming({ npcs: [{ ...rat, id: 3010, name: "Guard" }], me: at, level: 10, aggressive }), null);
    // Above twice its level the game's aggression rule spares it; a monster it would fight is no reason to leave; nor one far off.
    assert.strictEqual(D.looming({ npcs: [{ ...rat, combatLevel: 4 }], me: at, level: 10, aggressive }), null);
    assert.strictEqual(D.looming({ npcs: [rat], me: at, level: 60, aggressive }), null);
    assert.strictEqual(D.looming({ npcs: [{ ...rat, x: 120 }], me: at, level: 10, aggressive }), null);
    // Already on it: that is threats(), not looming.
    assert.strictEqual(D.looming({ npcs: [{ ...rat, interactingIndex: 4 }], me: at, level: 10, aggressive }), null);
    // A must-be-here step with food stays, as when attacked (Danger.respond).
    assert.strictEqual(D.looming({ npcs: [rat], me: at, level: 10, aggressive, doing: "talk", food: 3 }), null);
});

test("the fight its quest asks for is not left before it began, unless it is nearly dead (live 2026-12-24: the Kendal, level 70, sixteen times)", () => {
    const kendal = { index: 9, name: "The Kendal", combatLevel: 70, x: 101, y: 100, options: ["Talk-to", "Attack"], hitpoints: 5 }, me = { index: 4, x: 100, y: 100 };
    const see = (hp, own) => D.looming({ npcs: [kendal], me, level: 126, hp, rules: { combat: true }, doing: "qh-npc", aggressive: () => true, own });
    assert.equal(see(0.36, () => true), null);
    assert.equal(see(0.2, () => true)?.index, 9);
    assert.equal(see(0.36, () => false)?.index, 9);
    assert.match(require("./fixtures/source.cjs").source(), /Danger\.looming\(\{[^\n]*own: n => Questing\.ownFight\(step, n\)/);
});

// Live 2026-12-25, Darkness of Hallowvale: level 126, all its health and no food, left Safalaan on the walls for a level-151 Vyrewatch
// Sentinel walking by, and went round the whole of Meiyerditch again, 30 times.
test("a talk is not left for what would need many hits to bring it down", () => {
    const sentinel = { index: 9, name: "Vyrewatch Sentinel", combatLevel: 151, x: 103, y: 100, options: ["Attack"], hitpoints: 150 };
    const see = (hitpoints, doing = "talk", hit = 20) => D.looming({ npcs: [sentinel], me: { index: 4, x: 100, y: 100, hitpoints }, level: 126, hp: hitpoints / 99, rules: { combat: true }, doing, aggressive: () => true, hitOf: () => hit });
    assert.equal(see(99), null);
    assert.equal(see(60)?.index, 9, "three hits from death it goes");
    assert.equal(see(99, "talk", 40)?.index, 9, "a hard hitter");
    assert.equal(see(99, "talk", null)?.index, 9, "nobody knows how hard it hits");
    assert.equal(see(99, "fish")?.index, 9, "fish are caught elsewhere too");
    assert.equal(D.respond({ attacker: { ...sentinel, maxHit: 20 }, level: 126, hp: 1, hitpoints: 99, rules: { combat: true }, doing: "talk" }), "ignore", "nor once it hits");
    // A quest's click on a thing is as short (A Night at the Theatre's skeleton among the Araxytes, left 20 times over, live 2026-12-25).
    for (const doing of ["qh-loc", "qh-use", "qh-take"]) assert.equal(see(99, doing), null, doing);
    assert.equal(see(60, "qh-loc")?.index, 9); assert.equal(see(99, "qh-walk")?.index, 9, "a walk is no click"); assert.equal(see(99, "qh-npc")?.index, 9, "nor is a fight");
    assert.match(require("./fixtures/source.cjs").source(), /const r = Danger\.respond\(\{ attacker, level: myLevel, hitpoints: sdk\.client\.read\.getPlayer\?\.\(\)\?\.hitpoints \?\? null, [^\n]*doing: Questing\.watchedAs\(step\)/);
});

test("the step watchdog leaves for a monster it sees coming (Danger.looming with the wiki's aggressive flag), not only once hit", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const aggressiveNpc = n => \{ try \{ return world\.monsters\(\{ npc: n\.id \?\? n\.name \}\)\.some\(m => m\.aggressive\)/);
    assert.match(src, /const seen = Danger\.looming\(\{ npcs, me, level: myLevel[^\n]*aggressive: aggressiveNpc \}\);\n\s+if \(seen && seen\.index !== casting\.target\) \{[\s\S]{0,300}danger\.flee = \{ \.\.\.seen, seen: true \}; continue;/);
    const W = require("../../../src/World.LivingPlayer.js");
    const world = W.of(fakeSdk({ monsters: q => q.npc === 2510 ? [{ id: 2510, aggressive: true }] : [] }));
    assert.strictEqual(world.monsters({ npc: 2510 })[0].aggressive, true);
    assert.match(D.describe({ name: "Giant rat", combatLevel: 26, seen: true }, { x: 1, y: 2 }, "left"), /^Giant rat \(level 26\) came near it at 1,2/);
});

// Repair brief F3 and F4.
const MIN = 60000, tile = { x: 3100, y: 9800, z: 0 };
test("F3: Death's Office keeps the death tile, the killer and the time, on a failed exit and after a good one", () => {
    const now = 1e12, grave = { ...tile, killer: 27, at: now - 2 * MIN }, life = { grave, lastAt: { x: 3222, y: 3218, z: 0 } };
    const step = D.deathStep(life);
    assert.deepStrictEqual([step.do, step.from, step.grave.x], ["recover", "death", 3100]);
    for (const left of [false, true]) assert.deepStrictEqual(JSON.parse(JSON.stringify(D.graveAfter(life, { step, left, grave: step.grave }, now))), grave, "left " + left);
    // Out again it is still too dangerous to go back to, for a combat 5; a strong one goes.
    const bank = { do: "bank", items: ["Logs"] };
    assert.strictEqual(D.graveFirst(bank, life.grave, { now, level: 5 }), bank);
    assert.strictEqual(D.graveFirst(bank, life.grave, { now, level: 40 }).from, "grave");
    // No grave noted (it died before this note began): where it last stood, only once it is out.
    const bare = { lastAt: { x: 3222, y: 3218, z: 0 } }, first = D.deathStep(bare);
    assert.deepStrictEqual(first.grave, bare.lastAt);
    assert.strictEqual(D.graveAfter(bare, { step: first, left: false, grave: first.grave }, now), null);
    assert.deepStrictEqual(D.graveAfter(bare, { step: first, left: true, grave: first.grave }, now), { ...bare.lastAt, killer: null, at: now });
    // A new death replaces the old grave; a looted one is gone; one whose time ran out is forgotten.
    assert.deepStrictEqual(D.graveAfter(life, { step: { do: "fight" }, died: { x: 1, y: 2, z: 0 }, graveKept: true, killer: { level: 9 } }, now), { x: 1, y: 2, z: 0, killer: 9, at: now });
    assert.strictEqual(D.graveAfter(life, { step: { do: "recover", from: "grave" }, graveDone: true }, now), null);
    assert.strictEqual(D.graveAfter(life, { step: { do: "fish" } }, grave.at + D.GRAVE_MS + 1), null);
    assert.deepStrictEqual(D.graveAfter(life, { step: { do: "fish" } }, now), grave);
});

test("F4: a safe active grave comes before routine banking, dropping and selling; expiry, danger and a scene still count", () => {
    const now = 1e12, grave = { ...tile, killer: 4, at: now - MIN }, at = (step, over = {}) => D.graveFirst(step, grave, { now, level: 40, ...over });
    for (const what of ["bank", "drop", "sell", "fish", "idle"]) {
        const got = at({ do: what, items: ["Logs"] });
        assert.deepStrictEqual([got.do, got.from, got.tile.x], ["recover", "grave", 3100], what);
    }
    for (const keep of [{ do: "flee" }, { do: "recover", from: "death" }]) assert.strictEqual(at(keep), keep, keep.do + " is not put aside");
    const bank = { do: "bank", items: ["Logs"] };
    assert.strictEqual(at(bank, { now: grave.at + D.GRAVE_MS }), bank, "expired");
    assert.strictEqual(at(bank, { level: -2 }), bank, "too strong a killer");
    assert.strictEqual(at(bank, { instance: true }), bank, "in a scene");
    // A full bag could take nothing out of the stone: it makes room first, then goes.
    assert.strictEqual(at(bank, { free: 0 }), bank);
    assert.strictEqual(at({ do: "fish" }, { free: 0 }).do, "recover", "nothing planned makes room: it goes and pays or loots what it can");
    assert.strictEqual(D.graveFirst(bank, null, { now, level: 40 }), bank);
});

// Live 2026-12-22: level-3 accounts were sent from Lumbridge to the Gnome Stronghold for a diary lap, over White Wolf Mountain. They died there,
// and as the last thing seen attacking was a level-5 Highwayman by Port Sarim, went straight back for the grave and died again.
test("a long way past monsters far above its level is refused before it sets off; passing one is not", () => {
    const D = require("../../../src/Danger.LivingPlayer.js"), W = require("../../../src/World.LivingPlayer.js");
    const spawns = { "white wolf": [{ x: 2850, y: 3480, z: 0 }, { x: 2850, y: 3495, z: 0 }], scorpion: [{ x: 3300, y: 3300, z: 0 }], guard: [{ x: 2965, y: 3390, z: 0 }] };
    const LEVEL = { "white wolf": 25, scorpion: 14, guard: 21 };
    const world = W.of(fakeSdk({ npcClusterKeys: () => Object.keys(spawns), monsters: ({ npc }) => [{ combatLevel: LEVEL[npc], aggressive: npc !== "guard" }],
        npcClusters: (kind, keys, near) => near.z !== 0 ? [] : keys.flatMap(k => kind === "attackableNames" ? spawns[k] ?? [] : Object.keys(LEVEL).filter(n => String(LEVEL[n]) === k).flatMap(n => spawns[n])) }), {});
    const way = (x, from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ x, y: from + i, z: 0 }));
    const check = (tiles, level) => D.deadlyWay(tiles, { level, hunted: world.hunted });
    assert.deepStrictEqual(check(way(2850, 3400, 3520), 3), { x: 2850, y: 3476, z: 0 });
    assert.strictEqual(check(way(3300, 3250, 3350), 3), null, "one scorpion is run past");
    assert.strictEqual(check(way(2965, 3340, 3440), 3), null, "a guard minds its own business");
    assert.strictEqual(check(way(2850, 3400, 3520), 30), null, "a level-30 is not so far below them");
    assert.strictEqual(check([], 3), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Danger\.deadlyWay\([^\n]*\n\s+if \(deadly\) return "failed: danger on the way \(/);
});

// Live 2026-12-23: 17 of 43 deaths of new accounts were on White Wolf Mountain. Sent round its pack by two tiles, the last stretch (34 tiles) over
// the mountain was under the 60 a walk is checked from.
test("what is left of a walk after a detour is checked however short, unless it stands among them already", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const near = at => at.x >= 2845 && at.x <= 2870;
    const ask = (from, to, depth) => D.checksWay(from, to, { depth, hunted: near, level: 3 });
    assert.strictEqual(ask({ x: 2874, y: 3425 }, { x: 2840, y: 3433 }, 2), true, "round the pack, 34 tiles to go");
    assert.strictEqual(ask({ x: 2874, y: 3425 }, { x: 2840, y: 3433 }, 0), false, "a short walk is watched, not planned");
    assert.strictEqual(ask({ x: 3000, y: 3425 }, { x: 2840, y: 3433 }, 0), true);
    assert.strictEqual(ask({ x: 2860, y: 3425 }, { x: 2840, y: 3433 }, 1), false, "among them already: out of there is always allowed");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Danger\.checksWay\(at, tile, \{ depth, level: [^\n]+hunted: world\.hunted \}\)/);
});

// Live 2026-12-23, 120 new accounts: Falador and Varrock Palace were "monsters far above its level", their level-22 Guards sharing a name and a
// level with a quest's aggressive one; most activities on hold were for that.
test("only the spawns that attack on sight themselves hunt it, where the SDK tells them apart", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const rows = { 22: [{ x: 3000, y: 3300, z: 0 }], 25: [{ x: 2850, y: 3480, z: 0 }], 3: [{ x: 3200, y: 3200, z: 0 }] };
    const old = fakeSdk({ monsters: () => [{ combatLevel: 22, aggressive: true }] });
    const world = W.of(fakeSdk({ ...old, npcClusterKeys: kind => (kind === "hunters" ? Object.keys(rows) : ["guard"]),
        npcClusters: (kind, keys, near) => near.z !== 0 ? [] : kind === "hunters" ? keys.flatMap(k => rows[k] ?? []) : [{ x: 2956, y: 3382, z: 0 }] }), {});
    const at = (x, y, level, min) => world.hunted({ x, y, z: 0 }, level, 5, min);
    assert.strictEqual(at(2956, 3382, 3, 18), false, "Falador's guards");
    assert.strictEqual(at(3000, 3300, 3, 18), true);
    assert.strictEqual(at(2850, 3480, 51, 18), false, "more than twice its level: ignored");
    assert.strictEqual(at(3200, 3200, 3, 18), false, "below what was asked");
    // An SDK without the kind: by name and level, as before.
    const before = W.of(fakeSdk({ ...old, npcClusterKeys: kind => { if (kind === "hunters") throw new Error("No NPC cluster kind"); return ["guard"]; }, npcClusters: (kind, keys, near) => near.z ? [] : [{ x: 2956, y: 3382, z: 0 }] }), {});
    assert.strictEqual(before.hunted({ x: 2956, y: 3382, z: 0 }, 3, 5, 18), true);
});

// Live 2026-12-26, 200 new accounts: the build had no "hunters" kind, and Falador's Guards shut the way to most trees again.
test("an SDK without the hunters kind: the spawns of the aggressive monsters' own ids", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const facts = { guard: [{ id: 10, combatLevel: 22, aggressive: false }, { id: 11, combatLevel: 22, aggressive: true }], "white wolf": [{ id: 12, combatLevel: 25, aggressive: true }], "quest boss": [{ id: 13, combatLevel: 30, aggressive: true }] };
    const ids = { 10: [{ x: 2956, y: 3382, z: 0, count: 5 }], 11: [{ x: 3000, y: 3300, z: 0, count: 1 }], 12: [{ x: 2850, y: 3480, z: 0, count: 4 }], 13: [{ x: 3100, y: 3100, z: 0, count: 3 }] };
    const names = { guard: [{ x: 2956, y: 3382, z: 0 }, { x: 3000, y: 3300, z: 0 }], "white wolf": [{ x: 2850, y: 3480, z: 0 }] };
    const world = W.of(fakeSdk({ monsters: ({ npc }) => facts[npc] ?? [],
        npcClusterKeys: kind => { if (kind === "hunters") throw new Error("No NPC cluster kind"); return Object.keys(facts); },
        npcClusters: (kind, keys, at) => at.z !== 0 ? [] : keys.flatMap(k => (kind === "ids" ? ids : kind === "attackableNames" ? names : {})[k] ?? []) }), {});
    const at = (x, y) => world.hunted({ x, y, z: 0 }, 3, 5, 18);
    assert.strictEqual(at(2956, 3382), false, "Falador's guards");
    assert.strictEqual(at(3000, 3300), true, "the aggressive one of the same name and level");
    assert.strictEqual(at(2850, 3480), true);
    assert.strictEqual(at(3100, 3100), false, "a form no fresh account sees");
    assert.deepStrictEqual(world.packs(3).map(p => [p.x, p.y]), [[2850, 3480]], "and where they live in packs");
});

test("what killed it is what was there, not the last thing that attacked it somewhere else", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const died = { x: 2848, y: 3474, z: 0 }, wolves = { hunted: (at, level, r, min) => at.x === 2848 && min <= 25, level: 3 };
    const highwayman = { name: "Highwayman", level: 5, at: { x: 3009, y: 3281, z: 0 } };
    const killer = D.killerOf(highwayman, died, wolves);
    assert.deepStrictEqual(killer, { name: null, level: 9 }, "something at least 6 levels above it lives there");
    const grave = { ...died, killer: killer.level, at: 0 };
    assert.strictEqual(D.graveFirst({ do: "lap" }, grave, { now: 1000, level: 3 }).do, "lap", "the grave is left");
    assert.deepStrictEqual(D.killerOf({ name: "White wolf", level: 25, at: { x: 2850, y: 3470, z: 0 } }, died, wolves), { name: "White wolf", level: 25 });
    assert.strictEqual(D.killerOf(highwayman, { x: 3100, y: 3400, z: 0 }, wolves), null, "nothing known there: unknown");
    assert.strictEqual(D.killerOf(null, null, wolves), null);
});

// Live 2026-12-22: on Draynor's rooftops and in the Entrana dungeon no bank has a way there; each one tried was remembered as unreachable, and
// back on the ground beside Lumbridge there was "no bank known nearby" (Fresh 17, Q08a, Q12a).
// Live 2026-12-25 (Fossil Island, Weiss, Baba Yaga's house): the eight nearest as the crow flies are caves and islands with no way there, each
// answered at once; the bank a boat goes to was the next one, and it "knew no bank".
test("the nearest banks are all cut off: it goes on to the first one with a way there", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const world = { sites: () => Array.from({ length: 30 }, (_, i) => ({ name: "Bank booth", x: 3000 + i * 20, y: 3255, z: 0 })), npcsOffering: () => [] }, here = { x: 2990, y: 3255, z: 0 };
    const missed = [], asked = [];
    const bank = await nearestBank(world, async x => { asked.push(x); return x < 3400 ? { result: "no-route" } : { result: "planned", legs: [], cost: 700 }; }, here, { now: 0, missed });
    assert.strictEqual(bank?.x, 3400);
    assert.ok(asked.length < 30, "and not every bank there is once one is found");
    assert.ok(missed.length > 0, "those with no way there are remembered");
});

test("where no bank at all can be reached, it is the place that is closed off: no bank is remembered as unreachable", async () => {
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const sites = [{ name: "Bank booth", x: 3208, y: 3221, z: 2 }, { name: "Bank booth", x: 3092, y: 3243, z: 0 }, { name: "Bank booth", x: 3253, y: 3420, z: 0 }];
    const world = { sites: () => sites, npcsOffering: () => [] }, here = { x: 3094, y: 3255, z: 3 };
    for (const answer of ["no-route", "needs-requirements"]) {
        const missed = [];
        assert.strictEqual(await nearestBank(world, async () => ({ result: answer }), here, { now: 0, missed }), null);
        assert.deepStrictEqual([...missed], [], answer);
    }
    // With more banks than it searches at once: none of eight has a way, so it is shut in (stranded, not "more to look at"); eight that
    // want something it lacks are remembered, so the next search goes on past them.
    const many = { sites: () => Array.from({ length: 12 }, (_, i) => ({ name: "Bank booth", x: 3000 + i * 20, y: 3255, z: 0 })), npcsOffering: () => [] };
    const shut = [], gated = [];
    await nearestBank(many, async () => ({ result: "no-route" }), here, { now: 0, missed: shut });
    await nearestBank(many, async () => ({ result: "needs-requirements" }), here, { now: 0, missed: gated });
    assert.deepStrictEqual([shut.length, shut.more, gated.length, gated.more], [0, undefined, 8, 4]);
    // One of them reached: those with no way there are out, as before.
    const missed = [];
    assert.strictEqual((await nearestBank(world, async x => (x === 3092 ? { result: "no-route" } : { result: "planned", legs: [], cost: 40 }), here, { now: 0, missed })).x, 3208);
    assert.ok(missed.some(k => /^bank:/.test(k)));
});

test("a quest leads back to where it died: refused only for what is far too strong, or after dying there again and again (Lost City's Tree Spirit, 2026-12-23)", () => {
    const refuses = D.refuses, spirit = { level: null, died: true, count: 1 };
    assert.equal(refuses(spirit, { level: 126, step: { do: "qh-loc" } }), false, "the tree is where the quest goes on");
    assert.equal(refuses({ ...spirit, count: 3 }, { level: 126, step: { do: "qh-loc" } }), true);
    assert.equal(refuses(spirit, { level: 126, step: { do: "fight" } }), true, "nothing leads it there: another place");
    assert.equal(refuses({ level: 101, died: true, count: 1 }, { level: 40, step: { do: "qh-loc" } }), true, "far too strong");
    assert.equal(refuses({ level: 92, died: false, count: 5 }, { level: 126, step: { do: "qh-walk" } }), false);
    // Scrambled!: a red dragon came at it on the way in, and the only way out goes past it (live 2026-12-23: two bots shut in the cave).
    const dragon = { name: "red dragon", level: 152, died: false, count: 1 };
    assert.equal(refuses(dragon, { level: 126, step: { do: "qh-loc" } }), false, "it only came at it: past it for the quest");
    assert.equal(refuses({ ...dragon, died: true }, { level: 126, step: { do: "qh-loc" } }), true, "it killed it");
    assert.equal(refuses(dragon, { level: 126, step: { do: "mine" } }), true, "nothing leads it there");
    assert.equal(refuses(dragon, { level: 70, step: { do: "qh-loc" } }), true, "more than twice its level");
});

// Live 23 Dec 2026, 120 new accounts: a level-3 character left the bank, the shop and the tree for a level-3 Giant rat, and walked eight
// minutes to Nurmof to turn back from a level-6 one before it clicked Trade.
test("a new character fights a Giant rat of its own level, and finishes an errand's few clicks beside something only a little stronger", () => {
    const rat = { index: 9, id: 2855, name: "Giant rat", combatLevel: 3, x: 101, y: 100, options: ["Attack"], hitpoints: 5 }, me = { index: 4, x: 100, y: 100 };
    const ask = (combatLevel, extra = {}) => D.respond({ attacker: { ...rat, combatLevel }, level: 3, hp: 1, rules: { combat: true }, doing: "gather", ...extra });
    assert.strictEqual(ask(3), "fight");
    assert.strictEqual(ask(3, { persona: { bravery: 10 } }), "fight", "a timid one too: it hits for one");
    assert.strictEqual(ask(3, { hp: 0.4 }), "flee", "not when hurt");
    assert.strictEqual(ask(6), "flee", "a stronger one still drives it off its tree");
    for (const doing of ["buy", "sell", "browse", "bank", "withdraw"]) {
        assert.strictEqual(ask(6, { doing }), "ignore", doing);
        assert.strictEqual(ask(6, { doing, hp: 0.4 }), "flee", doing + ", hurt");
        assert.strictEqual(ask(26, { doing }), "flee", doing + ", far too strong");
        assert.strictEqual(ask(6, { doing, rules: { combat: true, fleeWhenAttacked: true } }), "flee", "a hardcore account still leaves");
        assert.strictEqual(D.looming({ npcs: [{ ...rat, combatLevel: 6 }], me, level: 3, doing, rules: { combat: true }, aggressive: () => true }), null, doing);
    }
});

// Live 23 Dec 2026: 14 of 120 left Lumbridge Swamp's net spots for a level-6 Giant rat walking by, ten loaves of bread in the bag.
test("with food in the bag and its health up it stands its ground against something only a little stronger; a timid one still goes", () => {
    const ask = (combatLevel, extra = {}) => D.respond({ attacker: { combatLevel }, level: 3, hp: 1, rules: { combat: true }, doing: "fish", food: 10, ...extra });
    assert.strictEqual(ask(6), "fight");
    assert.strictEqual(ask(6, { food: 0 }), "flee");
    assert.strictEqual(ask(6, { hp: 0.4 }), "flee");
    assert.strictEqual(ask(9), "flee", "far too strong");
    assert.strictEqual(ask(6, { persona: { bravery: 20 } }), "flee");
    assert.strictEqual(ask(6, { rules: { combat: false } }), "flee");
});

test("at the bank's counter it does its few clicks, whatever followed it there (23 Dec: 40 withdrawals ended at the booth, \"leaving: Giant bat\")", () => {
    const at = { x: 3208, y: 3221, z: 2 }, ask = (combatLevel, extra = {}) => D.respond({ attacker: { combatLevel }, level: 3, hp: 1, rules: { combat: true }, doing: "withdraw", atBank: true, ...extra });
    for (const doing of ["bank", "withdraw"]) {
        assert.strictEqual(ask(26, { doing }), "ignore", doing + ", far too strong");
        assert.strictEqual(ask(6, { doing, hp: 0.3 }), "ignore", doing + ", hurt: its food is in there");
    }
    assert.strictEqual(ask(26, { hp: 0.4 }), "flee", "hurt and far too strong");
    assert.strictEqual(ask(6, { hp: 0.2 }), "flee", "nearly dead");
    assert.strictEqual(ask(6, { rules: { fleeWhenAttacked: true } }), "flee", "a hardcore account still leaves");
    assert.strictEqual(ask(26, { doing: "gather" }), "flee", "only for the bank");
    assert.strictEqual(ask(26, { atBank: false }), "flee", "only at the counter");
    assert.strictEqual(D.looming({ npcs: [{ index: 9, combatLevel: 26, x: 3210, y: 3221, options: ["Attack"], hitpoints: 5 }], me: { index: 4, ...at }, level: 3, doing: "withdraw", atBank: true, rules: { combat: true }, aggressive: () => true }), null);
    // At the counter: the bank it walked to, on its floor, a few tiles off.
    assert.strictEqual(D.atCounter({ x: 3209, y: 3219, z: 2 }, at), true);
    assert.strictEqual(D.atCounter({ x: 3209, y: 3219, z: 0 }, at), false);
    assert.strictEqual(D.atCounter({ x: 3218, y: 3219, z: 2 }, at), false);
    assert.strictEqual(D.atCounter({ x: 3209, y: 3219, z: 2 }, null), false);
    // What it was leaving on the way is judged again at the counter, before the click, and the watcher goes on.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(danger\.flee && atItsBank\(\)\) \{[\s\S]{0,300}atBank: true \}\) === "ignore"\) danger\.flee = null;\s+\}\s+const opened = /);
    assert.match(src, /if \(danger\.flee\) continue;/);
});

test("what hits for one is fought, whatever its level says (23 Dec: 50 loads of ore left to a level-6 Giant rat, a Mugger or a Highwayman)", () => {
    const rat = { index: 9, name: "Giant rat", combatLevel: 6, maxHit: 1, x: 101, y: 100, options: ["Attack"], hitpoints: 10 }, me = { index: 4, x: 100, y: 100 };
    const ask = (extra = {}, attacker = rat) => D.respond({ attacker, level: 3, hp: 1, rules: { combat: true }, doing: "gather", ...extra });
    assert.strictEqual(ask(), "fight");
    assert.strictEqual(ask({ persona: { bravery: 10 } }), "fight");
    assert.strictEqual(ask({ hp: 0.4 }), "flee", "not when hurt");
    assert.strictEqual(ask({ rules: { combat: false } }), "flee", "an account that does not fight");
    assert.strictEqual(ask({}, { ...rat, maxHit: 2 }), "flee");
    assert.strictEqual(ask({}, { ...rat, maxHit: null }), "flee", "unknown: by its level");
    assert.strictEqual(ask({}, { ...rat, combatLevel: 28 }), "flee", "a Flesh Crawler hits for one too, but outlasts it");
    const see = hitOf => D.looming({ npcs: [{ ...rat, maxHit: undefined }], me, level: 3, rules: { combat: true }, doing: "gather", aggressive: () => true, hitOf });
    assert.strictEqual(see(() => 1), null);
    assert.strictEqual(see(() => 3)?.index, 9);
});

test("a danger left far behind is over: the rest of the trip goes on (23 Dec: a Highwayman at Draynor, and 22 bots would not answer the Stronghold's gate seven minutes later)", () => {
    const fled = { x: 3013, y: 3275, z: 0 };
    assert.strictEqual(D.leftBehind(fled, { x: 2462, y: 3382, z: 0 }, []), true);
    assert.strictEqual(D.leftBehind(fled, { x: 3020, y: 3275, z: 0 }, []), false, "still near");
    assert.strictEqual(D.leftBehind(fled, { x: 2462, y: 3382, z: 0 }, [{ index: 1 }]), false, "something is on it now");
    assert.strictEqual(D.leftBehind(null, { x: 2462, y: 3382, z: 0 }, []), false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(danger\.flee && Danger\.leftBehind\(danger\.fleeAt, [^\n]*danger\.flee = null;/);
});

// Live 2026-12-23: 16 of 16 level-3 accounts bound for Varrock's south-east copper walked into the level-20 dark wizards south of the city, 68
// tiles short of it: only a monster that had attacked before was walked around.
test("a pack far above its level that the map shows is walked around before it ever attacked; never a reason to refuse", () => {
    const D = require("../../../src/Danger.LivingPlayer.js"), W = require("../../../src/World.LivingPlayer.js");
    const rows = { 20: [{ x: 3227, y: 3369, z: 0, count: 5 }], 25: [{ x: 3100, y: 3300, z: 0, count: 1 }], 14: [{ x: 3300, y: 3300, z: 0, count: 9 }] };
    const world = W.of(fakeSdk({ npcClusterKeys: kind => (kind === "hunters" ? Object.keys(rows) : []), npcClusters: (kind, keys, near) => near.z === 0 && kind === "hunters" ? keys.flatMap(k => rows[k] ?? []) : [] }), {});
    assert.deepStrictEqual(world.packs(3).map(p => [p.x, p.y]), [[3227, 3369]], "not one alone, nor what is little above it");
    assert.deepStrictEqual(world.packs(41), [], "more than twice their level: they leave it alone");
    const [pack] = D.mapped(world.packs(3));
    const from = { x: 3185, y: 3369, z: 0 }, to = { x: 3282, y: 3369, z: 0 };
    assert.ok(D.nearWay(from, to, [pack]));
    assert.ok(D.onRoute([{ x: 3214, y: 3369, z: 0 }], [pack]), "where they attacked");
    assert.ok(D.detours(from, to, pack).every(t => !D.onRoute([t], [pack])));
    assert.strictEqual(D.refuses(pack, { level: 3 }), false);
    assert.strictEqual(D.refuses({ level: 40, name: "x" }, { level: 3 }), true, "a remembered one still is");
    // An SDK without the kind knows no packs.
    assert.deepStrictEqual(W.of(fakeSdk({ npcClusterKeys: () => { throw new Error("No NPC cluster kind"); } }), {}).packs(3), []);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const packs = [^\n]*DEADLY_BELOW[^\n]*Danger\.mapped\(world\.packs\?\.\(mine\)/);
    assert.match(src, /Danger\.onRoute\(route, met\) \?\? Danger\.onRoute\(route, packs\)/, "a remembered danger is judged first");
});

test("no way straight off: it runs to ground it can stand on, the farthest from what attacks it (Holy Grail's bridge, wave 32)", async () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    // The Titan's bank: a strip of ground running east, water all round, the Titan at its west end.
    const land = t => t.y >= 4720 && t.y <= 4724 && t.x >= 2792 && t.x <= 2806;
    const here = { x: 2792, y: 4722, z: 0 }, titan = { x: 2791, y: 4722 }, first = { x: 2812, y: 4742, z: 0 };
    const play = async open => {
        const tried = [];
        const walk = async t => { tried.push(t); return open(t) ? "ok" : "failed: No route from here"; };
        return { walk: await D.runFrom({ first, here, attacker: titan, blocked: t => !land(t), walk }), tried };
    };
    const fled = await play(land);
    assert.strictEqual(fled.walk, "ok");
    assert.deepStrictEqual([fled.tried[0], fled.tried.length, fled.tried[1].x], [first, 2, 2806]);
    // The first way open: no other is tried. None open, and it says so after a few.
    assert.strictEqual((await play(() => true)).tried.length, 1);
    const shut = await play(() => false);
    assert.match(shut.walk, /^failed: No route/);
    assert.ok(shut.tried.length > 1 && shut.tried.length <= 4, String(shut.tried.length));
    // Stopped for another reason: that stands.
    const held = []; await D.runFrom(fakeSdk({ first, here, attacker: titan, blocked: t => !land(t), walk: async t => { held.push(t); return "failed: danger there"; } }));
    assert.strictEqual(held.length, 1);
});

test("it died in a quest's own copy of a place: its things are at the door it went in by, and what it wore goes on again (A Kingdom Divided's Judge, live 2026-12-24)", async () => {
    const now = 1e12, portal = { x: 1823, y: 3689, z: 0 }, pier = { x: 1676, y: 5920, z: 0 }, judge = { x: 8238, y: 1856, z: 0 };
    assert.deepStrictEqual(D.died(["Oh dear, you are dead!", "Some of your items have been added to your previous gravestone."]), { kept: true, merged: true });
    const said = ["Oh dear, you are dead!"]; let ticks = 0;
    await D.graveSaid(fakeSdk({ waitForTicks: async () => { if (++ticks === 3) said.push("Some of your dropped items are being held in a gravestone, near where you died."); } }), () => said);
    assert.strictEqual(ticks, 3, "the stone's line comes later");
    // In by the portal, a scene that moves it on: the door is still the portal.
    let door = D.doorAfter({}, { stood: portal, jumped: pier });
    door = D.doorAfter({ door }, { stood: { ...pier, x: pier.x + 3 }, jumped: { x: 1680, y: 5925, z: 0 } });
    assert.deepStrictEqual([door.x, door.y], [1823, 3689]);
    assert.strictEqual(D.doorAfter({ door }, { stood: { x: 1680, y: 5925, z: 0 }, jumped: { x: 3222, y: 3218, z: 0 }, died: judge }), door, "a death goes in nowhere");
    const at = D.graveAfter({ door }, { step: { do: "qh-npc" }, died: judge, graveKept: true, killer: { level: 168 } }, now);
    assert.deepStrictEqual(at, { ...portal, killer: null, at: now });
    assert.strictEqual(D.graveFirst({ do: "withdraw" }, at, { now, level: 126 }).do, "recover");
    assert.strictEqual(D.graveAfter({}, { step: { do: "qh-npc" }, died: judge, graveKept: true, killer: null }, now), null, "no door known: nowhere to walk to");
    // Added to the stone that stands already: still there, for another 15 minutes.
    const old = { ...portal, killer: null, at: now - 60000 };
    assert.deepStrictEqual(D.graveAfter({ grave: old }, { step: { do: "qh-npc" }, died: { x: 3000, y: 3000, z: 0 }, graveKept: true, graveMerged: true, killer: { level: 9 } }, now), { ...old, at: now });
    // A stone in view is its own (nobody else is shown it).
    const grave = { name: "Grave", options: ["Check", "Loot"], x: 1822, y: 3688, z: 0 };
    assert.deepStrictEqual(D.graveInView([{ name: "Grave", options: [], x: 1, y: 1 }, grave], null, now), { x: 1822, y: 3688, z: 0, killer: null, at: now });
    assert.strictEqual(D.graveInView([], old, now), old);

    const kit = ["Abyssal whip", "Fire cape"];
    assert.deepStrictEqual(D.wearAfter({ wornLast: kit }, { died: judge }, [], now), { names: kit, at: now });
    assert.strictEqual(D.wearAfter({ wornLast: kit }, {}, kit, now), null);
    const owed = { names: kit, at: now };
    assert.deepStrictEqual(D.wearAfter({ wear: owed }, {}, ["Fire cape"], now + 1000), { names: ["Abyssal whip"], at: now });
    assert.strictEqual(D.wearAfter({ wear: owed }, {}, kit, now + 1000), null);
    assert.strictEqual(D.wearAfter({ wear: owed }, {}, [], now + D.GRAVE_MS + 1), null, "the stone is gone by now");
    const put = [], actions = fakeSdk({ equipItem: async re => { put.push(bag.find(i => re.test(i.name)).name); return { success: true }; } });
    const bag = [{ name: "Abyssal whip" }, { name: "Shark" }];
    assert.deepStrictEqual(await D.wearAgain({ sdk: fakeSdk({ getInventory: () => bag }), actions, wear: owed }), ["Abyssal whip"]);
    assert.deepStrictEqual(put, ["Abyssal whip"]);
    assert.strictEqual(await D.wearAgain({ sdk: fakeSdk({ getInventory: () => bag }), actions, wear: owed, text: "UNEQUIP ALL COMBAT GEAR and enter the camp." }), null);
    assert.strictEqual(await D.wearAgain({ sdk: fakeSdk({ getInventory: () => bag }), actions, wear: null }), null);
});

// Live 2026-12-25 (aq3, Hopespear's Will): "Your inventory is too full" at its own stone every 30 seconds for good, its armour unworn in the bag beside twelve sharks, in a crypt with no bank.
test("a full bag at its gravestone: what it can wear goes on, else spare food is dropped, so the stone can give its things back", async () => {
    const client = (names, worn = []) => { let bag = names.map((name, slot) => ({ name, slot, options: name === "Shark" ? ["Eat", "Drop"] : /whip|spear/i.test(name) ? ["Wield", "Drop"] : /plate|boots/i.test(name) ? ["Wear", "Drop"] : ["Drop"] }));
        const did = []; const take = i => { bag = bag.filter(b => b !== i); };
        return { did, size: () => bag.length, sdk: fakeSdk({ getInventory: () => bag, getEquipment: () => worn, waitForTicks: async () => {} , useItem: (slot, option) => { const i = bag.find(b => b.slot === slot); did.push(option + " " + i.name); take(i); } }),
            actions: { equipItem: async re => { const i = bag.find(b => re.test(b.name)); did.push("on " + i.name); take(i); worn.push(i); return { success: true }; } } }; };
    const sharks = Array(20).fill("Shark"), fill = (n, name = "Rune essence") => Array(n).fill(name);

    const bare = client(["Bandos chestplate", "Dragon boots", "Abyssal whip", ...sharks, ...fill(5)]);
    assert.equal(await D.graveRoom(bare), 3);
    assert.deepStrictEqual(bare.did, ["on Bandos chestplate", "on Dragon boots", "on Abyssal whip"], "worn: room made, no food lost");

    const dressed = client(["Dragon boots", ...sharks, ...fill(7)], [{ name: "Dragon spear", slot: 3 }]);
    assert.equal(await D.graveRoom(dressed), 10);
    assert.deepStrictEqual([...new Set(dressed.did)], ["Drop Shark"], "ten at most a visit, its gear left as it is");

    const few = client([...fill(6, "Shark"), ...fill(22)], [{ name: "Dragon spear", slot: 3 }]);
    assert.equal(await D.graveRoom(few), 2, "four pieces of food are kept");
    assert.equal(await D.graveRoom(client(fill(28), [{ name: "Dragon spear", slot: 3 }])), 0, "nothing to spare");
    const room = client(fill(27)); assert.equal(await D.graveRoom(room), 0); assert.deepStrictEqual(room.did, [], "there is room already");
});

// Live 2026-12-24: its grave lay in a room the quest itself opens (The Final Dawn's guarded door), and it asked for a way there for a quarter of an hour.
test("a grave with no way to it twice waits while it goes on, and is asked for again later", () => {
    const now = 1e6, life = { grave: { x: 1717, y: 9706, z: 0, killer: null, at: now } }, quest = { do: "qh-loc", quest: "the_final_dawn" };
    const no = { step: { do: "recover", from: "grave" }, walk: "failed: No route from (1706, 9706, 0) to (1717, 9706, 0)" };
    const once = D.graveAfter(life, no, now), twice = D.graveAfter({ grave: once }, no, now);
    assert.strictEqual(D.graveFirst(quest, once, { now }).do, "recover");
    assert.strictEqual(D.graveFirst(quest, twice, { now }), quest);
    assert.strictEqual(D.graveFirst(quest, twice, { now: now + 3 * 60000 }).do, "recover");
    assert.deepStrictEqual(D.graveAfter(life, { ...no, walk: "partway" }, now), life.grave, "any other walk is tried again as ever");
});

// Live 2026-12-24: four of four came back to Elvarg's lair with their armour in the bag. They had died while running off after the step,
// which was past the step's own check for a death: no grave noted, and nothing to put on again.
test("a death while it runs off is seen by the step's check for one, with the tile it fell on", () => {
    const src = require("./fixtures/source.cjs").source().replace(/\r\n/g, "\n"), flee = src.indexOf("const seen = sdk.client.read.getNearbyNpc?.(danger.flee.index) ?? danger.flee;"), check = src.indexOf("const death = Danger.died("), over = src.indexOf("    settled = true;");
    assert.ok(flee > 0 && flee < over && over < check, "runs off, then the check");
    assert.match(src, /while \(!settled && session\.over\?\.done !== true && Date\.now\(\) < sessionEnd0\) \{\s+const me = sdk\.client\.read\.getPlayer/, "its tile is followed until then");
    assert.match(src, /if \(danger\.flee && !Danger\.died\(/, "the dead do not run");
    const worn = ["Bandos chestplate"], after = D.wearAfter({ wornLast: worn }, { died: { x: 2847, y: 9635, z: 0 } }, [], 5);
    assert.deepEqual(after, { names: worn, at: 5 });
});

test("a quest's talk is had though a dangerous one is near, until it attacks (live 2026-12-25: Boulder in Weiss, eighty times left for Mother)", () => {
    const Questing = require("../../../src/Questing.LivingPlayer.js");
    const mother = { index: 9, name: "Mother", combatLevel: 198, x: 104, y: 100, options: ["Talk-to", "Attack"], hitpoints: 10 }, me = { index: 4, x: 100, y: 100 };
    const step = { do: "qh-npc", option: "Talk-to", why: "Talk to Boulder in Weiss. Be prepared to fight." };
    const see = (s, food) => D.looming({ npcs: [mother], me, level: 126, rules: { combat: true }, doing: Questing.watchedAs(s), food, aggressive: () => true });
    assert.equal(see(step, 5), null);
    assert.equal(see(step, 0)?.index, 9, "with nothing to eat it still leaves");
    assert.equal(see({ ...step, option: "Attack" }, 5)?.index, 9);
    assert.equal(see({ ...step, do: "qh-loc" }, 5)?.index, 9);
    assert.match(require("./fixtures/source.cjs").source(), /Danger\.looming\(\{[^\n]*doing: Questing\.watchedAs\(step\)/);
});

test("who died of thirst was killed by no monster: the place is not one to keep away from (Enakhra's Lament, live 2026-12-25: \"something killed it near 3192,2927\", its quarry shut for hours)", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const dry = "You start dying of thirst while you're in the desert.", dead = "Oh dear, you are dead!";
    assert.equal(D.diedOfThirst([dry, dry, dead].map(text => ({ text })), null), true);
    assert.equal(D.diedOfThirst([dry, dead].map(text => ({ text })), { name: "Bandit", level: 57 }), false, "a bandit did it");
    assert.equal(D.diedOfThirst([dead].map(text => ({ text })), null), false);
    const at = { x: 3192, y: 2927, z: 0 };
    assert.deepEqual(D.rememberAfter([], { died: at, killer: null, thirst: true }, 5), []);
    assert.equal(D.rememberAfter([], { died: at, killer: null }, 5).length, 1);
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /if \(death && result\.died && !result\.thirst\) places = /);
});

// Live 26 Dec, In Search of Knowledge: one death to nobody it saw, noted as "something" six levels above it, and a level 126 with a quest in the Forthos Dungeon was
// refused the way 1,100 times.
test("a killer it never saw keeps a quest away only after it has died there again and again", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const unseen = { name: "something", level: 132, x: 1818, y: 9941, z: 0, died: true, count: 1 }, quest = { do: "qh-npc", quest: "in_search_of_knowledge" };
    assert.equal(D.refuses(unseen, { level: 126, step: quest }), false);
    assert.equal(D.refuses({ ...unseen, count: 3 }, { level: 126, step: quest }), true, "it is no place for it");
    assert.equal(D.refuses(unseen, { level: 126, step: { do: "gather" } }), true, "an errand of its own goes elsewhere");
    assert.equal(D.refuses({ ...unseen, name: "red dragon", level: 152 }, { level: 126, step: quest }), true, "one it did see");
});

// Dragon Slayer II's crypts (live 2026-12-26): a level 132 Skeleton stands by the stairs it must take, in a copy of the place no route leads
// out of; it left the stairs with 19 sharks in the bag, and died or teleported home.
test("in a copy of a place, with food, it finishes a quest's click beside what is on it: there is nowhere to run", () => {
    const skeleton = { index: 9, name: "Skeleton", combatLevel: 132, x: 8229, y: 1660, options: ["Attack"], hitpoints: 100 };
    const ask = extra => D.respond({ attacker: skeleton, level: 110, hp: 0.6, rules: { combat: true }, persona: { bravery: 20 }, doing: "qh-loc", food: 19, shut: true, ...extra });
    for (const doing of ["qh-loc", "qh-use", "qh-take"]) assert.strictEqual(ask({ doing }), "ignore", doing);
    assert.strictEqual(ask({ hp: 0.35 }), "ignore", "it eats between the clicks");
    assert.strictEqual(ask({ hp: 0.2 }), "flee");
    assert.strictEqual(ask({ food: 0 }), "flee");
    assert.strictEqual(ask({ shut: false }), "flee", "elsewhere it can get away");
    assert.strictEqual(ask({ doing: "gather" }), "flee");
    const loom = x => D.looming({ npcs: [{ ...skeleton, x: x + 2 }], me: { index: 4, x, y: 1658, hitpoints: 60 }, level: 110, hp: 0.6, rules: { combat: true }, persona: { bravery: 20 }, doing: "qh-loc", food: 19, aggressive: () => true });
    assert.equal(loom(8229), null, "nor is one it sees coming left");
    assert.ok(loom(3229));
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const r = Danger\.respond\(\{[^\n]*shut: Danger\.inCopy\(me\)/, "the watch says where it stands");
});

// Legends' Quest (live 2026-12-26): in the shaman's caves every way to a bank passes one gate it cannot open there; it searched eight banks at a
// time, ten times over, before it knew.
test("under the ground, the same lock on the way to every bank searched is no way out: it is shut in at once", async () => {
    const world = { sites: () => Array.from({ length: 30 }, (_, i) => ({ name: "Bank booth", x: 2700 + i * 40, y: 2900, z: 0 })), npcsOffering: () => [] };
    const lock = extra => ({ result: "needs-requirements", needs: [{ menu: "Open Ancient Gate", unmet: ["varbit 1=2"] }, ...extra] });
    const below = { x: 2763, y: 9320, z: 0 }, above = { x: 2763, y: 2920, z: 0 };
    const { nearestBank } = require("./fixtures/source.cjs").player();
    const missed = async (plan, here) => { const m = []; assert.equal(await nearestBank(world, plan, here, { now: 0, missed: m }), null); return m.more ?? 0; };
    let n = 0;
    assert.equal(await missed(async () => lock([{ menu: "Travel " + n++, unmet: ["30 coins"] }]), below), 0, "shut in");
    assert.ok(await missed(async () => lock([]), above) > 0, "on the surface it looks further");
    assert.ok(await missed(async () => ({ result: "needs-requirements", needs: [{ menu: "Open gate " + n++, unmet: ["x"] }] }), below) > 0, "each its own lock");
    assert.ok(await missed(async () => ({ result: "needs-requirements" }), below) > 0, "nothing said of why");
});

// Live 26 Dec, A Kingdom Divided, Beneath Cursed Sands and more: dead in a scene's copy, the grave at the scene's exit in the place it copies (Xamphur's: 1323,10079). It was looked for
// at the way in (1292,3660, above ground) or, begun by a talk, nowhere: from the second try on they fought in what little is kept.
test("a grave of a death in a copy is looked for where the place is on the map, then at the way in", () => {
    const now = 5000, door = { x: 1292, y: 3660, z: 0, to: { x: 8443, y: 1645, z: 0 } }, step = { step: { do: "qh-npc" }, died: { x: 8443, y: 1645, z: 0 }, diedOn: { x: 1323, y: 10085, z: 0 }, graveKept: true, killer: { level: 239 } };
    const grave = D.graveAfter({ door }, step, now);
    assert.deepStrictEqual(grave, { x: 1323, y: 10085, z: 0, killer: null, at: now, or: { x: 1292, y: 3660, z: 0 } });
    assert.deepStrictEqual(D.graveAfter({}, step, now), { x: 1323, y: 10085, z: 0, killer: null, at: now }, "with no way in known");
    const recover = { step: { do: "recover", from: "grave" } }, second = { x: 1292, y: 3660, z: 0, killer: null, at: now };
    assert.deepStrictEqual(D.graveAfter({ grave }, { ...recover, graveDone: true, graveSeen: false }, now + 9), second, "not there: the way in");
    assert.deepStrictEqual(D.graveAfter({ grave }, { ...recover, walk: "failed: No route from here" }, now + 9), second, "no way there: the way in");
    assert.strictEqual(D.graveAfter({ grave }, { ...recover, graveDone: true, graveSeen: true }, now + 9), null, "looted");
    assert.strictEqual(D.graveAfter({ grave: second }, { ...recover, graveDone: true, graveSeen: false }, now + 9), null, "nor there: gone");
    assert.deepStrictEqual(D.graveAfter({ door }, { ...step, diedOn: step.died }, now), second, "a copy the map does not tell of: the way in, as before");
    assert.match(require("./fixtures/source.cjs").source(), /fellOn = onMap\(sdk, \{ x: me\.x[\s\S]*result\.diedOn = fellOn/);
});

// Live 2026-12-27 (The Final Dawn, three of four): Ennius killed them three times, was beaten the fourth, and the stairs beside him were refused for hours.
test("a foe the quest has got past is no danger any more; another's, and one still to beat, are", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    const list = [{ name: "ennius tullus", x: 1333, y: 9350, z: 2, died: true, count: 3 }, { name: "strangled", x: 1300, y: 9300, z: 2, died: true, count: 1 }];
    const step = { do: "qh-npc", quest: "the_final_dawn", why: "Defeat Ennius. Protect from Melee." };
    assert.deepEqual(D.beaten(list, step, { qhMoved: true }).map(d => d.name), ["strangled"]);
    assert.equal(D.beaten(list, step, { qhMoved: false }).length, 2);
    assert.equal(D.beaten(list, { ...step, why: "Talk to Ennius." }, { qhMoved: true }).length, 2);
    // Dead, the guide goes back to "Enter the crypt": moved, not beaten.
    assert.equal(D.beaten(list, step, { qhMoved: true, died: true }).length, 2);
    assert.equal(D.beaten(undefined, step, { qhMoved: true }), undefined);
});
