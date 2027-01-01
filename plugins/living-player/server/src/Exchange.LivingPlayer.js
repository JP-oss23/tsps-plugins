"use strict";

// One Grand Exchange buy (quest items only; the Life step decides when). Only client actions and reads: the offer is tracked by the
// slot the game put it in and by its item, never by "any offer that finished", and success is the item arriving in the inventory.
//
//   reconcile: an offer for the same item already in a slot is waited on and collected, never placed twice;
//   bid: the stored quote marked up, refused when it would dip into the reserve;
//   place -> poll that slot -> collect that slot -> count the item before and after;
//   timeout: cancel that slot and collect what it holds (coins come back), reported as not bought.
//
// The GE state (`getGEState`) is `{ isOpen, offers: [{ slot, type, itemId, item, quantity, price, finished, collectable: [{ item,
// quantity }] }] }` (pinned GrandExchange plugin). Other finished offers are left alone.

const { bagItems } = require("./Bag.LivingPlayer");
const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();

/** Offer slots: 3 on a free world, 8 on a members world (as OSRS; TSPS GrandExchange usableSlots), the same for buying and selling. */
const SLOTS = { free: 3, members: 8 };
/** The slots still free: the world's slots less every offer out (finished or not, until collected). */
function slotsFree(offers, members = false) {
    return Math.max(0, (members ? SLOTS.members : SLOTS.free) - (offers ?? []).filter(Boolean).length);
}
/**
 * The slots the open exchange still has free: its own usable slots (what the client draws) less the offers in them. Only where the
 * client does not show how many there are is the world's number used, as an estimate: `exact` says which, and nothing is cancelled on an
 * estimate.
 */
function openSlots(state, members = false) {
    const exact = Number.isInteger(state?.usableSlots);
    const usable = exact ? state.usableSlots : members ? SLOTS.members : SLOTS.free;
    return { exact, usable, free: usable - (state?.offers ?? []).filter(o => o && (o.slot == null || o.slot < usable)).length };
}

const HOUR = 3600e3;
/** How long a character lets an offer stand before it takes it down for another: an hour for the least patient, five for the most. */
const offerAge = persona => HOUR * (1 + (persona?.patience ?? 50) / 25);
const isOffer = (o, seen) => o.slot === seen.slot && o.type === seen.type && same(o.item, seen.item) && o.quantity === seen.quantity && o.price === seen.price;
/**
 * When each offer out was first seen, kept with the character: the same offer in the same slot keeps its time, a new one starts now.
 * An exchange not seen since login (`offersKnown` false, or no state) changes nothing.
 */
function rememberOffers(saved, state, now) {
    if (!state?.offers || state.offersKnown === false) return saved ?? null;
    return state.offers.map(({ slot, type, item, quantity, price }) => ({ slot, type, item, quantity, price,
        at: (saved ?? []).find(s => isOffer({ slot, type, item, quantity, price }, s))?.at ?? now }));
}

/**
 * Room for one more offer. With every slot of the open exchange taken: this trip's own finished offers first (`keep`, handed to
 * `settle(slot)`, which collects and counts each: a sweep would take their proceeds past it), then the others' (to the bank, as a player
 * clears them). Still full, one offer it has seen standing longer than `maxAgeMs` (`ages`, rememberOffers) is aborted, a sale first
 * (it can be listed again); never one of `keep`, and none whose age it does not know. `{ ok, why, swept }`: `swept` is what a sweep
 * collected ([{ offerSlot, item, quantity }]), for an offer of `keep` that finished as the click went in.
 */
async function roomFor(sdk, actions, { members = false, keep = [], settle = null, ages = null, maxAgeMs = Infinity, now = Date.now() } = {}) {
    const state = () => sdk.client.read.getGEState?.() ?? { offers: [] };
    const offers = () => (state().offers ?? []).filter(Boolean);
    const free = () => openSlots(state(), members).free > 0;
    const swept = [];
    if (free()) return { ok: true, swept };
    const own = () => offers().filter(o => o.finished && keep.includes(o.slot));
    for (const o of own()) { if (free()) break; await settle?.(o.slot); }
    const clear = async () => {
        const done = offers().filter(o => o.finished && !keep.includes(o.slot));
        if (!done.length || free()) return;
        // One of its own is still waiting (no room for it): only the others' slots, one by one.
        if (!own().length) { const all = await actions.collectGE?.({ toBank: true }); swept.push(...(all?.collected ?? [])); await sdk.client.actions.waitForTicks(1); }
        for (const o of done) if (!free() && offers().some(x => x.finished && isOffer(x, o))) await actions.collectGEOffer?.(o.slot);
    };
    await clear();
    const slots = openSlots(state(), members);
    if (slots.free <= 0 && slots.exact) {
        const old = offers().filter(o => !o.finished && o.slot != null && !keep.includes(o.slot))
            .filter(o => { const seen = (ages ?? []).find(s => isOffer(o, s)); return seen && now - seen.at >= maxAgeMs; })
            .sort((a, b) => (b.type === "sell") - (a.type === "sell"))[0];
        if (old && (await actions.cancelGEOffer?.(old.slot))?.success) { await sdk.client.actions.waitForTicks(1); await clear(); }
    }
    return free() ? { ok: true, swept } : { ok: false, swept, why: "all " + slots.usable + " exchange slots are in use" };
}

const MARKUPS = [1.1, 1.35, 1.7]; // over the guide it sees: the first bid, then the raises
/** The price to bid from a stored quote: 10% and 1 coin over, so a stale quote still fills. Null without a quote. */
function bidPrice(quote, markup = MARKUPS[0]) {
    return Number.isFinite(quote) && quote > 0 ? Math.ceil(quote * markup) + 1 : null;
}

/** Whether it may bid: the marked-up total must leave the reserve untouched. */
function affordable(price, quantity, { carried = 0, reserve = 0 } = {}) {
    if (price == null) return { ok: false, why: "no price known for it" };
    const total = price * quantity;
    return total <= carried - reserve ? { ok: true, total } : { ok: false, why: "cannot afford " + total + " and keep " + reserve + " in reserve" };
}

/** An offer already out for this item (bought before, not yet collected): the one to reconcile instead of bidding again. */
function pendingFor(offers, item) {
    return (offers ?? []).find(o => o?.type !== "sell" && same(o.item, item)) ?? null;
}

const countOf = (sdk, item) => (bagItems(sdk) ?? []).filter(i => same(i.name, item)).reduce((n, i) => n + (i.amount ?? 1), 0);

/**
 * Buy `quantity` of `item`. The GE must be in reach (the caller walks there). Returns
 * `{ bought, got, slot, price, offer, why }`; `bought` is true only when the inventory gained the item.
 */
const World = require("./World.LivingPlayer");
async function buy(want) {
    // A bid that did not fill is raised, as a player does: the guide it sees lags the market, and what it bids over the market's price
    // comes back (Iron bar: guide 159, market 185, seen live). As far as it can pay; else the first answer stands.
    let out = await bid({ ...want, markup: MARKUPS[0] });
    for (const markup of MARKUPS.slice(1)) {
        if (out.bought || !out.cancelled || out.reconciled) break;
        const next = await bid({ ...want, markup });
        if (next.slot == null) break;
        out = next;
    }
    // Still nobody: the price the offer screen itself shows, which its guide may lag far behind (Waterskin(4): 201, traded at 700).
    if (out.bought || !out.cancelled || out.reconciled) return out;
    const atShown = await bid({ ...want, markup: null });
    return atShown.shown ? atShown : out;
}
const ASKED_MS = 24 * 60 * 60 * 1000;
/** The prices the offer screen showed it, by item, for a day; `ge`: what a buy step's result keeps of buy(). */
function asksAfter(asks, step, ge, now) {
    const kept = Object.fromEntries(Object.entries(asks ?? {}).filter(([, a]) => now - a.at < ASKED_MS));
    return step?.do === "buy" && ge?.shown > 0 ? { ...kept, [String(step.item).toLowerCase()]: { price: ge.shown, at: now } } : kept;
}
/** What to reckon with for an item: the guide, or what the offer screen showed lately when that is more. */
function askOf(asks, item, guide, now) {
    const seen = asks?.[String(item).toLowerCase()];
    return seen && now - seen.at < ASKED_MS ? Math.max(seen.price, guide ?? 0) : guide;
}
async function bid({ sdk, actions, markup, item, quantity = 1, quote = null, carried = 0, reserve = 0, budget = null, waitTicks = 60, pollTicks = 2, members = false, ages = null, maxAgeMs = Infinity }) {
    const out = { bought: false, got: 0, slot: null, price: null };
    const opened = await actions.openGE({ timeoutTicks: 30 });
    if (!opened?.success) return { ...out, why: "the exchange did not open" };
    const before = countOf(sdk, item);
    const state = () => sdk.client.read.getGEState?.() ?? { offers: [] };
    let offer = pendingFor(state().offers, item);
    if (offer) out.reconciled = true;
    else {
        const price = markup ? bidPrice(quote, markup) : null;
        // Planned at an older price: fewer at today's, within what it meant to spend.
        if (budget != null && price != null) quantity = Math.min(quantity, Math.floor(budget / price));
        if (quantity < 1) return { ...out, price, why: "dearer than it meant to spend (" + price + " each, " + budget + " in all)" };
        const can = affordable(price, quantity, { carried, reserve });
        out.price = price;
        if (markup && !can.ok) return { ...out, why: can.why };
        const room = await roomFor(sdk, actions, { members, ages, maxAgeMs });
        if (!room.ok) return { ...out, why: room.why };
        let placed = await actions.placeGEOffer({ type: "buy", item: World.idFor(item) ?? item, quantity, ...(markup ? { price } : {}) });
        if (!markup) {
            const asked = placed?.offer?.price ?? placed?.setup?.price, some = asked > 0 ? Math.min(quantity, Math.floor(Math.max(0, carried - reserve) / asked)) : 0;
            Object.assign(out, { price: asked ?? null, shown: asked ?? null });
            if (some < quantity && placed?.success) { await actions.cancelGEOffer(placed.offer.slot); await actions.collectGEOffer(placed.offer.slot); placed = null; }
            if (asked > 0 && some < 1) return { ...out, why: affordable(asked, 1, { carried, reserve }).why };
            if (!placed?.success && some > 0) { quantity = some; placed = await actions.placeGEOffer({ type: "buy", item: World.idFor(item) ?? item, quantity, price: asked }); }
        }
        if (!placed?.success || placed.offer?.slot == null) return { ...out, why: "offer not placed: " + String(placed?.message ?? "no answer").slice(0, 80) };
        offer = placed.offer;
    }
    out.slot = offer.slot;
    // Only this slot, and only while it still holds this item.
    const mine = () => state().offers.find(o => o.slot === out.slot && o.type !== "sell" && same(o.item, item)) ?? null;
    let now = mine();
    for (let t = 0; t < waitTicks && now && !now.finished; t += pollTicks) {
        await sdk.client.actions.waitForTicks(pollTicks);
        now = mine();
    }
    if (!now) return { ...out, why: "the offer left its slot without being collected here" };
    if (!now.finished) {
        const cancelled = await actions.cancelGEOffer(out.slot);
        out.cancelled = Boolean(cancelled?.success);
        now = mine();
        if (!now?.finished) return { ...out, why: "did not fill and could not be cancelled" };
    }
    out.offer = { quantity: now.quantity, price: now.price, collectable: now.collectable ?? [] };
    const collected = await actions.collectGEOffer(out.slot);
    if (!collected?.success) {
        // No room for it: to the bank with it. Left in its slot it counts as had, and nothing ever goes back for it.
        if (/no room/i.test(collected?.message ?? "") && (await actions.collectGE?.({ toBank: true }))?.success) return { ...out, banked: true, why: "no room in the bag: collected to the bank" };
        return { ...out, why: "could not collect slot " + out.slot + ": " + String(collected?.message ?? "").slice(0, 60) };
    }
    await sdk.client.actions.waitForTicks(1);
    out.got = countOf(sdk, item) - before;
    out.bought = out.got > 0;
    out.why = out.bought ? "bought " + out.got : out.cancelled ? "did not fill in time; cancelled and collected" : "collected, but none arrived";
    return out;
}

/**
 * The price to ask from a stored quote: 5% under, so it fills soon (TSPS's exchange fills an offer under the guide price within minutes
 * and one at it in up to an hour: GrandExchange.plugin fillDelayMs). Null without a quote: the offer screen's guide price is used.
 */
function askPrice(quote) {
    return Number.isFinite(quote) && quote > 0 ? Math.max(1, Math.floor(quote * 0.95)) : null;
}

/** A sell offer already out for this item: waited on and collected, never placed twice. */
function pendingSale(offers, item) {
    return (offers ?? []).find(o => o?.type === "sell" && same(o.item, item)) ?? null;
}

const coinsOf = sdk => (bagItems(sdk) ?? []).filter(i => /^coins$/i.test(i.name)).reduce((n, i) => n + (i.amount ?? 1), 0);

/**
 * Sell what it carries of `item` (noted or not). The GE must be in reach. An offer that has not filled in `waitTicks` is left out
 * (`pending`), to be collected next time (`pendingSale`), as a player leaves an offer and comes back. Returns
 * `{ sold, coins, slot, price, pending, why }`; `sold` counts what left for coins that arrived.
 */
async function sell({ sdk, actions, item, quote = null, waitTicks = 60, pollTicks = 2, members = false, ages = null, maxAgeMs = Infinity }) {
    const out = { sold: 0, coins: 0, slot: null, price: null, pending: false };
    const opened = await actions.openGE({ timeoutTicks: 30 });
    if (!opened?.success) return { ...out, why: "the exchange did not open" };
    const coins0 = coinsOf(sdk);
    const state = () => sdk.client.read.getGEState?.() ?? { offers: [] };
    let offer = pendingSale(state().offers, item);
    if (offer) out.reconciled = true;
    else {
        const quantity = countOf(sdk, item);
        if (quantity <= 0) return { ...out, why: "carries no " + item + " to sell" };
        out.price = askPrice(quote);
        const room = await roomFor(sdk, actions, { members, ages, maxAgeMs });
        if (!room.ok) return { ...out, pending: true, why: room.why };
        const placed = await actions.placeGEOffer({ type: "sell", item, quantity, ...(out.price != null ? { price: out.price } : {}) });
        if (!placed?.success || placed.offer?.slot == null) return { ...out, why: "offer not placed: " + String(placed?.message ?? "no answer").slice(0, 80) };
        offer = placed.offer;
    }
    out.slot = offer.slot;
    const mine = () => state().offers.find(o => o.slot === out.slot && o.type === "sell" && same(o.item, item)) ?? null;
    let now = mine();
    for (let t = 0; t < waitTicks && now && !now.finished; t += pollTicks) {
        await sdk.client.actions.waitForTicks(pollTicks);
        now = mine();
    }
    if (!now) return { ...out, why: "the offer left its slot without being collected here" };
    if (!now.finished) return { ...out, pending: true, why: "offered " + now.quantity + " at " + now.price + "; not filled yet, left on the exchange" };
    const collected = await actions.collectGEOffer(out.slot);
    if (!collected?.success) return { ...out, pending: true, why: "could not collect slot " + out.slot + ": " + String(collected?.message ?? "").slice(0, 60) };
    await sdk.client.actions.waitForTicks(1);
    out.coins = coinsOf(sdk) - coins0;
    out.sold = out.coins > 0 ? now.quantity : 0;
    out.why = out.sold ? "sold " + out.sold + " for " + out.coins : "collected, but no coins arrived";
    return out;
}

/**
 * One selling trip (Selling.trip): every item gets its offer first, each in its own slot (an offer already out for it is kept, not
 * placed again), then all of them are waited on together, as a player puts up a whole load and watches the slots; finished ones are
 * collected, the rest left out for next time. `items`: [{ item, price }] (price null: the offer screen's guide price). Returns
 * `{ sold, coins, pending, results: [{ item, sold, coins, to, slot, price, pending, why }] }`; `to` is where the coins went ("bag", "bank").
 */
async function sellAll({ sdk, actions, items = [], waitTicks = 60, pollTicks = 2, members = false, ages = null, maxAgeMs = Infinity, now = Date.now() }) {
    const out = { sold: 0, coins: 0, pending: false, results: [] };
    const opened = await actions.openGE({ timeoutTicks: 30 });
    if (!opened?.success) return { ...out, why: "the exchange did not open" };
    const state = () => sdk.client.read.getGEState?.() ?? { offers: [] };
    const placed = [], settled = new Set();
    // Its own offer and no other: a slot emptied and taken again by something else is not it.
    const live = r => settled.has(r) ? null : state().offers.find(o => isOffer(o, r.offer)) ?? null;
    const sale = (r, coins, quantity, to) => {
        settled.add(r);
        Object.assign(r, { coins, sold: coins > 0 ? quantity : 0, to, pending: false });
        r.why = r.sold ? "sold " + r.sold + " for " + coins : "collected, but no coins arrived";
    };
    const settle = async r => {
        const o = live(r);
        if (!o?.finished) return;
        const coins0 = coinsOf(sdk);
        const collected = await actions.collectGEOffer(r.slot);
        if (!collected?.success) { r.pending = true; r.why = "could not collect slot " + r.slot; return; }
        await sdk.client.actions.waitForTicks(1);
        sale(r, coinsOf(sdk) - coins0, o.traded || o.quantity, "bag");
    };
    for (const { item, price = null } of items) {
        const r = { item, sold: 0, coins: 0, slot: null, price, pending: false };
        out.results.push(r);
        let offer = pendingSale(state().offers, item);
        if (offer) r.reconciled = true;
        else {
            const quantity = countOf(sdk, item);
            if (quantity <= 0) { r.why = "carries no " + item + " to sell"; continue; }
            const mine = placed.filter(x => !settled.has(x));
            const room = await roomFor(sdk, actions, { members, ages, maxAgeMs, now, keep: mine.map(x => x.slot), settle: slot => settle(mine.find(x => x.slot === slot)) });
            for (const x of mine) {
                const coins = (room.swept ?? []).filter(p => p.offerSlot === x.slot && /^coins$/i.test(p.item)).reduce((n, p) => n + p.quantity, 0);
                if (coins > 0 && !live(x)) sale(x, coins, x.offer.quantity, "bank");
            }
            if (!room.ok) { r.why = room.why; continue; }
            const p = await actions.placeGEOffer({ type: "sell", item, quantity, ...(price != null ? { price } : {}) });
            if (!p?.success || p.offer?.slot == null) { r.why = "offer not placed: " + String(p?.message ?? "no answer").slice(0, 80); continue; }
            offer = p.offer;
        }
        r.slot = offer.slot;
        Object.defineProperty(r, "offer", { value: { slot: offer.slot, type: "sell", item: offer.item ?? item, quantity: offer.quantity, price: offer.price } }); // not part of the report
        placed.push(r);
    }
    // Only offers still in their slot are waited on: one that left it (collected elsewhere, replaced) will never finish here.
    const waiting = () => placed.some(r => { const o = live(r); return o && !o.finished; });
    for (let t = 0; t < waitTicks && waiting(); t += pollTicks) await sdk.client.actions.waitForTicks(pollTicks);
    for (const r of placed) {
        if (settled.has(r)) continue;
        const o = live(r);
        if (!o) { r.pending = false; r.why = "the offer left its slot without being collected here"; continue; }
        if (!o.finished) { r.pending = true; r.why = "offered " + o.quantity + " at " + o.price + "; not filled yet, left on the exchange"; continue; }
        await settle(r);
    }
    for (const r of out.results) { out.sold += r.sold; out.coins += r.coins; out.pending = out.pending || r.pending; }
    return out;
}

module.exports = { SLOTS, slotsFree, openSlots, offerAge, rememberOffers, roomFor, bidPrice, asksAfter, askOf, affordable, pendingFor, buy, askPrice, pendingSale, sell, sellAll };
