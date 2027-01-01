"use strict";

// The nearest of several places by the way there, not in a straight line: banks, shopkeepers, spots and the tile to stand on.
const Banks = require("./Banks.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const World = require("./World.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");

// Every keeper the map knows, nearest first: a far shop is only tried after the near ones.
// Keepers it learned do not help (closed, not stocked) are skipped until that expires; keepers that served it come first.
// The shore within 3 tiles of a water tile (a fishing spot): where one route that may end that far from it ends. Null if none. One search:
// a search for each tile round it froze a character for its whole run where no way existed, and every other one waiting for the
// planner behind it (new accounts at Al Kharid, 22 Dec: 26 of 40).
async function shoreBeside(plan, at, z) {
    if (typeof plan !== "function") return null;
    try {
        const r = await plan(at.x, at.y, z, { reach: 3 }), end = r?.result === "planned" ? routeEnd(r) : null;
        return end ? { x: end.x, y: end.y, z: end.z ?? z } : null;
    } catch { return null; }
}
// The first of a few fishing spots it can get to, by one search each (within 3 tiles: a spot is in the water): `{ spot, shore, gated, missed }`.
// `gated`: behind a requirement it lacks; `missed`: no way found, or none before the planner's limit (that search is not tried in vain).
async function reachableSpot(plan, spots, most = 3) {
    const out = { spot: null, shore: null, gated: [], missed: [] };
    for (const s of spots.slice(0, most)) {
        let r = null;
        try { r = await plan?.(s.x, s.y, s.z ?? 0, { reach: 3 }); if (r?.result === "no-route" && s.count > 1) r = await plan(s.x, s.y, s.z ?? 0, { reach: 6 }); } catch { r = null; }
        if (r?.result === "needs-requirements") { out.gated.push(s); continue; }
        if (r?.result === "no-route") { out.missed.push(s); continue; }
        const end = r?.result === "planned" ? routeEnd(r) : null;
        return { ...out, spot: s, shore: end ? { x: end.x, y: end.y, z: end.z ?? s.z ?? 0 } : null };
    }
    return out;
}
// Of a few candidates ({ x, y, z, d }), the one the travel planner reaches most simply: a route through a gate, ladder or boat counts
// as twice as far, one through a toll gate three times, and one through a toll it cannot pay not at all (Banks.routeCost). Without the
// planner, the first. Empty when none is reachable; `unsure` on the list when a search was cut short (its limit, the route budget, a
// planner error): then "none" is not known, and the caller must not remember it as unreachable.
async function byRoute(plan, candidates, coins) {
    if (typeof plan !== "function") return candidates;
    const scored = [], dropped = [];
    let unsure = false;
    for (const c of candidates) {
        // A route is at least half its straight-line distance (a diagonal step covers both axes): a keeper that far cannot beat a route
        // already planned, so it is not searched (seen live: by Lumbridge's store, a bot still searched a way to a desert shop
        // past Shantay Pass and a bot one in Morytania, 13-26 s each, needs-requirements).
        if (Number.isFinite(c.d) && scored.some(e => e && Number.isFinite(e.cost) && e.cost <= c.d / 2)) continue;
        let r = null;
        // reach 2: a banker or a furnace is not a tile one stands on; the route ends where a player stands to click it (SDK planTravel
        // reach, TSPS #8278). Without it each such search ran to its cap (seen live: five from Port Sarim, ~75 s).
        try { r = await plan(c.x, c.y, c.z ?? 0, REACH); } catch { r = null; }
        if (!r || (r.result !== "planned" && r.reason)) unsure = true;
        const e = r?.result !== "planned" ? null : { c, cost: Banks.routeCost(c.d ?? 0, r.legs, coins, r.cost) };
        scored.push(e);
        // Why it was left out, for the step's result (seen live: "no range or fire known nearby" with three ranges searched said nothing).
        if (!e || !Number.isFinite(e.cost)) dropped.push({ name: c.name, x: c.x, y: c.y, why: e ? "toll" : !r || r.reason === "search-limit" ? "cut short" : "no-route" + (r.reason ? " " + r.reason : "") });
    }
    const ranked = scored.filter(e => e && Number.isFinite(e.cost)).sort((a, b) => a.cost - b.cost).map(e => e.c);
    if (unsure) ranked.unsure = true;
    Object.defineProperty(ranked, "dropped", { value: dropped, enumerable: false });
    return ranked;
}
// The items to remember as unreachable (30 minutes, Life.unaffordable) after a keeper search found none: this one too, unless the
// search was cut short (byRoute `unsure`), which sets it aside for this decision only.
const unreachableToRemember = (known, item, reach) => reach?.unsure ? [...(known ?? [])] : [...(known ?? []), item];
const REACH = { reach: 2 }, NEXT_TO = { reach: 1 };
const DEADLY_BELOW = 50; // combat level: above it a walk is not checked for monsters on the way it never met (Danger.deadlyWay)
// Where a planned route ends (its last walk tile, or where its last transport lands).
const routeEnd = r => { const leg = r?.legs?.at?.(-1); return leg?.tiles?.at?.(-1) ?? leg?.arrive ?? null; };
// `blocked(tile)`: the map's collision (sdk.client.read.tileBlocked, static): a wall, a tree or a booth is never a route's end, and proving
// that with a search costs 11-27 s of ticks (seen live: a bot beside a tree, a bot at Al Kharid's booths), so it is skipped.
async function reachableNear(plan, tile, blocked = () => false, beside = false) {
    if (typeof plan !== "function") return tile;
    const z = tile.z ?? 0, ok = async t => { try { return (await plan(t.x, t.y, z))?.result === "planned"; } catch { return true; } };
    const asked = !blocked(tile);
    if (asked && await ok(tile)) return tile;
    // One search that ends within 4 tiles (planTravel reach, TSPS #8278), then, when there is one, a nearer end within 2, instead of a ring of up to 12 tiles around
    // it: where nothing near is reachable each ring tile was a whole search (seen live: a bot aimed behind Varrock East's
    // counter, 14 searches).
    // A thing it stands beside to use (`beside`: a bank booth or chest, not a banker behind one): the tile next to it first. Within 2 or 4 may be the
    // far side of a wall (seen live: Mage, a bot and LpAlkh 1998 came up Lumbridge Castle's north stairs and stopped on the
    // walkway behind the bank, three tiles from the booth: "I can't reach that!").
    // A blocked tile (a banker, a tree) is nearly always reached within 2: that one search answers. When the tile itself was open and had no
    // way there, the widest first: no way within 4 is no way within 2, and each such proof is a whole search the others wait behind.
    const within = async reach => { try { const r = await plan(tile.x, tile.y, z, { reach }), end = r?.result === "planned" ? routeEnd(r) : null; return end ? { ...tile, x: end.x, y: end.y, z: end.z ?? z } : null; } catch { return null; } };
    const next = beside ? await within(1) : null;
    if (next) return next;
    if (!asked) return await within(2) ?? await within(4) ?? tile;
    const wide = await within(4);
    return wide ? await within(2) ?? wide : tile;
}
// A shop that pays more (a fishing shop for the catch) is worth a walk only so far past the nearest general store, which buys
// anything: no more than WORTH_THE_WALK tiles further (seen live: with Port Sarim's Gerrant set aside, a bot searched routes
// to two desert fish shops, 17-19 s each, to sell 24 shrimps a store nearby took for 59 coins).
const WORTH_THE_WALK = 100;
// Shopping for better gear, as one thing it tried: a purchase that failed rests it (Places.avoid), and it goes and fights in what it has.
const GEAR_SHOPPING = { shop: Places.key("gear", 0, 0, "any shop"), ge: Places.key("gear", 0, 0, "the exchange") };
const worthTheWalk = (keepers, stores, here) => {
    const near = Math.min(...stores.map(a => Math.abs(a.x - here.x) + Math.abs(a.y - here.y)));
    return Number.isFinite(near) ? keepers.filter(k => k.d <= near + WORTH_THE_WALK) : keepers;
};
// The keepers it passed over for a general store, nearest first: tried after the general stores when they bought nothing (a general
// store pays nothing for a feather; seen live: Roofer carried 185 feathers, tried two general stores and went back to chickens).
const furtherKeepers = (all, near, limit = 2) => all.filter(k => !near.includes(k)).sort((a, b) => (a.d ?? 0) - (b.d ?? 0)).slice(0, limit);
const nearestByRoute = async (plan, candidates, coins) => (await byRoute(plan, candidates, coins))[0] ?? null;
// The bank to walk to: the nearest one this character may use that the travel planner can reach. Banks are what TSPS places and
// spawns (Banks.banksToTry: booths, chests, every NPC offering Bank, and with `kinds` "deposit" the deposit boxes), as a player knows
// them from the world map; a gated one (a quest's town) is one the planner cannot route to, and one that failed is remembered (Places).
// { x, y, z, name, kind, k } or null. `missed` collects the keys of banks with no way there at all (no-route, not a search limit), for
// the caller to note in Places, which is saved: the next search, also after a restart, skips them (seen live: a bot by the
// Lumbridge Swamp coal searched 13 s for the Tutorial Island bank again). The bank's 16x16 block is noted too: the island has several
// booths, and after one was noted a bot searched the next (3122,3124, 20 s).
const BANK_SEARCHES = 8, BANK_SEARCH_MS = 1500;
async function nearestBank(world, plan, here, { places = {}, now = 0, wilderness = false, radius = Infinity, coins, kinds = ["bank"], missed = [] } = {}) {
    const route = async (x, y, z, reach) => { try { return await plan(x, y, z, reach); } catch { return null; } };
    const canPlan = typeof plan === "function";
    // Banks up the stairs count too (Lumbridge Castle's is on floor 2): walks take stairs (walkTile). A climb counts as a little
    // further (PLANE_COST); a route through a gate, ladder or boat as further, one through a toll it cannot pay not at all (Banks.routeCost).
    const scored = [];
    // Five searches as a rule; with none of them a way there, up to BANK_SEARCHES in all (audit 2026-12-20: five gated banks hid a
    // reachable sixth and the character was called stranded). Candidates left unsearched are reported (`missed.more`), so the
    // caller knows "none found yet" from "there is none".
    let searched = 0, left = 0, noWay = 0, locks = null, locked = 0;
    const began = Date.now();
    for (const b of Banks.banksToTry({ world, here: World.surface(here), kinds, places, now, wilderness, radius, planes: true }).filter(b => !Places.avoid(places, Places.cutKey(b.x, b.y), now))) {
        if (!canPlan) { if (scored.length < 5) scored.push({ b, cost: b.d }); continue; }
        // Nearest first: once a planned bank costs no more than the next one's straight-line distance, no route to it can win (live
        // 2026-12-18: a bot by Lumbridge still searched 107 s for a way to the Tutorial Island bank). The straight line alone
        // (`flat`): the climb's weight in `d` is not a lower bound, and it hid a cheaper bank upstairs.
        if (scored.some(e => e && e.cost <= (b.flat ?? b.d))) break;
        // No way to any of them, as from an island or a cave whose nearest banks are other caves': each answers at once, so it goes on.
        const cutOff = searched > 0 && noWay === searched && Date.now() - began < BANK_SEARCH_MS;
        if (!cutOff && searched >= (scored.some(Boolean) ? 5 : BANK_SEARCHES)) { left++; continue; }
        searched++;
        // A booth or chest is used from the tile beside it: two tiles off may be over a wall (the Crafting Guild's, from outside).
        const r = await route(b.x, b.y, b.z, b.loc ? NEXT_TO : REACH);
        if (r?.result === "no-route" && !r.reason) noWay++;
        // The lock every way so far has in common (`locks`): underground, one on all of them is the way out itself (Legends' Quest's Ancient Gate).
        if (r?.result === "needs-requirements") { const mine = (r.needs ?? []).map(n => n.menu); locks = locks ? locks.filter(m => mine.includes(m)) : mine; locked++; }
        if (r?.result === "no-route" && !r.reason) missed.push(...(b.k ? [b.k] : []), Places.cutKey(b.x, b.y));
        // Past a requirement it does not meet: this bank is out (by its own key, floor and all), so the next search moves on.
        else if (r?.result === "needs-requirements" && b.k) missed.push(b.k);
        scored.push(r?.result !== "planned" ? null : { b, cost: Banks.routeCost(b.d, r.legs, coins, r.cost) });
    }
    if (left) missed.more = left;
    const best = scored.filter(e => e && Number.isFinite(e.cost)).sort((a, b) => a.cost - b.cost);
    // Not one it can reach: where it stands is closed off (a rooftop, a one-way dungeon), and says nothing about the banks (seen live:
    // each was remembered, and back outside there was "no bank known nearby" beside Lumbridge).
    // With banks left to search and any answer but "no way", those are kept, so that the next search goes on past them.
    if (!best[0]) {
        const shut = searched > 0 && (noWay === searched || World.underground(here) && locked > 1 && noWay + locked === searched && locks.length > 0);
        if (shut) delete missed.more;
        if (shut || !left) missed.length = 0;
        return null;
    }
    const { b } = best[0];
    return { x: b.x, y: b.y, z: b.z, name: b.name, kind: b.kind, k: b.k, ...(b.loc ? { loc: true } : {}) };
}
const WILD = Banks.WILD;
// `shop`: the shop itself, when it is that one it wants and not an item: two keepers may share a name (Varrock's Sarah has no farming shop).
const shopStands = (sdk, shop, here) => { try { return shop ? World.clusters(sdk, "shops", [shop.toLowerCase()], here) ?? [] : []; } catch { return []; } };
const keeperStands = (sdk, name, item, here, shop = null) => {
    const stands = shopStands(sdk, shop, here);
    return stands.length ? stands : World.stockists(sdk, item, here).get(name) ?? World.clusters(sdk, "names", [name], here) ?? [];
};
// Tiles from one place to another as the ground lies: a dungeon is drawn 6,400 tiles north of what is above it (World.surface).
const groundTiles = (a, b) => {
    const p = World.surface(a), q = World.surface(b);
    return Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + World.FLOOR_TILES * Math.abs((p.z ?? 0) - (q.z ?? 0));
};
// However far: nothing is unreachable unless the route planner says so (the owner, 2026-12-23), and callers ask it (byRoute). A limit of 400
// tiles stood here: Shantay's waterskins, 504 from the Grand Exchange, were "unreachable", and the bots hunted locust riders for one.
const EXCHANGE_AT = { x: 3164, y: 3487, z: 0 };
const nearestKeepers = (sdk, names, at, places = {}, now = 0, what = "", wilderness = true, here = World.surface(at), access = {}) => names.flatMap(keeper => keeperStands(sdk, keeper.toLowerCase(), what, here, access.shop)
    .map(at => ({ keeper, at, k: Places.key("shop", at.x, at.y, what), d: groundTiles(at, here) })))
    // Not a shop where something attacked it lately (Danger.dangerNear): it would only be driven off again.
    .filter(k => (wilderness || !WILD(sdk, k.at)) && !Places.avoid(places, k.k, now) && !Danger.dangerNear(places, k.at, Places, now))
    .filter(k => !Places.avoid(places, Places.keeperKey(k.keeper, k.at), now)) // it was not there lately, whatever it went for
    .filter(k => {
        if (Places.shopAllowed(places, k.at, sdk) && !Places.unsafeApproach(places, here, k.at, now)) return true;
        access.denied = true;
        return false;
    }).sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || a.d - b.d)
    // Two keepers of one shop (a shop keeper and an assistant a tile apart) are one shop: it is opened once (live: bud opened a Varrock shop twice).
    .filter((k, i, all) => !all.slice(0, i).some(o => Math.max(Math.abs(o.at.x - k.at.x), Math.abs(o.at.y - k.at.y)) <= 4 && (o.at.z ?? 0) === (k.at.z ?? 0))).slice(0, 4);
/** A tile as the map has it: in a private copy of a place, the tile it copies. */
const onMap = (sdk, t) => { if (!t) return null; try { return (t.x >= Questing.INSTANCE_X ? sdk.client.read.getTemplateTile?.(t.x, t.y, t.z ?? 0) : null) ?? t; } catch { return t; } };

module.exports = { shoreBeside, reachableSpot, byRoute, unreachableToRemember, reachableNear, worthTheWalk, furtherKeepers, nearestBank,
    nearestKeepers, onMap, groundTiles, EXCHANGE_AT, WILD, REACH, GEAR_SHOPPING, DEADLY_BELOW, nearestByRoute };
