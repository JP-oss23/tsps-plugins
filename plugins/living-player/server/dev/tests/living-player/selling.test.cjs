"use strict";

// Selling as players do: stock from bag and bank, built up over activities, sold in one trip that fills the slots, by its own style,
// never under its floor.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../../src/Selling.LivingPlayer.js");

const PRICES = { "Yew logs": { quote: 300, value: 160 }, "Iron ore": { quote: 120, value: 17 }, "Bird nest": { quote: 2000, value: 1000 }, "Bronze bar": { quote: 50, value: 160 }, "Oak logs": { quote: 60, value: 20 } };
const priceOf = n => PRICES[n] ?? null;

test("style: quick, steady, big-batch and holding-out sellers", () => {
    assert.equal(S.style({ patience: 20 }).batch, 5000);
    assert.equal(S.style({ patience: 20 }).undercut, 0.1);
    assert.equal(S.style({ thrift: 80 }).undercut, 0.02);
    assert.equal(S.style({}).batch, 20000);
    assert.equal(S.style({ patience: 80 }).batch, 50000);
});

test("floor and ask: never under what a store pays, never more than 20% under the quote", () => {
    assert.equal(S.ask({ quote: 300, value: 160 }, S.style({})), 285, "5% under");
    assert.equal(S.ask({ quote: 300, value: 160 }, S.style({ patience: 20 })), 270, "10% under");
    // A quote barely over the store's price: the store's price is the floor.
    assert.equal(S.floor({ quote: 70, value: 160 }), 64);
    assert.equal(S.ask({ quote: 70, value: 160 }, S.style({ patience: 20 })), 64);
    assert.equal(S.ask({ quote: 0, value: 10 }), null);
});

test("stock: bag and bank together, less coins, kept and unsellable items; one a store pays more for is left for a store", () => {
    const items = [{ name: "Yew logs", carried: 27, banked: 243 }, { name: "Coins", carried: 500 }, { name: "Iron ore", banked: 100 }, { name: "Bird nest", banked: 3 }, { name: "Bronze bar", banked: 50 }, { name: "Oak logs", carried: 0, banked: 0 }];
    const s = S.stock({ items, priceOf, keep: n => n === "Iron ore" ? "smithing" : false });
    assert.deepEqual(s.map(x => [x.name, x.count, x.worth]), [["Yew logs", 270, 81000], ["Bird nest", 3, 6000]], "bronze bars: 50 quoted, a store pays 64");
});

test("trip: between activities once the stock is worth its batch; at once for coins it needs; the slots filled with the most valuable", () => {
    const st = S.stock({ items: [{ name: "Yew logs", banked: 30 }, { name: "Bird nest", banked: 2 }, { name: "Iron ore", banked: 40 }, { name: "Oak logs", banked: 100 }], priceOf });
    // 9000 + 4000 + 4800 + 6000 = 23800.
    assert.equal(S.trip({ stock: st, between: false }), null, "mid-activity: no trip");
    assert.equal(S.trip({ stock: st, between: true, persona: { patience: 80 } }), null, "a big-batch seller waits for 50k");
    const t = S.trip({ stock: st, between: true, slots: 3 });
    assert.deepEqual(t.items, ["Yew logs", "Oak logs", "Iron ore"], "three slots on a free world, most valuable first");
    assert.equal(t.asks["Yew logs"], 285);
    assert.match(t.why, /stock is worth 23800/);
    assert.equal(S.trip({ stock: st, between: true, slots: 8 }).items.length, 4);
    const quick = S.trip({ stock: st.slice(3), needCoins: 1000, persona: { thrift: 80 } });
    assert.deepEqual([quick.items, quick.waitTicks], [["Bird nest"], 150]);
    assert.equal(S.trip({ stock: [], between: true }), null);
});

test("the plugin: a haul joins the stock unless the trip is due; a new activity starts with a due trip; coins it lacks come from its stock first; the bank is read at the exchange", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step = sale \? \{ \.\.\.sale, haul: step\.haul \} : \{ do: "haul-done", outcome: "stock"/);
    assert.match(src, /\} else if \(auto && !kept && !lowHealth && !attacked[^\n]*\n\s*const sale = sellingTrip\(\{ between: true \}\);/);
    assert.match(src, /const stockSale = sellingTrip\(\{ needCoins: shortBy \}\);/);
    assert.match(src, /const all = await Exchange\.sellAll\(/);
    assert.match(src, /const inBank = n => \(sdk\.client\.read\.getBankItems/);
});

test("a stack worth less than its minimum is not sold: 500, 1% of its coins when richer (at most 10k), 100 when it needs coins", () => {
    const Selling = require("../../../src/Selling.LivingPlayer");
    assert.equal(Selling.minWorth({ coins: 0 }), 500);
    assert.equal(Selling.minWorth({ coins: 200000 }), 2000);
    assert.equal(Selling.minWorth({ coins: 5e6 }), 10000);
    assert.equal(Selling.minWorth({ coins: 200000, urgent: true }), 100);
    const items = [{ name: "Bones", carried: 3, banked: 0 }, { name: "Cowhide", carried: 0, banked: 20 }];
    const priceOf = n => ({ Bones: { quote: 45, value: 1 }, Cowhide: { quote: 109, value: 1 } })[n];
    assert.deepEqual(Selling.stock({ items, priceOf, min: 500 }).map(s => s.name), ["Cowhide"]);
    assert.deepEqual(Selling.stock({ items, priceOf }).map(s => s.name), ["Cowhide", "Bones"]);
});

test("a rich character does not sell to 'earn' an item it cannot reach, and a pending offer is not offered again at once", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const broke = \(poss\.coins\.carried \?\? 0\) \+ \(poss\.coins\.banked \?\? 0\) < \(short\?\.price \?\? 100\);/);
    assert.match(src, /no way found to \(obtain\|get\)\/\.test\(step\.why \?\? ""\) && !lowHealth && broke\) \{/);
    assert.match(src, /for \(const r of all\.results\.filter\(r => r\.pending\)\) places = Places\.note\(places, Places\.key\("sell", 0, 0, r\.item\), false, now\);/);
    assert.match(src, /min: Selling\.minWorth\(\{ coins: /);
});

test("cheap duplicates go to a shop, keeping one of each unless banked, once there are 6+ or the bag is nearly full", () => {
    const Selling = require("../../../src/Selling.LivingPlayer");
    const worth = n => ({ "Bronze axe": 16, "Bronze wire": 5, "Rune bar": 12000, Onion: 29 })[n] ?? null;
    const j = Selling.junk({ carried: [{ name: "Bronze axe", carried: 9 }, { name: "Bronze wire", carried: 7, banked: 3 }, { name: "Rune bar", carried: 2 }, { name: "Coins", carried: 6 }], worth, min: 500 });
    assert.deepEqual(j.amounts, { "Bronze axe": 8, "Bronze wire": 7 });
    assert.equal(Selling.junk({ carried: [{ name: "Bronze axe", carried: 3 }], worth, min: 500 }), null, "two spares are not worth the walk");
    assert.deepEqual(Selling.junk({ carried: [{ name: "Bronze axe", carried: 3 }], worth, min: 500, bagUsed: 25 }).amounts, { "Bronze axe": 2 });
    assert.equal(Selling.junk({ carried: [{ name: "Bronze axe", carried: 9 }], worth, keep: () => true, min: 500 }), null);
});

test("a full Exchange gets one stale offer aborted (a sale first), and a buy bids from the guide when it is higher", async () => {
    const Exchange = require("../../../src/Exchange.LivingPlayer");
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /quote: Math\.max\(step\.price \?\? 0, buyGuide\(world\.itemId\(step\.item\)\) \?\? 0\) \|\| step\.price/);
    const now = 10 * 3600000, offer = (slot, type) => ({ slot, type, item: { id: 1500 + slot, name: "Item " + slot }, quantity: 10, price: 5, finished: false });
    let offers = [offer(0, "buy"), offer(1, "sell"), offer(2, "buy")];
    const cancelled = [], ages = Exchange.rememberOffers([], { offers, offersKnown: true }, now - 3600000);
    const sdk = fakeSdk({ getGEState: () => ({ offers, usableSlots: 3 }), waitForTicks: async () => {} });
    const actions = fakeSdk({ cancelGEOffer: async s => { cancelled.push(s); offers = offers.filter(o => o.slot !== s); return { success: true }; }, collectGE: async () => ({}) });
    assert.equal((await Exchange.roomFor(sdk, actions, { ages, maxAgeMs: 2 * 3600000, now })).ok, false, "an hour old is not stale");
    assert.deepEqual(cancelled, []);
    assert.equal((await Exchange.roomFor(sdk, actions, { ages, maxAgeMs: 1800000, now })).ok, true);
    assert.deepEqual(cancelled, [1]);
});

// Repair brief F7.
test("F7: selling 8 of 9 axes leaves nothing unsold; a shortfall and a refusal are", () => {
    const Selling = require("../../../src/Selling.LivingPlayer.js");
    const step = { items: ["Bronze axe", "Oak logs"], amounts: { "Bronze axe": 8 } };
    let bag = { "Bronze axe": 9, "Oak logs": 5 };
    const count = n => bag[n] ?? 0, keep = Selling.keepBack(step, count);
    assert.deepStrictEqual(keep, { "Bronze axe": 1, "Oak logs": 0 });
    const left = now => { bag = now; return Selling.unsold(step, keep, count); };
    assert.deepStrictEqual(left({ "Bronze axe": 1 }), []);
    assert.deepStrictEqual(left({ "Bronze axe": 2 }), ["Bronze axe"], "one short of what it meant to sell");
    assert.deepStrictEqual(left({ "Bronze axe": 9, "Oak logs": 5 }), ["Bronze axe", "Oak logs"], "refused");
    // It never means to sell more than it has.
    bag = { "Bronze axe": 3 };
    assert.deepStrictEqual(Selling.keepBack(step, count), { "Bronze axe": 0, "Oak logs": 0 });
});

test("arrows, runes and bait are for using, not junk: a new account keeps its starter kit's (seen live: 5 arrows sold for 1 coin)", () => {
    const Selling = require("../../../src/Selling.LivingPlayer");
    const carried = [["Bronze arrow", 25], ["Air rune", 25], ["Mind rune", 15], ["Fishing bait", 50], ["Feather", 40], ["Bronze bolts", 30]].map(([name, n]) => ({ name, carried: n, banked: 200 }));
    const worth = () => 3;
    assert.equal(Selling.junk({ carried, worth, min: 500, bagUsed: 25 }), null);
    assert.deepEqual(Selling.junk({ carried: [...carried, { name: "Bronze wire", carried: 9 }], worth, min: 500 }).items, ["Bronze wire"]);
});

// Live 2026-12-29: a spare Spade was junk to sell, the bag's own rules refused the sale, and that took the place of every activity: three characters
// stood still for up to seven hours.
test("what its bag's rules would refuse to sell is never picked as junk", () => {
    const I = require("../../../src/Inventory.LivingPlayer.js");
    const rules = { questItems: new Map([["spade", 1]]), count: n => ({ "Bronze axe": 9 })[n] ?? 1 };
    assert.equal(I.unsellable("Spade", rules), true); assert.equal(I.unsellable("Knife", rules), true);
    assert.equal(I.unsellable("Bronze axe", rules), false, "eight spare ones"); assert.equal(I.unsellable("Bronze wire", rules), false);
    const carried = [{ name: "Spade", carried: 1, banked: 1 }], sale = keep => S.junk({ carried, keep, worth: () => 3, min: 500, bagUsed: 27 });
    assert.deepEqual(sale(() => false).items, ["Spade"], "what was offered");
    assert.equal(sale(n => I.unsellable(n, rules)), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const junk = Selling\.junk\([\s\S]{0,700}Inventory\.unsellable\(n, bagRules\(step\)\)/);
});
