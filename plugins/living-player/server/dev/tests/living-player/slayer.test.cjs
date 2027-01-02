"use strict";

// Slayer as a player plays it: the strongest master its levels allow, a task, the task's monsters, back for the next.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../../src/Slayer.LivingPlayer.js");

// read.slayerMasters' shape (lowest combat first).
const MASTERS = [
    { id: 1, name: "Turael", names: ["Turael", "Aya"], combat: 0, slayer: 1, replacesTasks: true },
    { id: 9, name: "Spria", names: ["Spria"], combat: 0, slayer: 1 },
    { id: 7, name: "Krystilia", names: ["Krystilia"], combat: 0, slayer: 1, wilderness: true },
    { id: 2, name: "Mazchna", names: ["Mazchna", "Achtryn"], combat: 20, slayer: 1 },
    { id: 3, name: "Vannaka", names: ["Vannaka"], combat: 40, slayer: 1 },
    { id: 8, name: "Konar quo Maten", names: ["Konar quo Maten"], combat: 75, slayer: 1 },
    { id: 5, name: "Duradel", names: ["Duradel", "Kuradal"], combat: 100, slayer: 50 },
];
const SITES = { Turael: { x: 2931, y: 3536 }, Spria: { x: 3092, y: 3267 }, Krystilia: { x: 3109, y: 3514 }, Mazchna: { x: 3510, y: 3507 }, Vannaka: { x: 3145, y: 9914 }, "Konar quo Maten": { x: 1308, y: 3786 }, Duradel: { x: 2869, y: 2982 } };
const where = m => SITES[m.name] ?? null;

test("master: the strongest its combat and Slayer levels allow, that the map shows; Konar and Mortimer not yet; Krystilia only with the Wilderness", () => {
    assert.equal(S.master({ masters: MASTERS, combat: 3, where }).master.name, "Turael");
    assert.equal(S.master({ masters: MASTERS, combat: 45, where }).master.name, "Vannaka");
    assert.equal(S.master({ masters: MASTERS, combat: 110, slayer: 40, where }).master.name, "Vannaka", "Duradel asks Slayer 50; Konar is skipped");
    assert.equal(S.master({ masters: MASTERS, combat: 110, slayer: 50, where }).master.name, "Duradel");
    // A free world: Turael's Burthorpe is members' land (where() answers null), Spria stands in Draynor.
    assert.equal(S.master({ masters: MASTERS, combat: 3, where: m => m.name === "Turael" ? null : where(m) }).master.name, "Spria");
    assert.notEqual(S.master({ masters: MASTERS.filter(m => m.combat === 0), combat: 3, where }).master.name, "Krystilia");
    assert.equal(S.master({ masters: MASTERS.filter(m => m.wilderness), combat: 3, where }), null);
    assert.equal(S.master({ masters: MASTERS.filter(m => m.wilderness), combat: 3, where, rules: { wilderness: true } }).master.name, "Krystilia");
});

test("next: no task or a finished one is asked for; a task is fought; one too strong is swapped at Turael; else it waits", () => {
    const ask = S.next({ task: { task: null, remaining: 0 }, masters: MASTERS, combat: 45, where });
    assert.deepEqual([ask.do, ask.npc, ask.at], ["slayer-assign", "Vannaka", SITES.Vannaka]);
    assert.match(S.next({ task: { task: null, remaining: 0, master: "Vannaka" }, masters: MASTERS, combat: 45, where }).why, /^back to Vannaka/);

    const fought = [];
    const fight = (names, task) => { fought.push([names, task.remaining]); return { do: "fight", target: "Chicken", area: { x: 3233, y: 3295 } }; };
    const step = S.next(fakeSdk({ task: { task: "birds", remaining: 12, master: "Turael" }, masters: MASTERS, combat: 10, where, monsters: t => t === "birds" ? ["chicken", "duck"] : [], fight }));
    assert.deepEqual([step.do, step.target, step.slayerTask, step.skill], ["fight", "Chicken", "birds", "slayer"]);
    assert.deepEqual(fought, [[["chicken", "duck"], 12]]);
    assert.match(step.why, /12 birds left/);

    const hard = { task: "hellhounds", remaining: 40, master: "Vannaka" };
    const swap = S.next(fakeSdk({ task: hard, masters: MASTERS, combat: 45, where, monsters: () => ["hellhound"], fight: () => null }));
    assert.deepEqual([swap.do, swap.npc], ["slayer-assign", "Turael"]);
    const stuck = S.next(fakeSdk({ task: { ...hard, master: "Turael" }, masters: MASTERS, combat: 45, where, monsters: () => ["hellhound"], fight: () => null }));
    assert.deepEqual([stuck.do, stuck.blocked], ["idle", "slayer"], "Turael's own task: no other master replaces it");
});

test("next: a build that never fights does no Slayer", () => {
    assert.equal(S.next({ task: null, masters: MASTERS, combat: 3, where, rules: { combat: false, build: "skiller" } }).do, "idle");
});

test("the plugin: Slayer offered as an activity, its fight goes through combat's prep, its assignment is judged by the task the overlay shows", () => {
    const fs = require("node:fs"), path = require("node:path");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(slayerStep\?\.do === "fight"\) \{ fighting = slayerStep;/);
    // Krystilia's task is fought in the Wilderness only, and only by an account whose rules allow it.
    assert.match(src, /if \(wildOnly && !policy\.wilderness\) return null;/);
    assert.match(src, /\.filter\(a => WILD\(sdk, a\) && !Places\.avoid/);
    assert.match(src, /questing \? questing\s+: slayerStep && slayerStep\.do !== "fight" \? slayerStep\s+: fighting \? fightStep/);
    const Choices = require("../../../src/Choices.LivingPlayer.js");
    const Activity = require("../../../src/Activity.LivingPlayer.js");
    assert.ok(Choices.adapters({}).some(a => a.name === "slayer" && a.offers({ key: "skills/slayer" })?.activity === "slayer"));
    const snap = { coins: 0, xp: {} };
    const step = { do: "slayer-assign", master: "Vannaka", at: { x: 1, y: 1 } };
    assert.deepEqual([Activity.verdict(step, snap, snap, { newTask: true, slayerTask: "25 birds (Vannaka)" }).status, Activity.verdict(step, snap, snap, { asked: "ok", lines: 3 }).status], [Activity.STATUS.SUCCESS, Activity.STATUS.FAILED]);
});

// The task's gear (TSPS's `needs` rows, exported from Equipment.Slayer: TSPS #8823), checked before it sets off.
test("slayer kit: protection is worn, taken out or bought before the fight; what cannot hurt the monster does not set off (audit 2026-12-20)", () => {
    const Slayer = require("../../../src/Slayer.LivingPlayer.js");
    const banshee = { protect: ["Earmuffs", "Slayer helmet"] };
    assert.deepStrictEqual(Slayer.kit(banshee, { worn: ["Earmuffs"] }), { ok: true, keep: ["Earmuffs"] });
    assert.deepStrictEqual(Slayer.kit(banshee, { worn: ["Black slayer helmet (i)"] }).keep, ["Black slayer helmet (i)"], "any Slayer helmet");
    assert.strictEqual(Slayer.kit(banshee, { carried: ["Earmuffs"] }).equip, "Earmuffs");
    assert.strictEqual(Slayer.kit(banshee, { banked: ["Earmuffs"] }).withdraw, "Earmuffs");
    assert.deepStrictEqual(Slayer.kit(banshee, {}).get, ["Earmuffs", "Slayer helmet"], "the shop's item before the helmet it would have to make");
    // A helmet that counts only after a quest.
    const sourhog = { protect: ["Reinforced goggles", "Slayer helmet"], protectQuests: { "Slayer helmet": ["A Porcine of Interest"] } };
    assert.deepStrictEqual(Slayer.kit(sourhog, { worn: ["Slayer helmet"] }).get, ["Reinforced goggles"]);
    assert.strictEqual(Slayer.kit(sourhog, { worn: ["Slayer helmet"], done: q => q === "A Porcine of Interest" }).ok, true);
    // Kurask: only leaf-bladed weapons, broad ammunition or Magic Dart hurt it.
    const kurask = { harmWith: { weapons: ["Leaf-bladed"], ammo: ["broad"], spells: ["Magic Dart"] } };
    assert.deepStrictEqual(Slayer.kit(kurask, { wielded: null }).get, ["Leaf-bladed sword"], "unarmed is no way to fight a Kurask");
    assert.strictEqual(Slayer.kit(kurask, { wielded: "Rune scimitar" }).ok, undefined);
    assert.deepStrictEqual(Slayer.kit(kurask, { wielded: "Leaf-bladed battleaxe" }), { ok: true, keep: ["Leaf-bladed battleaxe"] });
    assert.strictEqual(Slayer.kit(kurask, { wielded: "Magic shortbow", ammo: "Broad arrows" }).ok, true);
    assert.strictEqual(Slayer.kit(kurask, { wielded: "Staff of air", spell: "Magic Dart" }).ok, true);
    assert.strictEqual(Slayer.kit(kurask, { wielded: "Rune scimitar", banked: ["Leaf-bladed sword"] }).withdraw, "Leaf-bladed sword");
    // Finishing items: a rock hammer carried; salt is used up, one a kill.
    const gargoyle = { finish: { threshold: 9, items: ["Rock hammer", "Granite hammer"], consumed: ["Rock thrownhammer"], sprays: [], equipped: ["Granite hammer"], weapons: [] } };
    assert.strictEqual(Slayer.kit(gargoyle, { carried: ["Rock hammer"] }).ok, true);
    assert.deepStrictEqual([Slayer.kit(gargoyle, {}).get[0], Slayer.kit(gargoyle, {}).amount], ["Rock hammer", 1]);
    const slug = { finish: { threshold: 4, items: [], consumed: ["Bag of salt"], sprays: [], equipped: [], weapons: ["Brine sabre"] } };
    assert.deepStrictEqual([Slayer.kit(slug, { kills: 20 }).get, Slayer.kit(slug, { kills: 20 }).amount], [["Bag of salt"], 20]);
    assert.deepStrictEqual(Slayer.kit(slug, { wielded: "Brine sabre" }), { ok: true, keep: ["Brine sabre"] });
    // A monster that asks for nothing.
    assert.deepStrictEqual(Slayer.kit(undefined, {}), { ok: true, keep: [] });
});

test("slayer kit: a generic gear upgrade never replaces the gear the task depends on", () => {
    const G = require("../../../src/Gear.LivingPlayer.js");
    const def = (id, name, slot, bonuses, extra = {}) => ({ id, name, equipSlot: G.SLOT[slot], bonuses, ...extra });
    const earmuffs = def(4166, "Earmuffs", "head", Array(14).fill(0));
    const runeHelm = def(1163, "Rune full helm", "head", [0, 0, 0, -6, -2, 30, 32, 27, -1, 30, 0, 0, 0, 0]);
    const cands = [{ def: runeHelm, where: "carried" }];
    assert.strictEqual(G.next({ worn: { head: earmuffs }, candidates: cands })?.item, "Rune full helm", "off task, the better helm");
    assert.strictEqual(G.next({ worn: { head: earmuffs }, candidates: cands, locked: ["Earmuffs"] }), null);
    // A mirror shield is not put away for a two-handed sword.
    const mirror = def(4156, "Mirror shield", "shield", [0, 0, 0, 0, 0, 10, 15, 19, 0, 15, 0, 0, 0, 0]);
    const scim = def(1323, "Iron scimitar", "weapon", [2, 10, -2, 0, 0, 0, 1, 0, 0, 0, 9, 0, 0, 0], { weaponInterface: "SCIMITAR" });
    const big = def(1319, "Rune 2h sword", "weapon", [-4, 69, 50, -4, 0, 0, 0, 0, 0, -1, 70, 0, 0, 0], { weaponInterface: "TWO_HANDED_SWORD", twoHanded: true });
    assert.strictEqual(G.next({ worn: { weapon: scim, shield: mirror }, candidates: [{ def: big, where: "carried" }], locked: ["Mirror shield"] }), null);
    assert.strictEqual(G.next({ worn: { weapon: scim, shield: mirror }, candidates: [{ def: big, where: "carried" }] })?.item, "Rune 2h sword");
});

// The masters as a player knows them (no SDK master list, no table of our own): the NPCs whose menu offers Assignment, and their
// levels as each one said when it refused (TSPS Masters.Slayer tooWeak), kept in its memory (life.slayerMasters).
test("masters from what it saw: Assignment NPCs, levels learned from a refusal, a master never asked is tried first", () => {
    const keys = ["turael:assignment", "vannaka:assignment", "duradel:assignment", "banker:bank", "vannaka:talk-to"];
    assert.deepEqual(S.assigners(keys), ["turael", "vannaka", "duradel"]);
    const heard = ["You're not yet experienced enough for my tasks. Come back when you have a combat level of 100 and a Slayer level of 50."];
    assert.deepEqual(S.heardNeeds(heard), { combat: 100, slayer: 50 });
    assert.deepEqual(S.heardNeeds(["You're not yet experienced enough for my tasks. Come back when you have a combat level of 40."]), { combat: 40, slayer: 1 });
    assert.equal(S.heardNeeds(["Your new task is to kill 15 birds."]), null);

    let memory = S.mastersAfter({}, { do: "slayer-assign", master: "duradel" }, { heard, newTask: false });
    memory = S.mastersAfter(memory, { do: "slayer-assign", master: "turael" }, { heard: ["Your new task is to kill 15 birds."], newTask: true });
    assert.deepEqual(memory.duradel.need, { combat: 100, slayer: 50 });
    assert.equal(memory.turael.gave, true);
    // Another master's task replaced: that master replaces tasks; one that only says "still hunting" does not.
    memory = S.mastersAfter(memory, { do: "slayer-assign", master: "turael", swap: true }, { heard: [], newTask: true });
    memory = S.mastersAfter(memory, { do: "slayer-assign", master: "vannaka", swap: true }, { heard: ["You're still hunting hellhounds, you have 40 to go."], newTask: false });
    assert.deepEqual([memory.turael.replacesTasks, memory.vannaka.replacesTasks], [true, false]);
    assert.deepEqual(S.mastersAfter(memory, { do: "fight" }, {}), memory, "other steps leave it");

    const masters = S.mastersFrom(["turael", "vannaka", "duradel"], memory);
    const at = { x: 1, y: 1 }, anywhere = () => at;
    // Duradel refused at his levels: not before them. Vannaka never asked: tried once, before the known ones.
    assert.equal(S.master({ masters, combat: 45, slayer: 10, where: anywhere }).master.name, "vannaka");
    const known = S.mastersFrom(["turael", "duradel"], memory);
    assert.equal(S.master({ masters: known, combat: 45, slayer: 10, where: anywhere }).master.name, "turael");
    assert.equal(S.master({ masters: known, combat: 101, slayer: 50, where: anywhere }).master.name, "duradel");
    // A task too strong: swapped where a master is known to replace tasks, else at one not yet tried for it.
    const swap = S.next(fakeSdk({ task: { task: "hellhounds", remaining: 40, master: "duradel" }, masters, combat: 45, slayer: 10, where: anywhere, monsters: () => ["hellhound"], fight: () => null }));
    assert.deepEqual([swap.do, swap.npc, swap.swap], ["slayer-assign", "turael", true]);
});
