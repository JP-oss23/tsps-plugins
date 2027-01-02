"use strict";

// Which bank to walk to: what the map places that opens a bank (a booth or a chest: `world.sites`), every NPC that offers Bank
// (`world.npcsOffering("bank")`: bankers, the ghost banker, a bank crab...) and, for deposits, the deposit boxes; grouped into banks
// (one per counter) and ranked nearest first. TSPS defines all of it through the SDK (World.LivingPlayer.js). Whether it may use one
// (a quest's town, a members' area) is the travel planner's answer and the character's own memory (Places): a bank it could not reach
// or open is skipped for a while. Pure: the plugin checks the route.
const Places = require("./Places.LivingPlayer");

// The Wilderness: TSPS's own rule when the SDK offers it (sdk.client.queries.wildernessTile, a static rule over the map), asked through the character's own `sdk`, else
// its surface box and the same box under the ground (dungeons lie 6400 north of what is above them: Lava Maze Dungeon 3030,10270,
// Edgeville Dungeon past its gate), which the surface box alone called safe.
const boxed = at => at.x >= 2944 && at.x <= 3392 && ((at.y >= 3520 && at.y < 3980) || (at.y >= 3520 + 6400 && at.y < 3980 + 6400));
const WILD = (sdk, at) => {
    if (typeof sdk?.client?.queries?.wildernessTile === "function") { try { return sdk.client.queries.wildernessTile({ x: at.x, y: at.y, z: at.z ?? 0 }) === true; } catch { /* the box */ } }
    return boxed(at);
};
const PLANE_COST = 30; // a bank up the stairs is a little further than it looks
const SAME_BANK = 8;   // tiles: booths, chests and bankers this close are one bank
const BOOTHS = /^(Bank booth|Bank chest)$/i;
const BOXES = /^Bank Deposit Box$/i;

/**
 * The banks to try, nearest first: `[{ name, kind, x, y, z, d, k }]`.
 * kinds: which kinds serve (default "bank": a booth, chest or banker; "deposit": a deposit box, which only takes items).
 * wilderness: whether Wilderness banks count; planes: whether banks on another floor count.
 * places/now: a bank remembered as recently failing or unreliable is skipped until that expires (Places.avoid).
 */
function banksToTry({ world, here, kinds = ["bank"], wilderness = false, planes = false, places = {}, now = 0, radius = 400 }) {
    const z0 = here.z ?? 0;
    const found = [];
    if (kinds.includes("bank")) {
        // A site listed by a look the loc only takes by a varbit (sdk.client.read.objectSites `variant`: Lumbridge courtyard's Bush-or-Bank-chest,
        // 10586) is not a bank a player sees: skipped.
        for (const s of world.sites(BOOTHS, here, 60, { anyFloor: true }).filter(s => !s.variant)) found.push({ kind: "bank", name: s.name, x: s.x, y: s.y, z: s.z ?? 0, loc: true });
        for (const n of world.npcsOffering("bank", here) ?? []) found.push({ kind: "bank", name: n.name ?? "banker", x: n.x, y: n.y, z: n.z ?? 0 });
    }
    if (kinds.includes("deposit")) for (const s of world.sites(BOXES, here, 20, { anyFloor: true })) found.push({ kind: "deposit", name: s.name, x: s.x, y: s.y, z: s.z ?? 0, loc: true });
    const scored = found
        .filter(b => wilderness || !(world.wild ?? boxed)(b))
        .filter(b => planes || b.z === z0)
        // `flat`: the straight-line distance alone, a true lower bound on any route; `d` adds the climb's weight, for ordering only.
        .map(b => ({ ...b, flat: Math.max(Math.abs(b.x - here.x), Math.abs(b.y - here.y)) })).map(b => ({ ...b, d: b.flat + (b.z === z0 ? 0 : PLANE_COST) }))
        .filter(b => b.d <= radius)
        .sort((a, b) => a.d - b.d || a.name.localeCompare(b.name));
    // One entry per bank: the nearest booth, chest or banker of each counter.
    const banks = [];
    for (const b of scored) if (!banks.some(o => o.kind === b.kind && o.z === b.z && Math.max(Math.abs(o.x - b.x), Math.abs(o.y - b.y)) <= SAME_BANK)) banks.push(b);
    // Remembered by its floor too: two banks above one another (3202,3202 on two floors) are two banks, and one failing hid both.
    return banks.map(b => ({ ...b, k: Places.key("bank", b.x >> 3, b.y >> 3, b.kind + (b.z ? "@" + b.z : "")) })).filter(b => !Places.avoid(places, b.k, now));
}

// Gates that charge a toll the travel planner's table does not know (the SDK's transports list the Al Kharid gate as a plain
// "Open Gate"): the gate's tiles and the coins a player pays there. A player knows the toll from the guard who asks for it.
const TOLLS = [{ name: "Al Kharid gate", x1: 3267, x2: 3268, y1: 3227, y2: 3228, z: 0, coins: 10 }];
const tileOf = t => Array.isArray(t) ? { x: t[0], y: t[1], z: t[2] ?? 0 } : t ?? null;
const tollAt = t => { const at = tileOf(t); return at && TOLLS.find(g => at.x >= g.x1 && at.x <= g.x2 && at.y >= g.y1 && at.y <= g.y2 && (at.z ?? 0) === g.z) || null; };
// The tolls a planned route (planTravel legs) passes.
const tollsOn = legs => (legs ?? []).filter(l => l.kind === "transport").map(l => tollAt(l.transport?.from) ?? tollAt(l.transport?.to) ?? tollAt(l.arrive)).filter(Boolean);
// How far a place at distance d counts along this route: a transport (gate, ladder, boat) doubles it, a toll trebles it, and a
// toll the character cannot pay closes the route (Infinity). Coins unknown: as if it could pay.
// With the planner's own cost of the route (`planned`, planTravel's cost: the walk, doors and stairs on it) that cost is used instead: a
// shop door no longer doubles a short walk (seen live: bud walked 135 tiles to a Varrock weapon shop past the Lumbridge store,
// 74 tiles away, because the store's door "doubled" it).
function routeCost(d, legs, coins, planned) {
    const tolls = tollsOn(legs);
    if (coins !== undefined && coins !== null && tolls.some(t => coins < t.coins)) return Infinity;
    const base = Number.isFinite(planned) ? planned : (legs ?? []).some(l => l.kind === "transport") ? d * 2 : d;
    return tolls.length ? base * 3 : base;
}

// A character knows its bank roughly, as a player does (owner, 2026-12-21: "bots should always roughly know their bank or check it"):
// one that has never looked in it (a new or stocked account) looks first, whatever it meant to do, and the look is remembered (the
// bank step's snapshot). Not while something attacks it, not when the step opens a bank anyway or must not wait, and a look that
// failed is tried again only after LOOK_AGAIN_MS. Pure.
const LOOK_AGAIN_MS = 30 * 60_000;
const OPENS_OR_URGENT = new Set(["flee", "recover", "bank", "withdraw", "leave-scene"]);
function lookFirst({ step, bankSource, hasBank = true, attacked = false, now = 0, lastLook = null }) {
    if (!hasBank || (bankSource !== "unknown" && bankSource !== "partial") || attacked || !step || OPENS_OR_URGENT.has(step.do)) return null;
    if (lastLook != null && now - lastLook < LOOK_AGAIN_MS) return null;
    return { do: "bank", look: true, items: [], keepers: [], why: "looks in its bank first (it has never seen it), then " + (step.why ?? step.do) };
}

/** Whether a bank that did not open is passed over for the next one in the same step: up to three behind something it lacks, one it cannot reach. */
const BANKS_GATED = 3;
const tryAnother = ({ message, tries = 0 }) => (/ needs: /.test(String(message ?? "")) ? tries < BANKS_GATED : tries < 1 && /can't reach that|cannot reach that/i.test(String(message ?? "")));

module.exports = { tryAnother, banksToTry, routeCost, tollsOn, TOLLS, WILD, lookFirst, LOOK_AGAIN_MS };
