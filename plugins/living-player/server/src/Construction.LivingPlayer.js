"use strict";

// Construction in its own house, as a player trains it (Wiki, Construction training): a hammer, a saw, planks and nails in the bag,
// in through the house portal in building mode, Build a piece on its space, Remove it, Build again until the planks run out, out by
// the portal, bank, again. Pure, like Farming: the furniture, its spaces and menu rows are the SDK's rows (read.skillMethods
// at.spaces), the portals are the cache's (World.housePortals), and the house is its own memory (`house`: owned, the town, the rooms
// it built), learned from what the game says (heard). The plugin's `construct` step does the clicks (sdk.client.actions.buildFurniture,
// removeFurniture) and is judged by Construction XP. Nothing here names a piece or a place.
const { toolStep } = require("./Life.LivingPlayer");
const Account = require("./Account.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const carried = (poss, t) => poss.holds?.(t)?.carried ?? (poss.has(t) ? 1 : 0);
const banked = (poss, t) => poss.holds?.(t)?.banked ?? 0;
const sum = (names, f) => names.reduce((t, n) => t + f(n), 0);
const namesOf = input => input.any ?? [input.name];

// A bought house has a garden and a parlour (TSPS StorageState createDefaultHouseSave; Wiki, Player-owned house).
const FIRST_ROOMS = ["garden", "parlour"];
const takeCoins = n => ({ do: "withdraw", from: "bank", items: ["Coins"], amounts: { Coins: n }, forMethod: "construction" });
const HOUSE_PRICE = 1000;
// Slots for materials: the bag without its hammer, its saw and a pouch of coins.
const LOAD = 25;
// House instances stand far east of the map (TSPS PlayerHouseInstance allocation): a tile there is inside a house.
const inHouse = here => (here?.x ?? 0) >= 6400;

/** Whether a method row is furniture this executor builds (Registry's `build` row): a house piece with a space to build it on. */
const isFurniture = m => m.skill === "construction" && m.kind === "make" && m.at?.house === true && (m.at?.spaces ?? []).length > 0 && (m.inputs ?? []).length > 0;
/** A room row (kind "room": its coins, `at.room`) and a sawmill plank row (an operator's Buy-plank): Registry's room and sawmill rows. */
const isRoom = m => m.skill === "construction" && m.kind === "room" && Number.isInteger(m.at?.room?.id);
const isSawmill = m => m.kind === "make" && m.at?.option === "Buy-plank" && (m.at?.npcs ?? []).length > 0 && (m.outputs ?? []).length === 1;
const methodsOf = registry => registry.methods.filter(m => m.skill === "construction" && m.stage === "executable" && m.capability === "build");

/** Its house as the game told it: "You do not own a house" (TSPS House ownsAHouse), the estate agent's "Go through the <town> house portal". */
function heard(house = {}, lines = []) {
    let out = { ...house };
    for (const line of lines) {
        if (/you do not own a house/i.test(line)) out = { ...out, owned: false };
        const bought = /go through the (.+?) house portal/i.exec(line);
        if (bought) out = { ...out, owned: true, town: bought[1] };
    }
    return out;
}

// The house's place as the game sends it to the client (varbit POH_HOUSE_LOCATION): 0 none, else the town's number.
const HOUSE_VARBIT = 2187;
const TOWN_OF = { 1: "Rimmington", 2: "Taverley", 3: "Pollnivneach", 4: "Rellekka", 5: "Brimhaven", 6: "Yanille", 8: "Hosidius", 9: "Prifddinas", 13: "Aldarin" };

/** Its house by the place the game sent (`varbit`; undefined: not read). A house it was told it bought stands until the place comes. */
function knownHouse(house = {}, varbit) {
    if (!Number.isInteger(varbit)) return house;
    if (varbit === 0) return house.owned === true ? house : { ...house, owned: false };
    return { ...house, owned: true, ...(TOWN_OF[varbit] ? { town: TOWN_OF[varbit] } : {}) };
}

/** Its house after a step: what the game said (heard), a room it built (its own now), a room the game refused at this level (not tried again until it levels). */
function houseAfter(house = {}, result = {}, lines = [], level = null) {
    let out = heard(house, lines);
    if (result?.roomBuilt) { out = { ...out, rooms: [...new Set([...(out.rooms ?? []), result.roomBuilt])] }; delete out.roomRefused; }
    if (result?.stairsBuilt) out = { ...out, stairs: [...new Set([...(out.stairs ?? []), result.stairsBuilt])] };
    if (result?.stairsGone) out = { ...out, stairs: (out.stairs ?? []).filter(n => n !== result.stairsGone) };
    if (result?.roomRefused) out = { ...out, roomRefused: { level: level ?? 1, why: result.roomRefused } };
    return out;
}

/** The house portal it enters by: its town's (the cache's poh_<town>_portal), else the nearest. */
function portalFor(world, house, here) {
    const all = world.housePortals?.() ?? [];
    const town = lower(house.town).slice(0, 5);
    const near = p => Math.max(Math.abs(p.x - here.x), Math.abs(p.y - here.y));
    return (town && all.find(p => lower(p.town).startsWith(town))) || [...all].sort((a, b) => near(a) - near(b))[0] || null;
}

/** How many of a row's builds its bag holds (nails: any nails). */
const setsHeld = (poss, row) => Math.min(...row.inputs.map(i => Math.floor(sum(namesOf(i), n => carried(poss, n)) / i.count)));
const setsBanked = (poss, row) => Math.min(...row.inputs.map(i => Math.floor(sum(namesOf(i), n => carried(poss, n) + banked(poss, n)) / i.count)));

/** A piece with the ones it is made from (`at.upgrades`), first to last: their materials are its too. Null when one of them is no row. */
function withFirst(rows, row) {
    const first = [];
    for (let key = row.at.upgrades; key; key = first[0].at.upgrades) {
        const before = rows.find(r => r.at?.furniture === key);
        if (!before || first.includes(before)) return null;
        first.unshift(before);
    }
    const inputs = [];
    for (const i of [...first, row].flatMap(r => r.inputs)) {
        const same = inputs.find(each => each.name === i.name);
        if (same) same.count += i.count; else inputs.push({ ...i });
    }
    return { ...row, inputs, first: first.map(r => ({ name: r.name, spaces: r.at.spaces })) };
}

/** One piece built, from the first of its chain: each next one is the standing piece's Upgrade (sdk.client.actions.buildFurniture). */
async function buildPiece({ actions, step, sdk = null, timeoutTicks = 20 }) {
    const exactly = n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    let r = null, begun = null; // the space it began on: an upgrade answers with the piece as its space
    for (const piece of [...(step.first ?? []), { spaces: step.spaces }]) {
        const spaces = piece.spaces ?? [];
        if (r) r = await actions.buildFurniture(r.built, (spaces.find(s => lower(s.name) === lower(begun)) ?? spaces[0]).slot, { option: "Upgrade", timeoutTicks });
        else for (const s of spaces) {
            r = await actions.buildFurniture(exactly(s.name), s.slot, { timeoutTicks });
            // Two spaces of one name in a room may take different things (a skill hall's Armour spaces): one of each other kind.
            for (const asked = new Set([r?.space?.id]); r?.success === false && r.reason === "not_built" && sdk;) {
                const other = (sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? []).find(l => lower(l.name) === lower(s.name) && !asked.has(l.id) && (l.options ?? []).includes("Build"));
                if (!other) break;
                asked.add(other.id);
                await actions.dismissBlockingUI?.();
                r = await actions.buildFurniture(other, s.slot, { timeoutTicks });
            }
            if (r?.success !== false || r?.reason !== "no_space") break;
        }
        if (!r || r.success === false) return r;
        begun ??= r.space?.name;
    }
    return r;
}

/**
 * The piece in the way when every space is taken: its own, one it is made from, or another that goes there; by its whole name, else by the
 * last word alone (each of the oubliette's three ladders is a plain "Ladder" in the game). `other`: not one of its own making.
 */
function standing(step, locs = []) {
    const own = [step.method, ...(step.first ?? []).map(p => p.name)], out = locs.filter(l => (l.options ?? []).includes("Remove")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    for (const called of [n => lower(n), n => lower(n).split(" ").pop()]) for (const name of [...own, ...(step.others ?? [])]) {
        const loc = name && out.find(l => lower(l.name) === called(name));
        if (loc) return { loc, other: called(name) !== lower(name) ? (step.others ?? []).length > 0 : !own.includes(name) };
    }
    return null;
}

/**
 * A room asked for that stands in the house already (built before its memory began): a space of the piece it is for is in sight, which its
 * other rooms do not have. The garden's centrepiece is no sign: the first garden's holds the exit portal.
 */
const roomStands = (step, locs = []) => (step.spaces ?? []).some(n => typeof n === "string" && !/^centrepiece space$/i.test(n) && locs.some(l => lower(l.name) === lower(n)));

// The floor below (Wiki, Dungeon and Oubliette): what stands above it, the way down built there, the first room under that and the piece that
// room gets with it. Every other room below opens off the stairs room's doorways.
const BELOW = {
    dungeon: { above: "garden", way: "Dungeon entrance", under: "dungeon stairs", landing: "Oak staircase", options: ["Enter"] },
    oubliette: { above: "throne room", way: "Oak trapdoor", under: "oubliette", landing: "Oak ladder", options: ["Go-down", "Open"] },
};
const belowFor = room => (lower(room) === "oubliette" ? BELOW.oubliette : BELOW.dungeon);
const downBy = b => ({ piece: b.way, options: b.options });
const floorOf = sdk => sdk.client.read.location(sdk.client.read.self())?.z ?? 1; // 0 is the floor below, 1 the ground
const FLOOR_TRIES = 6;

/** Down the way in its house, its trapdoor opened first. `dig`: the room it leads to is built when there is none. "ok", or why not. */
async function goDown({ sdk, actions, down, dig = false }) {
    for (let n = 0; n < FLOOR_TRIES && floorOf(sdk) > 0; n++) {
        const way = (sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? []).find(l => lower(l.name) === lower(down.piece));
        if (!way) return "no " + down.piece + " in the house";
        const option = down.options.find(o => (way.options ?? []).includes(o));
        if (!option) return "no way down the " + down.piece;
        await actions.interactLoc(way, option, { timeoutTicks: 30 });
        for (let t = 0; t < 4 && floorOf(sdk) > 0 && !sdk.client.read.getDialog?.(); t++) await sdk.client.actions.waitForTicks(1);
        if (floorOf(sdk) > 0 && sdk.client.read.getDialog?.()) {
            if (!dig) { await actions.navigateDialog(["No"], { timeoutTicks: 5 }); return "nothing below"; }
            await actions.navigateDialog(["Yes"], { timeoutTicks: 10 });
            await sdk.client.actions.waitForTicks(3);
        }
    }
    return floorOf(sdk) === 0 ? "ok" : "did not get down the " + down.piece;
}
/** Up from the floor below, by the staircase or ladder there: the exit portal is on the ground. */
async function goUp({ sdk, actions }) {
    for (let n = 0; n < FLOOR_TRIES && floorOf(sdk) === 0; n++) {
        const up = l => (l.options ?? []).find(o => /^climb(-up)?$/i.test(o ?? "")), way = (sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? []).find(up);
        if (!way) return "no way up";
        await actions.interactLoc(way, up(way), { timeoutTicks: 30 });
        for (let t = 0; t < 4 && floorOf(sdk) === 0; t++) await sdk.client.actions.waitForTicks(1);
    }
    return floorOf(sdk) > 0 ? "ok" : "still below";
}

function next({ world, registry, pin = null, level = 1, levels = null, poss, persona, acquire, obtain, here, places = {}, now = 0, policy = null, house = {}, gather = null }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (rules.trains && !rules.trains("construction", level)) return { do: "idle", why: "a " + rules.build + " build does not train construction" };
    const all = methodsOf(registry);
    if (!all.length) return { do: "idle", why: "no furniture this package can build" };
    const rows = world.methods?.("construction") ?? [];
    // A second skill it lacks (the barrels' Cooking, the rune cases' Runecraft).
    const short = m => Object.entries(m.method.skills ?? {}).filter(([s, n]) => levels && (levels[lower(s)] ?? 1) < n).map(([s, n]) => s + " " + n)[0] ?? null;
    const rooms = new Set([...FIRST_ROOMS, ...(house.rooms ?? [])].map(lower));
    const coins = { carried: poss.coins?.carried ?? 0, all: (poss.coins?.carried ?? 0) + (poss.coins?.banked ?? 0) };
    // A room it could add now: at its level, above ground, paid for (Wiki, Rooms); not after the game refused one at this level.
    const refused = house.roomRefused && house.roomRefused.level >= level;
    const roomRow = name => refused ? null : rows.find(r => r.kind === "room" && lower(r.name) === lower(name) && !r.at?.basement && (r.level ?? 1) <= level && (r.inputs?.[0]?.count ?? 0) <= coins.all);
    // One below the house: every part of the way there at its level and the dearest part paid for (roomBelow).
    const rowNamed = (kind, name) => rows.find(r => r.kind === kind && lower(r.name) === lower(name));
    const partsBelow = name => { const b = belowFor(name); return [rowNamed("room", b.above), rowNamed("make", b.way), rowNamed("room", b.under), rowNamed("make", b.landing), rowNamed("room", name)]; };
    const priceOf = r => (r?.kind === "room" ? r.inputs?.[0]?.count ?? 0 : 0);
    const roomBelow = name => { if (refused) return null; const parts = partsBelow(name); return rowNamed("room", name)?.at?.basement && parts.every(p => p && (p.level ?? 1) <= level) && Math.max(...parts.map(priceOf)) <= coins.all ? parts.at(-1) : null; };
    // The first garden's centrepiece is the exit portal: another garden for one of its own.
    const added = new Set((house.rooms ?? []).map(lower));
    const spacesIn = row => row.at.spaces.filter(s => (s.rooms ?? []).some(r => (/^centrepiece space$/i.test(s.name) ? added : rooms).has(lower(r))));
    const roomFor = (row, of) => row.at.spaces.flatMap(s => s.rooms ?? []).map(of).filter(Boolean).sort((a, b) => a.inputs[0].count - b.inputs[0].count)[0] ?? null;
    const newRoomFor = row => spacesIn(row).length ? null : roomFor(row, roomRow) ?? roomFor(row, roomBelow);
    let usable = all.filter(m => m.level <= level && !short(m) && withFirst(rows, m.method) && (spacesIn(m.method).length || newRoomFor(m.method)));
    // No house: one is bought from an estate agent. Null when it has one, or does not know yet.
    const buyHouse = () => {
        if (house.owned !== false) return null;
        if (coins.all < HOUSE_PRICE) return { do: "idle", blocked: "house", why: "no house, and a house costs 1,000 coins (it has " + coins.all + ")" };
        if (coins.carried < HOUSE_PRICE && rules.bank !== false) return takeCoins(HOUSE_PRICE - coins.carried);
        const agent = world.npcsNamed?.(["Estate agent"], here)?.[0];
        if (!agent) return { do: "idle", blocked: "house", why: "no house, and no estate agent known" };
        return { do: "construct", action: "buy-house", skill: "construction", npcs: ["Estate agent"], price: HOUSE_PRICE, area: { name: "Estate agent", x: agent.x, y: agent.y, z: agent.z ?? 0 } };
    };
    // A room added to its house, for `what`.
    const spacesOf = (room, what) => { const row = rows.find(r => r.kind === "make" && lower(r.name) === lower(what)); return (row?.at?.spaces ?? []).filter(s => (s.rooms ?? []).some(r => lower(r) === lower(room.name))).map(s => s.name); };
    const addRoom = (room, what, portal) => {
        if (room.at?.basement) { const first = wayBelow(room, what, portal); if (first) return first; }
        const cost = room.inputs[0].count;
        if (coins.carried < cost) return rules.bank !== false && coins.all >= cost ? takeCoins(cost - coins.carried) : { do: "idle", why: "a " + room.name + " costs " + cost + " coins" };
        if (!portal && !inHouse(here)) return { do: "idle", why: "no house portal known" };
        return { do: "construct", action: "build-room", skill: "construction", method: what, room: { id: room.at.room.id, key: room.at.room.key, name: room.name }, spaces: spacesOf(room, what), cost, portal, ...(room.at?.basement ? { down: downBy(belowFor(room.name)) } : {}),
            area: portal ? { name: "house portal", x: portal.x, y: portal.y, z: portal.z ?? 0 } : null, why: "a " + room.name + " for " + what };
    };
    const entryOf = p => (p ? { name: "house portal", x: p.x, y: p.y, z: p.z ?? 0 } : null);
    // What is still to build before a room below can be: the room above, the way down in it, the first room under that. Null when all stand.
    function wayBelow(room, what, portal) {
        const b = belowFor(room.name), [above, way, under, landing] = partsBelow(room.name), first = { ...room, name: under.name, at: under.at };
        if (!added.has(lower(b.above))) return addRoom(above, what, portal);
        if (!(house.stairs ?? []).includes(b.way)) {
            const got = setsHeld(poss, way) < 1 || (way.tools ?? []).some(g => !g.some(t => atHand(poss, t))) ? materials(way, 1) : null;
            return got ?? { do: "construct", action: "build-stairs", skill: "construction", method: way.name, sets: 1, spaces: way.at.spaces.filter(s => (s.rooms ?? []).some(r => lower(r) === b.above)).map(s => ({ name: s.name, slot: s.slot })),
                inputs: way.inputs, first: [], portal, area: entryOf(portal), why: "a " + way.name + " for " + what };
        }
        if (added.has(lower(b.under))) return null;
        const cost = priceOf(under), got = setsHeld(poss, landing) < 1 ? materials(landing, 1) : null;
        if (got) return got;
        if (coins.carried < cost) return rules.bank !== false && coins.all >= cost ? takeCoins(cost - coins.carried) : { do: "idle", why: "a " + under.name + " costs " + cost + " coins" };
        return { do: "construct", action: "dig", skill: "construction", method: what, room: { id: first.at.room.id, key: first.at.room.key, name: under.name }, cost, down: downBy(b), portal, area: entryOf(portal), why: "a " + under.name + " for " + what };
    }
    // The tools and one set of what a row is built from: what it still lacks, got as anything else is. Null when it carries all of it.
    function materials(row, most = Infinity) {
        for (const group of row.tools ?? []) {
            if (group.some(t => atHand(poss, t))) continue;
            const tool = group.find(t => banked(poss, t) > 0) ?? group[0];
            if (rules.bank !== false && banked(poss, tool) > 0) return { do: "withdraw", from: "bank", items: [tool], forMethod: "construction" };
            return toolStep({ tool, id: world.itemId?.(tool), forMethod: "construction", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain a " + tool };
        }
        if (setsHeld(poss, row) >= 1) return null;
        // All of it in one trip, as many whole pieces' worth as the bag takes (nails stack).
        const slots = row.inputs.filter(i => !i.any).reduce((n, i) => n + i.count, 0);
        const sets = Math.max(1, Math.min(most, setsBanked(poss, row), Math.floor(LOAD / Math.max(1, slots))));
        if (rules.bank !== false && setsBanked(poss, row) >= 1) {
            const amounts = {};
            for (const input of row.inputs) {
                let short = input.count * sets - sum(namesOf(input), n => carried(poss, n));
                for (const n of namesOf(input)) { const take = Math.min(short, banked(poss, n)); if (take > 0) { amounts[n] = take; short -= take; } }
            }
            if (Object.keys(amounts).length) return { do: "withdraw", from: "bank", items: Object.keys(amounts), amounts, forMethod: "construction" };
        }
        for (const input of row.inputs) {
            const names = namesOf(input);
            if (sum(names, n => carried(poss, n)) >= input.count) continue;
            const inBank = names.find(n => banked(poss, n) > 0);
            if (rules.bank !== false && inBank && sum(names, n => carried(poss, n) + banked(poss, n)) >= input.count) return { do: "withdraw", from: "bank", items: [inBank], amounts: { [inBank]: input.count - sum(names, n => carried(poss, n)) }, forMethod: "construction" };
            return sawmillStep({ world, rows, plank: input.name, want: input.count, poss, rules, here, gather })
                ?? toolStep({ tool: input.name, id: world.itemId?.(input.name), amount: input.count * 5, forMethod: "construction", poss, rules, acquire, persona, obtain, places, now, here })
                ?? { do: "idle", why: "no " + input.name + " and no way found to get " + input.count };
        }
        return null;
    }
    // A plank or a room asked for by name is done for itself.
    const named = pin ? rows.find(r => lower(r.name) === lower(pin) && (isSawmill(r) || isRoom(r))) : null;
    if (named && (named.level ?? 1) > level) return { do: "idle", blocked: "level", why: "needs construction " + named.level + " for " + pin };
    if (named && isRoom(named) && named.at.basement && missingFor({ at: { spaces: [{ rooms: [named.name] }] } })) return { do: "idle", blocked: "level", why: missingFor({ at: { spaces: [{ rooms: [named.name] }] } }) };
    if (named && isRoom(named)) return buyHouse() ?? addRoom(named, named.name, portalFor(world, house, here));
    if (named) {
        const log = named.inputs.find(i => !/^coins$/i.test(i.name));
        return sawmillStep({ world, rows, plank: named.outputs[0], want: Math.max(1, carried(poss, log.name)), poss, rules, here, gather }) ?? { do: "idle", why: "no " + log.name + " or coins to saw a " + named.name };
    }
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no furniture called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs construction " + exact.level + " for " + pin };
        if (short(exact)) return { do: "idle", blocked: "level", why: "needs " + short(exact) + " for " + pin };
        if (!withFirst(rows, exact.method)) return { do: "idle", gone: true, why: pin + " is made from a piece the catalogue does not have" };
        if (!spacesIn(exact.method).length && !newRoomFor(exact.method)) return { do: "idle", blocked: "room", why: missingFor(exact.method) ?? "its house has no room with a space for " + pin + ", and none it can add" };
        usable = [exact];
    }
    // Its level is short for a part of the way below.
    function missingFor(row) {
        const deep = (row.at.spaces ?? []).flatMap(s => s.rooms ?? []).find(n => rowNamed("room", n)?.at?.basement), part = deep && partsBelow(deep).find(p => (p?.level ?? 1) > level);
        return part ? "needs construction " + part.level + " for a " + part.name + ", the way to " + deep : null;
    }
    if (!usable.length) return { do: "idle", why: "no furniture its level builds in the rooms it has or can add" };
    // The best XP a build: a room it lacks is built first when its furniture pays best (a kitchen's larders over the parlour's chairs).
    // What it has the materials for (carried, else banked) first, then the best XP.
    const ready = m => setsBanked(poss, withFirst(rows, m.method)) >= 1;
    const { method: best, ...m } = usable.sort((a, b) => ready(b) - ready(a) || (b.xp ?? 0) - (a.xp ?? 0))[0];
    const row = withFirst(rows, best);
    const held = setsHeld(poss, row);
    const portal = portalFor(world, house, here);
    const entry = portal ? { name: "house portal", x: portal.x, y: portal.y, z: portal.z ?? 0 } : null;
    // Inside with nothing left to build: out by the portal first (a bank, a shop, the sawmill are all outside).
    if (inHouse(here) && held < 1 && !newRoomFor(row)) return { do: "construct", action: "leave", skill: "construction", why: "out of materials for " + m.name };
    const buy = buyHouse();
    if (buy) return buy;
    const room = newRoomFor(row);
    if (room) return addRoom(room, m.name, portal);
    const lacks = materials(row);
    if (lacks) return lacks;
    if (!portal && !inHouse(here)) return { do: "idle", why: "no house portal known" };
    // On the floor below when no space of it is above ground.
    const under = spacesIn(row).flatMap(s => s.rooms ?? []).filter(n => rooms.has(lower(n))), deep = under.length && under.every(n => rowNamed("room", n)?.at?.basement) ? { down: downBy(belowFor(under[0])) } : {};
    // What else goes on its spaces: one of them may stand there (the oubliette comes with an Oak ladder).
    const mine = spacesIn(row), shares = r => (r.at?.spaces ?? []).some(s => mine.some(o => lower(o.name) === lower(s.name) && (s.rooms ?? []).some(x => (o.rooms ?? []).includes(x))));
    const others = rows.filter(r => r.kind === "make" && lower(r.name) !== lower(m.name) && shares(r)).map(r => r.name);
    return { do: "construct", action: "build", ...(others.length ? { others } : {}), ...deep, skill: "construction", method: m.name, key: m.key, xp: m.xp ?? null, sets: held,
        spaces: spacesIn(row).map(s => ({ name: s.name, slot: s.slot })), inputs: row.inputs, first: row.first, portal, area: entry };
}

/**
 * In its own house (its portal can be locked, its spaces are hotspots) with anything but building to do: out by the portal first. A bank or
 * a shop is outside, and a house is no scene to teleport home from. Null elsewhere.
 */
const IN_HERE = new Set(["visit", "build", "build-room", "build-stairs", "dig", "leave"]);
function outFirst({ here, step, locs = [] }) {
    if (!inHouse(here) || (step?.do === "construct" && IN_HERE.has(step.action))) return null;
    // What a quest is made on stands in it (Cold War's crafting table).
    if (step?.quest && /^qh-(?:loc|use)$/.test(step.do) && locs.some(l => step.ids?.includes(l.id))) return null;
    const own = locs.some(l => (lower(l.name) === "portal" && (l.options ?? []).includes("Lock")) || / hotspot$/i.test(l.name ?? ""));
    return own ? { do: "construct", action: "leave", skill: "construction", why: "out of its house first" + (step?.do ? " (then " + step.do + ")" : "") } : null;
}

/** A quest step for its own house ("Travel to your POH ..."): in by the house portal, not to build; any other step, and in it already, as it is. */
function visitFor({ step, portal, here }) {
    if (!step?.quest || !/^Travel to your POH\b/i.test(step.why ?? "") || inHouse(here) || !portal) return step;
    return { ...step, do: "construct", action: "visit", skill: "construction", area: { name: "house portal", x: portal.x, y: portal.y, z: portal.z ?? 0 } };
}

/**
 * Planks from a sawmill (the SDK's plank rows: an operator's Buy-plank, a log and its fee each): the logs it carries and the fee in
 * coins to the nearest operator; else the logs out of the bank, the coins too; else logs gathered (`gather`, as Production gets an
 * input). Null when no sawmill makes that plank or it cannot pay.
 */
function sawmillStep({ world, rows, plank, want = 1, poss, rules, here, gather = null }) {
    const mill = rows.find(r => r.at?.option === "Buy-plank" && (r.outputs ?? []).some(o => lower(o) === lower(plank)));
    if (!mill) return null;
    const log = mill.inputs.find(i => !/^coins$/i.test(i.name)), fee = mill.inputs.find(i => /^coins$/i.test(i.name))?.count ?? 0;
    const coinsCarried = poss.coins?.carried ?? 0, coinsAll = coinsCarried + (poss.coins?.banked ?? 0);
    if (coinsAll < fee * want) return null;
    const logsHeld = carried(poss, log.name), logsBanked = banked(poss, log.name);
    if (logsHeld < want) {
        if (rules.bank !== false && logsBanked > 0) return { do: "withdraw", from: "bank", items: [log.name], forMethod: "construction" };
        if (logsHeld < 1) return gather?.(log.name, want) ?? null;
    }
    if (coinsCarried < fee * Math.min(logsHeld, want)) return rules.bank !== false ? takeCoins(fee * want - coinsCarried) : null;
    const operator = world.npcsNamed?.(mill.at.npcs, here)?.[0];
    if (!operator) return null;
    return { do: "construct", action: "sawmill", skill: "construction", plank: mill.outputs[0], log: log.name, fee, npcs: mill.at.npcs, option: mill.at.option, menu: mill.at.menu ?? log.name,
        area: { name: mill.at.npcs[0], x: operator.x, y: operator.y, z: operator.z ?? 0 } };
}

/** What a sawmill's menu calls a log: "Oak - 250gp" for Oak logs, "Wood - 100gp" for plain ones. */
function millLabel(log) {
    const wood = lower(log).replace(/\s*logs?$/, "") || "wood";
    return new RegExp("^(?:" + wood.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (wood === "wood" ? "|logs" : "(?: logs)?") + ")(?: - .*)?$", "i");
}

module.exports = { visitFor, portalFor, standing, millLabel, roomStands, outFirst, goDown, goUp, FIRST_ROOMS, HOUSE_PRICE, HOUSE_VARBIT, knownHouse, inHouse, isFurniture, isRoom, isSawmill, methodsOf, heard, houseAfter, setsHeld, sawmillStep, withFirst, buildPiece, next };
