"use strict";
const test = require("node:test");
const assert = require("node:assert");
const C = require("../../../src/Choices.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const W = require("../../../src/data/knowledge/World.LivingPlayer.js");
const Fighting = require("../../../src/Fighting.LivingPlayer.js");
const Questing = require("../../../src/Questing.LivingPlayer.js");

const catalogue = W.catalogue();
const registry = C.adapters({ gathering: ["fishing", "woodcutting", "mining", "firemaking", "fletching", "smithing"], quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
const levels = { attack: 1, strength: 1, defence: 1, hitpoints: 10 };
// What the player SDK answers on TSPS (scripts/living-world-fixture.cjs).
const world = require("../../../src/World.LivingPlayer.js").fake(require("./fixtures/world.json"));
const ctx = (persona, build = "main", extra = {}) => ({ persona, rules: Account.policy({ persona, build }), levels, done: () => false, combatLevel: 3, registry, ...extra });

test("the whole catalogue is classified for the account; every family is counted", () => {
    const r = C.choose(catalogue, ctx({ name: "a" }));
    assert.ok(Object.keys(r.families).length >= 18);
    assert.strictEqual(r.families.quests.playable, 7);                 // Cook's Assistant, Sheep Shearer, Doric's Quest, Rune Mysteries, Druidic Ritual, The Restless Ghost, Romeo & Juliet
    assert.ok(r.families.quests.blocked + r.families.quests.unsupported > 150);
    assert.ok(r.families.monsters.playable >= 4 && r.families.monsters.known > 1000);
    assert.ok(r.families.bosses.blocked > 0);
});

test("1,338 monsters do not outvote one quest: each family offers one goal", () => {
    const quester = { name: "q", likes: { questing: 1 } };
    const r = C.choose(catalogue, ctx(quester, "completionist"));
    assert.strictEqual(r.activity, "questing");
    assert.ok(r.key.startsWith("quests/"));
    // Hundreds more equivalent monsters change nothing.
    const crowd = [...catalogue, ...Array.from({ length: 500 }, (_, i) => ({ key: "monsters/chicken-" + i, name: "Chicken", family: "monsters", combat: [1, 1] }))];
    assert.strictEqual(C.choose(crowd, ctx(quester, "completionist")).key, r.key);
});

test("account restrictions come first: a skiller is never offered a fight, and says why", () => {
    const r = C.choose(catalogue, ctx({ name: "s", likes: { combat: 1 }, competitiveness: 90 }, "skiller"));
    assert.notStrictEqual(r.activity, "combat");
    assert.strictEqual(C.explain(catalogue, "monsters/chicken", ctx({ name: "s" }, "skiller")).status, "forbidden");
    assert.strictEqual(C.explain(catalogue, "skills/attack", ctx({ name: "s" }, "skiller")).status, "forbidden");
});

test("a new playable method becomes selectable by registering it, without touching the chooser", () => {
    const before = C.explain(catalogue, "quests/imp-catcher", ctx({ name: "x" }));
    assert.strictEqual(before.status, "unsupported");
    const quests = { ...Questing.QUESTS, imp_catcher: { name: "Imp Catcher", key: "quests/imp-catcher" } };
    const reg = C.adapters({ gathering: [], quests, monsters: [] });
    assert.strictEqual(C.explain(catalogue, "quests/imp-catcher", ctx({ name: "x" }, "main", { registry: reg })).status, "playable");
    const r = C.choose(catalogue, ctx({ name: "x", likes: { questing: 1 } }, "main", { registry: reg }));
    assert.strictEqual(r.family, "quests");
});

test("knowledge-only entries stay known and searchable but never chosen; requirements block, done quests drop out", () => {
    assert.strictEqual(C.explain(catalogue, "bosses/abyssal-sire", ctx({ name: "x" })).status, "blocked");
    assert.strictEqual(C.explain(catalogue, "weapons-equipment/" + catalogue.find(e => e.family === "weapons-equipment").key.split("/")[1], ctx({ name: "x" })).status, "reference");
    const done = k => k === "quests/cooks-assistant";
    assert.notStrictEqual(C.choose(catalogue, ctx({ name: "q", likes: { questing: 1 } }, "completionist", { done })).key, "quests/cooks-assistant");
});

test("equal scores fall the character's own way, not the file's", () => {
    const picks = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(n => C.choose(catalogue, ctx({ name: n })).key));
    assert.ok(picks.size > 1);
    assert.strictEqual(C.choose(catalogue, ctx({ name: "a" })).key, C.choose(catalogue, ctx({ name: "a" })).key);
});

test("a liked goal it cannot do yet is kept as an ambition, not acted on", () => {
    const r = C.choose(catalogue, ctx({ name: "b", likes: { bosses: 1 } }));
    assert.strictEqual(r.ambition?.key.startsWith("bosses/"), true);
    assert.notStrictEqual(r.family, "bosses");
});

// A small world: one skill, one quest that opens a boss and a weapon, the boss itself.
const tiny = [
    { key: "skills/fishing", name: "Fishing", family: "skills" },
    { key: "quests/q1", name: "Q1", family: "quests", requires: { items: ["Egg"] } },
    { key: "bosses/b1", name: "B1", family: "bosses", requires: { quests: ["quests/q1"] } },
    { key: "weapons-equipment/w1", name: "W1", family: "weapons-equipment", requires: { quests: ["quests/q1"] } },
];
const tinyReg = C.adapters({ gathering: ["fishing"], quests: { q1: { name: "Q1", key: "quests/q1" } } });
const tctx = (persona, extra = {}) => ({ persona: { name: "t", ...persona }, rules: Account.policy({ persona, build: extra.build ?? "main" }), levels, done: () => false, combatLevel: 3, registry: tinyReg, ...extra });

test("purpose beats taste: a character who dislikes questing still does the quest that opens the boss it wants", () => {
    const r = C.choose(tiny, tctx({ likes: { questing: -1, bosses: 1 } }));
    assert.strictEqual(r.key, "quests/q1");
    assert.ok(r.why.some(w => /opens B1/.test(w)));
    // Without that purpose it fishes.
    assert.strictEqual(C.choose(tiny, tctx({ likes: { questing: -1 } })).key, "skills/fishing");
});

test("a fighter wants the quest that leads to a weapon; equipment counts less than an activity", () => {
    const r = C.choose(tiny, tctx({ likes: { combat: 1 } }));
    assert.strictEqual(r.key, "quests/q1");
    assert.ok(r.why.some(w => /leads to W1/.test(w)));
});

test("a completionist is not always questing: circumstances move it (recent quests, no time, frustration)", () => {
    const comp = { likes: { fishing: 1 } };
    assert.strictEqual(C.choose(tiny, tctx({}, { build: "completionist" })).key, "quests/q1");
    assert.strictEqual(C.choose(tiny, tctx(comp, { build: "completionist", recentQuests: 3, minutesLeft: 10 })).key, "skills/fishing");
    assert.strictEqual(C.choose(tiny, tctx(comp, { build: "completionist", abandoned: a => a === "questing" })).key, "skills/fishing");
});

test("quest reasons stack only to the cap", () => {
    const q = C.questWant({ e: tiny[1] }, { persona: { likes: { questing: 1 } }, rules: { build: "completionist" }, unlockedBy: new Map([["quests/q1", [{ name: "B1", family: "bosses" }, { name: "W1", family: "weapons-equipment" }]]]), started: () => true, has: () => true });
    assert.strictEqual(q.score, C.QUEST.cap);
});

test("an ambition values its families, and the quests on the way to them", () => {
    const r = C.choose(tiny, tctx({ ambitions: [{ kind: "boss completion", priority: 2 }] }));
    assert.strictEqual(r.key, "quests/q1");
    assert.ok(r.why.some(w => /opens B1/.test(w)));
    const q = C.choose(tiny, tctx({ ambitions: [{ kind: "quest cape", priority: 3 }] }));
    assert.ok(q.why.includes("towards its quest cape"));
});

test("commitment: it keeps its session goal unless something clearly better comes up, it gave it up, or the session ended", () => {
    const committed = { key: "skills/fishing", at: 0, minutes: 30 };
    const quester = { likes: { questing: 1 } };          // quest 4 vs fishing 1: a margin of 3, under KEEP_MARGIN
    const keep = C.choose(tiny, tctx(quester, { committed, now: 5 * 60000 }));
    assert.strictEqual(keep.key, "skills/fishing");
    assert.strictEqual(keep.kept, true);
    assert.match(keep.why[0], /keeps to what it chose 5 min ago/);
    assert.strictEqual(C.choose(tiny, tctx(quester, { committed, now: 31 * 60000 })).key, "quests/q1");
    assert.strictEqual(C.choose(tiny, tctx(quester, { committed, now: 5 * 60000, abandoned: a => a === "fishing" })).key, "quests/q1");
    assert.strictEqual(C.choose(tiny, tctx({ likes: { questing: 1 }, ambitions: [{ kind: "quest cape", priority: 3 }] }, { committed, now: 5 * 60000 })).key, "quests/q1");
});

test("every character gets stable ambitions from its seed; most hold one or two", () => {
    const P = require("../../../src/Persona.LivingPlayer.js");
    const a = P.ambitionsFor(P.seedFor("bot 1"));
    assert.deepStrictEqual(a, P.ambitionsFor(P.seedFor("bot 1")));
    assert.ok(a.every(x => P.AMBITIONS.includes(x.kind) && x.priority >= 1 && x.priority <= 3));
});

test("first coins go through the same rules: surplus first, a skiller never fights, taste orders the rest", () => {
    const ways = (persona, build) => C.earnWays({ persona, rules: Account.policy({ persona, build }) }).map(w => w.way);
    assert.deepStrictEqual(ways({}, "main"), ["surplus", "fishing", "woodcutting", "mining", "produce", "chickens"]);
    assert.ok(!ways({ likes: { combat: 1 } }, "skiller").includes("chickens"));
    assert.strictEqual(ways({ likes: { combat: 1 } }, "main")[1], "chickens");
    assert.strictEqual(ways({ likes: { fishing: -1 } }, "main").at(-1), "fishing");
});

test("Cooking is playable through fishing, and a kept goal is not listed among its own alternatives", () => {
    assert.strictEqual(C.explain(catalogue, "skills/cooking", ctx({ name: "c" })).status, "playable");
    const r = C.choose(tiny, tctx({ likes: { questing: 1 } }, { committed: { key: "skills/fishing", at: 0, minutes: 30 }, now: 60000 }));
    assert.ok(!r.alternatives.some(a => a.key === r.key));
});

test("a skiller can still earn: onions with no tool; the map read is preferred, the Wiki's fields are the fallback, an empty field is skipped", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    const Places = require("../../../src/Places.LivingPlayer.js");
    const ways = C.earnWays({ persona: {}, rules: Account.policy({ persona: {}, build: "skiller" }) }).map(w => w.way);
    assert.ok(ways.includes("produce") && !ways.includes("chickens"));
    const lumbridge = { x: 3222, y: 3218, z: 0 };
    const wiki = G.produceStep({ here: lumbridge });
    assert.strictEqual(wiki.from, "wiki");
    assert.strictEqual(wiki.at.x, 3188);                                   // Fred's farm is nearer than Rimmington
    const map = G.produceStep({ here: lumbridge, sites: { Onion: [{ x: 3190, y: 3265, z: 0 }] } });
    assert.deepStrictEqual([map.from, map.at.x, map.at.y], ["map", 3190, 3265]);
    let places = {};
    for (let i = 0; i < 3; i++) places = Places.note(places, wiki.k, false, 1000);
    assert.strictEqual(G.produceStep({ here: lumbridge, places, now: 2000 }).at.x, 2950); // Fred's found empty: Rimmington next
});

test("Sheep Shearer is a registered quest: chosen through the catalogue, then played step by step", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    assert.strictEqual(C.explain(catalogue, "quests/sheep-shearer", ctx({ name: "x" })).status, "playable");
    const bag = items => ({ has: n => (items[n] ?? 0) > 0, count: n => items[n] ?? 0, getItem: () => null });
    const play = (items, started) => Q.next({ quest: "sheep_shearer", ...bag(items), started: () => started });
    assert.strictEqual(play({}, false).do, "talk");                                  // Fred starts it and gives shears
    // Started without shears: Fred gives them only at the start (live, Bot 7947), so they are got as any item is, else it says why not.
    assert.match(play({}, true).why, /Shears/);
    const buy = { do: "buy", item: "Shears" };
    assert.strictEqual(Q.next({ quest: "sheep_shearer", ...bag({}), getItem: () => buy, started: () => true }), buy);
    const shear = play({ Shears: 1, Wool: 5 }, true);
    assert.deepStrictEqual([shear.do, shear.want], ["shear", 15]);
    assert.strictEqual(play({ Shears: 1, Wool: 12, "Ball of wool": 8 }, true).do, "spin");
    assert.strictEqual(play({ Shears: 1, "Ball of wool": 20 }, true).do, "talk");
    // The quest it chose is the one it plays, not the first in the table.
    assert.strictEqual(Q.next({ quest: "sheep_shearer", ...bag({}), started: () => false }).questName, "Sheep Shearer");
    assert.strictEqual(Q.next({ ...bag({}) }).questName, "Cook's Assistant");
});

test("Doric's Quest: Doric first, then a pickaxe, then what it can mine; iron below Mining 15 is bought or trained for", () => {
    const G = require("../../../src/Gathering.LivingPlayer.js");
    assert.strictEqual(C.explain(catalogue, "quests/dorics-quest", ctx({ name: "x" })).status, "playable");
    const here = { x: 2965, y: 3380, z: 0 };
    const mine = (ore, amount, why) => G.mineFor({ world, ore, level: mining, here, why });
    let mining = 1;
    const play = (items, { started = true, getItem = () => null, pick = true } = {}) => Questing.next({ quest: "dorics_quest", started: () => started, mining, mine,
        has: n => (items[n] ?? 0) > 0, count: n => items[n] ?? 0, hasPickaxe: () => pick, getItem });
    assert.strictEqual(play({}, { started: false }).npc, "Doric");
    assert.strictEqual(play({}, { pick: false, getItem: n => ({ do: "fetch", item: n }) }).item, "Bronze pickaxe");
    const clay = play({});
    assert.deepStrictEqual([clay.do, clay.target, clay.quest], ["gather", "Clay rocks", "dorics_quest"]);
    assert.strictEqual(play({ Clay: 6 }).target, "Copper rocks");
    // Level 1 and no exchange route: it trains on copper (iron needs 15).
    const train = play({ Clay: 6, "Copper ore": 4 });
    assert.deepStrictEqual([train.target, /Mining to 15/.test(train.why)], ["Copper rocks", true]);
    assert.strictEqual(play({ Clay: 6, "Copper ore": 4 }, { getItem: n => ({ do: "buy", via: "ge", item: n }) }).via, "ge");
    mining = 15;
    assert.strictEqual(play({ Clay: 6, "Copper ore": 4 }).target, "Iron rocks");
    assert.strictEqual(play({ Clay: 6, "Copper ore": 4, "Iron ore": 2 }).do, "talk");
    // Ordinary Mining training is the best rock its level allows (TSPS's catalogue): copper or tin below 15, iron from 15; never clay.
    assert.ok(["Copper rocks", "Tin rocks"].includes(G.methodFor(world, "mining", 14, { holds: () => ({ total: 0 }) }, { here }).name), "not Barronite: Camdozaal is not near");
    assert.strictEqual(G.methodFor(world, "mining", 20, { holds: () => ({ total: 0 }) }, { here }).name, "Iron rocks");
});

test("Rune Mysteries: the Duke, Sedridor, Aubury, Sedridor, from what it carries and what it carried", () => {
    assert.strictEqual(C.explain(catalogue, "quests/rune-mysteries", ctx({ name: "x" })).status, "playable");
    const play = (items, { started = true, held = [] } = {}) => Questing.next({ quest: "rune_mysteries", started: () => started, held: n => held.includes(n),
        has: n => items.includes(n), count: n => (items.includes(n) ? 1 : 0), getItem: () => null }).npc;
    assert.strictEqual(play([], { started: false }), "Duke Horacio");
    assert.strictEqual(play(["Air talisman"]), "Archmage Sedridor");
    assert.strictEqual(play(["Research package"]), "Aubury");
    assert.strictEqual(play([], { held: ["Air talisman", "Research package"] }), "Aubury");   // Aubury is still reading it
    assert.strictEqual(play(["Research notes"]), "Archmage Sedridor");
    assert.strictEqual(play([]), "Duke Horacio");
    // It never asks for the essence-mine teleport or opens Aubury's shop.
    const q = Questing.QUESTS.rune_mysteries;
    assert.strictEqual(Questing.chooseOption(["Can you teleport me to the Rune Essence Mine?", "Who else knows the teleport to the Rune Essence Mine?", "Could you tell me about the old Wizards' Tower?", "I'd better get going."], q.sedridor.prefer), 3);
    assert.strictEqual(Questing.chooseOption(["Yes please!", "I've been sent here with a package for you.", "Oh, it's a rune shop. No thank you, then."], q.aubury.prefer), 1);
});

test("a skill at 99 earns no training credit; Cooking is judged by Cooking's level, not Fishing's (simulator regression 2)", () => {
    const maxer = { name: "m", aspiration: "maxing", ambitions: [{ kind: "max cape", priority: 3 }] };
    const all = { attack: 99, strength: 99, defence: 99, hitpoints: 99, fishing: 99, woodcutting: 99, mining: 99, firemaking: 99, fletching: 99, smithing: 99, slayer: 99, cooking: 40 };
    const r = C.choose(catalogue, ctx(maxer, "completionist", { levels: all }));
    assert.strictEqual(r.key, "skills/cooking", JSON.stringify(r));
    assert.ok(r.why.includes("its weakest skill"));
    const fish = C.explain(catalogue, "skills/fishing", ctx(maxer, "completionist", { levels: all }));
    assert.strictEqual(fish.status, "playable", "still playable for money or fun");
    // With every gathering skill at 99, a maxer is never told fishing is progress.
    const done = C.choose(catalogue, ctx(maxer, "completionist", { levels: { ...all, cooking: 99 } }));
    if (done.family === "skills" && done.offer.activity !== "combat") assert.ok(done.why.some(w => /is 99: nothing left to train/.test(w)), JSON.stringify(done));
});

test("equal scores fall each account's own seed; a rename keeps it (simulator regression 1)", () => {
    // The persona carries its seed (stored in the note), so the name no longer decides ties.
    const Persona = require("../../../src/Persona.LivingPlayer.js");
    const a = Persona.profile(Persona.seedFor("first name"));
    assert.strictEqual(C.choose(catalogue, ctx({ ...a, name: "first name" })).key, C.choose(catalogue, ctx({ ...a, name: "renamed" })).key);
    const keys = new Set(Array.from({ length: 12 }, (_, i) => C.choose(catalogue, ctx({ seed: 1000 + i, likes: {} })).key));
    assert.ok(keys.size > 1, "different seeds, different picks among equals");
});

test("helperAdapter: every quest Quest Helper supports is a choice, played from its steps; closed ones are not", () => {
    const Helper = require("../../../src/Helper.LivingPlayer.js");
    const catalog = [
        { questKey: "druidic_ritual", name: "Druidic Ritual", supported: true, status: "NOT_STARTED", questType: "F2P" },
        { questKey: "waterfall_quest", name: "Waterfall Quest", supported: true, status: "NOT_STARTED", questType: "P2P" },
        { questKey: "dragon_slayer_i", name: "Dragon Slayer I", supported: true, status: "NOT_STARTED", eligibility: { eligible: false } },
        { questKey: "imp_catcher", name: "Imp Catcher", supported: false, status: "NOT_STARTED" },
        { questKey: "rune_mysteries", name: "Rune Mysteries", supported: true, status: "COMPLETE" },
        { questKey: "cooks_assistant", name: "Cook's Assistant", supported: true, status: "NOT_STARTED" },
    ];
    const offer = (key, members = true) => C.helperAdapter(catalog, Helper.keyFor, { members }).offers({ key, family: "quests" });
    assert.deepStrictEqual(offer("quests/druidic-ritual"), { activity: "questing", helperQuest: "quests/druidic-ritual" });
    assert.deepStrictEqual(offer("quests/waterfall-quest"), { activity: "questing", helperQuest: "quests/waterfall-quest" });
    assert.strictEqual(offer("quests/waterfall-quest", false), null, "members quests off a members account");
    assert.strictEqual(offer("quests/dragon-slayer-i"), null, "not eligible yet");
    assert.strictEqual(offer("quests/imp-catcher"), null, "not supported by the bridge");
    assert.strictEqual(offer("quests/rune-mysteries"), null, "already complete");
    assert.deepStrictEqual(offer("quests/cooks-assistant"), { activity: "questing", helperQuest: "quests/cooks-assistant" }, "Quest Helper plays it too");
    assert.strictEqual(C.helperAdapter([], Helper.keyFor).offers({ key: "quests/druidic-ritual", family: "quests" }), null, "no list yet: nothing");
});

test("helperNext: a character asked to quest, with no quest named, goes on to the next one Quest Helper can play (live 2026-12-22: 28 bots idle, \"no quest left that it plays\")", () => {
    const catalog = [
        { questKey: "rune_mysteries", name: "Rune Mysteries", supported: true, status: "COMPLETE", questType: "F2P" },
        { questKey: "imp_catcher", name: "Imp Catcher", supported: false, status: "NOT_STARTED", questType: "F2P" },
        { questKey: "waterfall_quest", name: "Waterfall Quest", supported: true, status: "NOT_STARTED", questType: "P2P" },
        { questKey: "dragon_slayer_i", name: "Dragon Slayer I", supported: true, status: "NOT_STARTED", eligibility: { eligible: false }, questType: "F2P" },
        { questKey: "witchs_potion", name: "Witch's Potion", supported: true, status: "NOT_STARTED", questType: "F2P" },
        { questKey: "black_knights_fortress", name: "Black Knights' Fortress", supported: true, status: "IN_PROGRESS", questType: "F2P" },
    ];
    // One already under way first, then the list's order; members quests only on a members world.
    assert.strictEqual(C.helperNext(catalog, { members: true }), "black_knights_fortress");
    assert.strictEqual(C.helperNext(catalog, { members: true, held: k => k === "black_knights_fortress" }), "waterfall_quest", "a held quest waits");
    assert.strictEqual(C.helperNext(catalog, { members: false, held: k => k === "black_knights_fortress" }), "witchs_potion");
    assert.strictEqual(C.helperNext(catalog.slice(0, 4), { members: false }), null, "none it can play");
    assert.strictEqual(C.helperNext([], { members: true }), null, "no list yet");
    // With none under way, each character its own pick among those it can do (a seed: the same one each decision, spread across bots).
    const fresh = catalog.filter(q => q.status !== "IN_PROGRESS").concat([4, 5, 6, 7, 8].map(n => ({ questKey: "q" + n, supported: true, status: "NOT_STARTED", questType: "F2P" })));
    assert.strictEqual(C.helperNext(fresh, { members: true, seed: "Quest 07" }), C.helperNext(fresh, { members: true, seed: "Quest 07" }), "stable for one character");
    const picks = new Set(Array.from({ length: 50 }, (_, i) => C.helperNext(fresh, { members: true, seed: "Quest " + i })));
    assert.ok(picks.size >= 5, "spread over the list: " + [...picks]);
    assert.ok(![...picks].some(k => ["rune_mysteries", "imp_catcher", "dragon_slayer_i"].includes(k)), "only quests it can do");
});

// Live 2026-12-21: 18 fresh bots at the Draynor spawn idled 420-1,852 decisions each ("no permitted alternative available"): with no
// tool and no coins every activity failed once and went on hold, the chooser had nothing left, and idling never released a hold.
const heldOut = (c) => {
    const skip = new Set(), order = [];
    for (let r = C.choose(catalogue, { ...c, skip }); r.activity; r = C.choose(catalogue, { ...c, skip })) { skip.add(r.activity); order.push(r.activity); }
    return { skip, order };
};

test("out of options, it goes back to the activity whose hold ends soonest instead of idling", () => {
    const c = ctx({ name: "fresh" });
    const { skip, order } = heldOut(c);
    assert.ok(order.length > 1, "a fresh account has several activities to hold");
    assert.strictEqual(C.choose(catalogue, { ...c, skip }).activity, null, "everything held: the chooser alone finds nothing");
    const now = 1e9;
    const holds = Object.fromEntries(order.map((a, i) => [a, { at: now - 60000, why: "x", until: now + (order.length - i) * 60000 }]));
    const r = C.reconsider(catalogue, { ...c, skip, now }, { holds, until: h => h.until });
    assert.strictEqual(r.activity, order.at(-1), "the last-held activity's hold ends first");
    assert.match(r.why[0], /everything else is on hold/);
});

test("reconsider changes nothing when the chooser has a choice, and nothing when no hold explains the empty choice", () => {
    const c = ctx({ name: "fresh" });
    assert.deepStrictEqual(C.reconsider(catalogue, c, { holds: {}, until: () => 0 }), C.choose(catalogue, c));
    const { skip } = heldOut(c);
    assert.strictEqual(C.reconsider(catalogue, { ...c, skip }, { holds: {}, until: () => 0 }).activity, null);
});

test("a goal committed for the whole session (minutes null) is kept however long ago it was chosen", () => {
    const c = ctx({ name: "grinder" });
    const first = C.choose(catalogue, c);
    const other = first.alternatives[0];
    const committed = { key: other.key, activity: other.activity, at: 0, minutes: null };
    assert.strictEqual(C.choose(catalogue, { ...c, committed, now: 10 * 3600000 }).key, other.key);
});

test("asked to quest with no quest named, its own walkthroughs done: the plugin plays the next Quest Helper quest (helperNext)", () => {
    const src = require("./fixtures/source.cjs").source();
    const i = src.indexOf("if (!auto) chose = {");
    const before = src.slice(Math.max(0, i - 900), i + 300);
    assert.match(before, /Object\.values\(Questing\.QUESTS\)\.every\(q => questDone\(q\.name\)\)/);
    assert.match(before, /Choices\.helperNext\(/);
    assert.match(before, /helperWish \?\? helperAfter/);
});

test("helperOpen: after a login, with Quest Helper's list not yet loaded, the panel is opened on the quest it played last and has not finished", () => {
    // Live 2026-12-22: 18 bots mid A Ruff Situation idled 20 minutes on "no quest left that it plays": the list only arrives once a quest is
    // asked, and none was asked because the list was empty.
    const log = { cooks_assistant: { at: 50, done: 40 }, a_ruff_situation: { at: 30 }, the_tourist_trap: { at: 20 } };
    assert.strictEqual(C.helperOpen(log), "a_ruff_situation");
    assert.strictEqual(C.helperOpen({ x: { at: 1, done: 1 } }), null);
    assert.strictEqual(C.helperOpen(null), null);
    assert.strictEqual(C.helperOpen({}, { b: 5, a: 9 }), "a", "a quest it started, latest first, when the log has none");
});

// Repair brief F5.
test("F5: a build with a Defence cap may choose Defence until it reaches the cap; an unknown level never lifts it", () => {
    const Choices = require("../../../src/Choices.LivingPlayer.js"), Account = require("../../../src/Account.LivingPlayer.js"), Registry = require("../../../src/Registry.LivingPlayer.js");
    const entry = { key: "skills/defence", family: "skills", name: "Defence" }, registry = [{ family: "skills", offers: () => ({ activity: "combat" }) }];
    const status = (build, levels) => Choices.classify([entry], { rules: Account.policy({ mode: "none", build, persona: {} }), levels, registry })[0].status;
    for (const [build, cap] of [["def10", 10], ["def20", 20], ["void", 42], ["zerker", 45], ["med", 70]]) {
        assert.strictEqual(status(build, { defence: cap - 1 }), "playable", build + " below its cap");
        assert.strictEqual(status(build, { defence: cap }), "forbidden", build + " at its cap");
        assert.strictEqual(status(build, { defence: cap + 1 }), "forbidden", build + " above its cap");
        assert.strictEqual(status(build, {}), "forbidden", build + " with no level read");
    }
    assert.strictEqual(status("pure", { defence: 1 }), "forbidden");
    assert.strictEqual(status("main", { defence: 60 }), "playable");
    // The saved exact method is asked the same way.
    const reg = { methods: [{ key: "defence:x:y", skill: "defence", stage: "executable", exact: true, level: 1, method: {} }] };
    const ok = level => Registry.eligible(reg, "defence:x:y", { levels: level == null ? {} : { defence: level }, rules: Account.policy({ mode: "none", build: "void", persona: {} }) }).ok;
    assert.deepStrictEqual([ok(1), ok(42), ok(null)], [true, false, false]);
});

test("a new account with no money starts on what needs none (40 fresh accounts, 2026-12-22: Smithing, Fletching and Priest in Peril with 25 coins)", () => {
    const people = Array.from({ length: 60 }, (_, i) => ({ name: "n" + i, seed: "n" + i }));
    const share = (extra, test) => people.filter(p => test(C.choose(catalogue, ctx(p, "main", extra)))).length;
    const needy = r => ["smithing", "fletching", "crafting"].includes(r.activity), starts = r => r.activity === "combat" || r.key === "quests/cooks-assistant";
    assert.equal(share({ coins: 25 }, needy), 0, "nothing it must buy for first");
    assert.ok(share({ coins: 25 }, starts) > share({ coins: 5000 }, starts), "chickens, cows and Cook's Assistant more often");
    assert.deepEqual(people.map(p => C.choose(catalogue, ctx(p, "main", { coins: 5000 })).key), people.map(p => C.choose(catalogue, ctx(p)).key), "with money, or unknown: as before");
    assert.notEqual(C.choose(catalogue, ctx({ name: "s" }, "skiller", { coins: 0 })).activity, "combat", "the account's rules still come first");
    assert.equal(C.choose(catalogue, ctx({ name: "s", likes: { smithing: 1 } }, "main", { coins: 25, priority: "smithing" })).activity, "smithing", "the operator's priority stands");
    const expert = { attack: 60, strength: 60, defence: 60, hitpoints: 60 };
    assert.deepEqual(people.map(p => C.choose(catalogue, ctx(p, "main", { coins: 25, levels: expert, combatLevel: 74 })).key), people.map(p => C.choose(catalogue, ctx(p, "main", { levels: expert, combatLevel: 74 })).key), "only a new account: a trained one short of coins earns them its own way");
});

// Live 2026-12-23: accounts with Slayer 1 went for jellies, bloodvelds and infernal mages ("Could not attack Jelly"): the catalogue a
// character reads left the Slayer level out, so every check on it passed.
test("a monster that asks for a Slayer level is only for one who has it, by the real catalogue", () => {
    const { fightCandidates } = require("./fixtures/source.cjs").player();
    const world = { attackable: () => ["jelly", "ice giant", "bloodveld", "infernal mage"] };
    assert.deepEqual(fightCandidates(world, catalogue, 1).map(m => m.name), ["Ice giant"]);
    assert.deepEqual(fightCandidates(world, catalogue, 52).map(m => m.name).sort(), ["Bloodveld", "Ice giant", "Infernal Mage", "Jelly"]);
});
