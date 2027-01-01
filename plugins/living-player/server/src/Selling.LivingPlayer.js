"use strict";

// Selling as players do (owner, 2026-12-20: "will the bot check its bank before deciding to sell things? and stack things up etc rather
// than one thing at a time ... a normal player could do 2-3 activities, then sell"). Pure. What it has for sale is its stock: what it
// carries and what its bank holds, less what it keeps (Account.keeps). It lets the stock build up over activities and sells it in one
// trip to the Grand Exchange, every slot filled with its most valuable items, when the stock is worth its batch (between activities),
// or at once when it needs coins. How it sells is its own: a quick seller sells small batches well under the quote, a thrifty one holds
// out near the quote for a big batch. Never under its floor: not under what a general store would pay, nor far under the quote.

const lower = s => String(s ?? "").toLowerCase();
// A general store pays about 40% of an item's value (Wiki: General store); under that the Exchange is the worse place to sell it.
const STORE_SHARE = 0.4;
// The furthest under the quote it ever asks: a price a player would see as giving it away.
const MAX_UNDERCUT = 0.2;

/** Its selling style from its persona: `{ name, batch, undercut, waitTicks }` (batch: coins of stock it lets build up before a trip). */
function style(persona = {}) {
    const patience = persona.patience ?? 50, thrift = persona.thrift ?? 50;
    if (patience <= 30) return { name: "sells quickly", batch: 5000, undercut: 0.1, waitTicks: 30 };
    if (thrift >= 70) return { name: "holds out for a price", batch: 50000, undercut: 0.02, waitTicks: 150 };
    if (patience >= 70) return { name: "sells in big batches", batch: 50000, undercut: 0.05, waitTicks: 100 };
    return { name: "sells steadily", batch: 20000, undercut: 0.05, waitTicks: 60 };
}

/** The least it takes for one: what a general store pays, and no more than MAX_UNDERCUT under the quote. */
function floor({ quote = 0, value = 0 }) {
    return Math.max(1, Math.floor(value * STORE_SHARE), quote > 0 ? Math.floor(quote * (1 - MAX_UNDERCUT)) : 0);
}

/** What it asks for one: its style's cut under the quote, never under its floor. Null without a quote. */
function ask({ quote = 0, value = 0 }, st = style()) {
    if (!(quote > 0)) return null;
    return Math.max(floor({ quote, value }), Math.floor(quote * (1 - st.undercut)));
}

/**
 * Its stock for the Exchange: `items` [{ name, carried, banked }], less coins, what it keeps (`keep(name)`) and what it may not sell
 * (`skip(name)`: untradeable, refused lately); each priced (`priceOf(name)`: { quote, value }, null when it has no quote). An item the
 * Exchange would sell for less than a store pays is left for a store. Most valuable first: `[{ name, count, quote, value, worth }]`.
 */
/**
 * The least a stack must fetch to be worth an Exchange slot and the walk (owner, 2026-12-20: "they should only sell stuff over x value"):
 * 500 coins, or 1% of its coins when richer (at most 10,000); 100 when it needs coins now.
 */
function minWorth({ coins = 0, urgent = false } = {}) { return urgent ? 100 : Math.min(10000, Math.max(500, Math.round(coins * 0.01))); }
/** How many of each item a sale leaves in the bag: with `amounts` only that many are sold (a spare axe, not the one it works with). */
const keepBack = (step, countOf) => Object.fromEntries((step.items ?? []).map(n => [n, step.amounts?.[n] != null ? Math.max(0, countOf(n) - step.amounts[n]) : 0]));
/** What the sale did not get rid of: more left than it meant to keep. */
const unsold = (step, keep, countOf) => (step.items ?? []).filter(n => countOf(n) > (keep[n] ?? 0));
/** What fighting, casting and fishing use up: a stack takes one slot and fetches next to nothing, and it is wanted again. */
const USED_UP = /(?: rune| arrow| bolts|^fishing bait|^feather)$/i;

/**
 * Cheap duplicates for a shop (a general store buys anything): what it carries of items whose whole stack fetches less than `min`, keeping one
 * of each unless the bank holds one. Only once worth the walk: 6 or more to sell, or a bag of 22+ slots. `worth(name)`: one item's price.
 * `{ items, amounts, why }` or null.
 */
function junk({ carried = [], keep = () => false, worth = () => null, min = 500, bagUsed = 0 }) {
    const items = [], amounts = {};
    let total = 0;
    for (const i of carried) {
        // Coin pouches are opened, never sold (Inventory classes them as coins: a sale of one is refused and the step idles; live
        // 2026-12-20: Mid 5 and LpFight 2138 idled 100 steps on "nothing it may sell (Coin pouch)").
        if (/^coins$|^coin pouch$/i.test(i.name ?? "") || keep(i.name)) continue;
        if (USED_UP.test(i.name)) continue;
        const each = worth(i.name);
        if (!(each > 0) || i.carried * each >= min) continue;
        const sell = i.carried - ((i.banked ?? 0) > 0 ? 0 : 1);
        if (sell <= 0) continue;
        items.push(i.name); amounts[i.name] = sell; total += sell;
    }
    if (!items.length || (total < 6 && bagUsed < 22)) return null;
    return { items, amounts, why: "sells " + items.map(n => amounts[n] + " " + lower(n)).join(", ") + " to a shop (not worth an Exchange slot)" };
}
function stock({ items = [], keep = () => false, skip = () => false, priceOf = () => null, min = 0 }) {
    const out = [];
    for (const i of items) {
        const count = (i.carried ?? 0) + (i.banked ?? 0);
        if (count <= 0 || /^coins$/i.test(i.name ?? "") || keep(i.name) || skip(i.name)) continue;
        const p = priceOf(i.name);
        if (!(p?.quote > 0)) continue;
        if (p.quote * (1 - MAX_UNDERCUT) < (p.value ?? 0) * STORE_SHARE) continue;
        if (count * p.quote < min) continue;
        out.push({ name: i.name, count, quote: p.quote, value: p.value ?? 0, worth: count * p.quote });
    }
    return out.sort((a, b) => b.worth - a.worth);
}

/**
 * A selling trip, or null. Between activities (`between`) when the stock is worth its batch; at once when it needs `needCoins` and
 * the stock covers them (or is all it has). One trip fills the world's slots (`slots`: 3 free, 8 members) with the most valuable items.
 */
function trip({ stock: items = [], persona = {}, slots = 3, needCoins = 0, between = false }) {
    if (!items.length) return null;
    const st = style(persona);
    const total = items.reduce((t, s) => t + s.worth, 0);
    const urgent = needCoins > 0;
    if (!urgent && !(between && total >= st.batch)) return null;
    const chosen = items.slice(0, Math.max(1, slots));
    const asks = Object.fromEntries(chosen.map(s => [s.name, ask(s, st)]));
    const worth = chosen.reduce((t, s) => t + s.worth, 0);
    return {
        do: "ge-sell", items: chosen.map(s => s.name), asks, waitTicks: st.waitTicks, stockTrip: true, style: st.name,
        why: (urgent ? "needs " + needCoins + " coins: " : "its stock is worth " + total + ": ") + "sells " + chosen.map(s => s.count + " " + lower(s.name)).join(", ") + " (about " + worth + ") on the Grand Exchange, " + st.name,
    };
}

module.exports = { keepBack, unsold, STORE_SHARE, MAX_UNDERCUT, style, floor, ask, minWorth, junk, stock, trip };
