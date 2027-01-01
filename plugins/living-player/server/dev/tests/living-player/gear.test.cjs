"use strict";

// Gear upgrades per style: wear what it carries, take out what it banked, else buy or hunt, whichever costs it less.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../../../src/Gear.LivingPlayer.js");

// Item definitions in sdk.data.item's shape (bonuses: stab, slash, crush, magic, ranged; five defences; str, ranged str, magic dmg, prayer).
const def = (id, name, slot, bonuses, extra = {}) => ({ id, name, equipSlot: G.SLOT[slot], bonuses, ...extra });
const ironHelm = def(1153, "Iron full helm", "head", [0, 0, 0, -3, -1, 9, 10, 7, -1, 9, 0, 0, 0, 0]);
const runeHelm = def(1163, "Rune full helm", "head", [0, 0, 0, -6, -2, 30, 32, 27, -1, 30, 0, 0, 0, 0]);
const coif = def(1169, "Coif", "head", [0, 0, 0, -1, 2, 4, 6, 8, 4, 4, 0, 0, 0, 0]);
const ironScim = def(1323, "Iron scimitar", "weapon", [2, 10, -2, 0, 0, 0, 1, 0, 0, 0, 9, 0, 0, 0], { weaponInterface: "SCIMITAR" });
const mithScim = def(1329, "Mithril scimitar", "weapon", [5, 21, -2, 0, 0, 0, 1, 0, 0, 0, 20, 0, 0, 0], { weaponInterface: "SCIMITAR" });
const shortbow = def(841, "Shortbow", "weapon", [0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0], { weaponInterface: "SHORTBOW", ranged: { ammo: ["Bronze arrow"] } });
const dragonMed = def(1149, "Dragon med helm", "head", [0, 0, 0, -1, 0, 33, 35, 36, -1, 34, 0, 0, 0, 0], { members: true });

test("score: a style's attack and strength, a little defence; a weapon of another style is worth nothing to it", () => {
    assert.ok(G.score(mithScim, "melee") > G.score(ironScim, "melee"));
    assert.equal(G.score(shortbow, "melee"), 0);
    assert.ok(G.score(shortbow, "ranged") > 0);
    assert.ok(G.score(coif, "ranged") > G.score(ironHelm, "ranged"), "a coif is a ranger's helm");
    assert.ok(G.score(runeHelm, "melee") > G.score(ironHelm, "melee"));
});

test("what it carries is worn, what it banked is taken out, before anything is bought", () => {
    const worn = { head: ironHelm, weapon: ironScim };
    const carried = G.next({ style: "melee", worn, candidates: [{ def: runeHelm, where: "shop", price: 20000 }, { def: mithScim, where: "carried" }], coins: 50000 });
    assert.equal(carried.do, "equip", "wearing what it carries costs nothing: first");
    const buys = G.next({ style: "melee", worn, candidates: [{ def: runeHelm, where: "shop", price: 20000 }, { def: mithScim, where: "ge", price: 1000 }], coins: 50000 });
    assert.equal(buys.item, "Mithril scimitar", "among what costs it, the biggest gain first");
    const owned = G.next({ style: "melee", worn, candidates: [{ def: mithScim, where: "ge", price: 1000 }, { def: runeHelm, where: "bank" }], coins: 50000 });
    assert.deepEqual([owned.do, owned.items], ["withdraw", ["Rune full helm"]]);
    const only = G.next({ style: "melee", worn, candidates: [{ def: mithScim, where: "carried" }] });
    assert.deepEqual([only.do, only.item, only.gear.slot], ["equip", "Mithril scimitar", "weapon"]);
});

test("nothing it cannot wear, no members' item on a free world, nothing it cannot pay for, no step for a tiny gain", () => {
    const worn = { head: ironHelm };
    assert.equal(G.next(fakeSdk({ worn, candidates: [{ def: runeHelm, where: "shop", price: 20000 }], canWear: id => id !== 1163, coins: 1e6 })), null);
    assert.equal(G.next({ worn, candidates: [{ def: dragonMed, where: "ge", price: 50000 }], coins: 1e6, members: false }), null);
    assert.equal(G.next({ worn, candidates: [{ def: runeHelm, where: "ge", price: 20000 }], coins: 100 }), null);
    assert.equal(G.next({ worn: { head: runeHelm }, candidates: [{ def: { ...runeHelm, id: 9, name: "Rune helm (g)", bonuses: [0, 0, 0, -6, -2, 31, 32, 27, -1, 30, 0, 0, 0, 0] }, where: "carried" }] }), null);
});

// Live 28 Dec 2026: 85 of 500 new accounts, a bronze set in the bank, spent 2,100 of 5,000 coins on an Amulet of power and walked for iron before a first fight.
test("a beginner with a weapon, body and legs on fights before it shops for better; what it owns it still puts on", () => {
    const body = def(1117, "Bronze platebody", "body", [0, 0, 0, -30, -10, 15, 14, 9, -6, 14, 0, 0, 0, 0]), legs = def(1075, "Bronze platelegs", "legs", [0, 0, 0, -21, -7, 8, 7, 6, -4, 7, 0, 0, 0, 0]);
    const set = { weapon: ironScim, body, legs }, sold = [{ def: mithScim, where: "ge", price: 1000 }], hunted = [{ def: runeHelm, where: "drop", npc: "Goblin", rarity: 1 / 16 }];
    const ask = (level, worn, candidates) => G.next({ level, worn, candidates, coins: 5000 })?.do ?? null;
    assert.equal(ask(3, set, sold), null);
    assert.equal(ask(3, set, hunted), null);
    assert.equal(ask(3, set, [...sold, { def: ironHelm, where: "bank" }]), "withdraw");
    assert.equal(ask(3, { weapon: ironScim, body }, sold), "buy", "not dressed yet");
    assert.equal(ask(10, set, sold), "buy", "it has fought a while");
    assert.equal(ask(undefined, set, sold), "buy", "level not known");
});

test("buy or hunt: the cheaper in its hours; hunting pays for itself with loot; a thrifty or combat-loving character leans to hunting", () => {
    const common = { price: 20000, rarity: 1 / 128, killsPerHour: 100, earnPerHour: 100000 };
    assert.equal(G.buyOrHunt(common).way, "buy", "0.2 h of earning beats 1.3 h of kills");
    assert.equal(G.buyOrHunt({ ...common, lootPerKill: 700 }).way, "buy", "the loot of 128 kills (89,600) leaves 0.38 h, still more than 0.2 h");
    assert.equal(G.buyOrHunt({ ...common, lootPerKill: 900 }).way, "hunt", "the loot of 128 kills (115,200) pays for nearly all of it");
    assert.equal(G.buyOrHunt({ ...common, price: 150000 }).way, "hunt", "1.5 h of earning against 1.3 h of kills");
    assert.equal(G.buyOrHunt({ ...common, price: 110000, persona: { thrift: 80 } }).way, "hunt", "thrifty: the price feels 1.5 times");
    assert.equal(G.buyOrHunt({ ...common, price: 110000 }).way, "buy");
    assert.equal(G.buyOrHunt({ price: null, rarity: 1 / 512, killsPerHour: 60 }).way, "hunt", "it cannot pay: hunting is the way");
});

test("a hunt names the monster and the kills it expects; the likeliest dropper is chosen", () => {
    const worn = { head: ironHelm };
    const step = G.next({ worn, candidates: [{ def: runeHelm, where: "drop", npc: "Fire giant", rarity: 1 / 128 }, { def: runeHelm, where: "drop", npc: "Moss giant", rarity: 1 / 512 }], coins: 0 });
    assert.deepEqual([step.do, step.npc, step.item], ["hunt", "Fire giant", "Rune full helm"]);
    assert.match(step.why, /about 128 kills/);
});

test("no hunt past its patience: an Amulet of avarice at 1/4186 is never hunted, a patient character goes further", () => {
    const worn = { head: ironHelm };
    const far = [{ def: runeHelm, where: "drop", npc: "Revenant pyrefiend", rarity: 1 / 4186 }];
    assert.equal(G.next({ worn, candidates: far, coins: 0 }), null);
    const mid = [{ def: runeHelm, where: "drop", npc: "Moss giant", rarity: 1 / 400 }];
    assert.equal(G.next({ worn, candidates: mid, coins: 0, persona: { patience: 50 } }), null, "300 kills at patience 50");
    assert.equal(G.next({ worn, candidates: mid, coins: 0, persona: { patience: 90 } })?.do, "hunt", "460 kills at patience 90");
});

test("ranged and magic: armour slots only (their weapons come with ammunition or runes); a ranger takes the coif", () => {
    const step = G.next({ style: "ranged", worn: { head: ironHelm, weapon: shortbow }, candidates: [{ def: coif, where: "bank" }, { def: mithScim, where: "carried" }] });
    assert.deepEqual([step.do, step.items], ["withdraw", ["Coif"]]);
});

test("gather: worn by slot, the bag and bank, coin shops at the item's value, the Exchange's quote, drop tables with the rest of their loot", () => {
    const defs = { 1153: { ...ironHelm, value: 154 }, 1163: { ...runeHelm, value: 20000 }, 1329: { ...mithScim, value: 1040 }, 526: { id: 526, name: "Bones", value: 1 }, 995: { id: 995, name: "Coins", value: 1 } };
    const ids = { "Rune full helm": 1163 };
    const g = G.gather(fakeSdk({ item: id => defs[id] ?? null, itemId: n => ids[n] ?? null, worn: [{ id: 1153 }], carried: [{ id: 1329 }, { id: 526 }], banked: [["Rune full helm", 1], ["Bones", 5]],
        shops: [{ keepers: [{ name: "Peksa" }], stock: [{ id: 1153 }] }, { currency: "Tokkul", keepers: ["Hur-Tel"], stock: [{ id: 1163 }] }],
        monsters: ["Fire giant"], drops: npc => npc === "Fire giant" ? [{ id: 1163, rarity: 1 / 128 }, { id: 995, rarity: 1 / 2 }, { id: 526, rarity: 1 }] : [],
        gePrice: id => id === 1163 ? 21000 : null }));
    assert.equal(g.worn.head.name, "Iron full helm");
    const where = g.candidates.map(c => c.def.name + "@" + c.where);
    assert.deepEqual(where.sort(), ["Iron full helm@shop", "Mithril scimitar@carried", "Rune full helm@bank", "Rune full helm@drop", "Rune full helm@ge"].sort(), "bones and coins are not worn; a Tokkul shop is not a coin shop");
    assert.equal(g.candidates.find(c => c.where === "drop").lootPerKill, 2, "half a coin and a bone per kill (1.5), rounded");
    assert.equal(g.candidates.find(c => c.where === "shop").price, 154);
    assert.equal(G.gather(fakeSdk({ item: id => defs[id] ?? null, itemId: () => null, shops: [{ keepers: ["Peksa"], stock: [{ id: 1153 }] }], failed: n => n === "Iron full helm" })).candidates.length, 0, "not what it lately failed to buy");
});

test("the plugin: gear before the old weapon upgrade, a hunt is a fight for the item, a failed gear step is noted", () => {
    const src = require("./fixtures/source.cjs").source();
    // A weapon in hand and room in the bag first; the gear list after them (live 2026-12-20: Mid 5).
    assert.match(src, /return Fighting\.readyOrder\(\{ upgrading, room, kitStep, arming, gearing \}\);/);
    const order = require("../../../src/Fighting.LivingPlayer.js").readyOrder, buy = { do: "buy", item: "Dragon boots" }, whip = { do: "buy", item: "Abyssal whip" }, room = { do: "bank", items: ["Bow string"] };
    assert.equal(order({ upgrading: whip, room, gearing: buy }).preparing, "an upgrade");
    assert.equal(order({ room, arming: whip }).preparing, "room in the bag");
    assert.equal(order({ room, gearing: buy }).preparing, "room in the bag");
    assert.equal(order({ arming: whip, gearing: buy }).preparing, "a weapon");
    assert.equal(order({ gearing: buy }).preparing, "better gear");
    // Every fight gets the same preparation, a quest's or an item's too, not only training (owner, 2026-12-20).
    assert.match(src, /if \(step\?\.do === "fight" && step !== fightStep [^\n]*\n\s*const prep = prepFor\(step\);/);
    assert.doesNotMatch(src, /const upgrading = [^\n]*!gearing/);
    // A hunt only at the hunted monster, never the training fallback.
    assert.match(src, /if \(g\.do === "hunt"\) \{ const f = fightForItem\(\[g\.npc\], g\.item\); return f && String\(f\.target \?\? ""\)\.toLowerCase\(\) === String\(g\.npc\)\.toLowerCase\(\)/);
    assert.match(src, /places = Places\.note\(places, Places\.key\("gear", 0, 0, step\.gear\.to \+ .*\), worked, now\)/);
});

test("gear and weapon upgrades are weighed with food in the bag (a fighter nearly always carries some)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const gearing = fighting\?\.do === "fight" && !arming \? /);
    assert.match(src, /const upgrading = fighting\?\.do === "fight" && melee && !arming && !Gear\.fightsFirst\(Fighting\.combatLevel\(lv\), dressed\) \? Fighting\.upgrade/);
});

test("armour it saw nowhere is priced on the Exchange from the market list, and bought when it beats what it wears", () => {
    const Gear = require("../../../src/Gear.LivingPlayer");
    assert.ok(Gear.MARKET.includes("Iron full helm") && Gear.MARKET.includes("Rune platebody"));
    const helm = { id: 1153, name: "Iron full helm", equipSlot: 0, bonuses: [0, 0, 0, -6, -2, 6, 7, 5, -1, 6, 0, 0, 0, 0] };
    const { candidates } = Gear.gather(fakeSdk({ item: id => (id === 1153 ? helm : null), itemId: () => 1153, market: [1153], gePrice: id => (id === 1153 ? 160 : null) }));
    assert.deepEqual(candidates.map(c => [c.where, c.price]), [["ge", 160]]);
    assert.equal(Gear.gather(fakeSdk({ item: id => (id === 1153 ? helm : null), itemId: () => 1153, gePrice: () => 160 })).candidates.length, 0, "without the market list it never looked");
});

test("its best gear sets are kept: per style and slot the best it can wear now and the best it owns", () => {
    const Gear = require("../../../src/Gear.LivingPlayer");
    const arm = (id, name, slot, d) => ({ id, name, equipSlot: Gear.SLOT[slot], bonuses: [0, 0, 0, 0, 0, d, d, d, 0, d, 0, 0, 0, 0] });
    const owned = [arm(1, "Bronze full helm", "head", 4), arm(2, "Iron full helm", "head", 6), arm(3, "Rune full helm", "head", 30), arm(4, "Bronze sq shield", "shield", 5)];
    const keep = Gear.keepSet(fakeSdk({ owned, canWear: id => id !== 3 }));
    assert.deepEqual([...keep].sort(), ["bronze sq shield", "iron full helm", "rune full helm"]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const keepFor = n => keepForAccount\(n\) \|\| \(bestGear\.has\(/);
    assert.match(src, /if \(\["sell", "ge-sell"\]\.includes\(step\.do\) && \(step\.items \?\? \[\]\)\.some\(n => bestGear\.has/);
});

test("the loadout, not the slot: a two-handed weapon is judged against the weapon and the shield it puts away (audit 2026-12-20)", () => {
    const kite = def(1195, "Rune kiteshield", "shield", [0, 0, 0, -8, -2, 44, 48, 46, -1, 46, 0, 0, 0, 0]);
    const adds3 = def(1307, "Iron 2h sword", "weapon", [-4, 13, 8, -4, 0, 0, 0, 0, 0, -1, 14, 0, 0, 0], { weaponInterface: "TWO_HANDED_SWORD", twoHanded: true });
    const gain = G.score(adds3, "melee") - G.score(ironScim, "melee");
    assert.ok(gain >= G.MIN_GAIN && gain < G.score(kite, "melee"), "better than the scimitar alone, worse than scimitar and shield");
    // With the shield worn it stays; with no shield the same sword is an upgrade.
    assert.equal(G.next({ worn: { weapon: ironScim, shield: kite }, candidates: [{ def: adds3, where: "carried" }] }), null);
    assert.equal(G.next({ worn: { weapon: ironScim }, candidates: [{ def: adds3, where: "carried" }] })?.item, "Iron 2h sword");
    // A two-handed weapon that beats both together is still taken.
    const big = def(1319, "Rune 2h sword", "weapon", [-4, 69, 50, -4, 0, 0, 0, 0, 0, -1, 70, 0, 0, 0], { weaponInterface: "TWO_HANDED_SWORD", twoHanded: true });
    const weak = def(1173, "Bronze sq shield", "shield", [0, 0, 0, -6, -2, 5, 6, 4, 0, 5, 0, 0, 0, 0]);
    assert.equal(G.next({ worn: { weapon: ironScim, shield: weak }, candidates: [{ def: big, where: "bank" }] })?.items?.[0], "Rune 2h sword");
});

// The audit of 2026-12-23: offered with a scimitar in hand, the 2h sword of its metal was chosen 14 times of 14, shield put away and all.
test("a weapon is worth its damage a tick: a scimitar beats the longsword, battleaxe and 2h sword of its metal; a whip beats a scimitar", () => {
    const w = (id, name, bonuses, attackSpeed, twoHanded = false) => def(id, name, "weapon", bonuses, { attackSpeed, twoHanded });
    const rune = { scimitar: w(1333, "Rune scimitar", [7, 45, -2, 0, 0, 0, 1, 0, 0, 0, 44, 0, 0, 0], 4), longsword: w(1303, "Rune longsword", [38, 47, -2, 0, 0, 0, 3, 2, 0, 0, 49, 0, 0, 0], 5),
        battleaxe: w(1373, "Rune battleaxe", [-2, 48, 43, 0, 0, 0, 0, 0, 0, -1, 64, 0, 0, 0], 6), sword2h: w(1319, "Rune 2h sword", [-4, 69, 50, -4, 0, 0, 0, 0, 0, -1, 70, 0, 0, 0], 7, true) };
    const whip = w(4151, "Abyssal whip", [0, 82, 0, 0, 0, 0, 0, 0, 0, 0, 82, 0, 0, 0], 4), bronze = w(1321, "Bronze scimitar", [1, 7, -2, 0, 0, 0, 1, 0, 0, 0, 6, 0, 0, 0], 4);
    const beats = (hand, other) => Boolean(G.next({ worn: { weapon: hand }, candidates: [{ def: other, where: "carried" }], members: true }));
    for (const slow of ["longsword", "battleaxe", "sword2h"]) {
        assert.equal(beats(rune.scimitar, rune[slow]), false, slow);
        assert.equal(beats(rune[slow], rune.scimitar), true, "back from the " + slow);
        assert.equal(beats(bronze, rune[slow]), true, "a far better metal is worth its slower swing");
    }
    assert.equal(beats(rune.scimitar, whip), true);
    const { attackSpeed: _, ...unknown } = rune.sword2h;
    assert.ok(G.score(unknown, "melee") > 0, "an SDK that does not say the speed: scored as before");
});

test("a paid upgrade is worth its trip: a point or two on a full kit is not bought across the map, free ones and a bare slot are still filled (live 2026-12-23)", () => {
    const def = (id, name, slot, attack, strength, defence = 0) => ({ id, name, equipSlot: slot, bonuses: [0, attack, 0, 0, 0, defence, defence, defence, defence, defence, strength, 0, 0, 0] });
    const worn = { weapon: { ...def(1, "Rune scimitar", 3, 45, 44), attackSpeed: 4 }, body: def(2, "Rune platebody", 4, 0, 0, 80), legs: def(3, "Rune platelegs", 7, 0, 0, 50), neck: def(4, "Amulet of strength", 2, 0, 10) };
    const cape = def(5, "Cape of legends", 1, 0, 0, 7), helm = def(6, "Rune full helm", 0, 0, 0, 32);
    const next = (candidates, w = worn) => G.next({ worn: w, candidates, coins: 1e6 });
    assert.equal(next([{ def: cape, where: "shop", price: 450 }]), null);
    assert.equal(next([{ def: cape, where: "carried" }]).do, "equip");
    assert.equal(next([{ def: helm, where: "shop", price: 35000 }]).item, "Rune full helm");
    assert.equal(next([{ def: cape, where: "shop", price: 450 }], {}).item, "Cape of legends", "to someone with nothing it is something");
});

test("a toy with no bonus at all is no weapon, however fast it swings (combat test: level-1 accounts gave up a Bronze scimitar for a Goblin paint cannon)", () => {
    const { score } = require("../../../src/Gear.LivingPlayer.js");
    const toy = { name: "Goblin paint cannon", equipSlot: 3, weaponInterface: "UNARMED", attackSpeed: 3, bonuses: Array(14).fill(0) };
    const scimitar = { name: "Bronze scimitar", equipSlot: 3, weaponInterface: "SCIMITAR", attackSpeed: 4, bonuses: [1, 7, -2, 0, 0, 0, 0, 0, 0, 0, 6, 0, 0, 0] };
    assert.equal(score(toy, "melee"), 0);
    assert.ok(score(scimitar, "melee") > 0);
});

// Live 2026-12-23: a Melee 1 bot spent its hour walking to shops for a cape behind the Legends' Guild's gate and spears that were not sold.
test("after a purchase that failed it stops shopping for gear for a while: what it owns is still worn, and it goes to fight", () => {
    const items = { 1153: ironHelm, 1163: runeHelm };
    const world = fakeSdk({ item: id => items[id] ?? null, itemId: n => Object.values(items).find(d => d.name === n)?.id ?? null,
        shops: [{ keepers: ["Peksa"], stock: [{ id: 1163 }] }], market: [1163], gePrice: () => 500 });
    const where = o => G.gather({ ...world, ...o }).candidates.map(c => c.where).sort();
    assert.deepEqual(where({ carried: [{ id: 1153 }] }), ["carried", "ge", "ge", "shop"]);
    assert.deepEqual(where({ carried: [{ id: 1153 }], resting: true }), ["carried"]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /resting: where => Places\.avoid\(places, GEAR_SHOPPING\[where\], now\)/);
    assert.match(src, /if \(step\.do === "buy"\) places = Places\.note\(places, GEAR_SHOPPING\[step\.via === "ge" \? "ge" : "shop"\], worked, now\);/);
});

// Live 2026-12-26: 33 of 200 bots walked for an iron spear to a blacksmith past monsters far above them, turned back and shopped no more,
// with the Exchange selling them all it had.
test("a shop it could not get to leaves the Exchange, and an Exchange offer that failed leaves the shops", () => {
    const items = { 1163: runeHelm }, shops = [{ keepers: ["Peksa"], stock: [{ id: 1163 }] }];
    const where = o => G.gather(fakeSdk({ item: id => items[id] ?? null, itemId: () => 1163, shops, gePrice: () => 500, ...o })).candidates.map(c => c.where).sort();
    assert.deepEqual(where({}), ["ge", "shop"]);
    assert.deepEqual(where({ failed: (n, by) => by === "shop" }), ["ge"], "this item in the shops");
    assert.deepEqual(where({ failed: (n, by) => by === "ge" }), ["shop"]);
    assert.deepEqual(where({ resting: by => by === "shop" }), ["ge"], "every shop");
    assert.deepEqual(where({ resting: by => by === "ge" }), ["shop"]);
});
