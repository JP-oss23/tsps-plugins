"use strict";

// How a character could get an item, and which way suits it. Pure: no gameplay, no SDK. Everything here is a candidate:
// no route is verified in game, stored prices are a snapshot, drop rates and shop prices are not in the sources.
const { items: elsewhere } = require("./AcquireData.LivingPlayer.js");
const { prices } = require("./Prices.LivingPlayer.js");

const priceOf = id => prices[id]?.[0] ?? null;
// The way to make an item comes from the knowledge package (its method catalogue) and is passed in as obtain(slug); without it there are no make routes.

const slug = name => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

// Every known way to get one item, unranked. Each route says what it needs and what is unknown about it. `guide`: the Exchange's guide
// price as the game shows it, for an item with no stored quote (they cover the gear ladders only).
function routes(id, name, obtain = () => [], guide = null) {
    const out = [];
    const price = priceOf(id);
    if (price !== null) out.push({ via: "ge", price, note: "stored quote; read the real price on the offer screen" });
    else if (guide > 0) out.push({ via: "ge", price: guide, guide: true, note: "guide price; read the real price on the offer screen" });
    const other = elsewhere[id];
    if (other?.s) out.push({ via: "shop", shops: other.s, keepers: other.k ?? [], more: other.sn ? other.sn - other.s.length : 0, note: "stock and price not in the sources" });
    for (const method of obtain(slug(name))) out.push({ via: "make", method: method.id, skill: method.skill, level: method.level, inputs: Object.keys(method.inputs), note: "proposed, not verified in game" });
    if (other?.d) out.push({ via: "drop", monsters: other.d, more: other.dn ? other.dn - other.d.length : 0, note: "drop rate not in the sources" });
    if (other?.sp) out.push({ via: "spawn", at: other.sp, note: "ground spawn: items respawn there; members spawns are marked" });
    return out;
}

// The route this character would pick, and why. persona: { thrift 0-100 (high = saves), patience 0-100 (high = will wait) }.
//   - a route the levels do not allow is set aside;
//   - a thrifty or patient character prefers making or shopping to paying the Exchange;
//   - an impatient spender pays the Exchange if the coins cover it;
//   - drops are the last resort: the rate is unknown, so the time is unknown.
// Returns { route, alternatives, reason } or { route: null, reason } when nothing is reachable.
function plan(id, name, { coins = 0, levels = {}, persona = {}, owned = false, obtain, guide = null } = {}) {
    if (owned) return { route: { via: "owned" }, alternatives: [], reason: "already held" };
    const thrift = persona.thrift ?? 50, patience = persona.patience ?? 50;
    const all = routes(id, name, obtain, guide).filter(r => r.via !== "make" || (levels[r.skill] ?? 1) >= r.level);
    const ge = all.find(r => r.via === "ge");
    const canPay = ge && ge.price <= coins;
    const frugal = thrift * 0.6 + patience * 0.4 >= 55;
    const order = frugal ? ["make", "shop", "spawn", "ge", "drop"] : ["ge", "shop", "make", "spawn", "drop"];
    // By the guide price alone: after what a shop or the ground gives, before a monster.
    const rank = r => (r.guide ? order.indexOf("drop") - 0.5 : order.indexOf(r.via));
    const ranked = [...all].sort((a, b) => rank(a) - rank(b));
    // The Exchange only counts when the coins cover it.
    const usable = ranked.filter(r => (r.via !== "ge" || canPay) && (r.via !== "shop" || coins > 0));
    const route = usable[0] ?? null;
    if (!route) return { route: null, alternatives: ranked, reason: ge ? "cannot afford " + ge.price + " and no other route is known" : "no known route" };
    const reason = route.via === "ge" ? "can pay the Exchange price" : frugal ? "prefers to make or shop for it rather than pay" : "no cheaper route reachable";
    return { route, alternatives: ranked.filter(r => r !== route), reason };
}

/** The same offer with the guide price of what it has no quote for (`guideOf(id)`: a price, or null for an item with no market). */
const guided = (acquire, guideOf) => ({ ...acquire, plan: (id, name, options = {}) => acquire.plan(id, name, { guide: guideOf(id), ...options }) });

module.exports = { routes, plan, slug, priceOf, guided };
