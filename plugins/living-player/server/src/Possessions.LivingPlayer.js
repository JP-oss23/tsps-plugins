"use strict";

// What a character owns and may spend, built only from what a player can see: worn items, the inventory, the bank when it was open
// (otherwise the last bank it saw), and the Grand Exchange when its offers are on screen. Pure: observations in, a summary out.
// "Unknown" is never "none": a bank that was never opened has contents of null, and spendable money then counts carried coins only.
//
// Inputs (all optional):
//   equipment, inventory   [{ id, name, amount|count }]  as sdk.getEquipment / sdk.getInventory
//   bankOpen, bank         whether the bank is open, and its items ([] while closed means unknown, [] while open means empty)
//   lastBank               { items: { name: count }, coins } from the account note, or null
//   ge                     sdk.getGEState(): { isOpen, collectionBoxOpen, offers: [{ slot, type, itemId, item, quantity, price, finished, collectable: [{ item, quantity }] }] } or null
//   reserved               [{ item, qty, reason }] from Supplies.reserve
const countOf = item => item.amount ?? item.count ?? 1;
const COINS = /^coins$/i;

function tally(items) {
    const out = new Map();
    for (const item of items ?? []) {
        if (!item?.name) continue;
        const key = String(item.name).toLowerCase();
        out.set(key, (out.get(key) ?? 0) + countOf(item));
    }
    return out;
}

// shared / lastShared: a Group Ironman's group storage, the group's shared bank (open: its items as the client was sent them; else the
// last seen). Its items are the group's, so they count as available to take, never as this account's own coins to spend.
function possessions({ equipment = [], inventory = [], bankOpen = false, bank = [], lastBank = null, ge = null, reserved = [], reserveCoins = 0,
    sharedOpen = false, shared = [], lastShared = null } = {}) {
    const worn = tally(equipment), carried = tally(inventory);
    // A closed bank reads as an empty list: that is unknown, not empty. Only an open bank tells the truth; otherwise use what was last seen.
    const banked = bankOpen ? tally(bank) : lastBank?.items ? new Map(Object.entries(lastBank.items)) : null;
    // A note from before the whole bank was kept (80 largest stacks at most) is only part of it: "partial" (looked in again, Banks.lookFirst).
    const bankSource = bankOpen ? "open" : lastBank?.items ? (lastBank.full ? "remembered" : "partial") : "unknown";
    const group = sharedOpen ? tally(shared) : lastShared?.items ? new Map(Object.entries(lastShared.items)) : null;
    // The Exchange's offers are only trusted while its screen is open (isOpen or the collection box); otherwise they are not visible.
    const geVisibleNow = Boolean(ge && (ge.isOpen || ge.collectionBoxOpen));
    const offers = geVisibleNow ? ge.offers ?? [] : null;
    const buys = (offers ?? []).filter(o => o.type === "buy"), sells = (offers ?? []).filter(o => o.type === "sell");
    // Coins in an unfinished buy offer are already spent; a finished one holds nothing but what its collectable list names. The client
    // does not say how much of an offer filled, so the full price is treated as locked until it finishes (the safe reading).
    const locked = buys.filter(o => !o.finished).reduce((sum, o) => sum + Math.max(0, (o.quantity ?? 0) * (o.price ?? 0)), 0);
    // Cancelled offers can look finished: only items the client lists as collectable count, never the offer's own quantity.
    const uncollected = (offers ?? []).flatMap(o => (o.collectable ?? []).filter(c => (c.quantity ?? c.count ?? c.amount ?? 0) > 0)
        .map(c => ({ name: c.item ?? c.name ?? o.item, count: c.quantity ?? c.count ?? c.amount })));
    const coinsCarried = carried.get("coins") ?? 0;
    const coinsBanked = banked ? (banked.get("coins") ?? 0) : null;
    const collectCoins = uncollected.filter(u => COINS.test(u.name)).reduce((n, u) => n + u.count, 0);
    const emergency = Math.max(0, reserveCoins);
    const spendable = Math.max(0, coinsCarried + (coinsBanked ?? 0) + collectCoins - emergency);
    const holds = name => {
        const key = String(name).toLowerCase();
        const have = (worn.get(key) ?? 0) + (carried.get(key) ?? 0);
        const stored = banked ? (banked.get(key) ?? 0) : null;
        const inGroup = group ? (group.get(key) ?? 0) : null;
        return { name: key, worn: worn.get(key) ?? 0, carried: carried.get(key) ?? 0, banked: stored, shared: inGroup, total: have + (stored ?? 0), known: banked !== null };
    };
    return {
        worn, carried, banked, bankSource, shared: group, sharedSource: sharedOpen ? "open" : lastShared?.items ? "remembered" : group === null ? "unknown" : "none", buyOffers: buys, sellOffers: sells, uncollected,
        geVisible: offers !== null,
        coins: { carried: coinsCarried, banked: coinsBanked, lockedInOffers: locked, uncollected: collectCoins, emergency, spendable, spendableIsExact: banked !== null },
        reserved,
        holds,
        // Has the character this item anywhere it can see: worn, carried, banked, or waiting to be collected?
        has: name => holds(name).total > 0 || uncollected.some(u => String(u.name).toLowerCase() === String(name).toLowerCase()),
        // Does it possibly have it in the unknown bank? Used before buying: do not rebuy a tool that may be banked.
        mayHave: name => holds(name).total > 0 || banked === null,
        // In the group's shared storage: the account can take it from there instead of buying.
        inShared: name => (group?.get(String(name).toLowerCase()) ?? 0) > 0,
    };
}

// Compact form kept in the account note: bank contents by name (coins included) so the next session knows what it saw. Only an open bank
// makes one: a closed bank read back from the note is no new look, and saving it again would call a part of the bank all of it.
function remember(poss, tick) {
    if (poss.bankSource !== "open") return null;
    const items = {};
    // The whole bank (owner, 2026-12-21: "bots should always roughly know their bank"): its 80 largest stacks left a quest bot's one Egg out.
    for (const [name, count] of [...poss.banked.entries()].sort((a, b) => b[1] - a[1])) items[name] = count;
    return { items, coins: poss.banked.get("coins") ?? 0, seen: tick ?? null, full: true };
}

// The group storage, kept the same way as the bank.
function rememberShared(poss, tick) {
    if (!poss.shared) return null;
    const items = {};
    for (const [name, count] of [...poss.shared.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80)) items[name] = count;
    return { items, seen: tick ?? null };
}

module.exports = { possessions, remember, rememberShared, tally, COINS };
