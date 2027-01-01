"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { possessions, remember } = require("../../../src/Possessions.LivingPlayer.js");

const coins = n => ({ name: "Coins", amount: n });

test("a closed bank is unknown, not empty", () => {
    const p = possessions({ inventory: [coins(50)], bankOpen: false, bank: [] });
    assert.strictEqual(p.bankSource, "unknown");
    assert.strictEqual(p.banked, null);
    assert.strictEqual(p.coins.spendableIsExact, false);
    assert.strictEqual(p.mayHave("small fishing net"), true);
    assert.strictEqual(p.has("small fishing net"), false);
});

test("an open empty bank is known to be empty", () => {
    const p = possessions({ bankOpen: true, bank: [] });
    assert.strictEqual(p.bankSource, "open");
    assert.strictEqual(p.mayHave("small fishing net"), false);
    assert.strictEqual(p.coins.spendableIsExact, true);
});

test("bank counts use count, inventory uses amount", () => {
    const p = possessions({ inventory: [coins(10)], bankOpen: true, bank: [{ name: "Coins", count: 90 }, { name: "Lobster", count: 4 }] });
    assert.strictEqual(p.coins.carried, 10);
    assert.strictEqual(p.coins.banked, 90);
    assert.strictEqual(p.holds("lobster").banked, 4);
});

test("a closed bank falls back to the last remembered one", () => {
    const p = possessions({ bankOpen: false, lastBank: { items: { coins: 500, lobster: 3 }, full: true } });
    assert.strictEqual(p.bankSource, "remembered");
    assert.strictEqual(p.coins.banked, 500);
    assert.strictEqual(p.coins.spendable, 500);
});

test("the emergency reserve is never spendable", () => {
    const p = possessions({ inventory: [coins(1000)], bankOpen: true, bank: [], reserveCoins: 400 });
    assert.strictEqual(p.coins.spendable, 600);
});

test("exchange offers are ignored unless the screen is open", () => {
    const ge = { isOpen: false, collectionBoxOpen: false, offers: [{ type: "buy", itemId: 1, item: "X", quantity: 1, price: 100, finished: false, collectable: [] }] };
    const p = possessions({ ge });
    assert.strictEqual(p.geVisible, false);
    assert.strictEqual(p.buyOffers.length, 0);
});

test("an unfinished buy offer locks its coins; a cancelled one counts only what is collectable", () => {
    const ge = { isOpen: true, offers: [
        { slot: 0, type: "buy", item: "Whip", quantity: 1, price: 2000, finished: false, collectable: [] },
        { slot: 1, type: "buy", item: "Rune scimitar", quantity: 1, price: 15000, finished: true, collectable: [] },
        { slot: 2, type: "sell", item: "Lobster", quantity: 10, price: 150, finished: true, collectable: [{ item: "Coins", quantity: 1200 }, { item: "Lobster", quantity: 0 }] },
    ] };
    const p = possessions({ inventory: [coins(100)], bankOpen: true, bank: [], ge });
    assert.strictEqual(p.coins.lockedInOffers, 2000);
    assert.deepStrictEqual(p.uncollected, [{ name: "Coins", count: 1200 }]);
    assert.strictEqual(p.coins.spendable, 1300);
    assert.strictEqual(p.sellOffers.length, 1);
});

test("remember keeps the bank by name and nothing when unknown", () => {
    assert.strictEqual(remember(possessions({}), 5), null);
    const r = remember(possessions({ bankOpen: true, bank: [{ name: "Coins", count: 9 }, { name: "Net", count: 1 }] }), 5);
    assert.deepStrictEqual(r, { items: { coins: 9, "net": 1 }, coins: 9, seen: 5, full: true });
});

test("group storage is the group's shared bank: known when open, remembered after, never spendable coins", () => {
    const open = possessions({ sharedOpen: true, shared: [{ name: "Small fishing net", count: 2 }, { name: "Coins", count: 5000 }] });
    assert.strictEqual(open.sharedSource, "open");
    assert.strictEqual(open.inShared("small fishing net"), true);
    assert.strictEqual(open.holds("small fishing net").shared, 2);
    assert.strictEqual(open.coins.spendable, 0, "the group's coins are not this account's wallet");
    const later = possessions({ lastShared: { items: { "small fishing net": 2 } } });
    assert.strictEqual(later.sharedSource, "remembered");
    assert.strictEqual(possessions({}).inShared("small fishing net"), false);
});

test("the whole bank is remembered, not its 80 largest stacks (21 Dec: quest bots with 565 items forgot their one Egg and went to buy one)", () => {
    const { possessions, remember } = require("../../../src/Possessions.LivingPlayer.js");
    const bank = Array.from({ length: 600 }, (_, i) => ({ name: "Thing " + i, amount: 1000 - i }));
    bank.push({ name: "Egg", amount: 1 });
    const note = remember(possessions({ bankOpen: true, bank }), 5);
    assert.equal(Object.keys(note.items).length, 601);
    assert.equal(note.items.egg, 1);
    assert.equal(note.full, true);
    assert.equal(possessions({ lastBank: note }).bankSource, "remembered");
    assert.equal(possessions({ lastBank: { items: { coins: 5 }, coins: 5 } }).bankSource, "partial", "a note from before (80 stacks at most) is only part of the bank");
});

// Repair brief F11.
test("F11: a note of a closed bank keeps its own time and completeness; only an open bank is a new full look", () => {
    const { lookFirst } = require("../../../src/Banks.LivingPlayer.js");
    const step = { do: "fish", why: "fishes" }, partial = { items: { logs: 3 }, coins: 0, seen: 5 }, full = { items: { egg: 1 }, coins: 0, seen: 5, full: true };
    const save = note => JSON.parse(JSON.stringify(note));
    const cycle = (note, seen) => save(remember(possessions({ ...seen, lastBank: note }), 900) ?? note);
    const looks = note => Boolean(lookFirst({ step, bankSource: possessions({ lastBank: note }).bankSource, now: 1e12 }));
    assert.deepStrictEqual(cycle(partial, {}), partial);
    assert.strictEqual(looks(cycle(cycle(partial, {}), {})), true, "still looks in the bank it only partly knows");
    assert.deepStrictEqual(cycle(full, {}), full, "the tick it was seen at stays");
    assert.strictEqual(looks(cycle(full, {})), false);
    assert.strictEqual(cycle(null, {}), null, "unknown stays unknown");
    const empty = cycle(partial, { bankOpen: true, bank: [] });
    assert.deepStrictEqual(empty, { items: {}, coins: 0, seen: 900, full: true }, "an open, empty bank is known to be empty");
    assert.strictEqual(looks(empty), false);
});
