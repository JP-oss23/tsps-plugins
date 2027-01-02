"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../../src/Styles.LivingPlayer.js");

// sdk.data.item-shaped records (bonuses: stab slash crush magic ranged, 5 defences, melee/ranged/magic strength, prayer).
const bonus = (ranged = 0, rStr = 0, magic = 0) => [0, 0, 0, magic, ranged, 0, 0, 0, 0, 0, 0, rStr, 0, 0];
const DEFS = {
    841: { name: "Shortbow", weaponInterface: "SHORTBOW", bonuses: bonus(8), ranged: { ammo: [882, 884], selfAmmo: false, distance: 7 } },
    843: { name: "Oak shortbow", weaponInterface: "SHORTBOW", bonuses: bonus(14), ranged: { ammo: [882, 884, 886], selfAmmo: false, distance: 7 } },
    882: { name: "Bronze arrow", bonuses: bonus(0, 7) },
    884: { name: "Iron arrow", bonuses: bonus(0, 10) },
    886: { name: "Steel arrow", bonuses: bonus(0, 16) },
    806: { name: "Bronze dart", weaponInterface: "DART", bonuses: bonus(0, 1), ranged: { ammo: [806], selfAmmo: true, distance: 3 } },
    1321: { name: "Bronze scimitar", weaponInterface: "SCIMITAR", bonuses: bonus(), ranged: null },
    1379: { name: "Staff", weaponInterface: "STAFF", bonuses: bonus(0, 0, 4), ranged: null },
};
const item = id => DEFS[id] ?? null;

test("choose: the style furthest behind, melee by the lower of Attack and Strength; taste and the current style shift it", () => {
    const levels = { attack: 40, strength: 42, ranged: 31, magic: 35 };
    assert.equal(S.choose({ levels }), "ranged");
    assert.equal(S.choose({ levels, persona: { likes: { magic: 1 } } }), "magic", "a liking is worth five levels");
    assert.equal(S.choose({ levels: { attack: 40, strength: 40, ranged: 39, magic: 45 }, current: "melee" }), "melee", "it keeps its style until another is 3 behind");
    assert.equal(S.choose({ levels, can: s => s !== "ranged" }), "magic", "no way to a bow: the next furthest behind");
    assert.equal(S.choose({ levels, rules: { trains: s => s === "attack" } }), "melee", "an account that may not train them");
});

test("styleOf: a ranged record is ranged, a staff is magic, anything else melee", () => {
    assert.equal(S.styleOf(item(841)), "ranged");
    assert.equal(S.styleOf(item(806)), "ranged");
    assert.equal(S.styleOf(item(1379)), "magic");
    assert.equal(S.styleOf(item(1321)), "melee");
    assert.equal(S.styleOf(null), "melee");
});

test("rangedKit: the strongest bow it may wield with arrows that bow fires, owned before bought", () => {
    // Owns a shortbow and steel arrows (a shortbow cannot fire them) and iron arrows: shortbow + iron.
    let kit = S.rangedKit({ owned: [{ id: 841, name: "Shortbow", where: "bank" }, { id: 886, name: "Steel arrow", where: "carried" }, { id: 884, name: "Iron arrow", where: "carried" }], item });
    assert.deepEqual([kit.weapon.name, kit.ammo.name], ["Shortbow", "Iron arrow"]);
    // An oak shortbow sold within its coins fires the steel arrows it owns.
    kit = S.rangedKit({ owned: [{ id: 886, name: "Steel arrow", where: "carried" }], sold: [{ id: 843, name: "Oak shortbow", price: 160 }], item, coins: 500 });
    assert.deepEqual([kit.weapon.name, kit.weapon.where, kit.ammo.name], ["Oak shortbow", "shop", "Steel arrow"]);
    // Too poor for the bow, or it may not wield it: no kit from it.
    assert.equal(S.rangedKit({ owned: [{ id: 886, name: "Steel arrow" }], sold: [{ id: 843, name: "Oak shortbow", price: 160 }], item, coins: 100 }), null);
    assert.equal(S.rangedKit(fakeSdk({ owned: [{ id: 843, name: "Oak shortbow" }, { id: 886, name: "Steel arrow" }], item, canWear: () => false })), null);
    // A bow with no arrows it fires is no kit; darts are their own ammunition.
    assert.equal(S.rangedKit({ owned: [{ id: 841, name: "Shortbow" }], item }), null);
    kit = S.rangedKit({ owned: [{ id: 806, name: "Bronze dart", where: "carried" }], item });
    assert.deepEqual([kit.weapon.name, kit.ammo], ["Bronze dart", null]);
});

// Live 2026-12-23: a Ranged 40 bot paid 82,216 coins for 43 rune arrows.
test("rangedKit: a trip's arrows cost at most a tenth of its coins, else the cheapest it can pay for; its own are free", () => {
    const bow = { id: 843, name: "Oak shortbow", where: "worn" };
    const sold = [{ id: 886, name: "Steel arrow", price: 1000 }, { id: 884, name: "Iron arrow", price: 20 }, { id: 882, name: "Bronze arrow", price: 5 }];
    const ammo = (coins, owned = []) => S.rangedKit({ owned: [bow, ...owned], sold, item, coins })?.ammo?.name;
    assert.equal(ammo(100000), "Iron arrow", "30,000 for steel is too much, 600 for iron is not");
    assert.equal(ammo(400000), "Steel arrow", "a rich one buys the best");
    assert.equal(ammo(1000), "Bronze arrow", "a poor one the cheapest, not the best it could just pay");
    assert.equal(ammo(100000, [{ id: 886, name: "Steel arrow", where: "bank", count: 40 }]), "Steel arrow", "a trip's worth of its own");
});

test("prepare: arrows for a trip at least, for more only up to a quarter of its coins", () => {
    const kit = { weapon: { id: 843, name: "Oak shortbow", where: "worn" }, ammo: { id: 884, name: "Iron arrow" } };
    const amount = (coins, price) => S.prepare({ style: "ranged", kit, ammo: 0, buy: (item, n) => ({ do: "buy", amount: n }), coins, priceOf: () => price })?.amount;
    assert.equal(amount(4000, 10), 100);
    assert.equal(amount(400, 10), 30, "a trip's worth, though that is most of what it has");
    assert.equal(amount(100, 10), 10, "what it can pay");
    assert.equal(amount(1e6, 10), 200);
});

test("magicKit: the strongest combat spell its level allows that it can cast, else one whose runes it can afford", () => {
    const cast = (name, level, inputs) => ({ skill: "magic", kind: "cast", name, level, inputs, at: { spell: name } });
    const spells = [
        cast("Wind Strike", 1, [{ name: "Air rune", count: 1 }, { name: "Mind rune", count: 1 }]),
        cast("Water Strike", 5, [{ name: "Water rune", count: 1 }, { name: "Air rune", count: 1 }, { name: "Mind rune", count: 1 }]),
        cast("Fire Bolt", 35, [{ name: "Fire rune", count: 4 }, { name: "Air rune", count: 3 }, { name: "Chaos rune", count: 1 }]),
        cast("Varrock Teleport", 25, [{ name: "Law rune", count: 1 }]),
    ];
    assert.deepEqual(S.magicKit({ spells, level: 10, castable: n => n === "Water Strike" }), { spell: "Water Strike", need: [] });
    // Cannot cast anything yet: the strongest whose runes for 10 casts it can buy.
    const price = { "Fire rune": 4, "Air rune": 4, "Chaos rune": 90, "Mind rune": 3, "Water rune": 4 };
    const kit = S.magicKit({ spells, level: 40, sold: n => price[n] ?? null, coins: 2000, casts: 10, runes: n => (n === "Air rune" ? 30 : 0) });
    assert.equal(kit.spell, "Fire Bolt");
    assert.deepEqual(kit.need, [{ name: "Fire rune", count: 40 }, { name: "Chaos rune", count: 10 }]);
    // Too poor for Fire Bolt's runes: a cheaper spell. Teleports never count.
    assert.equal(S.magicKit({ spells, level: 40, sold: n => price[n] ?? null, coins: 150, casts: 10 }).spell, "Water Strike");
    assert.equal(S.magicKit({ spells: [spells[3]], level: 40, castable: () => true }), null);
});

test("magicKit: trains with the hardest spell anyone can take, not a curse, one that only hits the undead or one for a staff it has not got (live 2026-12-23)", () => {
    const cast = (name, level, more) => ({ kind: "cast", name, level, inputs: [{ name: "Air rune", count: 1 }], at: { spell: name }, ...more });
    const spells = [cast("Fire Strike", 13, { maxHit: 8 }), cast("Curse", 19), cast("Fire Bolt", 35, { maxHit: 12 }), cast("Crumble Undead", 39, { maxHit: 15, limitedTargets: true }),
        cast("Snare", 50, { maxHit: 2 }), cast("Iban Blast", 50, { maxHit: 25, staff: "Iban's staff" }), cast("Fire Blast", 59, { maxHit: 16 }), cast("Saradomin Strike", 60, { maxHit: 20, staff: "Saradomin staff" })];
    const best = (level, wields = null) => S.magicKit({ spells, level, castable: () => true, wields }).spell;
    assert.deepEqual([20, 40, 55, 60].map(l => best(l)), ["Fire Strike", "Fire Bolt", "Fire Bolt", "Fire Blast"]);
    assert.equal(best(60, "Iban's staff"), "Iban Blast");
    // Only from the book it has open (the spellbook every account starts with when the SDK cannot say).
    const books = [...spells, { ...cast("Inferior Demonbane", 44, { maxHit: 16 }), at: { spell: "Inferior Demonbane", spellbook: "arceuus" } }];
    assert.equal(S.magicKit({ spells: books, level: 50, castable: () => true }).spell, "Fire Bolt");
    assert.equal(S.magicKit({ spells: books.slice(-1), level: 50, castable: () => true, book: "arceuus" }).spell, "Inferior Demonbane");
});

test("prepare: the ranged kit's weapon, then its arrows; a magic kit's runes from the bank, else bought", () => {
    const buy = (item, amount) => ({ do: "buy", item, amount, via: "shop" });
    const kit = (where, ammoWhere = "worn") => ({ weapon: { name: "Oak shortbow", where }, ammo: { name: "Iron arrow", where: ammoWhere } });
    assert.equal(S.prepare({ style: "ranged", kit: kit("carried"), buy }).do, "equip");
    assert.equal(S.prepare({ style: "ranged", kit: kit("bank"), buy }).do, "withdraw");
    assert.deepEqual(S.prepare({ style: "ranged", kit: kit("shop"), buy }), { do: "buy", item: "Oak shortbow", amount: 1, via: "shop" });
    // Wielded: arrows in the bag go in the quiver; too few ready: the bank's, else 200 bought; enough: ready.
    assert.equal(S.prepare({ style: "ranged", kit: kit("worn"), carried: n => (n === "Iron arrow" ? 50 : 0), ammo: 50, buy }).do, "equip");
    assert.equal(S.prepare({ style: "ranged", kit: kit("worn"), ammo: 5, ammoBanked: 300, buy }).amounts["Iron arrow"], 300);
    // Up to 200 with what it has (5 ready: 195 more), and never more than its coins pay for (audit 2026-12-20).
    assert.deepEqual(S.prepare({ style: "ranged", kit: kit("worn"), ammo: 5, buy }), { do: "buy", item: "Iron arrow", amount: 195, via: "shop" });
    assert.equal(S.prepare({ style: "ranged", kit: kit("worn"), ammo: 5, buy, coins: 90, priceOf: () => 3 }).amount, 30);
    assert.equal(S.prepare({ style: "ranged", kit: kit("worn"), ammo: 5, buy, coins: 2, priceOf: () => 3 }), null, "cannot pay for one");
    assert.equal(S.prepare({ style: "ranged", kit: kit("worn"), ammo: 120, buy }), null);
    const magic = { spell: "Fire Bolt", need: [{ name: "Fire rune", count: 40 }, { name: "Chaos rune", count: 10 }] };
    assert.equal(S.prepare({ style: "magic", kit: magic, banked: n => (n === "Fire rune" ? 500 : 0), buy }).items[0], "Fire rune");
    assert.deepEqual(S.prepare({ style: "magic", kit: magic, buy }), { do: "buy", item: "Fire rune", amount: 40, via: "shop" });
    assert.equal(S.prepare({ style: "magic", kit: { spell: "Wind Strike", need: [] }, buy }), null);
    assert.equal(S.prepare({ style: "melee", kit: null, buy }), null);
});

test("the plugin fights in the chosen style: Fighting.next is told it, its kit step comes before melee arming, a spell is cast by hand without a staff", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.next\(\{[^\n]*style: combat\?\.style \?\? "melee", \.\.\.fightOpts \}\)/);
    // Told its style, the fight picker wields no melee weapon over a bow.
    const Fighting = require("../../../src/Fighting.LivingPlayer.js");
    const pick = style => Fighting.next({ levels: { attack: 10, strength: 10, defence: 10, hitpoints: 12, ranged: 10 }, rules: { combat: true }, persona: {}, carried: ["Bronze scimitar"], wielded: null, area: () => ({ x: 3250, y: 3260, z: 0 }), style });
    assert.equal(pick("melee").do, "equip");
    assert.notEqual(pick("ranged").do, "equip");
    assert.match(src, /const arming = fighting\?\.do === "fight" && melee \? armingNow\(\) : null;/);
    assert.match(src, /const armingNow = \(\) => \{[\s\S]{0,900}?return Fighting\.arm\(/);
    const order = require("../../../src/Fighting.LivingPlayer.js").readyOrder, kitStep = { do: "withdraw", preparing: "a ranged kit" }, arming = { do: "buy", item: "Iron sword" };
    assert.equal(order({ room: { do: "bank" }, kitStep, arming }).preparing, "room in the bag");
    assert.equal(order({ kitStep, arming }).preparing, "a ranged kit");
    assert.match(src, /const strike = async target => \{[\s\S]{0,200}return byHand \? actions\.castSpell\(target, step\.spell, \{ timeoutTicks: 15 \}\) : actions\.attack\(target, \{ timeoutTicks: 15 \}\);/);
    assert.match(src, /\/\^\(attack\|strength\|defence\|hitpoints\|ranged\|magic\)\$\/i/, "Ranged and Magic XP count as combat XP");
});

// combatStyle with a fake world and SDK: what the plugin hands Styles, and the kit and step that come back.
const kitWorld = (shops = []) => (fakeSdk({ item: id => DEFS[id] ? { id, value: 3, ...DEFS[id] } : RUNES[id] ?? null, itemId: n => Number(Object.keys({ ...DEFS, ...RUNES }).find(id => ({ ...DEFS, ...RUNES })[id].name === n)) || null,
    allShops: () => shops, canWear: () => true, methods: () => SPELLS }));
const RUNES = { 556: { id: 556, name: "Air rune", value: 4 }, 558: { id: 558, name: "Mind rune", value: 3 } };
const SPELLS = [{ skill: "magic", kind: "cast", name: "Wind Strike", level: 1, inputs: [{ name: "Air rune", count: 1 }, { name: "Mind rune", count: 1 }], at: { spell: "Wind Strike" } }];
const kitFor = (o = {}) => require("./fixtures/source.cjs").player().combatStyle({ sdk: fakeSdk({ getEquipment: () => o.worn ?? [], canCast: () => o.canCast ?? false, self: () => ({}) }), world: kitWorld(o.shops),
    inv: o.inv ?? [], poss: { banked: new Map(o.banked ?? []), coins: { carried: o.coins ?? 0, banked: 0 } }, lv: o.lv ?? { ranged: 1, magic: 1, attack: 40, strength: 40 }, persona: { thrift: 0 }, policy: { routes: r => r.via !== "ge", bank: true, combat: true }, wielded: o.wielded ?? null, failed: o.failed });
const arrowShop = [{ keepers: [{ name: "Lowe" }], stock: [{ id: 882, name: "Bronze arrow" }, { id: 841, name: "Shortbow" }] }];

test("the combat kit leaves out what it lately failed to buy (an unreachable shop, a price it could not pay)", () => {
    const bow = [{ id: 841, name: "Shortbow", amount: 1 }];
    assert.equal(kitFor({ worn: bow, wielded: "Shortbow", shops: arrowShop, coins: 5000 }).kit?.ammo?.name, "Bronze arrow");
    assert.equal(kitFor({ worn: bow, wielded: "Shortbow", shops: arrowShop, coins: 5000, failed: n => n === "Bronze arrow" }).style, "melee", "no arrows it can get: not a ranged fight");
    // How long a failure is remembered is Life.failedFor: half an hour, doubling to eight hours.
    const Life = require("../../../src/Life.LivingPlayer.js");
    assert.deepEqual([Life.failedFor({ n: 1 }), Life.failedFor({ n: 2 }), Life.failedFor({ n: 9 })], [30 * 60000, 60 * 60000, 480 * 60000]);
});

test("a ranger buys only ammunition it can pay for: a worn shortbow and five coins is not a ranged kit (audit 2026-12-20)", () => {
    const bow = [{ id: 841, name: "Shortbow", amount: 1 }];
    const poor = kitFor({ worn: bow, wielded: "Shortbow", shops: arrowShop, coins: 5 });
    assert.notEqual(poor.prep?.amount, 200);
    assert.equal(poor.style, "melee", "thirty arrows at three coins are beyond five coins");
    // Enough for a trip's worth above its 100-coin reserve: it buys that much, not all the rest pays for (150 coins, 3 an arrow).
    const some = kitFor({ worn: bow, wielded: "Shortbow", shops: arrowShop, coins: 250 });
    assert.deepEqual([some.style, some.prep.do, some.prep.item, some.prep.amount], ["ranged", "buy", "Bronze arrow", 30]);
    // Arrows already in the quiver are counted: nothing to buy.
    assert.equal(kitFor({ worn: [...bow, { id: 882, name: "Bronze arrow", amount: 120 }], wielded: "Shortbow", shops: arrowShop, coins: 5 }).prep, null);
});

test("a mage takes its banked runes out before it fights: banked is not held (audit 2026-12-20)", () => {
    const lv = { magic: 30, ranged: 60, attack: 60, strength: 60 };
    const mage = kitFor({ lv, banked: [["Air rune", 150], ["Mind rune", 150]] });
    assert.equal(mage.style, "magic");
    assert.deepEqual([mage.prep.do, mage.prep.items, mage.prep.amounts], ["withdraw", ["Air rune"], { "Air rune": 150 }]);
    // Carried and castable: ready, no step.
    const ready = kitFor({ lv, canCast: true, inv: [{ id: 556, name: "Air rune", amount: 150 }, { id: 558, name: "Mind rune", amount: 150 }] });
    assert.deepEqual([ready.style, ready.prep], ["magic", null]);
});

// Live 2026-12-29: three characters with a bag of raw fish banked their air and mind runes for room and took them out again, 2,500 times over.
test("what its kit uses stays in the bag: a spell's runes, a bow's arrows", () => {
    const spells = [{ name: "Wind Strike", inputs: [{ name: "Air rune", count: 1 }, { name: "Mind rune", count: 1 }] }, { name: "Water Strike", inputs: [{ name: "Water rune", count: 1 }] }];
    assert.deepEqual(S.uses({ style: "magic", kit: { spell: "Wind Strike", need: [] } }, spells), ["Air rune", "Mind rune"], "also once it needs no more of them");
    assert.deepEqual(S.uses({ style: "ranged", kit: { ammo: { name: "Iron arrow" } } }, spells), ["Iron arrow"]);
    assert.deepEqual(S.uses({ style: "melee", kit: null }, spells), []); assert.deepEqual(S.uses(null, spells), []);
    const F = require("../../../src/Fighting.LivingPlayer.js"), I = require("../../../src/Inventory.LivingPlayer.js");
    const bag = ["Air rune", "Mind rune", "Small fishing net", ...Array(25).fill("Raw shrimps")], keep = ["Air rune", "Mind rune"];
    assert.deepEqual(F.makeRoom({ carried: bag, rules: {} }).items, keep, "what went round");
    assert.equal(F.makeRoom({ carried: bag, rules: {}, keep }), null);
    assert.deepEqual(I.readyFor("fight", { carried: bag, lootRoom: 6, keep }).items, ["Raw shrimps"]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const loot = [^\n]*!kitUses\.has\(/, "nor is it loot to bank");
    assert.match(src, /Fighting\.makeRoom\(\{[^\n]*keep: \[\.\.\.kitNames, \.\.\.Activity\.justTaken\(session\?\.transfers\)\] \}\) : null;/);
    assert.match(src, /Inventory\.readyFor\("fight", \{[^\n]*keep: kitNames \}\)/);
    assert.match(src, /step\.clear && kitNames\.length\) step = \{ \.\.\.step, keeps: kitNames \}/);
    assert.match(src, /Inventory\.readyFor\("gather", \{ carried, keepFor: 0, keep: step\.keeps \?\? \[\], bank: true/, "nor put in as it takes its raw catch out");
});
