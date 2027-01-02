"use strict";

// Which gear a character can wield, read from the generated ladders (Gear.LivingPlayer.js). Pure: levels in, items out.
// A rung is a candidate by raw stat bonuses and skill requirements only: quests and DPS are not considered.
const { ladders, index: gearIndex, slots: SLOTS, skills: SKILLS } = require("./Gear.LivingPlayer.js");

const STYLES = ["melee", "ranged", "magic", "tank"];

function canWield(rung, levels) {
    return Object.entries(rung.req).every(([skill, level]) => (levels[skill] ?? 1) >= level);
}

// The best rung per slot the levels allow for one style: { slot: rung }. A style with no usable rung leaves its slot out.
function bestFor(levels, style) {
    if (!STYLES.includes(style)) throw new Error("unknown style " + style);
    const out = {};
    for (const [slot, styles] of Object.entries(ladders)) {
        const usable = (styles[style] ?? []).filter(r => canWield(r, levels));
        if (usable.length) out[slot] = usable[usable.length - 1];
    }
    return out;
}

// The next rung per slot the levels do not allow yet, with what is missing: the shopping and training list.
function upgrades(levels, style) {
    const have = bestFor(levels, style), out = [];
    for (const [slot, styles] of Object.entries(ladders)) {
        const next = (styles[style] ?? []).find(r => r.score > (have[slot]?.score ?? 0) && !canWield(r, levels));
        if (next) out.push({ slot, item: next, missing: Object.entries(next.req).filter(([s, l]) => (levels[s] ?? 1) < l).map(([skill, level]) => ({ skill, level })) });
    }
    return out;
}

module.exports = { bestFor, upgrades, canWield, STYLES };

// Every combat item the research knows, by id: { slot, melee, ranged, magic, tank, req }. Built once. This recognises what a
// character already owns even when the ladders (best-first candidates) left that item off.
const rated = new Map(gearIndex.map(([id, slot, melee, ranged, magic, tank, ...req]) => {
    const needs = {};
    for (let i = 0; i < req.length; i += 2) needs[SKILLS[req[i]]] = req[i + 1];
    return [id, { slot: SLOTS[slot], melee, ranged, magic, tank, req: needs }];
}));
const rate = id => rated.get(id) ?? null;

// Slots an item occupies: a two-handed weapon takes the weapon and shield slots, so those cannot be bought together.
const CLAIMS = { "2h": ["2h", "weapon", "shield"], weapon: ["weapon", "2h"], shield: ["shield", "2h"] };
const claims = slot => CLAIMS[slot] ?? [slot];

// What the wallet can fund as ONE budget, not slot by slot. A reserve is kept for food, transport and supplies (proposal: the larger of
// 2,000 coins and 20% of the wallet). Upgrades are then bought best gain per coin first, one per slot, never a two-hander together with a
// weapon or shield. Coins left over upgrade the chosen items where that is the best remaining gain per extra coin.
function fund(options, current, spendable) {
    const chosen = new Map(); // slot -> option
    const blocked = slot => [...chosen.keys()].some(c => claims(c).includes(slot));
    let left = spendable;
    for (;;) {
        let best = null;
        for (const [slot, list] of options) {
            if (chosen.has(slot) || blocked(slot)) continue;
            for (const o of list) {
                if (o.price > left) continue;
                const ratio = (o.score - current(slot)) / o.price;
                if (!best || ratio > best.ratio) best = { slot, o, ratio };
            }
        }
        if (!best) break;
        chosen.set(best.slot, best.o);
        left -= best.o.price;
    }
    for (;;) { // spend what is left on the best step up within a chosen slot
        let best = null;
        for (const [slot, was] of chosen) {
            for (const o of options.get(slot)) {
                const extra = o.price - was.price;
                if (o.score <= was.score || extra <= 0 || extra > left) continue;
                const ratio = (o.score - was.score) / extra;
                if (!best || ratio > best.ratio) best = { slot, o, extra, ratio };
            }
        }
        if (!best) break;
        chosen.set(best.slot, best.o);
        left -= best.extra;
    }
    return chosen;
}

// For one style: per slot what is held, what the budget buys, and what stays out of reach.
//   have      the best qualified item already worn or carried ({ id, name, score }), by the research's stats, ladder or not
//   buy       the item the shared budget funds for this slot ({ id, name, price })
//   deferred  affordable on its own but not funded once the reserve and the other purchases are counted
//   dream     a better qualified ladder item the budget does not reach, tier "aspirational" or "unpriced" (no stored price)
// Returns { slots, budget: { coins, reserve, spent, left, purchases, saveFor } }. owned is [{ id, name }]; coins is what is held (the
// bank and open Exchange offers are not counted yet). priceOf(id) is the economy package's price lookup, passed in: without it every item is
// unpriced and nothing is bought. Prices are stored quotes: read the real price in the game before paying; a
// missing price is unknown, never zero.
function shopping(levels, style, { owned = [], coins = 0, reserve, priceOf = () => null } = {}) {
    const keep = reserve ?? Math.min(coins, Math.max(2000, Math.floor(coins * 0.2)));
    const slots = new Set([...Object.keys(ladders), ...owned.map(o => rate(o.id)?.slot).filter(Boolean)]);
    const out = {}, options = new Map(), haveScore = {}, better = {};
    for (const slot of slots) {
        let have = null;
        for (const o of owned) {
            const r = rate(o.id);
            if (!r || r.slot !== slot || !Object.entries(r.req).every(([skill, level]) => (levels[skill] ?? 1) >= level)) continue;
            if (!have || r[style] > have.score) have = { id: o.id, name: o.name, score: r[style] };
        }
        haveScore[slot] = have?.score ?? 0;
        out[slot] = { have };
        better[slot] = (ladders[slot]?.[style] ?? []).filter(r => canWield(r, levels) && r.score > haveScore[slot]);
        options.set(slot, better[slot].filter(r => priceOf(r.id) !== null).map(r => ({ id: r.id, name: r.name, score: r.score, price: priceOf(r.id) })));
    }
    const spendable = Math.max(0, coins - keep);
    const chosen = fund(options, slot => haveScore[slot], spendable);
    const purchases = [];
    for (const [slot, o] of chosen) {
        out[slot].buy = { id: o.id, name: o.name, price: o.price };
        purchases.push({ slot, name: o.name, price: o.price, gain: Math.round((o.score - haveScore[slot]) * 10) / 10 });
    }
    const spent = purchases.reduce((sum, p) => sum + p.price, 0);
    const left = coins - spent;
    for (const slot of slots) {
        const alone = options.get(slot).filter(o => o.price <= coins);
        const top = alone[alone.length - 1];
        if (top && !out[slot].buy) out[slot].deferred = { id: top.id, name: top.name, price: top.price };
        const bestRung = better[slot][better[slot].length - 1];
        const reached = out[slot].buy ? chosen.get(slot).score : haveScore[slot];
        if (bestRung && bestRung.score > reached) out[slot].dream = { id: bestRung.id, name: bestRung.name, price: priceOf(bestRung.id), tier: priceOf(bestRung.id) === null ? "unpriced" : "aspirational" };
    }
    // Save toward the priced dream with the best gain per coin: what is still needed after the coins left once the reserve is kept aside.
    let saveFor = null;
    for (const slot of slots) {
        const d = out[slot].dream;
        if (!d || d.price === null || d.price <= Math.max(0, left - keep)) continue;
        const gain = (better[slot].find(r => r.id === d.id)?.score ?? 0) - haveScore[slot];
        const ratio = gain / d.price;
        if (!saveFor || ratio > saveFor.ratio) saveFor = { slot, name: d.name, price: d.price, needed: d.price - Math.max(0, left - keep), ratio };
    }
    if (saveFor) delete saveFor.ratio;
    return { slots: out, budget: { coins, reserve: keep, spent, left, purchases, saveFor } };
}

module.exports = { bestFor, upgrades, canWield, shopping, rate, STYLES };
