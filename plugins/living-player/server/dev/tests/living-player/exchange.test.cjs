"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const X = require("../../../src/Exchange.LivingPlayer.js");

// A small exchange: offers by slot; `fillAfter` ticks fill a buy; collecting a slot moves its items to the inventory.
function world({ offers = [], fillAfter = 4, placeFails = false, cancelWorks = true, inventory = [] } = {}) {
    const st = { offers: offers.map(o => ({ ...o })), inv: inventory.map(i => ({ ...i })), tick: 0, calls: [] };
    const sdk = fakeSdk({
        getGEState: () => ({ isOpen: true, offers: st.offers }),
        getInventory: () => st.inv,
        waitForTicks: async n => { st.tick += n; for (const o of st.offers) if (o.type === "buy" && !o.finished && o.fillAt != null && st.tick >= o.fillAt) { o.finished = true; o.collectable = [{ item: o.item, quantity: o.quantity }]; } },
    });
    const actions = fakeSdk({
        openGE: async () => ({ success: true }),
        placeGEOffer: async ({ item, quantity, price }) => {
            st.calls.push(["place", item, quantity, price]);
            if (placeFails) return { success: false, message: "not_placed" };
            const slot = [0, 1, 2, 3, 4, 5, 6, 7].find(s => !st.offers.some(o => o.slot === s));
            const offer = { slot, type: "buy", itemId: 1, item, quantity, price, finished: false, collectable: [], fillAt: fillAfter == null ? null : st.tick + fillAfter };
            st.offers.push(offer);
            return { success: true, offer: { ...offer } };
        },
        cancelGEOffer: async slot => {
            st.calls.push(["cancel", slot]);
            const o = st.offers.find(x => x.slot === slot);
            if (!cancelWorks || !o) return { success: false };
            o.finished = true; o.collectable = [{ item: "Coins", quantity: o.price * o.quantity }];
            return { success: true };
        },
        collectGEOffer: async slot => {
            st.calls.push(["collect", slot]);
            const o = st.offers.find(x => x.slot === slot);
            if (!o?.finished) return { success: false, message: "not_finished" };
            for (const c of o.collectable) st.inv.push({ name: c.item, amount: c.quantity });
            st.offers = st.offers.filter(x => x !== o);
            return { success: true };
        },
        collectGE: async () => { st.calls.push(["collect-all"]); return { success: true }; },
    });
    return { st, sdk, actions };
}

test("the bid is the quote marked up, and never dips into the reserve", () => {
    assert.strictEqual(X.bidPrice(10), 12);
    assert.strictEqual(X.bidPrice(null), null);
    assert.strictEqual(X.bidPrice(0), null);
    assert.strictEqual(X.affordable(12, 1, { carried: 112, reserve: 100 }).ok, true);
    assert.match(X.affordable(12, 1, { carried: 111, reserve: 100 }).why, /keep 100 in reserve/);
    assert.match(X.affordable(null, 1, { carried: 1e6 }).why, /no price/);
});

// Live 26 Dec, Legends' Quest: the orb bought with a full bag stayed in its slot, counted as its own from then on, and 1833 steps went round it.
test("what a full bag cannot take off the exchange goes to the bank, not left in its slot", async () => {
    const w = world({}), full = () => ({ success: false, code: "not_collected", message: "Nothing was collected (no room?)" });
    w.actions.collectGEOffer = async slot => { w.st.calls.push(["collect", slot]); return full(); };
    w.actions.collectGE = async o => { w.st.calls.push(["collect-all", o?.toBank]); w.st.offers = w.st.offers.filter(x => !x.finished); return { success: true }; };
    const r = await X.buy({ ...w, item: "Unpowered orb", quote: 10, carried: 500, reserve: 100 });
    assert.deepEqual([r.banked, r.bought, r.got], [true, false, 0], r.why);
    assert.match(r.why, /bank/);
    assert.equal(w.st.offers.length, 0, "its slot is free again");
    assert.equal(w.st.calls.filter(c => c[0] === "place").length, 1, "bought once");
    const stuck = world({}); stuck.actions.collectGEOffer = async () => full(); stuck.actions.collectGE = async () => full();
    assert.match((await X.buy({ ...stuck, item: "Unpowered orb", quote: 10, carried: 500, reserve: 100 })).why, /could not collect slot/);
});

test("it buys, collects only its own slot and counts the item that arrived", async () => {
    // An unrelated finished offer sits in slot 0: it must not be mistaken for ours or collected.
    const w = world({ offers: [{ slot: 0, type: "sell", item: "Logs", quantity: 5, price: 3, finished: true, collectable: [{ item: "Coins", quantity: 15 }] }] });
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 500, reserve: 100 });
    assert.strictEqual(r.bought, true);
    assert.strictEqual(r.got, 1);
    assert.strictEqual(r.slot, 1);
    assert.strictEqual(r.price, 12);
    assert.ok(!w.st.calls.some(c => c[0] === "collect-all"), "never collect-all");
    assert.ok(!w.st.calls.some(c => c[0] === "collect" && c[1] === 0), "the other offer is left alone");
    assert.ok(w.st.offers.some(o => o.slot === 0), "the other offer is still there");
});

test("a finished offer that is not ours never ends the wait", async () => {
    const w = world({ fillAfter: 10, offers: [{ slot: 0, type: "buy", item: "Pot", quantity: 1, price: 5, finished: true, collectable: [{ item: "Pot", quantity: 1 }] }] });
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 500 });
    assert.strictEqual(r.bought, true);
    assert.ok(w.st.tick >= 10, "it waited for its own offer");
    assert.ok(!w.st.inv.some(i => i.name === "Pot"), "the Pot was not collected");
});

test("a pending offer for the same item is reconciled, never placed twice", async () => {
    const w = world({ offers: [{ slot: 3, type: "buy", item: "egg", quantity: 1, price: 12, finished: true, collectable: [{ item: "Egg", quantity: 1 }] }] });
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 0 });
    assert.strictEqual(r.reconciled, true);
    assert.strictEqual(r.bought, true);
    assert.strictEqual(r.slot, 3);
    assert.ok(!w.st.calls.some(c => c[0] === "place"), "no second offer");
});

test("an offer that does not fill is cancelled and its coins collected; not a purchase", async () => {
    const w = world({ fillAfter: null });
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 500, waitTicks: 10 });
    assert.strictEqual(r.bought, false);
    assert.strictEqual(r.cancelled, true);
    assert.match(r.why, /did not fill/);
    assert.ok(w.st.inv.some(i => i.name === "Coins" && i.amount === 12), "the coins came back");
});

test("a bid that does not fill is raised, as far as it can pay (the guide it sees lags the market: Iron bar at 176, twelve times, live 2026-12-23)", async () => {
    // Fills only at 15 or more.
    const w = world({ fillAfter: null }), place = w.actions.placeGEOffer;
    w.actions.placeGEOffer = async o => { const r = await place(o); const mine = w.st.offers.find(x => x.slot === r.offer.slot); if (o.price >= 15) mine.fillAt = w.st.tick + 2; return r; };
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 500, waitTicks: 4 });
    assert.strictEqual(r.bought, true);
    assert.deepStrictEqual(w.st.calls.filter(c => c[0] === "place").map(c => c[3]), [12, 15]);
    // Not past the reserve: the first answer stands.
    const poor = world({ fillAfter: null });
    const p = await X.buy({ ...poor, item: "Egg", quote: 10, carried: 112, reserve: 100, waitTicks: 4 });
    assert.match(p.why, /did not fill/);
    assert.strictEqual(poor.st.calls.filter(c => c[0] === "place" && c[3] != null).length, 1, "no second bid of its own");
});

// aq4, 2026-12-24: Waterskin(4), guide 201, traded at 700; the offer screen says so. Bids of 222, 273 and 343 lay there unfilled.
test("where its raises do not fill it bids what the offer screen shows, as far as it can pay, and remembers that price", async () => {
    const market = (carried, extra = {}) => {
        const w = world({ fillAfter: null }), place = w.actions.placeGEOffer;
        w.actions.placeGEOffer = async o => {
            const price = o.price ?? 70;
            if (price * o.quantity > carried) { w.st.calls.push(["refused", o.quantity, price]); return { success: false, reason: "not_placed", message: "The offer was not placed", setup: { price } }; }
            const r = await place({ ...o, price }); if (price >= 70) w.st.offers.find(x => x.slot === r.offer.slot).fillAt = w.st.tick + 2; return r;
        };
        return X.buy({ ...w, item: "Egg", quote: 10, carried, waitTicks: 4, ...extra }).then(r => ({ r, w }));
    };
    const rich = await market(500);
    assert.strictEqual(rich.r.bought, true);
    assert.strictEqual(rich.r.shown, 70);
    assert.deepStrictEqual(rich.w.st.calls.filter(c => c[0] === "place").map(c => c[3]), [12, 15, 18, 70]);
    // Three wanted, coins for two of them at that price.
    const some = await market(150, { quantity: 3 });
    assert.strictEqual(some.r.got, 2);
    // Not even one: it says the price, so that next time it brings the coins. The reserve is no coins to pay with.
    for (const extra of [{}, { reserve: 100 }]) {
        const poor = await market(extra.reserve ? 160 : 60, extra);
        assert.strictEqual(poor.r.bought, false);
        assert.strictEqual(poor.r.shown, 70);
        assert.match(poor.r.why, /^cannot afford 70\b/);
        assert.ok(!poor.w.st.offers.length, "nothing left lying at that price");
    }
    const asks = X.asksAfter({ old: { price: 5, at: 0 } }, { do: "buy", via: "ge", item: "Waterskin(4)" }, { shown: 700 }, 2 * 864e5);
    assert.deepStrictEqual(asks, { "waterskin(4)": { price: 700, at: 2 * 864e5 } }, "a day old is forgotten");
    assert.strictEqual(X.askOf(asks, "Waterskin(4)", 201, 2 * 864e5 + 1), 700);
    assert.strictEqual(X.askOf(asks, "Waterskin(4)", 201, 4 * 864e5), 201);
    assert.strictEqual(X.askOf(asks, "Egg", null, 2 * 864e5), null);
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /asks: Exchange\.asksAfter\(life\?\.asks, step\.step, step\.ge, Date\.now\(\)\)/);
    assert.match(plugin, /questBuy\(\{ item: s\.item, count: s\.count \?\? 1, guide: buyGuide\(/);
});

test("a cancel that fails is reported and nothing is collected", async () => {
    const w = world({ fillAfter: null, cancelWorks: false });
    const r = await X.buy({ ...w, item: "Egg", quote: 10, carried: 500, waitTicks: 4 });
    assert.strictEqual(r.bought, false);
    assert.match(r.why, /could not be cancelled/);
    assert.ok(!w.st.calls.some(c => c[0] === "collect"));
});

test("a rejected placement or no money places nothing and collects nothing", async () => {
    const rejected = world({ placeFails: true });
    const a = await X.buy({ ...rejected, item: "Egg", quote: 10, carried: 500 });
    assert.match(a.why, /not placed/);
    assert.ok(!rejected.st.calls.some(c => c[0] === "collect" || c[0] === "collect-all"));
    const broke = world();
    const b = await X.buy({ ...broke, item: "Egg", quote: 10, carried: 50, reserve: 45 });
    assert.match(b.why, /cannot afford 12/);
    assert.ok(!broke.st.calls.length);
});

test("the exchange that does not open is reported", async () => {
    const w = world();
    w.actions.openGE = async () => ({ success: false });
    assert.match((await X.buy({ ...w, item: "Egg", quote: 10, carried: 500 })).why, /did not open/);
});

test("sellAll: every offer placed before any wait, waited on together; filled ones collected, a slow one left out, one already out kept", async () => {
    const w = world({ offers: [{ slot: 0, type: "sell", item: "Bird nest", quantity: 2, price: 1900, finished: false, collectable: [], fillAt: 6 }],
        inventory: [{ name: "Yew logs", amount: 270 }, { name: "Iron ore", amount: 40 }, { name: "Oak logs", amount: 100 }] });
    w.actions.placeGEOffer = async ({ type, item, quantity, price }) => {
        w.st.calls.push(["place", item, quantity, price, w.st.tick]);
        const slot = [0, 1, 2, 3, 4, 5, 6, 7].find(s => !w.st.offers.some(o => o.slot === s));
        w.st.inv = w.st.inv.filter(i => i.name !== item);
        const offer = { slot, type, item, quantity, price, finished: false, collectable: [], fillAt: item === "Oak logs" ? null : w.st.tick + 4 };
        w.st.offers.push(offer);
        return { success: true, offer: { ...offer } };
    };
    w.sdk.waitForTicks = async n => { w.st.tick += n; for (const o of w.st.offers) if (o.type === "sell" && !o.finished && o.fillAt != null && w.st.tick >= o.fillAt) { o.finished = true; o.collectable = [{ item: "Coins", quantity: o.price * o.quantity }]; } };
    const r = await X.sellAll({ ...w, items: [{ item: "Yew logs", price: 285 }, { item: "Bird nest", price: 1900 }, { item: "Iron ore", price: 114 }, { item: "Oak logs", price: 57 }], waitTicks: 20, members: true });
    const places = w.st.calls.filter(c => c[0] === "place");
    assert.deepStrictEqual(places.map(c => [c[1], c[4]]), [["Yew logs", 0], ["Iron ore", 0], ["Oak logs", 0]], "all placed at tick 0; the nest already out is not placed again");
    assert.deepStrictEqual(r.results.map(x => [x.item, x.sold, x.pending]), [["Yew logs", 270, false], ["Bird nest", 2, false], ["Iron ore", 40, false], ["Oak logs", 0, true]]);
    assert.strictEqual(r.coins, 270 * 285 + 2 * 1900 + 40 * 114);
    assert.strictEqual(r.pending, true);
});

test("sellAll: with every slot taken by this trip's own offers, the next item waits; none of them is aborted to make room", async () => {
    const w = world({ inventory: [{ name: "Yew logs", amount: 10 }, { name: "Iron ore", amount: 10 }, { name: "Oak logs", amount: 10 }, { name: "Coal", amount: 10 }] });
    w.actions.placeGEOffer = async ({ type, item, quantity, price }) => {
        const slot = [0, 1, 2].find(s => !w.st.offers.some(o => o.slot === s));
        if (slot == null) return { success: false, message: "no_slot" };
        const offer = { slot, type, item, quantity, price, finished: false, collectable: [] };
        w.st.offers.push(offer);
        return { success: true, offer: { ...offer } };
    };
    const r = await X.sellAll({ ...w, items: ["Yew logs", "Iron ore", "Oak logs", "Coal"].map(item => ({ item, price: 50 })), waitTicks: 4 });
    assert.deepStrictEqual(w.st.calls.filter(c => c[0] === "cancel"), [], "its own offers are left alone");
    assert.deepStrictEqual(r.results.map(x => x.pending), [true, true, true, false]);
    assert.match(r.results[3].why, /slots are in use/);
    assert.strictEqual(w.st.offers.length, 3);
});

test("sellAll: an offer of another trip known to be old is the one aborted for room, never one just placed; of unknown age it is left (P1)", async () => {
    const HOUR = 3600e3, nest = { slot: 1, type: "sell", item: "Bird nest", quantity: 1, price: 9999 };
    for (const [ages, cancelled] of [[[{ ...nest, at: 0 }], [["cancel", 1]]], [[{ ...nest, at: 9.5 * HOUR }], []], [[{ ...nest, price: 1, at: 0 }], []], [null, []]]) {
    const w = world({ offers: [{ slot: 1, type: "sell", item: "Bird nest", quantity: 1, price: 9999, finished: false, collectable: [] }],
        inventory: [{ name: "Yew logs", amount: 10 }, { name: "Iron ore", amount: 10 }, { name: "Coal", amount: 10 }] });
    w.sdk.getGEState = () => ({ isOpen: true, usableSlots: 3, offers: w.st.offers });
    w.actions.placeGEOffer = async ({ type, item, quantity, price }) => {
        const slot = [0, 1, 2].find(s => !w.st.offers.some(o => o.slot === s));
        if (slot == null) return { success: false, message: "no_slot" };
        const offer = { slot, type, item, quantity, price, finished: false, collectable: [] };
        w.st.offers.push(offer);
        return { success: true, offer: { ...offer } };
    };
    w.actions.collectGE = async () => { w.st.offers = w.st.offers.filter(o => !o.finished); return { success: true }; };
    const r = await X.sellAll({ ...w, items: ["Yew logs", "Iron ore", "Coal"].map(item => ({ item, price: 50 })), waitTicks: 4, ages, maxAgeMs: 2 * HOUR, now: 10 * HOUR });
    assert.deepStrictEqual(w.st.calls.filter(c => c[0] === "cancel"), cancelled);
    assert.deepStrictEqual(r.results.map(x => x.slot), [0, 2, cancelled.length ? 1 : null]);
    }
});

// A selling exchange as the SDK answers it: `usable` slots, sales that fill at a tick, collecting to the bag or the bank (which can be full).
function market({ usable = 3, offers = [], inventory = [], bagRoom = true, bankRoom = true, fill = {}, onPlace } = {}) {
    const w = world({ offers, inventory });
    const { st, sdk, actions } = w;
    st.bank = [];
    const parts = o => o.collectable.map((c, slot) => ({ offerSlot: o.slot, slot, ...c }));
    const take = (o, to) => { for (const c of o.collectable) to.push({ name: c.item, amount: c.quantity }); st.offers = st.offers.filter(x => x !== o); };
    const settle = () => { for (const o of st.offers) if (!o.finished && o.fillAt != null && st.tick >= o.fillAt) Object.assign(o, { finished: true, traded: o.quantity, collectable: [{ item: "Coins", quantity: o.price * o.quantity }] }); };
    sdk.getGEState = () => ({ isOpen: true, usableSlots: usable, offers: st.offers.map(o => ({ ...o })) });
    sdk.waitForTicks = async n => { st.tick += n; settle(); };
    actions.placeGEOffer = async ({ type, item, quantity, price }) => {
        const slot = Array.from({ length: usable }, (_, i) => i).find(s => !st.offers.some(o => o.slot === s));
        if (slot == null) return { success: false, message: "no_slot" };
        st.calls.push(["place", item]);
        st.inv = st.inv.filter(i => i.name !== item);
        const offer = { slot, type, item, quantity, price, finished: false, traded: 0, collectable: [], fillAt: fill[item] == null ? null : st.tick + fill[item] };
        st.offers.push(offer);
        st.tick++; onPlace?.(st, offer); settle();
        return { success: true, offer: { ...offer } };
    };
    actions.collectGEOffer = async slot => { st.calls.push(["collect", slot]); const o = st.offers.find(x => x.slot === slot); if (!o?.finished || !bagRoom) return { success: false, message: "no room" }; take(o, st.inv); return { success: true }; };
    actions.collectGE = async () => {
        st.calls.push(["collect-all"]); settle();
        const done = st.offers.filter(o => o.finished);
        if (!bankRoom) return { success: false, reason: "not_collected", collected: [] };
        const collected = done.flatMap(parts);
        for (const o of done) take(o, st.bank);
        return { success: true, collected };
    };
    return w;
}
const goods = (...names) => names.map(name => ({ name, amount: 10 }));
const busy = (...slots) => slots.map(slot => ({ slot, type: "buy", item: "Other " + slot, quantity: 1, price: 5, finished: false, collectable: [] }));

test("roomFor counts the slots the open exchange shows, not the world's estimate, and cancels nothing on occupancy (P1)", async () => {
    const room = async (usable, slots, members, extra = {}) => { const w = market({ usable, offers: busy(...slots) }); return [(await X.roomFor(w.sdk, w.actions, { members, ...extra })).ok, w.st.calls.filter(c => c[0] === "cancel").length]; };
    assert.deepStrictEqual(await room(8, [0, 1, 2], false), [true, 0], "five slots are free");
    assert.deepStrictEqual(await room(3, [0, 1, 2], true), [false, 0], "a free world's three are full whatever was planned");
    assert.deepStrictEqual(await room(null, [0, 1, 2], false), [false, 0], "capacity not shown: the estimate may defer, never cancel");
    assert.deepStrictEqual(await room(null, [0, 1, 2], true), [true, 0]);
    assert.deepStrictEqual(await room(8, [0, 1, 2, 3, 4, 5, 6, 7], true), [false, 0], "really full, no age known");
    assert.deepStrictEqual(await room(3, [0, 1, 6], false), [true, 0], "an offer in a slot this world does not use takes none of its room");
    const old = busy(0, 1, 2).map(o => ({ ...o, at: 0 }));
    assert.deepStrictEqual(await room(3, [0, 1, 2], false, { ages: old, maxAgeMs: 10, now: 100 }), [true, 1]);
    assert.deepStrictEqual(await room(3, [0, 1, 2], false, { ages: old, maxAgeMs: 10, now: 100, keep: [0, 1, 2] }), [false, 0], "protected");
    assert.deepStrictEqual(await room(null, [0, 1, 2], false, { ages: old, maxAgeMs: 10, now: 100 }), [false, 0], "no cancelling on an estimate");
});

test("offer ages: the first sight of an offer is kept while it stays, a reused slot starts again, an exchange not seen changes nothing", () => {
    const o = { slot: 0, type: "sell", item: "Coal", quantity: 5, price: 9, finished: false };
    const first = X.rememberOffers(null, { offers: [o] }, 100);
    assert.deepStrictEqual(first, [{ slot: 0, type: "sell", item: "Coal", quantity: 5, price: 9, at: 100 }]);
    assert.strictEqual(X.rememberOffers(first, { offers: [o] }, 900)[0].at, 100);
    assert.strictEqual(X.rememberOffers(first, { offers: [{ ...o, price: 8 }] }, 900)[0].at, 900);
    assert.strictEqual(X.rememberOffers(first, { offers: [], offersKnown: false }, 900), first);
    assert.strictEqual(X.rememberOffers(first, null, 900), first);
    assert.deepStrictEqual(X.rememberOffers(first, { offers: [] }, 900), []);
    assert.ok(X.offerAge({ patience: 90 }) > X.offerAge({ patience: 10 }), "a patient character waits longer");
});

test("sellAll: an offer that fills while the next is placed on a full exchange is counted once, with its coins (P2)", async () => {
    for (const second of [null, 6]) {
        const w = market({ usable: 2, offers: busy(0), inventory: goods("A", "B"), fill: { A: 1, B: second } });
        const r = await X.sellAll({ ...w, items: [{ item: "A", price: 7 }, { item: "B", price: 3 }], waitTicks: 10 });
        assert.deepStrictEqual(r.results.map(x => [x.item, x.sold, x.coins, x.pending]), [["A", 10, 70, false], second ? ["B", 10, 30, false] : ["B", 0, 0, true]]);
        assert.strictEqual(r.coins, second ? 100 : 70);
        assert.ok(w.st.offers.some(o => o.item === "Other 0"), "the other offer is still there");
        assert.strictEqual(w.st.calls.filter(c => c[0] === "collect-all").length, 0, "nothing swept to the bank past it");
    }
});

test("sellAll: with no room in the bag a finished offer of this trip stays its own, and is not swept or counted (P2)", async () => {
    const w = market({ usable: 2, bagRoom: false, offers: [{ ...busy(0)[0], finished: true, collectable: [{ item: "Other", quantity: 1 }] }], inventory: goods("A", "B", "C"), fill: { A: 1 } });
    w.st.offers[0].slot = 0;
    const r = await X.sellAll({ ...w, items: ["A", "B"].map(item => ({ item, price: 7 })), waitTicks: 4 });
    assert.deepStrictEqual([r.results[0].sold, r.results[0].pending, r.results[1].slot], [0, true, null]);
    assert.strictEqual(w.st.calls.filter(c => c[0] === "collect-all").length, 0);
});

test("sellAll: one that fills just as other offers are swept to the bank keeps its proceeds and where they went (P2)", async () => {
    const other = { ...busy(0)[0], finished: true, collectable: [{ item: "Other", quantity: 1 }] };
    const w = market({ usable: 2, offers: [other], inventory: goods("A", "B"), fill: { A: 1 } });
    // A fills between the look at the slots and the Collect click.
    const plain = w.actions.collectGE;
    w.st.offers[0].slot = 0;
    w.actions.placeGEOffer = (place => async o => { const p = await place(o); const mine = w.st.offers.find(x => x.item === "A"); if (o.item === "A") Object.assign(mine, { finished: false, traded: 0, collectable: [], fillAt: Infinity }); return p; })(w.actions.placeGEOffer);
    w.actions.collectGE = async args => { const a = w.st.offers.find(x => x.item === "A"); if (a) a.fillAt = 0; return plain(args); };
    const r = await X.sellAll({ ...w, items: ["A", "B"].map(item => ({ item, price: 7 })), waitTicks: 4 });
    assert.deepStrictEqual([r.results[0].sold, r.results[0].coins, r.results[0].to, r.results[0].pending], [10, 70, "bank", false]);
    assert.strictEqual(r.results[1].pending, true, "B, placed in the slot after it, inherits nothing");
    assert.strictEqual(r.coins, 70);
});

test("sellAll: a slot reused by another offer, and goods handed back, are not sales (P2)", async () => {
    const w = market({ usable: 3, inventory: goods("A"), onPlace: st => { st.offers = [{ slot: 0, type: "buy", item: "A", quantity: 3, price: 1, finished: true, collectable: [{ item: "Coins", quantity: 3 }] }]; } });
    const r = await X.sellAll({ ...w, items: [{ item: "A", price: 7 }], waitTicks: 2 });
    assert.deepStrictEqual([r.sold, r.coins, w.st.calls.filter(c => c[0] === "collect").length], [0, 0, 0]);
    const back = market({ usable: 3, inventory: goods("A"), onPlace: (st, o) => Object.assign(o, { finished: true, traded: 0, collectable: [{ item: "A", quantity: 10 }] }) });
    const r2 = await X.sellAll({ ...back, items: [{ item: "A", price: 7 }], waitTicks: 2 });
    assert.deepStrictEqual([r2.sold, r2.coins], [0, 0]);
});

test("sellAll: an offer that left its slot is not waited on", async () => {
    const w = world({ inventory: [{ name: "Yew logs", amount: 10 }] });
    w.actions.placeGEOffer = async ({ type, item, quantity, price }) => {
        const offer = { slot: 0, type, item, quantity, price, finished: false, collectable: [] };
        w.st.offers.push(offer);
        return { success: true, offer: { ...offer } };
    };
    w.sdk.waitForTicks = async n => { w.st.tick += n; w.st.offers = []; };
    const r = await X.sellAll({ ...w, items: [{ item: "Yew logs", price: 50 }], waitTicks: 60 });
    assert.ok(w.st.tick <= 2, "stopped after " + w.st.tick + " ticks");
    assert.match(r.results[0].why, /left its slot/);
});

test("teleportSupply: buys teleport runes on GE when Magic >= 25 with spare coins, respects Ironman and worn staves", () => {
    const Supplies = require("../../../src/Supplies.LivingPlayer.js");
    const possOf = counts => ({ holds: name => ({ total: counts[name] ?? 0 }) });
    const Account = require("../../../src/Account.LivingPlayer.js");
    const main = Account.policy({ mode: "none", persona: {} });
    // Every kind of Ironman, one that fell, and an account type not read yet: never buys (the real account rules, repair brief F1).
    for (const mode of ["ironman", "hardcore", "ultimate", "group", "group-hardcore", "group-unranked", "unknown"])
        assert.strictEqual(Supplies.teleportSupply({ magic: 45, poss: possOf({}), rules: Account.policy({ mode, persona: {} }), spendable: 50000 }), null, mode);
    assert.strictEqual(Supplies.teleportSupply({ magic: 45, poss: possOf({}), spendable: 50000 }), null, "no rules known: no purchase");
    // Low Magic or low coins: never buys
    assert.strictEqual(Supplies.teleportSupply({ magic: 24, poss: possOf({}), rules: main, spendable: 50000 }), null);
    assert.strictEqual(Supplies.teleportSupply({ magic: 45, poss: possOf({}), rules: main, spendable: 2000 }), null);
    // Eligible main with spare coins: buys Law runes first
    const law = Supplies.teleportSupply({ magic: 37, poss: possOf({}), rules: main, persona: { patience: 50 }, spendable: 30000 });
    assert.strictEqual(law.do, "buy");
    assert.strictEqual(law.via, "ge");
    assert.strictEqual(law.item, "Law rune");
    assert.strictEqual(law.amount, 15);
    // Worn Staff of air skips Air rune and moves on to Fire rune
    const fire = Supplies.teleportSupply({ magic: 37, poss: possOf({ "Law rune": 15 }), rules: main, persona: { patience: 50 }, spendable: 30000, worn: [{ name: "Staff of air" }] });
    assert.strictEqual(fire.item, "Fire rune");
    // hasTeleportRunes checks Magic >= 25 and Law rune in inventory
    assert.strictEqual(Supplies.hasTeleportRunes([{ name: "Law rune", amount: 5 }], 25), true);
    assert.strictEqual(Supplies.hasTeleportRunes([{ name: "Law rune", amount: 5 }], 24), false);
    assert.strictEqual(Supplies.hasTeleportRunes([{ name: "Air rune", amount: 50 }], 45), false);
});

// Repair brief F13.
test("F13: a teleport rune order commits at most 15% of its spare coins at the price it will really bid", () => {
    const Supplies = require("../../../src/Supplies.LivingPlayer.js"), Account = require("../../../src/Account.LivingPlayer.js");
    const rules = Account.policy({ mode: "none", persona: {} }), poss = { holds: () => ({ total: 0 }) }, only = n => n !== "Law rune";
    const ask = (spendable, guide = 140) => Supplies.teleportSupply({ magic: 25, poss, rules, persona: { patience: 50 }, spendable, guidePrice: () => guide, buyFailed: only });
    const bid = X.bidPrice(140); // 155: 15 runes are 2,325, not the 2,100 the quote adds up to
    const some = ask(14000);
    assert.ok(some.amount * bid <= 2100, some.amount + " x " + bid);
    assert.strictEqual(some.amount, Math.floor(2100 / bid));
    assert.strictEqual(ask(15500).amount, 15, "exactly enough for all 15");
    assert.strictEqual(ask(15499).amount, 14);
    assert.strictEqual(ask(14000, 1000), null, "a dear guide buys too few to be worth an offer: later");
    assert.strictEqual(some.budget, 2100);
});

test("F13: the budget is checked again at the exchange when the guide has risen, and the reserve stays whole", async () => {
    const at = async (over) => { const placed = []; const w = market({ usableSlots: 3 });
        w.actions.placeGEOffer = async o => { placed.push(o); return { success: false, message: "test" }; };
        const r = await X.buy({ ...w, item: "Law rune", quantity: 13, quote: 140, carried: 20000, reserve: 300, ...over }); return { r, placed }; };
    assert.strictEqual((await at({ budget: 2100 })).placed[0].quantity, 13);
    const risen = await at({ budget: 2100, quote: 280 });
    assert.ok(risen.placed[0].quantity * risen.placed[0].price <= 2100 && risen.placed[0].quantity > 0, JSON.stringify(risen.placed));
    assert.deepStrictEqual((await at({ budget: 2100, quote: 3000 })).placed, []);
    assert.deepStrictEqual((await at({ budget: 2100, carried: 2200 })).placed, [], "it would eat into the 300 kept back");
});

test("a quest item it can pay for many times over is bought on the Exchange, not hunted for (The Knight's Sword's iron bars, wave 24)", () => {
    const Supplies = require("../../../src/Supplies.LivingPlayer.js"), Account = require("../../../src/Account.LivingPlayer.js");
    const Life = require("../../../src/Life.LivingPlayer.js"), now = Date.now();
    const rules = Account.policy({ mode: "none", persona: {} });
    const ask = over => Supplies.questBuy({ item: "Iron bar", count: 2, guide: 200, coins: 9000000, rules, unaffordable: {}, now, ...over });
    assert.deepEqual(ask(), { do: "buy", item: "Iron bar", amount: 2, via: "ge", price: 200, implemented: true, forMethod: "questing" });
    assert.equal(ask({ coins: 2000 }), null, "a poor player finds another way first");
    assert.equal(ask({ guide: null }), null, "not sold there");
    assert.equal(ask({ rules: Account.policy({ mode: "ironman", persona: {} }) }), null);
    // An offer nobody filled is not made again for a while; a shop that was sold out says nothing about the Exchange.
    const failed = via => ({ unaffordable: Life.unaffordableAfter({}, { do: "buy", item: "Iron bar", via }, {}, now, { status: "FAILED" }) });
    assert.equal(ask(failed("ge")), null);
    assert.equal(ask(failed("shop")).via, "ge");
    assert.equal(ask({ ...failed("ge"), now: now + 31 * 60000 }).via, "ge");
});

test("a guide's step that says to buy so many on the Exchange: as many as it can pay for, and with too few coins it earns them first", () => {
    const Supplies = require("../../../src/Supplies.LivingPlayer.js"), Exchange = require("../../../src/Exchange.LivingPlayer.js");
    const step = { do: "qh-words", quest: "great_brain_robbery", questName: "The Great Brain Robbery", why: "Either buy 10 wooden cats from the G.E., or make them on a clockmaker's bench in your POH." };
    const rules = { routes: () => true }, itemOf = n => (n === "wooden cat" ? { id: 10865, name: "Wooden cat" } : null), bid = Exchange.bidPrice(3500);
    const ask = over => Supplies.toldToBuy({ step, itemOf, guide: () => 3500, count: () => 6, coins: 1e6, rules, ...over });
    assert.deepEqual([ask().do, ask().item, ask().amount, ask().via, ask().implemented], ["buy", "Wooden cat", 4, "ge", true]);
    assert.equal(ask({ coins: bid * 2 + 5 }).amount, 2);
    const poor = ask({ coins: 2840 });
    assert.equal(poor.do, "idle");
    assert.match(poor.why, /^no way found to get Wooden cat .*cannot afford/);
    assert.equal(poor.cost, bid);
    assert.equal(ask({ count: () => 10 }), null, "it has them all");
    // Live 26 Dec: six on it and four in the bank, the step tried 560 times.
    const fetch = ask({ count: () => 10, carried: () => 6 });
    assert.deepEqual([fetch.do, fetch.from, fetch.items, fetch.amounts, fetch.quest], ["withdraw", "bank", ["Wooden cat"], { "Wooden cat": 4 }, "great_brain_robbery"]);
    assert.equal(ask({ count: () => 10, carried: () => 10 }), null);
    assert.equal(ask({ rules: { routes: () => false } }), null, "the Exchange is closed to it");
    assert.equal(ask({ step: { ...step, do: "qh-npc" } }), null, "somebody to click: that is the step");
    assert.equal(ask({ step: { ...step, why: "Collect one of each bead. You can kill imps for these beads, or buy them on the Grand Exchange." } }), null, "no number, no name");
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /[^.]toldToBuy\(\{ step: helperStep/);
    assert.match(plugin, /toldToBuy\([^\n]*count: id => poss\.holds\?\.\(nameOf\(id\)\)\?\.total \?\? countId\(id\)/, "those in the bank count, whatever the case of the name");
    assert.match(plugin, /if \(!short && step\.cost\) short = \{ price: step\.cost, at: now \};/);
});
