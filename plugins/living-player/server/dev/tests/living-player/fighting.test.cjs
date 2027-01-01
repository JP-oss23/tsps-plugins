"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const F = require("../../../src/Fighting.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const { verdict, snapshot, STATUS } = require("../../../src/Activity.LivingPlayer.js");

// Live 2026-12-27 (Hopespear's Will): out of food beside Mosschin it "fled" 16 times to where no way leads, 35 hitpoints left, and never hit back.
test("a bare-handed quest fight out of food is fought on while it is well enough", () => {
    const step = { do: "qh-npc", option: "Attack", quest: "hopespears_will", why: "Defeat Mosschin WITHOUT using weapons, armour, or magic. He attacks using Melee." };
    const ctx = { persona: { risk: 20 }, itemId: () => 1, banked: () => 100, acquire: n => ({ do: "fish", n }), inventory: [], attacked: true };
    assert.equal(F.provision(step, ctx), step);
    assert.equal(F.provision(step, { ...ctx, hurt: true }).do, "flee");
    assert.equal(F.provision({ ...step, why: "Kill the black demon." }, ctx).do, "flee", "any other enemy: as before");
});

// Live 2026-12-27 (Rag and Bone Man II, bones in half the bag): a shark to the bank for a waterskin's slot, the shark out again (15/16), for good.
test("a quest fight's food leaves the slot of what its trip still has to buy", () => {
    const step = { do: "qh-npc", option: "Attack", quest: "rag_and_bone_man_ii" }, shark = { name: "Shark", id: 1 }, bone = { name: "Rat bone", id: 2 };
    const bag = (sharks, bones) => [...Array(sharks).fill(shark), ...Array(bones).fill(bone)];
    const ctx = { persona: { risk: 20 }, itemId: () => 1, banked: () => 100, acquire: n => ({ do: "fish", n }) };
    assert.equal(F.provision(step, { ...ctx, inventory: bag(15, 12), owing: 1 }), step, "the one free slot is the waterskin's");
    assert.equal(F.provision(step, { ...ctx, inventory: bag(15, 12) }).do, "withdraw", "nothing to buy: the last shark");
    assert.equal(F.provision(step, { ...ctx, inventory: bag(3, 12), owing: 1 }).do, "withdraw", "too little food, whatever it has to buy");
    const all = require("./fixtures/source.cjs").source();
    assert.match(all, /owing: Life\.tripWant\(/);
});

test("combat provisions apply to every planned attack, count edible slots and respect explicit quest limits", () => {
    for (const [risk, want] of [[80, 8], [50, 12], [20, 16]]) {
        const inventory = Array(want - 1).fill({ name: "Shrimps", id: 1 });
        const ctx = { inventory, persona: { risk }, itemId: () => 1, acquire: n => ({ do: "fish", n }) };
        for (const step of [{ do: "fight", target: "Chicken" }, { do: "cast" }, { do: "qh-npc", option: "Attack", quest: "a" }]) {
            assert.equal(F.provision(step, ctx).n, want);
            assert.equal(F.provision(step, { ...ctx, banked: () => 1 }).do, "withdraw");
            assert.equal(F.provision(step, { ...ctx, attacked: true }).do, step.quest ? "qh-npc" : "flee", "a quest's own enemy is fought on");
            assert.equal(F.provision(step, { ...ctx, inventory: [...inventory, { name: "Shrimps", id: 2 }] }).do, "bank");
            assert.equal(F.provision(step, { ...ctx, inventory: [...inventory, inventory[0]] }), step);
        }
        assert.equal(F.provision({ do: "fight", questFoodLimit: 2 }, ctx).do, "fish");
        assert.equal(F.provision({ do: "fight", quest: "a", questFoodLimit: 2 }, ctx).do, "fight");
        assert.equal(F.provision({ do: "cast", teleport: true }, ctx).do, "cast");
    }
});

test("melee walks to contact, bows and spells need range and sight on the same floor", () => {
    const fence = { index: 1, x: 5, y: 0 }, wall = { index: 2, x: 2, y: 0 };
    const sdk = fakeSdk({ self: () => 0, location: () => ({ x: 0, y: 0 }), index: n => n.index,
        npcsNear: () => [wall, fence], canReachEntity: (_, n) => n === wall,
        attackReach: () => ({ style: "melee", distance: 1 }), projectileClear: (_, from, to) => to.index === 1 });
    assert.equal(F.attackable(sdk, [fence, wall]), wall);
    assert.equal(F.attackable(sdk, [fence]), null);
    sdk.attackReach = () => ({ style: "ranged", distance: 5 });
    assert.equal(F.attackable(sdk, [wall, fence]), fence);
    assert.equal(F.attackable(sdk, [wall, { ...fence, z: 1 }, { ...fence, x: 6 }]), null);
    assert.equal(F.attackable(sdk, [wall, fence], true), fence);
    assert.equal(F.attackable(sdk, [wall, { ...fence, x: 11 }], true), null);
});

test("a safe shot at the intended site avoids travel and wrong gear stops departure", () => {
    const area = { x: 10, y: 0 }, step = { target: "Imp", style: "ranged", area };
    const npc = { name: "Imp", index: 4, x: 5, y: 0, options: ["Attack"] };
    const sdk = fakeSdk({ self: () => 1, location: () => ({ x: 0, y: 0 }), getPlayer: () => ({ index: 1 }),
        getNearbyNpcs: () => [npc], attackReach: () => ({ style: "ranged", distance: 6 }), projectileClear: () => true });
    assert.equal(F.departure(sdk, step).walk, false);
    npc.interactingIndex = 2;
    assert.equal(F.departure(sdk, step).walk, true);
    npc.interactingIndex = null;
    sdk.projectileClear = () => false;
    assert.equal(F.departure(sdk, step).walk, true);
    sdk.attackReach = () => ({ style: "melee", distance: 1 });
    assert.match(F.departure(sdk, step).restock, /planned ranged/);
});

test("gates respect direction, floor, open state, previous attempts and current Ranged", () => {
    const P = require("../../../src/Places.LivingPlayer.js");
    const at = { x: 0, y: 0 }, target = { x: 6, y: 0 };
    const door = { name: "Gate", x: 3, y: 0, options: ["Open"] };
    const locs = [{ ...door, x: -1 }, { ...door, y: 3 }, { ...door, z: 1 }, { ...door, options: ["Close"] }, door];
    assert.equal(P.blockingDoor(locs, at, target, new Set()), door);
    assert.equal(P.blockingDoor(locs, at, target, new Set(["3,0,0"])), null);
    const denial = { serial: 3, type: "typed", text: "Ranging Guild Doorman|Hey you can't come in here. You must be a level 40 ranger to enter." };
    assert.equal(P.guildDenial([denial], 3), 0);
    assert.equal(P.guildDenial([{ ...denial, from: "player" }], 2), 0);
    const places = { [P.guildKey(target)]: { ranged: P.guildDenial([denial], 2) } };
    for (const level of [36, 40, 36]) {
        const sdk = fakeSdk({ getSkills: () => [{ name: "Ranged", level, baseLevel: 36 }] });
        assert.equal(P.shopAllowed(places, target, sdk), level >= 40);
        assert.ok(P.shopAllowed(places, at, sdk));
    }
});
const persona = { aspiration: "maxing", patience: 50, thrift: 50, risk: 80, likes: {} };
const rules = Account.policy({ mode: "none", build: "main", persona });
const everywhere = () => ({ x: 3250, y: 3270, z: 0 });
const fresh = { attack: 1, strength: 1, defence: 1, hitpoints: 10, prayer: 1 };

test("combat level from base levels: a fresh account is 3", () => {
    assert.strictEqual(F.combatLevel(fresh), 3);
    assert.strictEqual(F.combatLevel({ ...fresh, attack: 20, strength: 20, defence: 20, hitpoints: 20 }), 23);
});

test("a fresh character fights giant rats, cows or goblins, a bold one higher, a cautious one lower; never one no map shows", () => {
    // One of the strongest few worth its time (half its level or more), by its seed: characters differ (owner: "We want variety").
    const picks = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(seed => F.target({ levels: fresh, persona, seed }).name));
    assert.ok(picks.size > 1, [...picks].join());
    assert.ok([...picks].every(n => F.MONSTERS.find(m => m.name === n).level * 2 >= 3 && F.MONSTERS.find(m => m.name === n).level <= 3), [...picks].join());
    assert.strictEqual(F.target({ levels: fresh, persona, prefer: "Giant rat" }).name, "Giant rat", "the chooser's pick when it qualifies");
    assert.ok(F.target({ levels: fresh, persona: { risk: 20 } }).level <= 2);
    assert.strictEqual(F.target({ levels: { ...fresh, attack: 10, strength: 10 }, persona: { risk: 80 } }).name, "Al Kharid warrior");
    assert.strictEqual(F.target({ levels: fresh, persona, near: n => n === "Cow" }).name, "Cow");
    assert.strictEqual(F.target({ levels: fresh, persona, near: () => false }), null);
});

test("it wields the best weapon it carries, and keeps a better one wielded", () => {
    assert.strictEqual(F.betterWeapon({ carried: ["Bronze dagger", "Bronze sword"] }), "Bronze sword");
    assert.strictEqual(F.betterWeapon({ carried: ["Bronze dagger"], wielded: "Bronze sword" }), null);
    // A weapon it wields that the list does not know (chosen by the gear check) is kept: no swap back to bronze.
    assert.strictEqual(F.betterWeapon({ carried: ["Bronze scimitar"], wielded: "Rune 2h sword", attack: 40 }), null);
    const step = F.next({ levels: fresh, rules, persona, carried: ["Bronze sword"], area: everywhere });
    assert.deepStrictEqual([step.do, step.item], ["equip", "Bronze sword"]);
});

test("the fight step: the monster, where the map shows it, what to loot, when to eat and leave", () => {
    const step = F.next({ levels: fresh, rules, persona, carried: ["Shrimps", "Shrimps"], wielded: "Bronze sword", area: everywhere, prefer: "Giant rat" });
    assert.strictEqual(step.do, "fight");
    assert.strictEqual(step.target, "Giant rat");
    assert.ok(step.eatBelow > step.leaveBelow);
    const noFood = F.next({ levels: fresh, rules, persona, wielded: "Bronze sword", area: everywhere });
    assert.strictEqual(noFood.eatBelow, 0);
    assert.ok(noFood.leaveBelow >= 0.4);
    const skiller = Account.policy({ mode: "none", build: "skiller", persona });
    assert.strictEqual(F.next({ levels: fresh, rules: skiller, persona, area: everywhere }), null);
});

test("a fight is judged by combat XP; nothing gained is FAILED; walking nowhere is UNREACHABLE", () => {
    const before = snapshot({ skills: [{ name: "Attack", experience: 0 }, { name: "Hitpoints", experience: 1154 }] });
    const after = snapshot({ inventory: [{ name: "Cowhide" }], skills: [{ name: "Attack", experience: 64 }, { name: "Hitpoints", experience: 1175 }] });
    assert.strictEqual(verdict({ do: "fight", target: "Cow" }, before, after, { kills: 2 }).status, STATUS.SUCCESS);
    assert.strictEqual(verdict({ do: "fight", target: "Cow" }, before, before, { kills: 0 }).status, STATUS.FAILED);
    assert.strictEqual(verdict({ do: "fight", target: "Cow" }, before, before, { walk: "failed: no route" }).status, STATUS.UNREACHABLE);
    assert.strictEqual(verdict({ do: "fight", target: "Cow" }, before, before, { left: "health low, no food" }).status, STATUS.UNSAFE);
});

test("supply: food in the bag means ready; banked food is withdrawn; none means prepare (fish and cook)", () => {
    const bag = Array(8).fill("Shrimps");
    assert.strictEqual(F.supply({ carried: bag, persona, rules }), null);
    const w = F.supply({ carried: ["Shrimps"], banked: n => (n === "Trout" ? 30 : 0), persona, rules });
    assert.strictEqual(w.do, "withdraw");
    assert.deepStrictEqual(w.items, ["Trout"]);
    assert.strictEqual(w.amounts.Trout, 7);
    assert.strictEqual(F.supply({ carried: [], persona, rules }).do, "prepare");
    // Noted food (bought on the Exchange) is not food in hand: it is banked, and the bank gives it back as food.
    const paper = F.supply({ carried: ["Monkfish"], noted: ["Monkfish"], persona, rules });
    assert.deepStrictEqual([paper.do, paper.items], ["bank", ["Monkfish"]]);
    assert.ok(F.foodWanted({ risk: 20 }) > F.foodWanted({ risk: 80 }), "a cautious fighter packs more food");
});

test("arm: an unarmed fighter takes a banked weapon, else a free spawn before a shop; armed or carrying one, nothing", () => {
    const route = w => w.name === "Bronze axe" ? { do: "fetch", item: w.name, via: "spawn" } : w.name === "Bronze scimitar" ? { do: "buy", item: w.name, via: "shop" } : w.name === "Bronze sword" ? { do: "buy", item: w.name, via: "ge" } : null;
    assert.strictEqual(F.arm({ wielded: "Bronze dagger", rules, route }), null);
    assert.strictEqual(F.arm({ carried: ["Bronze axe"], rules, route }), null);
    assert.deepStrictEqual(F.arm({ banked: n => (n === "Bronze sword" ? 1 : 0), rules, route }).items, ["Bronze sword"]);
    const s = F.arm({ rules, route });
    assert.deepStrictEqual([s.do, s.item], ["fetch", "Bronze axe"]);
    assert.strictEqual(F.arm({ rules, route: w => w.name === "Bronze scimitar" ? { do: "buy", item: w.name, via: "shop" } : null }).do, "buy");
    assert.strictEqual(F.arm({ rules, route: w => ({ do: "buy", item: w.name, via: "ge" }) }).via, "ge", "the Exchange when no shop or spawn gives one");
    assert.strictEqual(F.arm({ rules, route: w => ({ do: "buy", item: w.name, via: w.name === "Bronze dagger" ? "shop" : "ge" }) }).via, "shop");
});

test("encounter: a kill only when the bar hit zero or the target vanished nearly dead; XP alone is not a kill", () => {
    assert.strictEqual(F.encounter({ max: 5, low: 0 }).killed, true);
    assert.strictEqual(F.encounter({ max: 5, low: 1, gone: true }).killed, true);
    const hitAndRan = F.encounter({ max: 5, low: 2, xp: 12, left: true });
    assert.deepStrictEqual([hitAndRan.killed, hitAndRan.damage, hitAndRan.retreated], [false, 3, true]);
    assert.strictEqual(F.encounter({ max: 5, low: 4, gone: true }).killed, false, "walked off healthy: someone else's or out of view");
    assert.strictEqual(F.encounter({ max: 5, low: 3, xp: 20 }).interrupted, true);
});

test("learn and opinion: food per kill, retreats and deaths make a monster too hard until the character's level rises", () => {
    let m = {};
    for (let i = 0; i < 3; i++) m = F.learn(m, { monster: "Giant rat", kills: 3, food: 13, xp: 50, retreated: true, cmb: 3 }, i);
    const o = F.opinion(m["giant rat"]);
    assert.strictEqual(o.tooHard, true);
    assert.match(o.why, /food a kill/);
    assert.strictEqual(F.opinion(F.learn({}, { monster: "Cow", kills: 2 }, 1).cow), null, "one trip teaches nothing");
    const fresh = { attack: 1, strength: 1, defence: 1, hitpoints: 10, prayer: 1 };
    const pick = F.next({ levels: fresh, rules, persona, carried: ["Bronze axe"], wielded: "Bronze axe", area: everywhere, monsters: m });
    assert.notStrictEqual(pick.target, "Giant rat");
    const stronger = F.next({ levels: { ...fresh, attack: 10, strength: 10 }, rules, persona, carried: [], wielded: "Bronze axe", area: everywhere, monsters: m });
    assert.strictEqual(stronger.do, "fight");
    for (let i = 0; i < 20; i++) m = F.learn(m, { monster: "M" + i, kills: 1 }, 10 + i);
    assert.strictEqual(Object.keys(m).length, 12, "bounded");
});

test("makeRoom: a bag full of logs is banked before preparing for a fight; food, weapons and tools stay", () => {
    const bag = [...Array(26).fill("Oak logs"), "Egg", "Small fishing net"];
    const s = F.makeRoom({ carried: bag, rules });
    assert.deepStrictEqual([s.do, s.items], ["bank", ["Oak logs", "Egg"]]);
    assert.strictEqual(F.makeRoom({ carried: Array(10).fill("Oak logs"), rules }), null);
    assert.strictEqual(F.makeRoom({ carried: [...Array(27).fill("Shrimps"), "Bronze axe"], rules }), null);
    assert.strictEqual(F.makeRoom({ carried: bag, rules: { bank: false } }).do, "drop");
});

test("upgrade: buy with carried coins, else take coins out, else sell surplus (carried, then banked); never with the reserve", () => {
    const shop = w => w.name === "Bronze scimitar" ? { do: "buy", item: w.name, via: "shop", keepers: ["Zeke"], price: 32 } : null;
    const up = o => F.upgrade({ wielded: "Bronze axe", attack: 1, rules, persona, route: shop, ...o });
    assert.deepStrictEqual([up({ coins: 40 }).do, up({ coins: 40 }).item], ["buy", "Bronze scimitar"]);
    const w = up({ coins: 10, bankedCoins: 30 });
    assert.deepStrictEqual([w.do, w.items, w.amounts.Coins], ["withdraw", ["Coins"], 22]);
    assert.deepStrictEqual(up({ carried: Array(20).fill("Oak logs") }).do, "sell");
    const fromBank = up({ banked: new Map([["oak logs", 50], ["shrimps", 20]]) });
    assert.deepStrictEqual([fromBank.do, fromBank.items], ["withdraw", ["Oak logs"]]);
    assert.strictEqual(up({}), null, "nothing to pay with");
    assert.strictEqual(up({ coins: 40, persona: { ...persona, thrift: 80 } })?.do !== "buy", true, "a thrifty character keeps a reserve");
    assert.strictEqual(F.upgrade({ wielded: "Bronze scimitar", coins: 999, rules, persona, route: shop }), null, "already the best");
});

test("upgrade never carries back surplus no shop would buy (live: Onion, five failed sales in a row)", () => {
    const shop = w => w.name === "Bronze scimitar" ? { do: "buy", item: w.name, via: "shop", keepers: ["Zeke"], price: 32 } : null;
    const refused = n => n === "Onion";
    const up = o => F.upgrade({ wielded: "Bronze axe", attack: 1, rules, persona, route: shop, unsellable: refused, ...o });
    assert.strictEqual(up({ carried: ["Onion", "Onion"] }), null, "nothing it can sell: no sale step");
    assert.deepStrictEqual(up({ carried: ["Onion", "Oak logs"] }).items, ["Oak logs"]);
    assert.strictEqual(up({ banked: new Map([["onion", 10]]) }), null);
});

test("makeRoom keeps raw fish it took out to cook for the fight (no bank-withdraw loop)", () => {
    assert.strictEqual(F.makeRoom({ carried: [...Array(27).fill("Raw shrimps"), "Bronze axe"], rules }), null);
});

test("confirmed and probable kills are kept apart; an avoided monster is reconsidered once the character is stronger in any way", () => {
    const c = F.encounter({ max: 5, low: 0 }), p = F.encounter({ max: 5, low: 1, gone: true });
    assert.deepStrictEqual([c.confirmed, c.probable, p.confirmed, p.probable], [true, false, false, true]);
    let m = {};
    const weak = F.power({ levels: { attack: 1, strength: 1, defence: 1, hitpoints: 10 }, wielded: "Bronze axe", carried: ["Shrimps"] });
    for (let i = 0; i < 3; i++) m = F.learn(m, { monster: "Giant rat", kills: 1, probable: 1, food: 10, retreated: true, power: weak }, i);
    assert.deepStrictEqual([m["giant rat"].kills, m["giant rat"].probable], [3, 3]);
    assert.strictEqual(F.opinion(m["giant rat"]).tooHard, true);
    const lv = { attack: 1, strength: 1, defence: 1, hitpoints: 10, prayer: 1 };
    const pick = o => F.next({ levels: lv, rules, persona, area: everywhere, monsters: m, carried: ["Shrimps"], prefer: "Giant rat", ...o });
    assert.notStrictEqual(pick({ wielded: "Bronze axe" }).target, "Giant rat", "same strength: still avoided");
    assert.strictEqual(pick({ wielded: "Bronze scimitar", carried: ["Shrimps", "Bronze scimitar"] }).target, "Giant rat", "a better weapon: reconsidered");
    assert.strictEqual(pick({ wielded: "Bronze axe", worn: ["Bronze axe", "Bronze full helm"] }).target, "Giant rat", "armour: reconsidered");
    assert.strictEqual(pick({ wielded: "Bronze axe", carried: ["Trout"] }).target, "Giant rat", "better food: reconsidered");
    assert.ok(F.stronger({ prayer: 1 }, { prayer: 0 }), "protection prayers count");
});

test("wantsLoot: each personality picks up different things, and says why", () => {
    const main = A => Account.policy({ mode: "none", build: "main", persona: A });
    const wealth = { aspiration: "wealth", likes: {} }, efficient = { aspiration: "maxing", efficiency: 90, likes: {} };
    const hoarder = { aspiration: "maxing", thrift: 80, likes: {} }, collector = { aspiration: "maxing", curiosity: 85, likes: {} };
    const iron = { aspiration: "maxing", likes: {} }, ironRules = Account.policy({ mode: "ironman", build: "main", persona: iron });
    assert.strictEqual(F.wantsLoot("Coins", { rules: main(efficient), persona: efficient }).take, true);
    assert.strictEqual(F.wantsLoot("Bronze med helm", { rules: main(wealth), persona: wealth, price: 30 }).take, true, "wealth: it sells");
    assert.strictEqual(F.wantsLoot("Bronze med helm", { rules: main(efficient), persona: efficient, price: 30 }).take, false, "efficient: not worth the detour");
    assert.strictEqual(F.wantsLoot("Cowhide", { rules: main(hoarder), persona: hoarder, price: 5 }).take, true, "hoarder keeps materials");
    assert.strictEqual(F.wantsLoot("Cowhide", { rules: ironRules, persona: iron, price: 5 }).why, "makes its own things");
    assert.strictEqual(F.wantsLoot("Cowhide", { rules: main(iron), persona: iron, price: 5 }).take, false);
    assert.strictEqual(F.wantsLoot("Raw beef", { rules: ironRules, persona: iron }).take, true, "an ironman cooks its own food");
    assert.strictEqual(F.wantsLoot("Clue scroll (beginner)", { rules: main(collector), persona: collector }).take, true, "collector");
    assert.strictEqual(F.wantsLoot("Bronze scimitar", { rules: main(iron), persona: iron, wielded: "Bronze axe" }).why, "a better weapon");
    assert.strictEqual(F.wantsLoot("Egg", { rules: main(iron), persona: iron, questNeeds: ["Egg"] }).take, true);
    assert.strictEqual(F.wantsLoot("Bronze med helm", { rules: main(wealth), persona: wealth, price: 30, free: 1 }).take, false, "full bag: only valuable");
});

test("even a planned chicken fight requires food", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    assert.strictEqual(F.supply({ carried: [], target: "Chicken" }).do, "prepare");
    assert.strictEqual(F.supply({ carried: [], target: "Cow" }).do, "prepare");
    assert.strictEqual(F.supply({ carried: [] }).do, "prepare");
});

test("a nearly penniless fighter keeps feathers to sell for its first tools; a richer one leaves them", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const persona = { efficiency: 50 };
    assert.strictEqual(F.wantsLoot("Feather", { persona, coins: 0, price: 2 }).take, true);
    assert.strictEqual(F.wantsLoot("Feather", { persona, coins: 500, price: 2 }).take, false);
});

test("earning coins sells surplus but never what its own activity needs", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const bag = ["Copper ore", "Tin ore", "Logs", "Feather"];
    assert.deepStrictEqual(F.earnFrom({ carried: bag, activity: "smithing" }).items, ["Logs", "Feather"]);
    assert.deepStrictEqual(F.earnFrom({ carried: bag, activity: "firemaking" }).items, ["Copper ore", "Tin ore", "Logs", "Feather"]);
    assert.deepStrictEqual(F.earnFrom({ carried: [...bag, "Tinderbox"], activity: "firemaking" }).items, ["Copper ore", "Tin ore", "Feather"]);
    assert.deepStrictEqual(F.earnFrom({ carried: bag, activity: "fishing" }).items, bag); // a penniless fisherman sells feathers for its first net
    assert.deepStrictEqual(F.earnFrom({ carried: [...bag, "Fly fishing rod"], activity: "woodcutting" }).items, ["Copper ore", "Tin ore", "Logs"]);
    assert.deepStrictEqual(F.earnFrom({ carried: [], banked: ["copper ore", "feather"], activity: "smithing" }).items, ["feather"]);
    assert.strictEqual(F.earnFrom({ carried: ["Copper ore"], activity: "smithing" }), null);
    assert.strictEqual(F.earnFrom({ carried: [], banked: ["logs"], bank: false }), null);
});

test("earning coins by fighting: `only` keeps a fighter to chickens even when it could take on more", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const rules = { combat: true, bank: true, trains: () => true };
    const levels = { attack: 20, strength: 20, defence: 20, hitpoints: 20 };
    const area = () => ({ x: 3230, y: 3295, z: 0 });
    assert.notStrictEqual(F.next({ levels, rules, persona: {}, area }).target, "Chicken");
    assert.strictEqual(F.next({ levels, rules, persona: {}, area, only: "Chicken" }).target, "Chicken");
    assert.strictEqual(F.next({ levels, rules, persona: {}, area: n => n === "Cow" ? area() : null, only: "Chicken" }).do, "idle");
});

test("an item no shop would buy is not offered again for a while", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    assert.deepStrictEqual(F.earnFrom({ carried: ["Feather", "Logs"], unsellable: n => n === "Feather" }).items, ["Logs"]);
    assert.strictEqual(F.earnFrom({ carried: ["Feather"], unsellable: () => true }), null);
});

test("surplus comes out of the bank a load at a time, not one of each (live: 2 logs sold for 2 coins, 40 trips)", () => {
    const w = F.earnFrom({ carried: ["Bronze axe"], banked: ["Oak logs", "Logs"], activity: "questing" });
    assert.strictEqual(w.do, "withdraw");
    assert.deepStrictEqual(w.amounts, { "Oak logs": 13, Logs: 13 });
});

test("makeRoom: raw fish stays when it may cook, and goes when it is not cooking (live: Bot 3588's bag of shrimps)", () => {
    const bag = ["Bronze axe", "Small fishing net", "Coins", ...Array(25).fill("Raw shrimps")];
    assert.strictEqual(F.makeRoom({ carried: bag, rules }), null);
    const s = F.makeRoom({ carried: bag, rules, keepRaw: false });
    assert.deepStrictEqual([s.do, s.items], ["bank", ["Raw shrimps"]]);
});

test("a quest's item takes the last free slot; anything else ordinary is left (live: Bot 5178 and Raw beef)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    assert.strictEqual(F.wantsLoot("Raw beef", { free: 1, questNeeds: ["Raw beef"] }).take, true);
    assert.strictEqual(F.wantsLoot("Cowhide", { free: 1, questNeeds: ["Raw beef"] }).take, false);
    assert.strictEqual(F.wantsLoot("Raw beef", { free: 0, questNeeds: ["Raw beef"] }).take, false, "no slot, no pickup");
});

test("a fight is remembered by its field, so a fenced one is skipped for another (live: Bot 5178, \"I can't reach that!\" at Lumbridge's east cows)", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const step = F.fightFor({ name: "Cow", level: 2, levels: { attack: 10, strength: 10, defence: 10, hitpoints: 12 }, rules: { combat: true }, at: { x: 3256, y: 3259, z: 0 }, need: "Raw beef" });
    assert.strictEqual(step.k, Places.key("fight", 3256, 3259, "cow"));
    // Where it fights next (Fighting.areaOf): the east field after a failure there is skipped for the next field; so is a block with
    // no way there, one past a gate it cannot pass (live: Mid 8 past the Ruins of Unkah gate), one too far, and one it may not enter.
    const east = { x: 3256, y: 3259, z: 0 }, north = { x: 3150, y: 3300, z: 0 }, here = { x: 3222, y: 3218, z: 0 }, now = 1e9;
    const pick = (places, extra = {}) => F.areaOf([east, north], { name: "Cow", here, places, now, ...extra });
    assert.strictEqual(pick({}), east);
    assert.strictEqual(pick(Places.note({}, step.k, false, now)), north, "the field where the fight failed");
    assert.strictEqual(pick(Places.note({}, Places.cutKey(east.x, east.y), false, now)), north, "no way to that block");
    assert.strictEqual(pick(Places.gate({}, east.x, east.y, now)), north, "past a requirement: its cell and the cells next to it");
    assert.strictEqual(pick({}, { allowed: a => a !== east }), north, "where it may not go");
    assert.strictEqual(F.areaOf([{ x: 3600, y: 3259, z: 0 }], { name: "Cow", here, places: {}, now }), null, "too far to walk to");
});

test("upgrade sells surplus only when, by what it last fetched, all of it could pay (live: 20 ores for 6 coins, twice, for 89)", () => {
    const shop = w => w.name === "Bronze scimitar" ? { do: "buy", item: w.name, via: "shop", keepers: ["Zeke"], price: 89 } : null;
    const ore = n => /ore$/i.test(n) ? 0.3 : null;
    const up = o => F.upgrade({ wielded: "Bronze axe", attack: 1, rules, persona, route: shop, ...o });
    const bag = Array(20).fill("Copper ore"), bank = new Map([["copper ore", 25]]);
    // 45 ores at 0.3 each and 56 coins: 69.5, short of 89, so it does not sell (and does not fetch more from the bank to sell).
    assert.strictEqual(up({ carried: bag, coins: 56, banked: bank, saleValue: ore }), null);
    // Never sold yet: worth one try, as before.
    assert.strictEqual(up({ carried: bag, coins: 56, banked: bank }).do, "sell");
    // Enough of it to pay: it sells.
    assert.strictEqual(up({ carried: bag, coins: 56, banked: new Map([["copper ore", 200]]), saleValue: ore }).do, "sell");
    // A price unknown for one surplus item: worth a try.
    assert.strictEqual(up({ carried: [...bag, "Oak logs"], coins: 56, banked: bank, saleValue: ore }).do, "sell");
});

test("the plugin gives upgrade what each surplus item last sold for (Journal prices)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.upgrade\(\{[\s\S]{0,1600}saleValue: n => Journal\.priceOf\(life, n, now\)\?\.sell \?\? null \}\)/);
});

test("makeRoom: spare copies of a weapon or tool go, one stays (live: Bot 7154's 25 bronze axes kept Juliet's message from fitting)", () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const bag = ["Hammer", "Coins", ...Array(24).fill("Bronze axe"), "Fishing rod", "Bronze pickaxe"];
    const s = Q.roomForGift({ do: "talk", room: 1, npc: "Juliet", quest: "romeo" }, bag, rules, F.makeRoom);
    assert.ok(s && s.items.includes("Bronze axe"), JSON.stringify(s));
    assert.strictEqual(s.amounts["Bronze axe"], 23);
    assert.strictEqual(F.makeRoom({ carried: [...Array(27).fill("Shrimps"), "Bronze axe"], rules }), null);
});

test("reachableFirst: the nearest NPC it can walk into reach of, else null", () => {
    const P = require("./fixtures/source.cjs").player();
    const npcs = [{ index: 1, name: "Imp" }, { index: 2, name: "Imp" }];
    const sdk = (reach) => (fakeSdk({ self: () => "me", npcsNear: () => [{ i: 1 }, { i: 2 }], index: h => h.i, canReachEntity: (me, h) => reach.includes(h.i) }));
    assert.strictEqual(P.reachableFirst(sdk([2]), npcs)?.index, 2, "skips the imp across the fence");
    assert.strictEqual(P.reachableFirst(sdk([]), npcs), null);
});

test("drops are judged by the Exchange's guide price: a cowhide worth 150 is taken, bones it does not bury are sold when worth it (Mid 8, 2026-12-20)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const plain = { efficiency: 50 }, noPrayer = { trains: s => s !== "prayer" };
    assert.strictEqual(F.wantsLoot("Cowhide", { persona: plain, price: 150 }).take, true);
    assert.strictEqual(F.wantsLoot("Cowhide", { persona: plain, price: null }).take, false);          // no price known: as before
    assert.deepStrictEqual(F.wantsLoot("Bones", { persona: plain, rules: noPrayer, price: 120 }), { take: true, why: "worth 120" });
    assert.strictEqual(F.wantsLoot("Bones", { persona: plain, rules: noPrayer, price: 10 }).take, false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const lootPrice = i => economy\?\.priceOf\?\.\(i\.id\) \?\? guidePrice\(i\.id\);[\s\S]{0,600}price: lootPrice\(item\)/);
    assert.match(src, /find\(r => r\?\.via === "ge"\)\?\.price \?\? guidePrice\(id\); \};/);
    assert.match(src, /const guidePrice = id => \{ try \{ return id == null \? null : marketPrice\(world\.item\(id\), sdk\.data\.db\.itemValue\?\.\(id\)\);/);
});

test("no imp in view (they teleport about): it waits, then looks at the next place the map shows them, not a miss (Bot 7547, 2026-12-20)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const at = { x: 3299, y: 3273, z: 0 };
    const spots = [{ x: 3300, y: 3274, z: 0 }, { x: 3330, y: 3290, z: 0 }, { x: 3260, y: 3250, z: 0 }, { x: 3200, y: 3200, z: 0 }, { x: 3320, y: 3280, z: 1 }];
    assert.deepStrictEqual(F.nextSpot(spots, at), { x: 3330, y: 3290, z: 0 });                      // not where it stands, nor upstairs, nor 99 away
    assert.deepStrictEqual(F.nextSpot(spots, at, new Set(["416,411"])), { x: 3260, y: 3250, z: 0 }); // one it has looked at is skipped
    assert.strictEqual(F.nextSpot(spots.slice(0, 1), at), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(!reachable && searched < 3\) \{/);   // none it can reach counts as none in view
    assert.match(src, /const chosen = reachable;/);             // no click at an unreachable one
    assert.match(src, /Fighting\.nextSpot\(World\.clusters\(sdk, "names", \[String\(step\.target\)\.toLowerCase\(\)\], at\) \?\? \[\], at, looked\)/);
});

test("in a fight Auto Retaliate is switched on, and a bite of food mid-fight is followed by a click on the target (LpAlkh 9481, 2026-12-20)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const retaliateOn = \(\) => \{ try \{ if \(sdk\.client\.read\.autoRetaliate\?\.\(sdk\.client\.read\.self\(\)\) === false\) sdk\.client\.write\.setAutoRetaliate\(true\); \} catch \{ \} \};/);
    assert.match(src, /retaliateOn\(\);\n\s+\/\/ Melee: the combat-tab button/);                                       // every fight step
    assert.match(src, /danger\.fought\.push\(attacker\.index\); retaliateOn\(\); \}/);                       // fighting back while busy
    assert.match(src, /await actions\.eatFood\(Fighting\.FOOD\);\n\s+if \(hp\(\) >= step\.leaveBelow && seen && \(seen\.hitpoints \?\? 1\) > 0\) \{ await strike\(seen\);/);
});

test("casting picks the nearest monster it can reach and moves on from one it cast at for nothing (Bot 7547: a man inside a Varrock shop, 2026-12-20)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /return Fighting\.attackable\(sdk, near, true\);/);
    assert.match(src, /!castFailed\.has\(n\.index\)/);
    assert.match(src, /else \{ castFailed\.add\(target\.index\); target = null; if \(\+\+missed >= 3\)/);
});

test("melee trains the skill it means to: its goal's, else the lowest its build trains, on that skill's combat-tab button (owner, 2026-12-20)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const levels = { attack: 20, strength: 15, defence: 10 };
    assert.deepStrictEqual(F.meleeStyle({ levels, focus: "Defence" }), { skill: "defence", slot: 3 });       // LpAlkh 9481: "defence 11"
    assert.deepStrictEqual(F.meleeStyle({ levels, focus: "strength" }), { skill: "strength", slot: 1 });
    assert.deepStrictEqual(F.meleeStyle({ levels }), { skill: "defence", slot: 3 });                        // no goal: the lowest
    assert.deepStrictEqual(F.meleeStyle({ levels, trains: s => s !== "defence" }), { skill: "strength", slot: 1 }); // a pure keeps Defence at 1
    assert.deepStrictEqual(F.meleeStyle({ levels, focus: "defence", trains: s => s !== "defence" }), { skill: "strength", slot: 1 });
    assert.deepStrictEqual(F.meleeStyle({ levels: { attack: 5, strength: 5, defence: 5 } }), { skill: "attack", slot: 0 });
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(pickStyle && current !== pickStyle\.slot\) \{ try \{ sdk\.client\.write\.setCombatStyle\(pickStyle\.slot\);/);
});

test("an attack the game refuses after the SDK called it begun is a failed click (I'm already under attack / I can't reach that)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(\(name === "attack" \|\| \(name === "interactNpc" && \/\^attack\$\/i\.test\(args\[1\]\)\)\) && r\?\.success\) \{ await sdk\.client\.actions\.waitForTicks\(1\); const no = refusedFight\(sdk, since\);/);
    assert.match(src, /can't reach that\|already under attack\|someone else is fighting/);
});

test("an Exchange sale refused for no price or no stock, and coin pouches, are left out of the selling stock", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /\/no answer\|not placed\|no price known\|carries no\/\.test\(r\.why/);
    assert.match(src, /<= 50\) \|\| \/\^coin pouch\$\/i\.test\(n\),/);
    assert.match(src, /flatMap\(q => \[\.\.\.\(q\.needs \?\? \[\]\), \.\.\.\(q\.marks \?\? \[\]\)\]\)/);
});

test("food off the Exchange: the best fish that costs at most 5% of its coins, nothing under 2000 coins", () => {
    const Fighting = require("../../../src/Fighting.LivingPlayer");
    const guide = n => ({ Shark: 800, Monkfish: 400, Swordfish: 300, Bass: 200, Lobster: 150, Tuna: 100, Salmon: 60, Trout: 30 })[n];
    assert.equal(Fighting.foodToBuy({ coins: 1999, want: 10, guide }), null);
    assert.deepEqual(Fighting.foodToBuy({ coins: 200000, want: 10, guide }), { item: "Shark", price: 800, amount: 10 });
    assert.equal(Fighting.foodToBuy({ coins: 7000, want: 10, guide }).item, "Trout");
    assert.equal(Fighting.foodToBuy({ coins: 40000, want: 10, guide: n => (n === "Shark" ? null : guide(n)) }).item, "Bass");
    assert.ok(Fighting.FOOD.test("Lobster") && Fighting.FOOD.test("Shark"), "it eats what it buys");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Exchange\.buy\(\{ sdk, actions, item: step\.item, quantity: step\.amount \?\? 1,/);
    assert.match(src, /: e\?\.ge \? \{ do: "buy", item: e\.name, amount, via: "ge", implemented: true/);
});

test("a weapon upgrade it already carries is wielded, a banked one taken out, before buying another", () => {
    const Fighting = require("../../../src/Fighting.LivingPlayer");
    const route = w => ({ do: "buy", item: w.name, via: "shop", keepers: ["Zeke"], price: 30 });
    const carried = Fighting.upgrade({ wielded: "Bronze axe", attack: 1, carried: ["Bronze scimitar"], coins: 500, route });
    assert.equal(carried.do, "equip"); assert.equal(carried.item, "Bronze scimitar");
    const banked = Fighting.upgrade({ wielded: "Bronze axe", attack: 1, carried: [], coins: 500, banked: new Map([["bronze scimitar", 1]]), route });
    assert.equal(banked.do, "withdraw"); assert.deepEqual(banked.items, ["Bronze scimitar"]);
    assert.equal(Fighting.upgrade({ wielded: "Bronze axe", attack: 1, carried: [], coins: 500, route }).do, "buy");
});

test("earnFrom never offers a coin pouch for sale (it is opened; live 2026-12-20: Mid 5 idled 100 steps)", () => {
    assert.strictEqual(F.earnFrom({ carried: ["Coin pouch", "Steel axe"], surplus: n => /coin pouch/i.test(n) }), null);
    assert.deepStrictEqual(F.earnFrom({ carried: ["Coin pouch", "Copper ore"], surplus: n => /coin pouch|ore/i.test(n) }).items, ["Copper ore"]);
});

test("TSPS candidates: a combat-48 character in adamant fights something worth its level, not giant rats (live: Mid 4)", () => {
    const lv = { attack: 40, strength: 40, defence: 35, hitpoints: 40, prayer: 20 }; // combat 47
    const candidates = [{ name: "Giant rat", level: 3 }, { name: "Al Kharid warrior", level: 9 }, { name: "Hill Giant", level: 28 }, { name: "Moss giant", level: 42 },
        { name: "Ice warrior", level: 57 }, { name: "Hobgoblin", level: 28 }, { name: "Lesser demon", level: 82 }];
    const picks = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(seed => F.target({ levels: lv, persona, candidates, seed }).name));
    assert.ok(!picks.has("Giant rat") && !picks.has("Al Kharid warrior") && !picks.has("Lesser demon") && !picks.has("Ice warrior"), [...picks].join());
    assert.ok(picks.size > 1, "variety: " + [...picks].join());
    // Nothing worth its level near: it still fights what is there rather than idle.
    assert.strictEqual(F.target({ levels: lv, persona, candidates, near: n => n === "Giant rat" }).name, "Giant rat");
    const step = F.next({ levels: lv, rules, persona, wielded: "Adamant 2h sword", area: everywhere, candidates, prefer: "Moss giant", lootOf: () => ["Bones", "Big bones", "Mithril sword"] });
    assert.deepStrictEqual([step.target, step.loot.includes("Big bones")], ["Moss giant", true]);
});

test("only 0s on its hitsplats, fight after fight: it cannot hurt that monster and leaves it until it wears more (harpie bug swarm, no lantern)", () => {
    let m = {};
    const lv = { attack: 40, strength: 40, defence: 35, hitpoints: 40, prayer: 20 };
    const worn = ["Adamant med helm", "Adamant chainbody"];
    const mine = F.power({ levels: lv, wielded: "Adamant 2h sword", worn, carried: [] });
    for (let i = 0; i < 2; i++) m = F.learn(m, { monster: "Harpie Bug Swarm", kills: 0, futile: 2, power: mine }, i);
    assert.deepStrictEqual([F.opinion(m["harpie bug swarm"]).tooHard, F.opinion(m["harpie bug swarm"]).cannotHurt], [true, true]);
    const candidates = [{ name: "Harpie Bug Swarm", level: 46 }, { name: "Moss giant", level: 42 }];
    const pick = o => F.next({ levels: lv, rules, persona, area: everywhere, monsters: m, wielded: "Adamant 2h sword", candidates, prefer: "Harpie Bug Swarm", ...o }).target;
    assert.strictEqual(pick({ worn }), "Moss giant");
    assert.strictEqual(pick({ worn: [...worn, "Lit bug lantern"] }), "Harpie Bug Swarm", "wearing something more: tried again");
    // One fight of 0s is not yet a lesson.
    assert.strictEqual(F.opinion(F.learn({}, { monster: "Moss giant", futile: 1 }, 0)["moss giant"]), null);
});

// Food classification (Food): one list for every module (audit 2026-12-20).
test("food before a fight: any banked food counts (meat, chicken, bread, cake), never more than the bank holds, several kinds to fill the load", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const bank = stock => n => stock[n] ?? 0;
    const meat = F.supply({ carried: [], banked: bank({ "Cooked meat": 12 }), persona: { risk: 80 }, rules: {} });
    assert.deepStrictEqual([meat.do, meat.amounts], ["withdraw", { "Cooked meat": 8 }]);
    const mixed = F.supply({ carried: ["Shrimps"], banked: bank({ Lobster: 2, Bread: 1, "Cooked chicken": 9 }), persona: { risk: 80 }, rules: {} });
    assert.deepStrictEqual(mixed.amounts, { Lobster: 2, Bread: 1, "Cooked chicken": 4 }, "best first, each capped by the bank, seven short in all");
    // A fight that barely hurts eats the least food first: sharks are not spent on rats.
    const easy = F.supply({ carried: [], banked: bank({ Shark: 20, Shrimps: 20 }), persona: { risk: 80 }, rules: {}, easy: true });
    assert.deepStrictEqual(easy.amounts, { Shrimps: 8 });
    assert.deepStrictEqual(F.supply({ carried: [], banked: bank({ Shark: 20, Shrimps: 20 }), persona: { risk: 80 }, rules: {} }).amounts, { Shark: 8 });
});

test("noted food: a note hides only itself; edible copies beside it count, and its bank step is marked so nothing strips it", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    // One slot of noted shrimps and eight edible shrimps: fed.
    assert.strictEqual(F.supply({ carried: Array(9).fill("Shrimps"), noted: ["Shrimps"], persona: { risk: 80 }, rules: {} }), null);
    // Only the note: banked to come back as food.
    const paper = F.supply({ carried: ["Monkfish"], noted: ["Monkfish"], persona: { risk: 80 }, rules: {} });
    assert.deepStrictEqual([paper.do, paper.items, paper.notes], ["bank", ["Monkfish"], true]);
});

test("arming knows any weapon the game calls one: a wielded Rune scimitar asks the bank for nothing; unarmed, the best banked weapon comes out", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const isWeapon = n => /scimitar|dagger|sword/i.test(n);
    const bank = n => n === "Bronze dagger" ? 1 : 0;
    // The audit's case: superior weapon in hand, a bronze dagger in the bank.
    assert.strictEqual(F.arm({ wielded: "Rune scimitar", attack: 40, banked: bank, rules: {}, isWeapon }), null);
    assert.strictEqual(F.arm({ carried: ["Adamant sword"], attack: 30, banked: bank, rules: {}, isWeapon }), null, "one in the bag is wielded by the fight step");
    // Unarmed with both banked: the better one, by its score.
    const out = F.arm({ attack: 40, banked: bank, rules: {}, isWeapon, bankedWeapons: [{ name: "Bronze dagger", score: 8 }, { name: "Rune scimitar", score: 111 }] });
    assert.deepStrictEqual([out.do, out.items], ["withdraw", ["Rune scimitar"]]);
    // An account that never banks takes nothing out.
    assert.strictEqual(F.arm({ attack: 40, banked: bank, rules: { bank: false }, isWeapon, bankedWeapons: [{ name: "Rune scimitar", score: 111 }], route: () => null }), null);
});

test("more food goes to a fight, and a fighter eats until it is full between steps without wasting a portion", () => {
    const Food = require("../../../src/Food.LivingPlayer.js");
    assert.deepStrictEqual([{ risk: 80 }, { risk: 50 }, { risk: 20 }].map(Food.combatLoad), [8, 12, 16]);
    assert.deepStrictEqual([{ risk: 80 }, { risk: 50 }, { risk: 20 }].map(Food.minBatch), [8, 12, 16]);
    for (const p of [{ risk: 80 }, { risk: 50 }, { risk: 20 }]) assert.ok(Food.minBatch(p) >= Food.combatLoad(p));
    const bag = ["Trout", "Trout", "Bronze axe"];
    const trout = Food.heal("Trout");
    // A fighter back from a fight at 30 of 40: eats, and goes on eating until a trout would be wasted.
    assert.strictEqual(Food.eatMore({ hp: 30, max: 40, carried: bag, fighter: true }), true);
    assert.strictEqual(Food.eatMore({ hp: 40 - trout, max: 40, carried: bag, fighter: true }), true);
    assert.strictEqual(Food.eatMore({ hp: 40 - trout + 1, max: 40, carried: bag, fighter: true }), false, "a bite would be wasted");
    assert.strictEqual(Food.eatMore({ hp: 40, max: 40, carried: bag, fighter: true }), false);
    // Not while something attacks it (the fight or the flight decides), and not without food.
    assert.strictEqual(Food.eatMore({ hp: 10, max: 40, carried: bag, fighter: true, attacked: true }), false);
    assert.strictEqual(Food.eatMore({ hp: 10, max: 40, carried: ["Raw trout", "Bronze axe"], fighter: true }), false);
    // Anyone else keeps food for when it is needed: up to three quarters only.
    assert.strictEqual(Food.eatMore({ hp: 25, max: 40, carried: bag, fighter: false }), true);
    assert.strictEqual(Food.eatMore({ hp: 31, max: 40, carried: bag, fighter: false }), false);
});

test("a quest drop's monster is sought beyond walking range before it trains on whatever is near (live 2026-12-21: Druidic Ritual bots trained on the Death Plateau trolls for raw rat meat, the giant rats 400 tiles away)", () => {
    const here = { x: 2868, y: 3600, z: 0 };
    const rats = [{ x: 3195, y: 3205, z: 0 }];
    const area = (clusters, reach) => F.areaOf(clusters, { name: "Giant rat", here, places: {}, now: 0, ...(reach ? { reach } : {}) });
    const sites = F.dropSites(["Giant rat"], { here, near: n => area(rats), far: n => area(rats, Infinity) });
    assert.deepStrictEqual(sites.map(s => [s.name, s.at.x]), [["Giant rat", 3195]]);
    // One within walking range wins over a nearer-by-name far one, and is the only one asked for.
    const both = F.dropSites(["Giant rat", "Rat"], { here, near: n => (n === "Rat" ? { x: 2880, y: 3600, z: 0 } : null), far: () => { throw new Error("not asked"); } });
    assert.deepStrictEqual(both.map(s => s.name), ["Rat"]);
});

test("a fight where every round found none it could reach sets the place aside, however few rounds (live 2026-12-21: 29 bots at a penned grizzly bear in Varrock, 3 rounds a step, never 4 misses)", () => {
    assert.strictEqual(F.unreachableFight({ kills: 0, probable: 0, unfinished: 0, misses: 3, rounds: 3 }), true);
    assert.strictEqual(F.unreachableFight({ kills: 0, probable: 0, unfinished: 0, misses: 4, rounds: 10 }), true);
    assert.strictEqual(F.unreachableFight({ kills: 0, probable: 0, unfinished: 0, misses: 2, rounds: 10 }), false);
    assert.strictEqual(F.unreachableFight({ kills: 1, probable: 0, unfinished: 0, misses: 3, rounds: 3 }), false);
});

// Audit 2026-12-22: Quest 29 took Spiked boots out to wear for a fight, then banked them to make room, then took out Climbing boots.
test("making room for a fight never banks what it just took out to wear", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const bag = ["Spiked boots", ...Array(27).fill("Oak logs")];
    const s = F.makeRoom({ carried: bag, rules: {}, keep: ["Spiked boots"] });
    assert.ok(s && !s.items.includes("Spiked boots"), JSON.stringify(s));
    assert.strictEqual(F.makeRoom({ carried: ["Spiked boots", ...Array(27).fill("Shrimps")], rules: {}, keep: ["Spiked boots"] }), null, "nothing else may go");
});

// Repair brief P3, P4 and T2: who may be fought is decided before the nearest is, by the same rule the fight itself uses.
const here0 = { x: 3200, y: 3200, z: 0 };
const novice = { attack: 1, strength: 1, defence: 1, hitpoints: 10 }; // combat 3
const itemFight = (monsters, over = {}) => {
    const by = new Map(monsters.map(m => [m.name.toLowerCase(), m])), asked = [];
    const site = (name, reach) => { asked.push(name); const m = by.get(name.toLowerCase()); return m?.at && Math.abs(m.at.x - here0.x) <= reach ? m.at : null; };
    const step = F.itemFight({ names: monsters.map(m => m.name), item: "Raw rat meat", levelOf: n => by.get(n.toLowerCase())?.level, slayerOf: n => by.get(n.toLowerCase())?.slayer ?? 1,
        levels: novice, persona: { risk: 50 }, rules: { combat: true }, here: here0, near: n => site(n, 150), far: n => site(n, Infinity), ...over });
    return { step, asked };
};

// Live 2026-12-27 (Legends' Quest): combat 126, Ranalph Devere (92) in view, on no map and in no fight list: it went off to train on ankous.
test("a monster it sees is one it can fight, whatever the map and the fight lists know of it", () => {
    const npcs = [{ name: "Ranalph Devere", combatLevel: 4, hitpoints: 30, x: 3220, y: 3204, z: 0 }, { name: "Ranalph Devere", combatLevel: 4, hitpoints: 30, x: 3210, y: 3204, z: 0 }, { name: "Ranalph Devere", combatLevel: 4, hitpoints: 0, x: 3201, y: 3200, z: 0 }];
    const seen = F.inView(npcs, "ranalph devere", here0);
    assert.deepStrictEqual(seen, { level: 4, at: { x: 3210, y: 3204, z: 0 } });
    assert.strictEqual(F.inView(npcs, "Irvig Senay", here0), null);
    const by = n => F.inView(npcs, n, here0), step = F.itemFight({ names: ["Ranalph Devere"], item: "Lump of crystal", levelOf: () => undefined, levels: { ...novice, attack: 20, strength: 20, defence: 20, hitpoints: 20 }, persona: { risk: 50 }, rules: { combat: true }, here: here0, near: () => null, far: () => null, seen: by });
    assert.strictEqual(step?.target, "Ranalph Devere");
    assert.strictEqual(itemFight([{ name: "Ranalph Devere" }], { seen: () => null }).step, null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.itemFight\(\{[^\n]*seen: name => Fighting\.inView\(/);
});

test("P3: a near enemy it would refuse does not hide a further one it may fight", () => {
    const pack = [{ name: "Big rat", level: 4, at: { x: 3205, y: 3200, z: 0 } }, { name: "Giant rat", level: 3, at: { x: 3600, y: 3200, z: 0 } }];
    assert.strictEqual(itemFight(pack).step?.target, "Giant rat");
    assert.strictEqual(itemFight(pack, { persona: { risk: 90 } }).step?.target, "Big rat", "a bold one fights the nearer level 4");
    assert.strictEqual(itemFight(pack, { persona: { risk: 10 } }).step, null, "a cautious one fights neither");
    assert.strictEqual(itemFight(pack, { rules: { combat: false } }).step, null);
    assert.deepStrictEqual(itemFight(pack, { rules: { combat: false } }).asked, [], "a build that never fights asks the map nothing");
    // The Slayer level the game asks for is part of the same rule; with it, the nearer one is the choice.
    const slayer = [{ name: "Crawling hand", level: 3, slayer: 5, at: { x: 3205, y: 3200, z: 0 } }, pack[1]];
    assert.strictEqual(itemFight(slayer).step?.target, "Giant rat");
    assert.strictEqual(itemFight(slayer, { levels: { ...novice, slayer: 5 } }).step?.target, "Crawling hand");
    // A site the map has no way to (areaOf answers null) leaves the next one.
    assert.strictEqual(itemFight([{ name: "Rat", level: 1, at: null }, pack[1]]).step?.target, "Giant rat");
});

test("P4 and T2: the nearest eligible monster wins wherever the drop table lists it, one map lookup a monster at most", () => {
    const shuffle = (list, seed) => list.map((v, i) => [Math.imul(i + 1, 2654435761 + seed * 7919) >>> 0, v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const row = (i, x) => ({ name: "Monster " + i, level: 2, at: { x: 3200 + x, y: 3200, z: 0 } });
    for (const place of [41, 13]) {
        const list = Array.from({ length: 60 }, (_, i) => row(i, 40 + i));
        list[place - 1] = { name: "Nearest", level: 2, at: { x: 3203, y: 3200, z: 0 } };
        for (const order of [list, [...list].reverse(), shuffle(list, 1), shuffle(list, 2)]) assert.strictEqual(itemFight(order).step?.target, "Nearest", "at position " + place);
    }
    // Only 40 too strong before it: they cost no lookup.
    const strong = Array.from({ length: 300 }, (_, i) => ({ name: "Troll " + i, level: 90, at: { x: 3201, y: 3200, z: 0 } }));
    const { step, asked } = itemFight([...strong, { name: "Rat", level: 1, at: { x: 3210, y: 3200, z: 0 } }]);
    assert.strictEqual(step?.target, "Rat");
    assert.deepStrictEqual(asked, ["Rat"]);
    // The same name listed twice is asked once.
    assert.strictEqual(itemFight([row(1, 5), row(1, 5)]).asked.length, 1);
});

test("P4: a Slayer task's nearest monster it may fight is found past the eighth, and the rest stay as fallbacks", () => {
    const list = Array.from({ length: 12 }, (_, i) => ({ name: "Ghost " + i, combatLevel: 3, at: { x: 3300 + i, y: 3200, z: 0 } }));
    list[8] = { name: "Near ghost", combatLevel: 3, at: { x: 3202, y: 3200, z: 0 } };
    const strong = { name: "Dire ghost", combatLevel: 60, at: { x: 3201, y: 3200, z: 0 } };
    const sites = l => F.taskSites(l, { levels: novice, persona: { risk: 50 }, rules: { combat: true }, here: here0, at: m => m.at }).map(s => s.m.name);
    assert.strictEqual(sites([strong, ...list])[0], "Near ghost");
    assert.strictEqual(sites([...list].reverse())[0], "Near ghost");
    assert.strictEqual(sites([strong, ...list]).length, 12);
    assert.deepStrictEqual(sites([strong]), []);
    // A ladder away beats a long walk on this floor (World.floorCost), as every other site search counts it.
    assert.strictEqual(sites([{ name: "Upstairs", combatLevel: 3, at: { x: 3201, y: 3200, z: 1 } }, { name: "Far", combatLevel: 3, at: { x: 3290, y: 3200, z: 0 } }])[0], "Upstairs");
});

test("P5: two worlds with one catalogue each see only their own spawns, in any order, at each player's Slayer level", () => {
    const { fightCandidates } = require("./fixtures/source.cjs").player();
    const catalogue = [["Cow", 2, 1], ["Goblin", 5, 1], ["Banshee", 23, 15]].map(([name, level, slayerLevel]) => ({ family: "monsters", name, combat: [level], slayerLevel }));
    const world = (...names) => ({ attackable: () => names });
    const a = world("cow", "banshee"), b = world("goblin");
    const names = (w, slayer = 1) => fightCandidates(w, catalogue, slayer).map(m => m.name);
    for (const [w, want] of [[a, ["Cow"]], [b, ["Goblin"]], [a, ["Cow"]]]) assert.deepStrictEqual(names(w), want);
    const c = world("goblin"), d = world("cow", "banshee");
    for (const [w, want] of [[c, ["Goblin"]], [d, ["Cow"]], [c, ["Goblin"]]]) assert.deepStrictEqual(names(w), want);
    assert.deepStrictEqual(names(a, 15), ["Cow", "Banshee"]);
    assert.deepStrictEqual(names(a, 1), ["Cow"], "another player's Slayer level does not stay");
});

// Repair brief, hardcoded values: it looks at so many things of a pile, the ones it came for and the dear ones first.
test("a big pile: a quest item and a valuable drop outside the first ten are looked at before the cheap ones", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const pile = [...Array(12)].map((_, i) => ({ name: "Junk " + i, id: i })).concat([{ name: "Rune scimitar", id: 90 }, { name: "Strange key", id: 91 }, { name: "Coins", id: 92, amount: 40 }]);
    const price = i => ({ 90: 15000, 92: 1 })[i.id] ?? null;
    const looked = F.lootOrder(pile, { needs: ["strange KEY"], price });
    assert.deepStrictEqual([looked.length, ...looked.slice(0, 3).map(i => i.name)], [6, "Strange key", "Rune scimitar", "Coins"]);
    // Looked at is not taken: the bag and what it values still decide.
    assert.strictEqual(F.wantsLoot("Strange key", { free: 1, questNeeds: ["Strange key"] }).take, true);
    assert.strictEqual(F.wantsLoot("Strange key", { free: 0, questNeeds: ["Strange key"] }).take, false);
    assert.strictEqual(F.wantsLoot("Junk 1", { free: 20, persona: { curiosity: 10, sentimentality: 10 } }).take, false);
    assert.deepStrictEqual(F.lootOrder([], {}), []);
});

// Live 2026-12-24: "You'll need to equip some suitable arrows to use the bow you're holding", said to Lucien's face; its whip lay in the bank (Temple of Ikov).
test("a bow with nothing to shoot is no weapon for a quest's fight: its blade comes out of the bank first", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const step = { do: "qh-npc", option: "Attack", quest: "temple_of_ikov", questName: "Temple of Ikov", why: "Equip the Armadyl Pendant and defeat Lucien in the house west of the Grand Exchange." };
    const arm = () => ({ do: "withdraw", from: "bank", items: ["Abyssal whip"], forMethod: "combat" }), wielded = "Magic shortbow";
    const out = F.armAhead(step, { arm, wielded, spent: true });
    assert.deepEqual([out.do, out.items, out.quest], ["withdraw", ["Abyssal whip"], "temple_of_ikov"]);
    assert.equal(F.armAhead(step, { arm, wielded }), step, "arrows to shoot");
    assert.equal(F.armAhead(step, { arm, wielded, spent: true, barred: true }), step);
    assert.equal(F.armAhead({ ...step, option: "Talk-to" }, { arm, wielded, spent: true }).do, "qh-npc");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /wielded: noShot \? null : wielded, [\s\S]*Fighting\.armAhead\(step, \{[^\n]*spent: noShot \}\)/);
});

test("told to be prepared in armour and with a weapon, it packs food and takes its weapon out of the bank first (The Fremennik Isles' trolls)", () => {
    const W = require("../../../src/Words.LivingPlayer.js"), F = require("../../../src/Fighting.LivingPlayer.js");
    const why = "Enter the cave in the north east of the islands. Be prepared in your yak armour, Neitiznot shield, and a melee weapon.";
    assert.equal(W.fightAhead(why), true);
    assert.equal(W.fightAhead("Be prepared with a bucket of water."), false);
    const step = { do: "qh-loc", quest: "the_fremennik_isles", questName: "The Fremennik Isles", fightAhead: true, why };
    const arm = () => ({ do: "withdraw", from: "bank", items: ["Rune scimitar"], forMethod: "combat", why: "takes its weapon out of the bank" });
    const out = F.armAhead(step, { arm });
    assert.deepEqual([out.do, out.items, out.quest, out.questName], ["withdraw", ["Rune scimitar"], "the_fremennik_isles", "The Fremennik Isles"]);
    assert.equal(F.armAhead(step, { arm, wielded: "Magic shortbow" }), step, "armed, whatever with");
    assert.equal(F.armAhead(step, { arm, barred: true }), step, "no bank in reach, or a fight on");
    assert.equal(F.armAhead(step, { arm: () => ({ do: "buy", item: "Bronze sword" }) }), step, "only one it owns");
    assert.equal(F.armAhead({ ...step, fightAhead: undefined }, { arm }).do, "qh-loc");
    const boat = { ...step, why: "Bank all weapons and armour you have (including the axe), and go to Port Sarim to get a boat to Entrana." };
    assert.equal(F.armAhead(boat, { arm }), boat, "none allowed there");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step = Fighting\.armAhead\(step, \{ wielded, arm: armingNow, barred: /);
});

test("a guide that warns of a fight ahead has it pack food first, once, where a bank is in reach (The Knight's Sword's ice giants, Lost City's tree spirit, wave 24)", () => {
    const W = require("../../../src/Words.LivingPlayer.js");
    const ladder = "Go down the ladder south of Port Sarim. Be prepared for ice giants and ice warriors to attack you.";
    const boat = "Bank all weapons and armour you have (including the axe), and go to Port Sarim to get a boat to Entrana.";
    assert.equal(W.fightAhead(ladder), true);
    // Live 2026-12-24, The Final Dawn: down the temple's stairs without a bite, to a fight behind the chest there; the guide's panel recommends food.
    const stairs = "Go down the stairs in the temple. The passphrase is 'Final' and 'Dawn'.";
    assert.equal(W.fightAhead(stairs), false);
    assert.equal(W.fightAhead(stairs, [], [{ name: "Combat weapon" }, { name: "Food" }]), true);
    assert.equal(W.fightAhead(stairs, [], [{ name: "Decent food" }]), true);
    assert.equal(W.fightAhead(stairs, [], [{ name: "Combat weapon" }, { name: "Cat food" }]), false);
    assert.match(require("./fixtures/source.cjs").source(), /Words\.fightAhead\(helperStep\.why, [^\n]*, asked\?\.result\?\.activeStep\?\.recommended \?\? \[\]\)/);
    assert.equal(W.fightAhead("Go north. Be ready to fight a Red dragon."), true);
    assert.equal(W.fightAhead("Prepare to fight the Judge of Yama. This boss uses magic + range prayer so melee is required."), true, "live 2026-12-24");
    // Live 2026-12-23, Getting Ahead: in with no food, out of the lair for it, and in again without, for half an hour.
    assert.equal(W.fightAhead("Enter the Kebos Lowlands mine just west of the bridge and kill the Headless Beast (level 82)."), true);
    assert.equal(W.fightAhead("Enter the house and kill the rat."), false, "no level: nothing to pack for");
    for (const text of ["Talk to Ned.", "Be prepared to race!", "It will be ready in two days.", boat]) assert.equal(W.fightAhead(text), false, text);
    assert.equal(W.fightAhead(boat, ["Dramen Tree Spirit (level 101)"]), true, "no armour, and the quest has a fight");
    assert.equal(W.fightAhead("Talk to Ned.", ["Dramen Tree Spirit (level 101)"]), false);
    // Live 2026-12-24, Mountain Daughter: four bots in the Kendal's cave without a bite of food, at 9 to 36 hitpoints.
    for (const text of ["Cut through the trees north east of the lake and enter the cave there. Bring combat gear.", "Speak to the Kendal, then kill him.", "Return to the goblin temple with some combat gear."]) assert.equal(W.fightAhead(text), true, text);
    for (const text of ["Travel to Entrana (bank all combat gear), and talk to Mazion at the sand pit.", "Talk to a monk of Entrana. Bank all combat gear."]) assert.equal(W.fightAhead(text), false, text);

    const step = { do: "qh-loc", quest: "a", questName: "A", fightAhead: true }, food = { name: "Shrimps", id: 1 };
    const ctx = { inventory: [], persona: { risk: 50 }, itemId: () => 1, acquire: n => ({ do: "fish", n }), banked: n => (n === "Shrimps" ? 99 : 0) };
    const got = F.provision(step, ctx);
    assert.deepEqual([got.do, got.amounts, got.quest], ["withdraw", { Shrimps: 12 }, "a"]);
    assert.equal(F.provision({ ...step, fightAhead: undefined }, ctx).do, "qh-loc");
    assert.equal(F.provision(step, { ...ctx, inventory: Array(6).fill(food) }), step, "half its load left on the way: it goes on");
    assert.equal(F.provision(step, { ...ctx, banked: () => 0 }), step, "none in the bank: the quest goes on as before");
    for (const now of [{ attacked: true }, { stranded: true }, { below: true }, { copied: true }]) assert.equal(F.provision(step, { ...ctx, ...now }), step);
    const hurt = { ...ctx, below: true, hurt: true };
    assert.equal(F.provision(step, hurt).do, "withdraw", "down there, hurt and without food: up for some");
    assert.equal(F.provision(step, { ...hurt, inventory: [food] }), step, "with a bite left it eats and goes on");
    assert.equal(F.provision(step, { ...hurt, stranded: true }), step);
    // In a quest's own copy of a place there is no bank: sent for food it could only teleport out (A Soul's Bane's rage room, live 2026-12-23).
    const beast = { do: "qh-npc", option: "Attack", ids: [1], quest: "a", questName: "A", why: "Kill animals with appropriate weapons." };
    assert.equal(F.provision(beast, ctx).do, "withdraw");
    assert.equal(F.provision(beast, { ...ctx, copied: true }), beast);
    // Live 2026-12-23, Getting Ahead: let into the cave with half its load, sent out of it for the rest, and in again, for good.
    assert.equal(F.provision(beast, { ...ctx, below: true, inventory: Array(6).fill(food) }), beast, "down there with what let it in");
    assert.equal(F.provision(beast, { ...ctx, below: true, inventory: Array(5).fill(food) }).do, "withdraw");
    assert.equal(F.provision(beast, { ...ctx, inventory: Array(6).fill(food) }).do, "withdraw", "above ground it sets off with a full load");
    assert.equal(F.provision({ ...beast, option: "Talk-to" }, { ...ctx, copied: true, owed: { quest: "a", want: 12 } }).do, "qh-npc");
});

test("a Moon of Peril is met with a full load of food, fetched from the bank even from down there", () => {
    // Live 2026-12-26, Perilous Moons: the Blue Moon beaten, on to the Blood Moon with two bites left, and dead.
    const food = { name: "Shrimps", id: 1 }, tool = { name: "Hammer", id: 2 };
    const ctx = { inventory: [food, food, ...Array(10).fill(tool)], persona: { risk: 50 }, below: true, itemId: () => 1, acquire: n => ({ do: "fish", n }), banked: n => (n === "Shrimps" ? 99 : 0) };
    const at = why => ({ do: "qh-loc", quest: "perilous_moons", questName: "Perilous Moons", why });
    for (const why of ["Enter the north-west entrance to the earthbound cavern when you're ready for the blue moon fight. Make food and potions from the local area.", "Enter the north-east entrance to the blood moon fight.", "Use the statue and kill the blood moon (level 329)."]) {
        for (const step of [at(why), { ...at(why), fightAhead: true }]) {
            const got = F.provision(step, ctx);
            assert.deepEqual([got.do, got.foodWant, got.quest], ["withdraw", 16, "perilous_moons"], why);
            assert.equal(F.provision(step, { ...ctx, inventory: [...Array(11).fill(food), ...Array(10).fill(tool)] }), step, "most of it left: it goes in");
            for (const now of [{ attacked: true }, { stranded: true }, { copied: true }, { banked: () => 0 }]) assert.equal(F.provision(step, { ...ctx, ...now }), step);
        }
    }
    const other = at("Enter the entrance north of the camp.");
    assert.equal(F.provision(other, ctx), other);
});

test("a monster far off is fought when none is near, the near ones first (the owner, 2026-12-23: only the route planner says unreachable)", () => {
    const at = { x: 3000, y: 3000, z: 0 }, go = (area, farArea) => F.next({ levels: { attack: 1, strength: 1, defence: 1, hitpoints: 10 }, rules: Account.policy({ persona: {} }), persona: {}, area, farArea });
    assert.equal(go(() => null, name => name === "Chicken" ? at : null).target, "Chicken");
    assert.equal(go(name => name === "Cow" ? at : null, () => { throw new Error("not looked for while one is near"); }).target, "Cow");
    assert.equal(go(() => null, () => null).do, "idle");
});

test("combat level counts Ranged and Magic as the client does (live 2026-12-23: ranged and magic accounts were held to a level 1 fighter's monsters)", () => {
    const base = { attack: 1, strength: 1, defence: 40, hitpoints: 40, prayer: 1 };
    assert.strictEqual(F.combatLevel({ ...base, ranged: 60 }), 49);
    assert.strictEqual(F.combatLevel({ ...base, magic: 60 }), 49);
});

test("the target is one its gear can beat for a whole trip and quickly: the fight's estimate comes before the level", () => {
    const levels = { attack: 40, strength: 40, defence: 40, hitpoints: 40, prayer: 1 };
    const candidates = [["Crusher", 40], ["Wall", 38], ["Ogre", 36], ["Giant", 34], ["Ghoul", 30]].map(([name, level]) => ({ name, level }));
    const verdicts = { Crusher: { fit: false, kills: 1, perTick: 2, eatAt: 0.7 }, Wall: { fit: true, kills: 9, perTick: 0.4, eatAt: 0.1 }, Ogre: { fit: true, kills: 20, perTick: 1.5, eatAt: 0.7 }, Giant: { fit: true, kills: 30, perTick: 1.6, eatAt: 0.1 } };
    const judge = m => verdicts[m.name] ?? null;
    const picks = judge => new Set(Array.from({ length: 40 }, (_, i) => F.target({ levels, persona: { risk: 50 }, candidates, judge, seed: "s" + i }).name));
    assert.ok(picks(null).has("Crusher") && picks(null).has("Wall"));
    assert.deepStrictEqual([...picks(judge)].sort(), ["Ghoul", "Giant", "Ogre"], "not one it cannot beat, nor one that takes four times as long; one nobody knows is judged by level");
    assert.notStrictEqual(F.target({ levels, persona, candidates, judge, prefer: "Crusher" }).name, "Crusher", "nor because its chooser picked it");
    // Nothing fits: the one it lasts longest against, not the strongest.
    const poor = m => ({ fit: false, kills: m.name === "Ghoul" ? 3 : 1, perTick: 1, eatAt: 0.5 });
    assert.strictEqual(F.target({ levels, persona, candidates, judge: poor }).name, "Ghoul");
    // It eats before the monster's best hit could kill it.
    const step = F.next({ levels, rules, persona: { risk: 80 }, carried: ["Trout"], wielded: "Rune scimitar", area: everywhere, candidates, judge, prefer: "Ogre" });
    assert.deepStrictEqual([step.target, step.eatBelow], ["Ogre", 0.7]);
});

// Brutus's two big attacks, as TSPS plays them (IdesOfMilk.Quest.js): the stomp hits the side, or the corner's two sides, it aimed at; the
// charge four tiles straight on, three wide. Both land on tiles fixed at the shout.
const stomp = (at, t) => { const x = at.x + 1, y = at.y + 1, dx = Math.sign(t.x - x), dy = Math.sign(t.y - y) || (dx ? 0 : 1), cx = x + 2 * dx, cy = y + 2 * dy;
    if (!dx) return [-1, 0, 1].map(o => [x + o, cy]); if (!dy) return [-1, 0, 1].map(o => [cx, y + o]);
    return [[cx, cy], [cx - dx, cy], [cx - 2 * dx, cy], [cx, cy - dy], [cx, cy - 2 * dy]]; };
const charge = (at, t) => { const dX = t.x - at.x - 1, dY = t.y - at.y - 1, dx = Math.abs(dX) > Math.abs(dY) ? Math.sign(dX) : 0, dy = dx ? 0 : Math.sign(dY) || 1, out = [];
    for (let x = Math.min(at.x, at.x + 4 * dx); x <= Math.max(at.x, at.x + 4 * dx) + 2; x++) for (let y = Math.min(at.y, at.y + 4 * dy); y <= Math.max(at.y, at.y + 4 * dy) + 2; y++) out.push([x, y]); return out; };
const bull = { x: 100, y: 100, z: 0, size: 3 }, on = (tiles, t) => tiles.some(([x, y]) => x === t.x && y === t.y);

test("a big attack is stepped out of: a tile neither a charge nor a stomp reaches, from anywhere it can stand", () => {
    for (let x = 96; x <= 106; x++) for (let y = 96; y <= 106; y++) {
        if (x >= 100 && x <= 102 && y >= 100 && y <= 102) continue;
        const me = { x, y, z: 0 }, to = F.aside({ monster: bull, me });
        assert.ok(to, "somewhere to go from " + x + "," + y);
        assert.ok(!on(stomp(bull, me), to) && !on(charge(bull, me), to), "safe from " + x + "," + y + ": " + to.x + "," + to.y);
        assert.ok(Math.max(Math.abs(to.x - x), Math.abs(to.y - y)) <= 3, "within a run of two ticks from " + x + "," + y);
    }
});
test("a step aside keeps off blocked tiles, and gives none when every way is shut", () => {
    const me = { x: 103, y: 101, z: 0 }, first = F.aside({ monster: bull, me });
    const other = F.aside({ monster: bull, me, blocked: t => t.x === first.x && t.y === first.y });
    assert.ok(other && (other.x !== first.x || other.y !== first.y));
    assert.equal(F.aside({ monster: bull, me, blocked: () => true }), null);
});
/** A client beside the bull: `shouts` by tick; what it clicked, and the tick it is at. */
const ring = (shouts, size = 3) => {
    const s = { tick: 10, me: { x: 103, y: 101, z: 0 }, walks: [] };
    const npc = () => ({ index: 7, id: 1, name: "Brutus", x: 100, y: 100, z: 0, chat: shouts[s.tick] ?? s.said?.text ?? null, chatTick: shouts[s.tick] ? s.tick : s.said?.tick ?? null });
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => s.me, tileBlocked: () => false, getNearbyNpc: () => { const n = npc(); if (shouts[s.tick]) s.said = { text: shouts[s.tick], tick: s.tick }; return n; },
        write: { walk: (x, y, run) => { s.walks.push([x, y, run]); s.me = { x, y, z: 0 }; } }, waitForTicks: async n => { s.tick += n; } });
    return { s, sdk, look: () => sdk.getNearbyNpc(7), size };
};
test("a shout of a big attack: it runs aside, waits the blow out and says so once; ordinary words and old shouts are let be", async () => {
    const r = ring({ 10: "*growls*" }), state = {};
    assert.equal(await F.sidestep({ sdk: r.sdk, seen: r.look(), size: 3, state }), true);
    assert.equal(r.s.walks.length, 1); assert.equal(r.s.walks[0][2], true, "it runs");
    assert.ok(r.s.tick >= 14 && r.s.tick <= 16, "back once the blow has landed: " + r.s.tick);
    assert.equal(await F.sidestep({ sdk: r.sdk, seen: r.look(), size: 3, state }), false, "the same shout again");
    const talk = ring({ 10: "Moo." });
    assert.equal(await F.sidestep({ sdk: talk.sdk, seen: talk.look(), size: 3, state: {} }), false);
    const old = ring({ 10: "*growls*" }); old.look(); old.s.tick = 40;
    assert.equal(await F.sidestep({ sdk: old.sdk, seen: old.look(), size: 3, state: {} }), false);
    assert.equal(await F.sidestep({ sdk: ring({ 10: "*growls*" }).sdk, seen: null, size: 3, state: {} }), false);
});

test("a boss kept in a pen is one it may fight once its quest is done, at the gate TSPS places", () => {
    const world = fakeSdk({ monsters: ({ npc }) => npc === "Brutus" ? [{ name: "Brutus", combatLevel: 30, size: 3 }] : [], gatesOffering: o => o === "Release" ? [{ id: 1, name: "Gate", x: 3263, y: 3294, z: 0 }] : [] });
    assert.deepEqual(F.penned({ world, done: () => false }), []);
    assert.deepEqual(F.penned({ world, done: q => q === "The Ides of Milk" }), [{ name: "Brutus", level: 30, at: { x: 3263, y: 3294, z: 0 } }]);
    assert.deepEqual(F.penned({ world: { ...world, gatesOffering: () => [] }, done: () => true }), [], "no gate on this map");
});
/** The pen: a gate that asks first, the boss `after` ticks from the answer; `held`: the field is closed already and only the wait is left. */
const pen = ({ held = false, after = 4, asks = true } = {}) => {
    const s = { tick: 0, due: held ? after : Infinity, clicks: [], dialog: null };
    const sdk = fakeSdk({ waitForTicks: async n => { s.tick += n; }, getDialog: () => s.dialog, getNearbyNpcs: () => s.tick >= s.due ? [{ name: "Brutus", options: ["Attack"], hitpoints: 60 }] : [{ name: "Cow", options: ["Attack"], hitpoints: 8 }],
        getNearbyLocs: () => held ? [{ name: "Gate", options: ["Leave", "Quick-escape"] }] : [{ name: "Gate", options: ["Release"], x: 1, y: 1 }],
        clickDialog: i => { s.clicks.push(s.dialog.options[i].text); s.dialog = null; if (i === 0) s.due = s.tick + after; } });
    const actions = fakeSdk({ interactLoc: async (l, o) => { s.clicks.push(o); if (asks) s.dialog = { options: [{ text: "Yes." }, { text: "Yes, and don't ask again." }, { text: "No." }] }; else s.due = s.tick + after; return { success: true }; } });
    return { s, sdk, actions };
};
test("letting it out: the gate's option, yes, and a wait until it stands there; inside, only the wait for the next", async () => {
    const a = pen(); assert.equal(await F.letOut({ sdk: a.sdk, actions: a.actions, name: "Brutus" }), true); assert.deepEqual(a.s.clicks, ["Release", "Yes."]);
    const b = pen({ asks: false }); assert.equal(await F.letOut({ sdk: b.sdk, actions: b.actions, name: "Brutus" }), true); assert.deepEqual(b.s.clicks, ["Release"]);
    const c = pen({ held: true, after: 36 }); assert.equal(await F.letOut({ sdk: c.sdk, actions: c.actions, name: "Brutus" }), true); assert.deepEqual(c.s.clicks, []);
    const d = pen({ held: true, after: 999 }); assert.equal(await F.letOut({ sdk: d.sdk, actions: d.actions, name: "Brutus" }), false); assert.ok(d.s.tick <= 60);
    assert.equal(await F.letOut({ sdk: a.sdk, actions: a.actions, name: "Goblin" }), false, "nobody keeps goblins in");
});

test("to train on, a place with several of them, not one alone (combat test: eight accounts round Varrock's one Grizzly bear, no kill)", () => {
    const here = { x: 3200, y: 3400, z: 0 }, lone = { x: 3230, y: 3500, z: 0, count: 1 }, pack = { x: 3300, y: 3450, z: 0, count: 5 };
    const area = (clusters, more = {}) => F.areaOf(clusters, { name: "Grizzly bear", here, places: {}, now: 0, ...more });
    assert.strictEqual(area([lone, pack]), lone, "a quest's one monster is met wherever it is");
    assert.strictEqual(area([lone, pack], { several: true }), pack);
    assert.strictEqual(area([lone], { several: true }), null);
    assert.ok(area([{ x: 3230, y: 3500, z: 0 }], { several: true }), "a count nobody gives says nothing");
});

test("runes for a teleport out stay in the bag for a fight (combat test: 77 bought, banked again before the first swing)", () => {
    const { readyFor } = require("../../../src/Inventory.LivingPlayer.js");
    const carried = ["Law rune", "Air rune", "Fire rune", "Earth rune", "Water rune", "Logs", "Oak logs", "Willow logs", "Maple logs", "Yew logs"];
    const step = readyFor("fight", { carried });
    assert.ok(!step.items.some(n => /^(law|air|fire) rune$/i.test(n)), step.items.join());
    assert.ok(step.items.includes("Logs") && step.items.includes("Earth rune"));
    assert.strictEqual(readyFor("fight", { carried: carried.slice(0, 5) }), null, "nothing worth a trip to the bank");
    assert.ok(readyFor("gather", { carried }).items.includes("Law rune"), "a full load wants the room");
});

// Live 2026-12-23: a level 20 killed one Warrior, ate one trout and walked back to the bank, "food after healing (11/12)".
test("a full load is for setting off: at the place it fights it goes on until a third is left", () => {
    const Food = require("../../../src/Food.LivingPlayer.js");
    const step = { do: "fight", target: "Warrior", area: { x: 3204, y: 3487, z: 0 } }, there = { x: 3210, y: 3480, z: 0 }, away = { x: 3164, y: 3487, z: 0 };
    const bag = n => Array(n).fill({ name: "Trout", id: 1 });
    const ctx = { persona: { risk: 50 }, itemId: () => 1, banked: () => 20, acquire: () => null };
    assert.equal(F.provision(step, { ...ctx, inventory: bag(11), here: there }), step);
    assert.equal(F.provision(step, { ...ctx, inventory: bag(4), here: there }), step);
    const back = F.provision(step, { ...ctx, inventory: bag(3), here: there });
    assert.equal(back.do, "withdraw");
    assert.equal(Object.values(back.amounts).reduce((a, b) => a + b, 0), 9, "back at the bank it takes a full load again");
    assert.equal(F.provision(step, { ...ctx, inventory: bag(11), here: away }).do, "withdraw");
    assert.equal(F.provision(step, { ...ctx, inventory: bag(11), here: { ...there, z: 1 } }).do, "withdraw");
    assert.equal(Food.shortAfterHealing(step, { have: 11, want: 12, here: there }), null);
    assert.equal(Food.shortAfterHealing(step, { have: 3, want: 12, here: there }), "food after healing (3/12)");
    // Live 2026-12-23: 15 of 16 left after topping up, and back to the bank for the one trout, trip after trip.
    assert.equal(Food.shortAfterHealing(step, { have: 11, want: 12, here: away }), null, "one eaten on the way is no reason to turn back");
    assert.equal(Food.shortAfterHealing(step, { have: 9, want: 12, here: away }), null);
    assert.equal(Food.shortAfterHealing(step, { have: 8, want: 12, here: away }), "food after healing (8/12)");
    assert.equal(Food.loadNow({ do: "qh-npc", option: "Attack" }, 12, away), 12, "a quest's fight: all it asks for");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.provision\(step, \{ beats, here,/);
    assert.match(src, /Food\.shortAfterHealing\(step, \{ here: sdk\.client\.read\.location\(sdk\.client\.read\.self\(\)\),/);
});

// Live 2026-12-23: levels 60 and 75 stood in line for level 32 Black Knights beside the Grand Exchange.
test("a strong fighter travels to a monster worth its level before it settles for a weak one nearby", () => {
    const levels = { attack: 75, strength: 75, defence: 75, hitpoints: 75, prayer: 40, ranged: 1, magic: 1 };
    const opts = { levels, rules: { combat: true, bank: true }, persona: { risk: 50, patience: 50 }, candidates: [{ name: "Black Knight", level: 32 }, { name: "Fire giant", level: 86 }], lootOf: () => ["Bones"], seed: "a" };
    const only = name => n => n === name ? { x: 1, y: 1, z: 0 } : null, all = () => ({ x: 9, y: 9, z: 0 });
    assert.equal(F.next({ ...opts, area: only("Black Knight"), farArea: all }).target, "Fire giant");
    assert.equal(F.next({ ...opts, area: only("Black Knight"), farArea: only("Black Knight") }).target, "Black Knight", "nothing worth it anywhere: the weak one nearby");
    assert.equal(F.next({ ...opts, area: only("Fire giant"), farArea: all }).area.x, 1);
    const low = { attack: 5, strength: 5, defence: 5, hitpoints: 12, prayer: 1, ranged: 1, magic: 1 };
    assert.equal(F.next({ ...opts, levels: low, candidates: [{ name: "Chicken", level: 1 }, { name: "Goblin", level: 5 }], area: only("Chicken"), farArea: all }).target, "Chicken", "a beginner stays near");
});

// Live 2026-12-23: 24 accounts walked towards Ghouls and Bloodvelds past the River Salve, were told "No route", looked for them two
// minutes from where they stood, then set off for the next monster past the same river.
test("no route to a fight: it does not look for the monster from there, and what lies around it is out too", () => {
    const P = require("../../../src/Places.LivingPlayer.js"), at = { x: 3415, y: 3515, z: 0 }, now = 1000;
    const got = P.noWay({}, "failed: No route from (3327, 3520, 0) to (3415, 3515, 0)", at, { x: 3327, y: 3520, z: 0 }, now);
    assert.equal(got.cut, "no-route");
    assert.equal(P.gatedNear(got.places, 3416, 3540, now), true, "the slayer tower beside it");
    assert.equal(P.gatedNear(got.places, 3244, 3384, now), false);
    assert.equal(P.noWay({}, "ok", at, at, now), null);
    assert.equal(P.noWay({}, "failed: timeout", at, { x: 3327, y: 3520, z: 0 }, now), null, "a slow walk is no missing way");
    assert.equal(P.noWay({}, "failed: No route from (3410, 3510, 0) to (3415, 3515, 0)", at, { x: 3410, y: 3510, z: 0 }, now), null, "beside it: it looks");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(!result\.cutOff\) \{ const none = Places\.noWay\(/);
});

// Live 2026-12-23: once it could travel, level 75s set off for Araxytes, Stingrays and Elite Dark Warriors: anywhere at all, no way there.
test("it travels to the nearest worthy monsters, and a dungeon below it is near", () => {
    const here = { x: 3200, y: 3400, z: 0 };
    assert.deepEqual(F.areaOf([{ x: 3400, y: 3400, z: 0 }, { x: 3220, y: 9800, z: 0 }], { name: "Moss giant", here }), { x: 3220, y: 9800, z: 0 });
    const levels = { attack: 75, strength: 75, defence: 75, hitpoints: 75, prayer: 40, ranged: 1, magic: 1 };
    const spots = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["Monster " + i, { x: 3200 + 200 * (i + 1), y: 3400, z: 0 }]));
    const got = seed => F.next({ levels, rules: { combat: true, bank: true }, persona: { risk: 50, patience: 50 }, candidates: Object.keys(spots).map((name, i) => ({ name, level: 50 + i })), lootOf: () => ["Bones"], seed,
        area: () => null, farArea: n => spots[n], awayOf: at => Math.abs(at.x - 3200) });
    for (const seed of ["a", "b", "c", "d", "e", "f"]) { const s = got(seed); assert.ok(s.away <= 1000, s.target + " " + s.away); }
});

test("before a far fight the route planner is asked, and one without a way is swapped for another", async () => {
    const refused = [], steps = ["Araxyte", "Stingray", "Moss giant"].map((target, i) => ({ do: "fight", target, away: 500, area: { x: i, y: 0, z: 0 } }));
    const choose = () => steps[refused.length] ?? { do: "idle" }, refuse = s => refused.push(s.target);
    const plan = async at => at.x === 2 ? { result: "planned" } : { result: "no-route" };
    assert.equal((await F.withRoute({ choose, plan, refuse })).target, "Moss giant");
    assert.deepEqual(refused, ["Araxyte", "Stingray"]);
    let asked = 0;
    const near = { do: "fight", target: "Goblin", away: 10, area: { x: 9, y: 0, z: 0 } };
    assert.equal(await F.withRoute({ choose: () => near, plan: async () => { asked++; return { result: "no-route" }; }, refuse: () => {} }), near);
    assert.equal(asked, 0, "a near one is simply walked to");
    const under = { ...near, area: { x: 9, y: 9974, z: 0 } }, tries = [under, near], turned = [];
    assert.equal(await F.withRoute({ choose: () => tries[turned.length], plan: async () => ({ result: "needs-requirements" }), refuse: s => turned.push(s) }), near, "under the ground the way in may be shut, however near");
    const toll = { do: "fight", target: "Scarab", away: 500, area: { x: 9, y: 0, z: 0 } };
    assert.equal(await F.withRoute({ choose: () => toll, plan: async () => { throw Error("x"); }, refuse: () => {} }), toll, "a planner that fails says nothing");
    // Live 2026-12-23: after five refusals the sixth went unchecked, and bots set out for vampyres past Paterdomus.
    let turns = 0;
    const none = await F.withRoute({ choose: () => toll, plan: async () => ({ result: "no-route" }), refuse: () => turns++ });
    assert.equal(none.do, "idle", "it stops asking after a few, and sets out for none of them");
    assert.match(none.why, /no way/);
    assert.equal(turns, 5);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /let fighting = activity === "combat" \? await Fighting\.withRoute\(/);
});

// Live 2026-12-23: accounts whose rules allow the Wilderness trained on the ice giants of the Wilderness Slayer Cave, in all they own.
test("a fight to train on is never in the Wilderness, whatever else the account goes there for", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /allowed: a => \(policy\.wilderness && !several\) \|\| !WILD\(sdk, a\), reach, several/);
});

// Live 2026-12-23: guard dogs behind Brimhaven's fence, "none it can reach" four times and the trip was over, with McGrubor's Wood full of them.
test("none it can reach here: on to the next place they live that the planner has a way to, never the Wilderness", async () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const at = { x: 2785, y: 3194, z: 0 }, here = { x: 2785, y: 3196, z: 0 }, yard = { x: 2630, y: 3320, z: 0 }, wood = { x: 2659, y: 3478, z: 0 }, wild = { x: 3000, y: 3700, z: 0 };
    const plan = async (x, y) => ({ result: x === yard.x ? "no-route" : "planned" });
    const inWild = c => c === wild;
    assert.deepStrictEqual(await F.moveOn({ clusters: [wild, wood, here, yard], at, looked: new Set(), plan, wild: inWild }), wood);
    assert.strictEqual(await F.moveOn({ clusters: [wood], at, looked: new Set([Math.round(wood.x / 8) + "," + Math.round(wood.y / 8)]), plan }), null, "looked there already");
    assert.strictEqual(await F.moveOn({ clusters: [wild, here], at, looked: new Set(), plan, wild: inWild }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /await Fighting\.moveOn\(\{/);
});

test("Killed on a quest and its kit gone, it gets a weapon and armour again before it goes back (A Kingdom Divided's Xamphur, bare-handed 30 times)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js");
    const step = { do: "qh-loc", quest: "a_kingdom_divided", questName: "A Kingdom Divided", helperQuest: true, why: "Enter the Lizard Dwelling south east of the Farming guild." };
    const log = Q.questLogAfter({}, { step, died: { x: 8216, y: 1646, z: 0 } }, { status: "UNSAFE", why: "died" }, 1000).a_kingdom_divided;
    assert.equal(log.fell, 1000);
    const buys = { do: "buy", item: "Rune scimitar", via: "ge", price: 15000, why: "buys it" }, at = (o = {}) => F.rearm(step, { log, now: 2000, wielded: null, worn: [], gear: () => buys, ...o });
    assert.deepEqual([at().do, at().item, at().quest, at().preparing], ["buy", "Rune scimitar", "a_kingdom_divided", "what it lost"]);
    assert.equal(at({ wielded: "Rune scimitar", worn: [{ slot: 3 }] }).do, "buy", "a weapon and no armour");
    assert.equal(at({ wielded: "Rune scimitar", worn: [{ slot: 3 }, { slot: 4 }, { slot: 7 }] }), step, "dressed again");
    assert.equal(at({ barred: true }), step);
    assert.equal(at({ gear: () => null }), step, "nothing it can get: on with it");
    assert.equal(at({ gear: () => ({ do: "hunt" }) }), step, "no hunt for it");
    assert.equal(at({ log: {} }), step, "it never fell here");
    assert.equal(at({ now: 1000 + 3 * 3600e3 }), step, "long ago");
    assert.equal(F.rearm({ ...step, do: "withdraw" }, { log, now: 2000, wielded: null, worn: [], gear: () => buys }).do, "withdraw");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step = Fighting\.rearm\(step, \{ log: life\?\.questLog\?\.\[step\.quest\]/);
});

// Live 2026-12-25: with 7 to 16 sharks left it ran from the two assassins at 59 of 99 health, and they were there afresh each time it came back (While Guthix Sleeps, all four accounts, ten times over).
test("a quest's enemy is fought on while there is food, not run from", () => {
    const step = { do: "qh-npc", option: "Attack", quest: "a", questName: "A", ids: [1], why: "Kill the assassins." }, shark = { name: "Shark", id: 385 };
    const ctx = { persona: { risk: 0.3 }, rules: {}, banked: () => 50, easy: () => null, attacked: true, itemId: () => 385, acquire: () => ({ do: "fish" }) };
    assert.equal(F.provision(step, { ...ctx, inventory: [shark, shark] }), step);
    assert.equal(F.provision(step, { ...ctx, inventory: [] }).do, "flee", "without a bite it leaves");
    assert.equal(F.provision({ do: "fight", target: "Cow" }, { ...ctx, inventory: [shark] }).do, "flee", "a fight of its own choosing can be had again");
    assert.equal(F.fightsOn(step), true);
    for (const other of [null, { ...step, option: "Talk-to" }, { do: "fight" }, { ...step, do: "withdraw" }]) assert.equal(F.fightsOn(other), false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /lowHealth && (?:!Questing\.diesHere\(questing\) && )?!\(\(fighting \|\| Fighting\.fightsOn\(questing\)\) && hasFood\) (?:&& !\(questing && Life\.pennedNow\(life, now, here\)\) )?\? \{ do: "flee"/);
});

// Live 2026-12-25, A Taste of Hope: Ranis fought four times over, left each time for "food after healing (10/12)" and whole again on the way back.
test("a quest's own fight is not left for one or two bites once it stands there; half its load is short", () => {
    const Food = require("../../../src/Food.LivingPlayer.js");
    const step = { do: "qh-npc", option: "Attack", quest: "taste_of_hope", why: "Defeat Ranis.", at: { x: 3600, y: 3215, z: 0 } }, here = { x: 3605, y: 3210, z: 0 }, bank = { x: 3500, y: 3215, z: 0 };
    assert.equal(Food.shortAfterHealing(step, { have: 10, want: 12, here }), null);
    assert.equal(Food.shortAfterHealing(step, { have: 5, want: 12, here }), "food after healing (5/12)");
    assert.equal(Food.shortAfterHealing(step, { have: 10, want: 12, here: bank }), "food after healing (10/12)", "a full load to set off with");
    const food = { name: "Shark", id: 385 }, ctx = { persona: { risk: 50 }, itemId: () => 385, acquire: n => ({ do: "fish", n }), banked: () => 99 };
    assert.equal(F.provision(step, { ...ctx, here, inventory: Array(7).fill(food) }), step);
    assert.equal(F.provision(step, { ...ctx, here: bank, inventory: Array(7).fill(food) }).do, "withdraw");
});

// Live 2026-12-25, Perilous Moons: thirteen to fifteen deaths an account to the Blue Moon, stood beside it off the lit circle, which burns up to 16 every other tick.
const MOON = { index: 1, id: 13017, shownId: 13013, name: "Blue Moon", x: 1438, y: 9678, z: 0, options: ["Attack"], hitpoints: 100 }, CIRCLE = { index: 2, id: 13015, shownId: 13015, name: null, x: 1438, y: 9676, z: 0, options: [] };
const moons = (over = {}) => F.moonMove({ npcs: [MOON, CIRCLE], locs: [], me: { x: 1438, y: 9677, z: 0 }, armed: true, centre: { x: 1440, y: 9680 }, ...over });
test("a Moon is fought from inside the lit circle, wherever that goes", () => {
    assert.equal(moons().attack?.index, 1, "in the circle it hits the Moon");
    assert.deepEqual(moons({ me: { x: 1441, y: 9677, z: 0 } }).walk, { x: 1439, y: 9677 }, "off it, to its nearest tile");
    assert.deepEqual(moons({ npcs: [MOON, { ...CIRCLE, id: 13410 , shownId: 13015, x: 1443, y: 9678 }], me: { x: 1440, y: 9677, z: 0 } }).walk, { x: 1443, y: 9679 }, "the glow that marks the safe spot among the jaguars is the same circle");
    assert.equal(moons({ npcs: [MOON] }).attack?.index, 1, "none shown: it fights on");
    assert.equal(moons({ npcs: [] }), null);
});
test("between a Moon's rounds it does what the arena asks: ice broken with bare hands, braziers lit, blood stepped out of, the shield kept between", () => {
    // Live 2026-12-26: all three blocks show 13025 (13026 is the one broken already); the arena's sign (varbit 9848) is lit under the one with its weapon.
    const ice = { index: 5, id: 13022, shownId: 13025, x: 1434, y: 9678, z: 0, options: ["Attack"] }, cold = { ...ice, index: 6, id: 13023, x: 1443, y: 9676 }, third = { ...ice, index: 7, id: 13024, x: 1441, y: 9685 };
    for (const [lit, index] of [[0, 5], [1, 6], [2, 7]]) assert.equal(moons({ npcs: [ice, cold, third, CIRCLE], armed: false, lit }).attack?.index, index, "the block its weapon is in");
    assert.equal(moons({ npcs: [ice, { ...cold, shownId: 13026 }, third], armed: false, lit: 1 }), null, "broken: the weapon is on its way");
    assert.equal(moons({ npcs: [ice, cold, CIRCLE], armed: true, me: { x: 1438, y: 9676, z: 0 } }), null, "its weapon is back");
    const out = { id: 52992, name: "Brazier", options: ["Light"], x: 1430, y: 9680, z: 0 }, lit = { id: 52993, name: "Burning brazier", options: [], x: 1446, y: 9680, z: 0 };
    assert.equal(moons({ npcs: [], locs: [lit, out] }).light, out);
    const pool = (x, y) => ({ id: 51046, name: null, options: [], x, y, z: 0 });
    assert.deepEqual(moons({ npcs: [], locs: [pool(1438, 9677), pool(1437, 9677), pool(1439, 9677)] }).walk.y !== 9677, true);
    const inside = moons({ locs: [pool(1438, 9677), pool(1439, 9677)] }).walk;
    assert.equal(inside.y, 9676, "still inside the circle: " + JSON.stringify(inside));
    const shield = { index: 9, id: 13020, shownId: 13020, name: "<col=00ffff>Moon Shield</col>", x: 1443, y: 9676, z: 0, options: [] }, behind = moons({ npcs: [shield, CIRCLE], me: { x: 1443, y: 9674, z: 0 } }).walk ?? { x: 1443, y: 9674 };
    assert.ok(behind.x >= 1443 && behind.y <= 9677 && (behind.x > 1444 || behind.y < 9676), "beyond the shield from the Moon: " + JSON.stringify(behind));
    assert.equal(moons({ npcs: [shield], me: { x: 1445, y: 9675, z: 0 } }), null, "behind it already");
});
test("each clone of the Eclipse Moon is struck once, the newest first", () => {
    const clone = (index, x) => ({ index, id: 13019, shownId: 13012, name: "Eclipse Moon", x, y: 9630, z: 0, options: ["Attack"] }), struck = new Set();
    const at = { npcs: [clone(11, 1489), clone(12, 1483)], struck, me: { x: 1488, y: 9632, z: 0 }, centre: { x: 1488, y: 9632 } };
    assert.equal(moons(at).attack.index, 12); struck.add(12);
    assert.equal(moons(at).attack.index, 11); struck.add(11);
    assert.equal(moons(at), null);
});
/** The arena from a client's side: the Moon hides for ticks 20-40, and is dead at `dies`. */
const arena = ({ dies = 60, hp = () => 90, food = 5 } = {}) => {
    const s = { t: 0, me: { x: 1441, y: 9676, z: 0 }, target: -1, ate: 0, log: [] };
    const sdk = fakeSdk({ self: () => 1, tick: () => s.t, waitForTicks: async n => { s.t += n; }, location: () => s.me, getDialog: () => null, getPlayer: () => ({ hitpoints: hp(s), maxHitpoints: 99, targetIndex: s.target }),
        getNearbyNpcs: () => s.t >= 20 && s.t < 40 ? [] : [MOON, CIRCLE], getNearbyLocs: () => [], getEquipment: () => [{ id: 4151, slot: 3, name: "Abyssal whip" }], getVarbit: id => (id === 9859 && s.t >= dies ? 1 : 0),
        write: { walk: (x, y) => { s.log.push("walk"); s.me = { x, y, z: 0 }; s.target = -1; } } });
    const actions = fakeSdk({ attack: async n => { s.log.push("attack"); s.target = n.index; s.t++; return { success: true }; } });
    return { s, sdk, actions, eat: async () => { if (s.ate >= food) return false; s.ate++; s.t += 3; return true; } };
};
test("a Moon's fight lasts through its hiding, to its death; one click a target", async () => {
    const r = arena();
    assert.equal(await F.moonFight({ ...r, moon: "blue", centre: { x: 1440, y: 9680 } }), "gone");
    assert.ok(r.s.t >= 60, "not over when it hid: " + r.s.t);
    assert.deepEqual(r.s.log, ["walk", "attack"]);
});
test("in a Moon's fight it eats as it goes, and gives up when hurt with nothing left", async () => {
    const r = arena({ hp: s => (s.ate < 5 ? 40 : 20), dies: 900 });
    assert.equal(await F.moonFight({ ...r, moon: "blue", centre: { x: 1440, y: 9680 } }), "hurt");
    assert.equal(r.s.ate, 5);
    const away = arena(); away.s.me = { x: 3222, y: 3218, z: 0 };
    assert.equal(await F.moonFight({ ...away, moon: "blue", centre: { x: 1440, y: 9680 } }), "gone", "back in town: dead or out");
});
test("out of food and hurt it takes the arena's stairs, which work from anywhere in it", async () => {
    // Live 2026-12-26: nothing left at 42 of 99, and it stood there until it was dead.
    const r = arena({ hp: () => 42, food: 0, dies: 900 }), stairs = { id: 53004, name: "Stairs", options: ["Quick-escape"], x: 1439, y: 9664, z: 0 }, clicked = [];
    r.sdk.getNearbyLocs = ({ radius }) => (radius >= 16 ? [stairs] : []);
    r.actions.interactLoc = async (loc, option) => { clicked.push(loc.id + " " + option); return { success: true }; };
    assert.equal(await F.moonFight({ ...r, moon: "blue", centre: { x: 1440, y: 9680 } }), "hurt");
    assert.deepEqual(clicked, ["53004 Quick-escape"]);
});
test("the far brazier is seen from the near one", async () => {
    const r = arena({ dies: 30 }), asked = [];
    r.sdk.getNearbyLocs = ({ radius }) => { asked.push(radius); return []; };
    await F.moonFight({ ...r, moon: "blue", centre: { x: 1440, y: 9680 } });
    assert.ok(Math.min(...asked) >= 26, "1452 to 1427: " + asked[0]);
});
test("the fight with a Moon begins as soon as the statue has let it in", async () => {
    // Live 2026-12-26: twenty ticks from the statue to its first move, off the lit circle: 98 hitpoints down to 22.
    const step = why => ({ do: "qh-loc", quest: "perilous_moons", why, at: { x: 1439, y: 9659, z: 0 } });
    let t = 0;
    const sdk = fakeSdk({ tick: () => t, waitForTicks: async n => { t += n; }, getNearbyNpcs: () => (t < 3 ? [] : [{ index: 1, id: 13017, shownId: 13487, x: 1438, y: 9678, z: 0, options: [] }]) });
    assert.deepEqual(await F.moonMet({ sdk, step: step("Use the statue and kill the blue moon (level 329).") }), { moon: "blue", centre: { x: 1440, y: 9680 }, style: "crush" });
    assert.equal(await F.moonMet({ sdk, step: step("Enter the entrance to the blue moon fight.") }), null);
    t = 0; sdk.getNearbyNpcs = () => [];
    assert.equal(await F.moonMet({ sdk, step: step("Use the statue and kill the blood moon (level 329).") }), null, "not let in");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.moonMet\(/);
});
test("which Moon a step means, and the blow it is weakest to", () => {
    assert.deepEqual(F.moonOf({ option: "Attack", quest: "perilous_moons", why: "Defeat the blue moon. The sidebar has more details.", at: { x: 1438, y: 9678 } }), { moon: "blue", centre: { x: 1440, y: 9680 }, style: "crush" });
    assert.equal(F.moonOf({ option: "Attack", quest: "perilous_moons", why: "Defeat the eclipse moon.", at: { x: 1486, y: 9630 } }).style, "stab");
    assert.equal(F.moonOf({ option: "Attack", quest: "a", why: "Kill the goblin." }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.moonFight\(/);
});

// Live 26 Dec, Lunar Diplomacy: with a full bag of quest things a Fire cape was taken out to wear, banked for room, and taken out again, 30 rounds.
test("what it carries to wear is worn before anything goes away for room", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const wear = { do: "equip", item: "Fire cape", slot: "cape" }, room = { do: "bank", items: ["Fire cape"] }, buy = { do: "buy", item: "Dragon boots" };
    assert.deepEqual(F.readyOrder({ gearing: wear, room }), { ...wear, preparing: "better gear" });
    assert.deepEqual(F.readyOrder({ gearing: buy, room }), { ...room, preparing: "room in the bag" }, "a purchase needs the room first");
    const better = { do: "equip", item: "Abyssal whip" };
    assert.deepEqual(F.readyOrder({ upgrading: better, gearing: wear, room }), { ...better, preparing: "an upgrade" }, "a weapon before all else");
    assert.deepEqual(F.readyOrder({ arming: buy, room }), { ...room, preparing: "room in the bag" });
    assert.deepEqual(F.readyOrder({ arming: buy }), { ...buy, preparing: "a weapon" });
    assert.equal(F.readyOrder({}), null);
    assert.match(require("./fixtures/source.cjs").source(), /return Fighting\.readyOrder\(\{/, "the bot's own preparation goes by it");
});
/** Xamphur's pursuing hands as the game plays them: each tick one comes up where the player ended the tick before, and hits who ends that tick there too. */
const pursuit = ({ from = 12, to = 25, marks = [], shut = () => false, id = 1919 } = {}) => {
    const s = { tick: 10, me: { x: 103, y: 101, z: 0 }, next: null, hits: 0, trod: 0, graphics: [], fallen: null };
    const step = () => { s.tick++;
        if (s.fallen && s.fallen.x === s.me.x && s.fallen.y === s.me.y) s.hits++;
        s.fallen = null;
        if (s.tick >= from && s.tick <= to) { s.fallen = { ...s.me }; s.graphics.push({ id: s.tick % 2 ? id : 1918, ...s.me, tick: s.tick }); }
        if (s.next) { s.me = s.next; s.next = null; if (marks.some(m => m.x === s.me.x && m.y === s.me.y)) s.trod++; } };
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: (h, t) => shut(t), getGraphics: ({ sinceTick = 0 } = {}) => s.graphics.filter(g => g.tick >= sinceTick),
        getNearbyLocs: () => marks.map(m => ({ id: 41881, ...m })), write: { walk: (x, y) => { s.next = { x, y, z: 0 }; } }, waitForTicks: async n => { for (let i = 0; i < n; i++) step(); } });
    return { s, sdk };
};
// Live 2026-12-26: four bots died to him 30 times over, standing still under 14 hands of 6-10 each.
test("A Kingdom Divided: Xamphur's pursuing hands never catch one who keeps moving, off his marks, and it goes back to him when they end", async () => {
    const step = { quest: "a_kingdom_divided", why: "Fight Xamphur." }, still = pursuit();
    await still.sdk.waitForTicks(20);
    assert.ok(still.s.hits >= 13, "who stands still is hit by them all: " + still.s.hits);
    const marks = [{ x: 102, y: 101 }, { x: 104, y: 101 }, { x: 103, y: 100 }], r = pursuit({ marks, shut: t => t.y > 102 });
    const flee = F.pursued({ sdk: r.sdk, step });
    assert.equal(await flee(), false, "nothing comes up yet");
    await r.sdk.waitForTicks(2);
    assert.equal(await flee(), true);
    assert.ok(r.s.hits <= 1, "hit " + r.s.hits + " times"); assert.equal(r.s.trod, 0);
    assert.ok(r.s.tick >= 25 && r.s.tick <= 29, "back at him once they stop: " + r.s.tick);
    assert.equal(await flee(), false, "the old ones are done with");
    const other = pursuit(); await other.sdk.waitForTicks(4);
    assert.equal(await F.pursued({ sdk: other.sdk, step: { quest: "x", why: "Fight Xamphur." } })(), false);
    const grasp = pursuit({ id: 1915 }); grasp.s.graphics.push({ id: 1915, ...grasp.s.me, tick: 10 });
    assert.equal(await F.pursued({ sdk: grasp.sdk, step })(), false, "another graphic");
    assert.match(require("./fixtures/source.cjs").source(), /Fighting\.pursued\(\{ sdk, actions, step \}\)/);
});
// Live 2026-12-26: 15 to 25 from the rocks the Ancient Guardian brings down, every fifth attack, on a bot that stood still under them.
test("Desert Treasure II: off the tiles the Ancient Guardian's rocks fall on, before they land", async () => {
    const step = { quest: "desert_treasure_ii", why: "Kill the Ancient Guardian. The shield needs to be broken to hurt it, and it will regenerate the shield unless you are using melee attacks with a pickaxe in the inventory." };
    const s = { tick: 10, me: { x: 103, y: 101, z: 0 }, to: null, hit: null }, rocks = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({ x: 103 + dx, y: 101 + dy })));
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: (h, t) => t.x <= 101 && t.y >= 100, getNearbyLocs: () => [], getNearbyNpcs: () => [{ index: 9, id: 12337, x: 99, y: 101, z: 0 }],
        getGraphics: ({ sinceTick = 0 } = {}) => rocks.map(t => ({ id: 2529, ...t, tick: 10 })).filter(g => g.tick >= sinceTick), write: { walk: (x, y) => { s.to = { x, y, z: 0 }; } },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { s.tick++; for (let k = 0; k < 2 && s.to; k++) s.me = { x: s.me.x + Math.sign(s.to.x - s.me.x), y: s.me.y + Math.sign(s.to.y - s.me.y), z: 0 }; if (s.tick === 13) s.hit = rocks.some(r => r.x === s.me.x && r.y === s.me.y); } } });
    assert.equal(F.firstWait(step), 4);
    assert.equal(await F.pursued({ sdk, step })(), true);
    assert.equal(s.hit, false); assert.ok(s.tick <= 15, "back at it at once: " + s.tick);
});
// Live 2026-12-27, sixteen deaths: one prayer all the fight against a creature that changes what it hits with, on a bot that stood among its spikes.
test("the Strange Creature (Secrets of the North): the prayer against the shape it is in, and against the magic it is seen casting until that lands", () => {
    const step = { quest: "secrets_of_the_north", why: "Defeat the Strange Creature." };
    const prays = (id, { animation = -1, cast = 0, tick = 50, level = 70, of = step } = {}) => F.formPrayer({ step: of, sdk: fakeSdk({ tick: () => tick, getSkill: () => ({ baseLevel: level }), getNearbyNpcs: () => [{ index: 9, id, animation, animationTick: cast }] }) });
    assert.deepEqual([12073, 12074, 12075, 12076].map(id => prays(id)), ["Protect from Missiles", "Protect from Melee", "Protect from Missiles", "Protect from Missiles"]);
    assert.deepEqual([50, 54, 55].map(tick => prays(12073, { animation: 9918, cast: 50, tick })), ["Protect from Magic", "Protect from Magic", "Protect from Missiles"]);
    assert.deepEqual([prays(12081), prays(12074, { level: 40 }), prays(12073, { of: { quest: "x", why: step.why } })], [null, null, null], "between shapes; not the level; another fight");
    assert.match(require("./fixtures/source.cjs").source(), /shield: Fighting\.formPrayer\(\{ sdk, step \}\) \?\? Questing\.shieldFrom\(/);
});
test("the Strange Creature's spikes: off one that rises, never onto one that stands, and away from one that follows", async () => {
    const step = { quest: "secrets_of_the_north", why: "Defeat the Strange Creature." };
    const play = async ({ graphics = [], locs = [] }) => {
        const s = { tick: 10, me: { x: 103, y: 101, z: 0 }, to: null };
        const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: () => false, getNearbyLocs: () => locs, getNearbyNpcs: () => [{ index: 9, id: 12073, x: 99, y: 101, z: 0 }],
            getGraphics: ({ sinceTick = 0 } = {}) => graphics.filter(g => g.tick >= sinceTick), write: { walk: (x, y) => { s.to = { x, y, z: 0 }; } },
            waitForTicks: async n => { for (let i = 0; i < n; i++) { s.tick++; for (let k = 0; k < 2 && s.to; k++) s.me = { x: s.me.x + Math.sign(s.to.x - s.me.x), y: s.me.y + Math.sign(s.to.y - s.me.y), z: 0 }; } } });
        return { moved: await F.pursued({ sdk, step })(), at: s.me, ticks: s.tick - 10 };
    };
    const at = (id, x, y) => ({ id, x, y, z: 0 }), ring = [[102, 100], [103, 100], [104, 100], [102, 101], [104, 101], [102, 102], [103, 102]].map(([x, y]) => at(46695, x, y));
    const risen = await play({ graphics: [{ id: 2335, x: 103, y: 101, tick: 10 }], locs: ring });
    assert.equal(risen.moved, true); assert.ok(risen.at.x !== 103 || risen.at.y !== 101); assert.ok(!ring.some(l => l.x === risen.at.x && l.y === risen.at.y));
    const on = await play({ locs: [at(46695, 103, 101)] });
    assert.equal(on.moved, true); assert.ok(on.at.x !== 103 || on.at.y !== 101);
    const follows = await play({ locs: [at(46697, 104, 101)] });
    assert.equal(follows.moved, true); assert.ok(Math.max(Math.abs(follows.at.x - 104), Math.abs(follows.at.y - 101)) >= 3); assert.ok(follows.ticks <= 3);
    assert.equal((await play({ locs: [at(46695, 104, 101), at(46697, 108, 101)] })).moved, false, "beside one that stands, far from one that follows: it fights on");
});
// Live 2026-12-26: every step's first click waited 30 ticks for the fight to settle, seeing nothing, and his hands came round within them each time.
test("a boss whose special it steps out of is watched from the first ticks of the fight", () => {
    const at = (quest, why) => F.firstWait({ quest, why });
    assert.equal(at("a_kingdom_divided", "Fight Xamphur."), 4);
    assert.equal(at("the_final_dawn", "Defeat Ennius. Protect from Melee. Stand on the circles to avoid damage when they appear."), 4);
    assert.equal(at("a_kingdom_divided", "Kill the Phantom Hands."), 30, "nothing of theirs to step out of");
    assert.equal(at("x", "Fight Xamphur."), 30);
    assert.match(require("./fixtures/source.cjs").source(), /most: Questing\.fedBy\(step\.why\) \? 4 : Fighting\.firstWait\(step\)/);
});
// Live 2026-12-26, Secrets of the North's Strange Creature: a spike threw the bot off it four ticks in, and it stood there for the rest of the
// thirty ticks the first click waits, every step, while the creature healed.
test("the wait on a fight's first click ends with the first blow, or as soon as it is thrown off its foe", async () => {
    const play = async ({ most = 30, off = Infinity, hurt = Infinity, gone = Infinity, says = Infinity, talks = Infinity, first = { success: true, message: "Attack Strange Creature: timeout" } }) => {
        let t = 0; const clicks = [];
        const sdk = fakeSdk({ waitForTicks: async n => { t += n; }, getPlayer: () => ({ targetIndex: t >= off ? -1 : 7 }), getDialog: () => (t >= talks ? {} : null), getNearbyNpcs: () => (t >= gone ? [] : [{ index: 7, hitpoints: t >= hurt ? 540 : 550 }]) });
        const got = await F.openWith({ sdk, foe: { index: 7, hitpoints: 550 }, most, refused: () => (t >= says ? "I can't reach that!" : null), click: async n => { clicks.push(n); t += n; return first; } });
        return { got, t, clicks };
    };
    assert.deepEqual((await play({})).clicks, [4]);
    assert.equal((await play({})).t, 30, "still walking up to it");
    assert.equal((await play({ off: 9 })).t, 9, "thrown off");
    assert.equal((await play({ hurt: 12 })).t, 12, "the first blow");
    assert.equal((await play({ gone: 6 })).t, 6); assert.equal((await play({ talks: 6 })).t, 6);
    const no = await play({ says: 15 });
    assert.equal(no.t, 15); assert.equal(no.got.success, false); assert.equal(no.got.reason, "cant_reach");
    const refused = { success: false, reason: "refused" };
    assert.equal((await play({ first: refused })).got, refused); assert.equal((await play({ first: refused })).t, 4);
    assert.equal((await play({ most: 4 })).t, 4, "a boss it steps aside for is watched at once");
    const unseen = fakeSdk({ waitForTicks: async () => {}, getPlayer: () => ({}), getNearbyNpcs: () => [{ index: 7, hitpoints: 550 }] });
    assert.equal((await F.openWith({ sdk: unseen, foe: { index: 7, hitpoints: 550 }, most: 30, refused: () => null, click: async () => ({ success: true }) })).success, true);
    assert.match(require("./fixtures/source.cjs").source(), /Fighting\.openWith\(\{ sdk, foe: fresh, most: [^}]*Fighting\.firstWait\(step\)/);
});
/** The Final Dawn's twins as the game plays them: a sun to stand in (7 ticks), or shadows on six tiles (4 ticks), and who is hit when they land. */
const twins = ({ sun = null, shadows = [] } = {}) => {
    const s = { tick: 10, me: { x: 103, y: 101, z: 0 }, to: null, hit: null };
    const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), step = () => { s.tick++;
        if (sun && s.tick === 17) s.hit = !(s.me.x >= sun.x && s.me.x <= sun.x + 1 && s.me.y >= sun.y && s.me.y <= sun.y + 1);
        if (shadows.length && s.tick === 14) s.hit = shadows.some(t => t.x === s.me.x && t.y === s.me.y);
        for (let i = 0; i < 2 && s.to && near(s.me, s.to); i++) s.me = { x: s.me.x + Math.sign(s.to.x - s.me.x), y: s.me.y + Math.sign(s.to.y - s.me.y), z: 0 }; };
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: () => false, getNearbyLocs: () => [], getNearbyNpcs: () => sun && s.tick < 18 ? [{ index: 9, id: 14364, ...sun, z: 0 }] : [],
        getGraphics: ({ sinceTick = 0 } = {}) => shadows.map(t => ({ id: 1448, ...t, tick: 10 })).filter(g => g.tick >= sinceTick), write: { walk: (x, y) => { s.to = { x, y, z: 0 }; } }, waitForTicks: async n => { for (let i = 0; i < n; i++) step(); } });
    return { s, sdk };
};
const cultists = { quest: "the_final_dawn", do: "qh-npc", option: "Attack", ids: [14363, 14362], why: "Defeat the cultists. Step into golden circle to avoid the mage's special." };
// Live 2026-12-25 and 26: 33 deaths and then 16 more to Lucius and Chimalli, neither special stepped out of.
test("The Final Dawn: it stands in the golden circle until the mage's special has landed, and off the shadows of the ranger's arrows", async () => {
    const sun = twins({ sun: { x: 100, y: 97 } });
    assert.equal(await F.pursued({ sdk: sun.sdk, step: cultists })(), true);
    assert.equal(sun.s.hit, false); assert.ok(sun.s.tick >= 17 && sun.s.tick <= 20, "and back at them: " + sun.s.tick);
    const arrows = twins({ shadows: [{ x: 103, y: 101 }, { x: 104, y: 101 }, { x: 102, y: 101 }, { x: 103, y: 102 }, { x: 102, y: 102 }, { x: 104, y: 99 }] });
    assert.equal(await F.pursued({ sdk: arrows.sdk, step: cultists })(), true);
    assert.equal(arrows.s.hit, false); assert.ok(arrows.s.tick >= 14 && arrows.s.tick <= 17, "till they are down: " + arrows.s.tick);
    assert.equal(await F.pursued({ sdk: twins().sdk, step: cultists })(), false);
    const off = twins({ shadows: [{ x: 110, y: 110 }] }); assert.equal(await F.pursued({ sdk: off.sdk, step: cultists })(), false, "none of them near");
});
test("The Final Dawn: the twins strike by turns, so the prayer is against the one whose turn is next", () => {
    const lucius = { index: 4, id: 14363, name: "Lucius" }, chimalli = { index: 5, id: 14362, name: "Chimalli" }, both = [lucius, chimalli];
    const sdk = shots => (fakeSdk({ tick: () => 20, getProjectiles: ({ sinceTick = 0 } = {}) => shots.map(([id, tick]) => ({ id, tick })).filter(p => p.tick >= sinceTick) }));
    assert.deepEqual(F.nextToStrike({ sdk: sdk([[15, 14], [3298, 18]]), step: cultists, attackers: both }), [chimalli], "the mage has cast");
    assert.deepEqual(F.nextToStrike({ sdk: sdk([[3298, 14], [3303, 18]]), step: cultists, attackers: both }), [lucius], "the ranger's arrows are up");
    assert.deepEqual(F.nextToStrike({ sdk: sdk([[3298, 18]]), step: cultists, attackers: [lucius] }), [lucius], "alone");
    assert.deepEqual(F.nextToStrike({ sdk: sdk([]), step: cultists, attackers: both }), both);
    assert.deepEqual(F.nextToStrike({ sdk: sdk([[3298, 18]]), step: { quest: "x", why: cultists.why }, attackers: both }), both);
    assert.match(require("./fixtures/source.cjs").source(), /shieldFrom\(\{ attackers: Fighting\.nextToStrike\(\{ sdk, step, attackers: Danger\.threats/);
});
/** Ennius in his 8x8 arena: tiles that go up in fire 4 ticks after they are marked (3310), a Blast's safe ring (3311); hit when one lands on it. */
const ennius = (waves, me = { x: 1336, y: 9353 }) => {
    const s = { tick: 10, me: { ...me, z: 2 }, to: null, hits: 0 }, far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), all = waves.flatMap(w => w.fire.map(t => ({ id: 3310, ...t, tick: w.tick })).concat((w.ring ?? []).map(t => ({ id: 3311, ...t, tick: w.tick }))));
    const step = () => { s.tick++; if (waves.some(w => w.tick + 4 === s.tick && w.fire.some(t => far(t, s.me) === 0))) s.hits++;
        for (let i = 0; i < 2 && s.to && far(s.me, s.to); i++) s.me = { x: s.me.x + Math.sign(s.to.x - s.me.x), y: s.me.y + Math.sign(s.to.y - s.me.y), z: 2 }; };
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: (h, t) => t.x < 1332 || t.x > 1339 || t.y < 9350 || t.y > 9357, getNearbyLocs: () => [], getNearbyNpcs: () => [{ index: 9, id: 14331, x: 1337, y: 9353, z: 2 }],
        getGraphics: ({ sinceTick = 0 } = {}) => all.filter(g => g.tick <= s.tick && g.tick >= sinceTick), write: { walk: (x, y) => { s.to = { x, y, z: 2 }; } }, waitForTicks: async n => { for (let i = 0; i < n; i++) step(); } });
    return { s, sdk };
};
test("The Final Dawn's Ennius: on the ring that is spared when all the floor goes up, off each of his lines, and never in his own tile", async () => {
    const step = { quest: "the_final_dawn", why: "Defeat Ennius. Protect from Melee. Stand on the circles to avoid damage when they appear." }, boss = { x: 1337, y: 9353 }, floor = [];
    for (let x = 1332; x <= 1339; x++) for (let y = 9350; y <= 9357; y++) floor.push({ x, y });
    const away = t => Math.max(Math.abs(t.x - boss.x), Math.abs(t.y - boss.y));
    for (const r of [2, 3, 4]) {
        const ring = floor.filter(t => away(t) === r), blast = ennius([{ tick: 10, ring, fire: floor.filter(t => away(t) !== r && away(t) > 0) }]);
        assert.equal(await F.pursued({ sdk: blast.sdk, step })(), true);
        assert.equal(blast.s.hits, 0); assert.equal(away(blast.s.me), r, "on the ring, " + r + " away");
    }
    const row = y => floor.filter(t => Math.abs(t.y - y) <= 1 && away(t) > 0), lines = ennius([{ tick: 10, fire: row(9353) }, { tick: 14, fire: row(9355) }, { tick: 18, fire: row(9353) }]);
    for (let n = 0; n < 4; n++) await F.pursued({ sdk: lines.sdk, step })();
    assert.equal(lines.s.hits, 0, "hit by a line"); assert.ok(away(lines.s.me) > 0);
});
/** The Champion of Scabaras' burst as the game plays it: 40 to 50 on who is within four tiles (east-west and north-south together) of where he cast it, four ticks on. */
const burst = ({ cast = 10, me = { x: 104, y: 100, z: 0 }, blocked = () => false } = {}) => {
    const s = { tick: 10, me: { ...me }, to: null, hit: null };
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ ...s.me }), tileBlocked: (h, t) => blocked(t),
        getNearbyNpcs: () => [{ index: 9, id: 11483, x: 103, y: 100, z: 0, animation: cast == null ? 9428 : 1056, animationTick: cast ?? 9 }], write: { walk: (x, y) => { s.to = { x, y, z: 0 }; } },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { s.tick++; for (let k = 0; k < 2 && s.to; k++) s.me = { x: s.me.x + Math.sign(s.to.x - s.me.x), y: s.me.y + Math.sign(s.to.y - s.me.y), z: 0 }; if (s.tick === 14) s.hit = Math.abs(s.me.x - 103) + Math.abs(s.me.y - 100) <= 4; } } });
    return { s, sdk };
};
const CHAMPION = { quest: "beneath_cursed_sands", why: "Fight the Champion of Scabaras. Protect from Magic, and keep 4+ tiles distance at all times." };
// Live 2026-12-26: 40 to 50 from each of his bursts on a bot that stood beside him.
test("Beneath Cursed Sands: out of the Champion of Scabaras' burst before it lands, once for each", async () => {
    const one = burst(), flee = F.clearOf({ sdk: one.sdk, step: CHAMPION });
    assert.equal(await flee(), true); assert.equal(one.s.hit, false); assert.ok(one.s.tick <= 15, "back at him at once: " + one.s.tick);
    assert.equal(await flee(), false, "that one is over");
    const wall = burst({ blocked: t => t.x > 104 }); await F.clearOf({ sdk: wall.sdk, step: CHAMPION })(); assert.equal(wall.s.hit, false, "another way when one is shut");
    const calm = burst({ cast: null }); assert.equal(await F.clearOf({ sdk: calm.sdk, step: CHAMPION })(), false); assert.equal(calm.s.to, null);
    assert.equal(await F.clearOf({ sdk: burst().sdk, step: { quest: "x", why: CHAMPION.why } })(), false);
    assert.equal(F.firstWait(CHAMPION), 4); assert.equal(F.standsBy(CHAMPION), true); assert.equal(F.standsBy({ quest: "x", why: CHAMPION.why }), false);
    const source = require("./fixtures/source.cjs").source();
    assert.match(source, /clear = Fighting\.clearOf\(\{ sdk, step \}\)[\s\S]{0,900}?flee: async \(\) => \(await clear\?\.\(\)\) \|\|/); assert.match(source, /Fighting\.standsBy\(step\) \? async \(\) => false : Questing\.keepOff/);
});
// Live 2026-12-26 (A Night at the Theatre): 40 to 50 from each hold of her vines, on a bot that stood in them; the game lets go after six clicks to move, one a tick.
test("held in the Hespori's vines it pulls at them each tick until they let go, once for each hold", async () => {
    const step = { quest: "a_night_at_the_theatre", why: "Fight Hespori." }, s = { tick: 20, pulls: 0, chat: [{ serial: 1, tick: 5, text: "The hespori entangles you in some vines!" }] };
    const sdk = fakeSdk({ tick: () => s.tick, self: () => 1, location: () => ({ x: 100, y: 100, z: 0 }), tileBlocked: () => false, getNearbyNpcs: () => [], getChat: () => s.chat, waitForTicks: async n => { s.tick += n; },
        write: { walk: () => { if (++s.pulls === 6) s.chat.push({ serial: 3, tick: s.tick, text: "<col=06600c>You manage to break free of the vines!</col>" }); } } });
    const flee = F.clearOf({ sdk, step });
    assert.equal(await flee(), false, "an old hold");
    s.chat.push({ serial: 2, tick: 20, text: "<col=ef1020>The hespori entangles you in some vines!</col>" });
    assert.equal(await flee(), true); assert.equal(s.pulls, 6); assert.ok(s.tick <= 27, String(s.tick));
    assert.equal(await flee(), false, "that one is over");
    assert.equal(F.firstWait(step), 4);
});

// Live 2026-12-26, Legends' Quest: the caves under the winch are drawn at y 4717, off the surface but not 6400 north of it. With 9 of 12 portions there the
// bot was sent for three more, found no bank, and teleported home: the bravery potion, the spells and the rope again, on all four accounts.
test("a quest's caves drawn off the surface map count as down there: half a load goes on", () => {
    const W = require("../../../src/World.LivingPlayer");
    for (const at of [{ x: 2377, y: 4712 }, { x: 2173, y: 4725, z: 1 }, { x: 4177, y: 4945, z: 1 }, { x: 2761, y: 9331 }]) assert.equal(W.offSurface(at), true, JSON.stringify(at));
    for (const at of [{ x: 3222, y: 3218 }, { x: 3000, y: 3960 }, { x: 2870, y: 3940 }, { x: 3260, y: 6080 }, null]) assert.equal(W.offSurface(at), false, JSON.stringify(at));
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.provision\(step, \{ beats, here, below: World\.offSurface\(here\)/);
    for (const call of [/Fighting\.rearm\(step, [^\n]*World\.offSurface\(here\)/, /Fighting\.armAhead\(step, [^\n]*World\.offSurface\(here\)/]) assert.match(src, call);
});

// Live 2026-12-26 (Hopespear's Will): four fights bare-handed, one after another, in a crypt with no bank. The third began at 57 of 99 with nothing left to eat, and
// it died with the three bones it had. The bones stay with it, so it goes home for food between two fights.
test("bare-handed fights with no bank in reach: home for food before the next one when none is left", () => {
    const step = { do: "qh-npc", option: "Attack", ids: [11272], quest: "hopespears_will", questName: "Hopespear's Will", why: "Defeat Redeyes WITHOUT using weapons, armour, or magic. He attacks using melee and magic." };
    const food = { name: "Shark", amount: 1 }, ctx = { stranded: true, inventory: [], itemId: () => 385, persona: { risk: 50 }, rules: {}, banked: () => 50, acquire: () => ({ do: "idle" }) };
    const out = F.provision(step, ctx);
    assert.deepEqual([out.do, out.quest, out.strands], ["home", "hopespears_will", undefined]);
    assert.equal(F.provision(step, { ...ctx, inventory: [food] }), step, "a bite left: it fights on");
    assert.equal(F.provision(step, { ...ctx, attacked: true }), step, "not in the middle of one");
    assert.equal(F.provision(step, { ...ctx, copied: true }), step);
    assert.equal(F.provision({ ...step, why: "Defeat Kalrag." }, ctx).do, "qh-npc", "armed, it goes on as before");
});

test("a boss whose specials are dodged is watched to the end of the fight while there is food, not for a minute at a time", async () => {
    const Questing = require("../../../src/Questing.LivingPlayer.js"), Fighting = require("../../../src/Fighting.LivingPlayer.js");
    // He dies at tick 200; the food runs out at `fedUntil`.
    const watch = async (step, fedUntil) => {
        let tick = 0, dodges = 0;
        const boss = { index: 7, id: 14331, hitpoints: 380, options: ["Attack"], distance: 1 };
        const sdk = fakeSdk({ tick: () => tick, getNearbyNpcs: () => (tick < 200 ? [boss] : []), getPlayer: () => ({ targetIndex: 7 }), waitForTicks: async n => { tick += n; } });
        const fought = await Questing.fightOut({ sdk, index: 7, long: Fighting.watchFor(step), fed: () => tick < fedUntil, sidestep: async () => { dodges++; return false; } });
        return { fought, tick, dodges };
    };
    const ennius = { quest: "the_final_dawn", why: "Defeat Ennius. Protect from Melee." }, other = { quest: "the_final_dawn", why: "Defeat the guard." };
    assert.deepEqual(await watch(ennius, 999), { fought: "gone", tick: 200, dodges: 200 });
    assert.equal((await watch(ennius, 90)).tick, 90, "out of food: the next step decides whether to leave");
    assert.equal((await watch(other, 999)).tick, 60, "any other fight as before");
    assert.match(require("./fixtures/source.cjs").source(), /long: Fighting\.watchFor\(step\), fed: /);
});

test("the fires a boss lights are stamped out, the nearest first; one that cannot be got at is left after a few tries", async () => {
    const Fighting = require("../../../src/Fighting.LivingPlayer.js");
    const step = { quest: "sins_of_the_father", why: "Kill Damien Leucurte (lvl-204). He can poison you. Stomp out any of the fires he spawns." };
    let fires = [{ id: 1, name: "Magical Fire", options: ["Stamp-out"], x: 3, y: 4, z: 1, distance: 4 }, { id: 1, name: "Magical Fire", options: ["Stamp-out"], x: 1, y: 2, z: 1, distance: 1 }, { id: 2, name: "Fireplace", options: ["Light"], x: 1, y: 1, z: 1, distance: 1 }];
    const did = [];
    const sdk = fakeSdk({ tick: () => 1, getNearbyLocs: () => fires, getNearbyNpcs: () => [] });
    const actions = works => (fakeSdk({ interactLoc: async (loc, option) => { did.push(loc.x + " " + option); if (works) fires = fires.filter(f => f !== loc); return { success: works }; } }));
    const out = Fighting.pursued({ sdk, actions: actions(true), step });
    assert.deepEqual([await out(), await out(), await out()], [true, true, false]);
    assert.deepEqual(did, ["1 Stamp-out", "3 Stamp-out"]);
    fires = [{ id: 1, name: "Magical Fire", options: ["Stamp-out"], x: 9, y: 9, z: 1, distance: 2 }]; did.length = 0;
    const cannot = Fighting.pursued({ sdk, actions: actions(false), step });
    for (let i = 0; i < 6; i++) await cannot();
    assert.equal(did.length, 3);
    assert.equal(await Fighting.pursued({ sdk, actions: actions(true), step: { ...step, why: "Kill Damien Leucurte." } })(), false);
    assert.ok(Fighting.watchFor(step) > 60, "and the fight is watched to its end: they burn between two steps too");
});

test("what the plan sent it off with is not called short a moment later: a fair load with a full bag (27 Dec: Rag and Bone Man II's four, 10 of 12, step after step)", () => {
    const Food = require("../../../src/Food.LivingPlayer.js");
    const step = { do: "qh-npc", quest: "rag_and_bone_man_ii", option: "Attack", at: { x: 3439, y: 3036, z: 0 } }, here = { x: 3308, y: 3120, z: 0 };
    assert.equal(Food.shortAfterHealing(step, { have: 10, want: 12, here, free: 0 }), null);
    assert.equal(Food.shortAfterHealing(step, { have: 10, want: 12, here, free: 1 }), null);
    assert.equal(Food.shortAfterHealing(step, { have: 10, want: 12, here, free: 2 }), "food after healing (10/12)", "room for the rest: fetched");
    assert.equal(Food.shortAfterHealing(step, { have: 7, want: 12, here, free: 0 }), "food after healing (7/12)");
    assert.equal(Food.shortAfterHealing({ ...step, fellHere: true }, { have: 10, want: 12, here, free: 0 }), "food after healing (10/12)");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Food\.shortAfterHealing\(step, \{[^\n]*free: 28 - bagItems\(sdk\)\.length/);
});

test("a fair load is enough for a quest's fight when the bag has no room for the rest (aq3, 26 Dec: 10 of 12, the quest's bones banked for two more)", () => {
    const F = require("../../../src/Fighting.LivingPlayer.js");
    const step = { do: "qh-npc", quest: "bones", questName: "Rag and Bone Man II", why: "Kill desert snakes north of Nardah.", option: "Attack" };
    const bag = (food, rest) => [...Array.from({ length: food }, () => ({ name: "Shark", id: 385 })), ...Array.from({ length: rest }, (_, i) => ({ name: "Bone " + i, id: 9000 + i }))];
    const ctx = inventory => ({ inventory, itemId: () => 385, persona: { bravery: 50 }, rules: {}, banked: () => 100, acquire: () => null });
    const want = F.foodWanted({ bravery: 50 }, step);
    assert.ok(want > 8, "wants " + want);
    assert.equal(F.provision(step, ctx(bag(want - 2, 28 - want + 2))), step, "full, two short");
    assert.equal(F.provision(step, ctx(bag(want - 2, 3))).do, "withdraw", "room for them");
    assert.notEqual(F.provision(step, ctx(bag(2, 26))), step, "two are no load");
    assert.notEqual(F.provision({ ...step, fellHere: true }, ctx(bag(want - 2, 28 - want + 2))), step, "it died here: the whole of it");
});
