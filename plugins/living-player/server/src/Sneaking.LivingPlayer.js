"use strict";

// Past somebody who walks up and down and sends back whoever they see, the way a player sneaks: from one hidden place to the next, over
// open ground only while the watcher is too far off to be there in time. What hides (a tall hedge) and where one can stand is the map's;
// where the watcher walks is what is seen of them. How far they see is the quest's own rule, as the Wiki's guide gives it.
const { bagItems } = require("./Bag.LivingPlayer");
const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const key = (x, y) => x + "," + y;
const within = (area, t) => area.some(([x1, y1, x2, y2]) => t.x >= x1 && t.x <= x2 && t.y >= y1 && t.y <= y2);

/**
 * Quests with such a watcher: who, how far they see, the ground watched (rectangles x1, y1, x2, y2), what lies behind it (`beyond`) and
 * its hidden way in. Witch's House: Quest Helper's own garden zones and its shed. `across`: how far to the side of their walk they see, when
 * that is less; `gate`: the tile by the way out of the watched ground, for what lies further in. The Final Dawn: the basement's corridor with
 * its alcoves, and the stairs' side of it (TSPS's guard: two tiles along, one across).
 */
const WATCHED = {
    the_final_dawn: { who: "emissary enforcer", sight: 2, across: 1, area: [[1680, 9705, 1705, 9707], [1688, 9703, 1688, 9704], [1695, 9703, 1695, 9704], [1702, 9703, 1702, 9704], [1678, 9698, 1682, 9704]],
        beyond: [[1706, 9698, 1725, 9715]], enter: { x: 1681, y: 9702, z: 0 }, gate: { x: 1705, y: 9706, z: 0 } },
    witchs_house: { who: "nora t. hagg", sight: 3, area: [[2901, 3460, 2933, 3465], [2901, 3466, 2933, 3467], [2908, 3467, 2912, 3475]], beyond: [[2934, 3459, 2937, 3467]], enter: { x: 2901, y: 3465, z: 0 } },
};
/** The watched ground a step leads over from `me`: into it, or out of it; null when neither, or the quest has none. */
function watchedWay(step, me) {
    const w = WATCHED[step?.quest];
    if (!w || !me || !step.at || (me.z ?? 0) !== 0 || (step.at.z ?? 0) !== 0) return null;
    if (within(w.beyond, me)) return null;
    const inside = within(w.area, me), to = within(w.area, step.at) || within(w.beyond, step.at);
    const door = w.gate && within(w.beyond, step.at) && near(step.at, w.gate) > 1;
    return to ? { ...w, goal: door ? w.gate : step.at, reach: door ? 0 : within(w.beyond, step.at) ? 1 : 2, inside } : inside ? { ...w, goal: w.enter, reach: 0, inside } : null;
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Steps from every tile of the ground to the nearest goal tile, by the tiles one can stand on: Map key -> steps. */
function distances({ goals, open }) {
    const far = new Map(goals.map(g => [key(g.x, g.y), 0])), line = goals.map(g => ({ x: g.x, y: g.y }));
    for (let i = 0; i < line.length; i++) for (const [dx, dy] of STEPS) {
        const x = line[i].x + dx, y = line[i].y + dy, k = key(x, y);
        if (far.has(k) || !open(x, y)) continue;
        far.set(k, far.get(key(line[i].x, line[i].y)) + 1); line.push({ x, y });
    }
    return far;
}
/**
 * The way to go now: the furthest place on toward the goal that is hidden for good (or the goal itself), reached before the watcher could
 * see any tile of the way, wherever they turn. `seenFrom(tile)`: the tiles of the watcher's walk it is seen from; `watcher`: where they
 * are; `pace`: tiles a tick; `linger`: ticks at the goal. Tiles in order, [] when it is there, null when it is better to wait.
 */
function nextLeg({ me, watcher, far, open, seenFrom, pace = 2, linger = 3 }) {
    const start = key(me.x, me.y), home = far.get(start);
    if (home === undefined) return null;
    const clear = (t, ticks) => seenFrom(t).every(s => near(s, watcher) > ticks + 1);
    if (home === 0) return clear(me, linger) ? [] : null;
    const from = new Map([[start, null]]), line = [{ x: me.x, y: me.y, n: 0 }];
    let best = null;
    for (let i = 0; i < line.length; i++) {
        const t = line[i], left = far.get(key(t.x, t.y));
        if (i > 0 && left < (best ? best.left : home) && (left === 0 ? clear(t, Math.ceil(t.n / pace) + linger) : !seenFrom(t).length)) best = { ...t, left };
        for (const [dx, dy] of STEPS) {
            const next = { x: t.x + dx, y: t.y + dy, n: t.n + 1 }, k = key(next.x, next.y);
            if (from.has(k) || !open(next.x, next.y) || !clear(next, Math.ceil(next.n / pace))) continue;
            from.set(k, t); line.push(next);
        }
    }
    if (!best) return null;
    const way = [];
    for (let t = best; t && key(t.x, t.y) !== start; t = from.get(key(t.x, t.y))) way.unshift({ x: t.x, y: t.y });
    return way;
}
/** The first `most` tiles of a way as clicks at its corners, so that the walk keeps to it. */
function corners(way) {
    return way.filter((t, i) => { const a = way[i - 1], b = way[i + 1]; return !b || (a && (b.x - t.x !== t.x - a.x || b.y - t.y !== t.y - a.y)); });
}

/** Sneaks there (`way`: watchedWay), at most `most` ticks: "there", "caught" (off the ground, or no way on foot) or "too long". */
async function sneak({ sdk, way, most = 500 }) {
    const at = () => { const t = sdk.client.read.location(sdk.client.read.self()); return { x: t.x, y: t.y, z: t.z ?? 0 }; };
    const blocked = new Map(), hidden = new Map();
    const open = (x, y) => {
        if (!within(way.area, { x, y })) return false;
        const k = key(x, y);
        if (!blocked.has(k)) blocked.set(k, sdk.client.queries.tileBlocked?.(sdk.client.read.self(), { x, y, z: 0 }) === true);
        return !blocked.get(k);
    };
    const goals = [];
    for (let x = way.goal.x - way.reach; x <= way.goal.x + way.reach; x++) for (let y = way.goal.y - way.reach; y <= way.goal.y + way.reach; y++) if (open(x, y)) goals.push({ x, y });
    const far = distances({ goals, open });
    let watcher = null, row = null, legs = [], still = 0, last = null, passed = 0;
    const wait = async () => { await sdk.client.actions.waitForTicks(1); passed++; };
    const look = () => {
        const it = (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).find(n => String(n.name ?? "").toLowerCase() === way.who);
        if (it) { row = it.y; watcher = { x: it.x, y: it.y, since: 0 }; } else if (watcher) watcher.since++;
    };
    // Seen from the watcher's row only: they walk along it. Not in view: as near as they could have come since.
    const seenFrom = t => {
        if (row === null || Math.abs(t.y - row) > (way.across ?? way.sight)) return [];
        const k = key(t.x, t.y);
        if (!hidden.has(k)) {
            const spots = [], sees = (a, b) => { try { return sdk.client.queries.projectileClear?.(sdk.client.read.self(), { ...a, z: 0 }, { ...b, z: 0 }) !== false; } catch { return true; } };
            for (let x = t.x - way.sight; x <= t.x + way.sight; x++) if (sees({ x, y: row }, t) || sees(t, { x, y: row })) spots.push({ x, y: row });
            hidden.set(k, spots);
        }
        return hidden.get(k);
    };
    while (passed < most) {
        look();
        const me = at();
        if (!far.has(key(me.x, me.y))) return "caught";
        // Nobody seen for as long as they could be out of view: nobody is on watch, and the way is open.
        if (!watcher) { if (far.get(key(me.x, me.y)) === 0) return "there"; if (passed > 60) watcher = { x: Infinity, y: Infinity, since: 0 }; else { await wait(); continue; } }
        if (legs.length) {
            if (me.x === legs[0].x && me.y === legs[0].y) { legs.shift(); still = 0; if (legs.length) sdk.client.write.walk(legs[0].x, legs[0].y, true); }
            else if (last && last.x === me.x && last.y === me.y && ++still > 3) { legs = []; still = 0; }
            last = me;
            if (legs.length) { await wait(); continue; }
        }
        const energy = Number(sdk.client.read.runEnergy?.(sdk.client.read.self()) ?? 100);
        const leg = nextLeg({ me, watcher: { x: watcher.x, y: watcher.y }, far, open, pace: energy > 10 ? 2 : 1, seenFrom: t => seenFrom(t).map(s => ({ x: watcher.since ? watcher.x + Math.sign(s.x - watcher.x) * Math.max(0, Math.abs(s.x - watcher.x) - watcher.since) : s.x, y: s.y })) });
        if (leg && !leg.length) return "there";
        if (leg) { legs = corners(leg); still = 0; last = null; sdk.client.write.walk(legs[0].x, legs[0].y, true); }
        await wait();
    }
    return "too long";
}

/**
 * Death to the Dorgeshuun's storerooms, by Quest Helper's own steps and line points (map tiles): the ways that keep out of a guard's sight, the
 * two that need the walking guard's back, and nothing of who sees whom beyond what the guide and Zanik say.
 */
const STOREROOMS = [[2555, 5175, 2595, 5230]], CORRIDOR = 5195;
const GUARD_LEGS = [
    [/turn them around so zanik can kill them/i, { second: true }],
    [/^wait for the third guard to be walking away/i, { third: true }],
    [/^stand near to the next guard/i, { way: [[2566, 5195], [2576, 5195]] }],
    [/^run east then south to lure the guard/i, { way: [[2577, 5195], [2577, 5191]] }],
    [/^stand in the north east/i, { way: [[2577, 5195], [2577, 5200]] }],
    [/^approach the final guard from the west/i, { way: [[2577, 5195], [2566, 5195], [2566, 5201]] }],
];
/** The map's tile of `t` in the storerooms' copy; null anywhere else. */
function inStorerooms(sdk, t) {
    const real = t && sdk.client.read.getTemplateTile?.(t.x, t.y, t.z ?? 0);
    return real && (real.x !== t.x || real.y !== t.y) && within(STOREROOMS, real) ? real : null;
}
/** What to do about the guards for this step; null when it is none of theirs, or the player is not in there. */
function guardLeg(sdk, step) {
    if (step?.quest !== "death_to_the_dorgeshuun" || !inStorerooms(sdk, sdk.client.read.location(sdk.client.read.self()))) return null;
    return GUARD_LEGS.find(([text]) => text.test(String(step.why ?? "")))?.[1] ?? null;
}
/**
 * Another Slice of H.A.M.'s tunnel (the map's tiles): every guard who sees a goblin sergeant stays to fight him, and never the player again.
 * One sergeant is left at the top of the passage; the player waits in the side room while the two on patrol find him, steps out far enough
 * to bring the third, waits for him to join them, and takes the other sergeant to the one at the ladder.
 */
const TUNNEL = [[2384, 5520, 2423, 5567]], SERGEANTS = [5161, 5162], HAM_GUARD = 5141;
const ROOM = [[2399, 5539, 2401, 5545]], ROOM_DOOR = 23378, LADDER_UP = 23377, LADDER_DOWN = 23376, SIDE = [2398, 5542], THIRD_COMES = [2403, 5537], ROUND_CORNER = [2408, 5537], CORNER = [2410, 5536], TOP = 5553;
async function pastSergeants({ sdk }) {
    const real = t => { const r = t && sdk.client.read.getTemplateTile?.(t.x, t.y, t.z ?? 0); return r && (r.x !== t.x || r.y !== t.y) && within(TUNNEL, r) ? r : null; };
    const me = () => real(sdk.client.read.location(sdk.client.read.self()));
    if (!me()) return null;
    const npcs = ids => (sdk.client.read.getNearbyNpcs?.({ radius: 35 }) ?? []).filter(n => ids.includes(n.id)).map(n => ({ npc: n, at: real(n) })).filter(n => n.at);
    const until = async (done, most) => { for (let t = 0; t < most; t++) { if (!me()) return done(); if (done()) return true; await sdk.client.actions.waitForTicks(1); } return done(); };
    const is = ([x, y]) => { const t = me(); return Boolean(t) && t.x === x && t.y === y; };
    const go = async tile => {
        for (let t = 0; t < 40 && me() && !is(tile); t++) { if (t % 4 === 0) { const to = sdk.client.read.getInstanceTile(tile[0], tile[1], 0); if (to) sdk.client.write.walk(to.x, to.y, true); } await sdk.client.actions.waitForTicks(1); }
        return is(tile);
    };
    const click = async (id, done, most) => {
        for (let tries = 0; tries < 3 && me() && !done(); tries++) {
            const loc = (sdk.client.read.getNearbyLocs?.({ radius: 40 }) ?? []).find(l => l.id === id);
            if (!loc) return false;
            sdk.client.write.interactLoc(loc.x, loc.y, loc.id, loc.options?.find(Boolean) ?? 1);
            await until(done, most);
        }
        return done();
    };
    const inRoom = () => { const t = me(); return Boolean(t) && within(ROOM, t); };
    const enter = async () => inRoom() || await go(SIDE) && await click(ROOM_DOOR, inRoom, 15), leave = async () => !inRoom() || await click(ROOM_DOOR, () => !inRoom(), 15);
    // Who of the guards has a sergeant to fight, and which sergeants are fought.
    const guards = () => npcs([HAM_GUARD]).filter(g => npcs(SERGEANTS).some(s => near(s.at, g.at) <= 1)), fought = () => npcs(SERGEANTS).filter(s => npcs([HAM_GUARD]).some(g => near(s.at, g.at) <= 1));
    const over = why => (me() ? why : "caught");
    if (fought().length > 1 && !fought().some(s => s.at.x >= CORNER[0])) {
        if (!await leave()) return over("the side room's door does not open");
        return await click(LADDER_UP, () => !me(), 40) ? "starts over" : "no way up the ladder";
    }
    if (me().y >= TOP && !fought().length) {
        const one = npcs(SERGEANTS).sort((a, b) => near(a.at, me()) - near(b.at, me()))[0];
        if (!one) return "no sergeant in view";
        sdk.client.write.interactNpc(one.npc.index, "Talk-to");
        let told = false;
        for (let t = 0, quiet = 0; t < 40 && quiet < 6 && me(); t++) {
            const d = sdk.client.read.getDialog?.(), pick = (d?.options ?? []).findIndex(o => /^one of you wait here/i.test(String(o?.text ?? o)));
            quiet = d ? 0 : quiet + 1;
            if (told && !d) break;
            if (pick >= 0) { sdk.client.write.clickDialog(pick); told = true; } else if (d?.options?.length) return "talk"; else if (d) sdk.client.write.continueDialog();
            await sdk.client.actions.waitForTicks(1);
        }
        if (!told) return over("the sergeant was not asked");
    }
    const third = () => guards().length >= 3, stand = async tile => await leave() && await go(tile);
    if (!third()) {
        if (!await enter()) return over("no way into the side room");
        if (!await until(() => guards().length >= 2, 150)) return over("the first two guards did not find the sergeant");
        if (!await stand(THIRD_COMES) || !await enter()) return over("no way back into the side room");
        if (!await until(third, 150)) return over("the third guard did not come");
    }
    if (!await stand(ROUND_CORNER)) return over("no way along the corridor");
    const mate = () => npcs(SERGEANTS).some(s => near(s.at, me() ?? s.at) <= 2);
    if (!await until(mate, 40)) return over("the other sergeant does not come along");
    if (!await go(CORNER)) return over("no way round the corner");
    await until(() => npcs([HAM_GUARD]).some(g => g.at.y < CORNER[1] && npcs(SERGEANTS).some(s => near(s.at, g.at) <= 1)), 25);
    return await click(LADDER_DOWN, () => !me(), 30) ? "through" : "no way down the ladder";
}
/**
 * Beneath Cursed Sands' levers (the map's tiles): the ring of corridors the darts fly through, from the south lever to the north one. Either may
 * be pulled first, the other within 101 ticks, about 50 of them at a run. LEVER_RUN goes round in order; no dart reaches its two ends or START.
 */
const LEVER_AREA = [[3404, 9217, 3442, 9277]], LEVER = 43967, START = [3436, 9239], RUN_ENERGY = 75, EAT_BELOW = 0.6;
const LEVER_RUN = [[3438, 9225], [3431, 9225], [3420, 9226], [3415, 9226], [3411, 9230], [3411, 9239], [3411, 9246], [3411, 9254], [3411, 9262], [3415, 9270], [3420, 9270], [3430, 9270], [3438, 9271]];
const TO_JUNCTION = [START, [3430, 9239], [3430, 9246], [3415, 9247], [3411, 9246]], JUNCTION = 6;
async function runLevers({ sdk, edible }) {
    const real = t => { const r = t && sdk.client.read.getTemplateTile?.(t.x, t.y, t.z ?? 0); return r && (r.x !== t.x || r.y !== t.y) && (r.z ?? 0) === 0 && within(LEVER_AREA, r) ? r : null; };
    const me = () => real(sdk.client.read.location(sdk.client.read.self())), far = ([x, y]) => near(me() ?? { x: 0, y: 0 }, { x, y });
    if (!me()) return null;
    const bite = async () => {
        const food = sdk.client.read.hitpoints(sdk.client.read.self()) < (sdk.client.read.getSkill?.("Hitpoints")?.baseLevel ?? 99) * EAT_BELOW ? (bagItems(sdk) ?? []).find(edible) : null;
        if (food) { sdk.client.write.useItem(food.slot, "Eat"); await sdk.client.actions.waitForTicks(1); }
        return Boolean(food);
    };
    const go = async (tile, by = 1) => {
        for (let t = 0; t < 60 && me() && far(tile) > by; t++) {
            const ate = await bite();
            if (ate || t % 3 === 0) { const to = sdk.client.read.getInstanceTile(tile[0], tile[1], 0); if (to) sdk.client.write.walk(to.x, to.y, true); }
            await sdk.client.actions.waitForTicks(1);
        }
        return Boolean(me()) && far(tile) <= by;
    };
    const rested = async () => { for (let t = 0; t < 700 && me() && sdk.client.read.runEnergy(sdk.client.read.self()) < RUN_ENERGY; t += 5) { await bite(); await sdk.client.actions.waitForTicks(5); } if (me() && sdk.client.read.running(sdk.client.read.self()) === false) sdk.client.write.setRun(true); };
    const levers = () => (sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? []).filter(l => l.id === LEVER).map(l => ({ loc: l, at: real(l) })).filter(l => l.at);
    const pull = async south => {
        const mine = () => levers().find(l => (l.at.y < START[1]) === south);
        for (let tries = 0; tries < 6 && me() && mine(); tries++) {
            const { loc } = mine();
            sdk.client.write.interactLoc(loc.x, loc.y, loc.id, loc.options?.find(o => /^pull/i.test(o ?? "")) ?? 1);
            for (let t = 0; t < 5 && mine() && me(); t++) await sdk.client.actions.waitForTicks(1);
            // Its words are up: the clock runs on, so they are clicked away.
            if (sdk.client.read.getDialog?.()) { sdk.client.write.continueDialog(); return true; }
        }
        return Boolean(me()) && !mine();
    };
    const over = why => (me() ? why : "caught");
    // From the stairs to the ring, or on from wherever in it the player stands.
    const nearest = () => LEVER_RUN.reduce((best, tile, i) => (far(tile) < far(LEVER_RUN[best]) ? i : best), 0);
    let i = nearest();
    if (far(START) <= 7 && far(LEVER_RUN[i]) > 3) {
        if (!await go(START)) return over("no way to the corridor");
        await rested();
        for (const tile of TO_JUNCTION) if (!await go(tile, 2)) return over("no way to the junction");
        i = JUNCTION;
    }
    const south = i <= JUNCTION, along = south ? LEVER_RUN : [...LEVER_RUN].reverse();
    for (const tile of along.slice(0, (south ? i : LEVER_RUN.length - 1 - i) + 1).reverse()) if (!await go(tile, 2)) return over("no way to the first lever");
    await rested();
    // Too late for the other one, the lever just pulled is the first again: on to the other end, until both stay down.
    for (let end = south, round = 0; round < 5; round++, end = !end) {
        if (!await pull(end)) return over("the lever does not move");
        if (!levers().length) return "done";
        for (const tile of (end ? LEVER_RUN : [...LEVER_RUN].reverse()).slice(1)) if (!await go(tile, 2)) return over("no way to the other lever");
    }
    return over("too slow for the levers");
}
/** Plays it: "done" (a guard shot), "there", "talk" (somebody speaks), "caught" (out of the storerooms) or what stopped it; null when none. */
async function pastGuards({ sdk, step, edible = () => false }) {
    if (step?.quest === "beneath_cursed_sands" && /^(?:avoid the projectiles|as fast as possible, run back)/i.test(String(step.why ?? ""))) return runLevers({ sdk, edible });
    if (step?.quest === "another_slice_of_ham" && /^(?:hide behind the marked crate|wait for the guards to go around)/i.test(String(step.why ?? ""))) return pastSergeants({ sdk });
    const leg = guardLeg(sdk, step);
    if (!leg) return null;
    const me = () => inStorerooms(sdk, sdk.client.read.location(sdk.client.read.self())), is = ([x, y]) => { const t = me(); return Boolean(t) && t.x === x && t.y === y; };
    const real = ([x, y]) => sdk.client.read.getInstanceTile(x, y, 0);
    const npcs = () => (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).map(n => ({ npc: n, at: inStorerooms(sdk, n) })).filter(n => n.at);
    const guardAt = on => npcs().find(({ npc, at }) => /^guard$/i.test(npc.name ?? "") && on(at));
    const go = async (tile, most = 25) => {
        for (let t = 0; t < most; t++) {
            if (!me()) return "caught";
            if (sdk.client.read.getDialog?.()) return "talk";
            if (is(tile)) return "there";
            const to = real(tile);
            if (to && t % 4 === 0) sdk.client.write.walk(to.x, to.y, true);
            await sdk.client.actions.waitForTicks(1);
        }
        return is(tile) ? "there" : "no way to " + tile;
    };
    // The walking guard has his back to who stands west of him while he walks east; nobody there: nobody to see.
    const backTurned = async (last = 2575, first = 2568) => {
        let before = null;
        for (let t = 0; t < 60; t++) {
            const x = guardAt(at => at.y === CORRIDOR)?.at.x ?? null;
            if (x === null ? t > 3 : before !== null && x > before && x >= first && x <= last) return true;
            before = x;
            await sdk.client.actions.waitForTicks(1);
        }
        return false;
    };
    const squeeze = async (tile, to) => {
        const at = real(tile), crack = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => /^crack$/i.test(l.name ?? "") && l.x === at?.x && l.y === at?.y);
        if (!crack) return "no crack at " + tile;
        sdk.client.write.interactLoc(crack.x, crack.y, crack.id, crack.options?.find(Boolean) ?? 1);
        for (let t = 0; t < 8 && me() && !is(to); t++) await sdk.client.actions.waitForTicks(1);
        return !me() ? "caught" : is(to) ? "there" : "not through the crack";
    };
    /** Talks on to Zanik's "Now!", said when his back is turned, and to the end of what follows. */
    const untilNow = async () => {
        let said = false;
        for (let t = 0, quiet = 0; t < 150 && quiet < (said ? 12 : 8); t++) {
            if (!me()) return "caught";
            const d = sdk.client.read.getDialog?.(), now = (d?.options ?? []).findIndex(o => /^now!/i.test(String(o?.text ?? o)));
            quiet = d ? 0 : quiet + 1;
            if (now >= 0) { if (!await backTurned()) return "the guard does not walk away"; sdk.client.write.clickDialog(now); said = true; }
            else if (d?.options?.length) return "talk";
            else if (d) sdk.client.write.continueDialog();
            await sdk.client.actions.waitForTicks(1);
        }
        return !me() ? "caught" : said ? "done" : "not asked";
    };
    if (leg.way) {
        for (const tile of leg.way.slice(Math.max(0, leg.way.findIndex(is)))) { const went = await go(tile); if (went !== "there") return went; }
        return "there";
    }
    if (leg.third) {
        const zanik = npcs().find(({ npc }) => /^zanik$/i.test(npc.name ?? ""));
        if (!zanik) return "no Zanik in view";
        sdk.client.write.interactNpc(zanik.npc.index, "Talk-to");
        return untilNow();
    }
    const at = me(), behind = at.x === 2566 && at.y >= 5192;
    const legs = behind ? [] : [
        ...(at.y < 5190 ? [() => go([2569, 5189]), () => squeeze([2569, 5190], [2569, 5190])] : []),
        ...(at.y < CORRIDOR ? [() => go([2569, 5194]), async () => await backTurned(2571, 2570) ? squeeze([2569, 5194], [2569, CORRIDOR]) : "the guard does not walk away"] : []),
        () => go([2566, 5194]),
    ];
    for (const next of legs) { const went = await next(); if (went !== "there") return went; }
    const second = guardAt(t => t.x === 2566 && t.y <= 5193 && t.y >= 5191);
    if (!second) return "no second guard in view";
    sdk.client.write.interactNpc(second.npc.index, "Talk-to");
    return untilNow();
}

/**
 * Marim's cell (Monkey Madness I). The Wiki: the lock is picked, a guard hits whoever stands within a tile of him and puts them back, "walk
 * behind him". Picked as he turns away from the cell's wall. The corridor's one way out is his own (north by 2772, back down by 2770), so it
 * stands at the west end (`hide`), two tiles from anywhere he stops, until he turns for the guards' corner, and follows him out; then round the
 * outside of that corner, two tiles from where they rest. `way`: the corners, by the map's walls.
 */
const JAIL = { cell: [[2770, 2792, 2777, 2795]], house: [[2769, 2796, 2776, 2802]], door: { x: 2771, y: 2795 }, stand: { x: 2772, y: 2793 }, guards: /^(trefaji|aberab)$/i, quick: 8, blows: 5, low: 45,
    hide: { x: 2769, y: 2797 }, wait: 150, way: [{ x: 2770, y: 2798 }, { x: 2762, y: 2798 }, { x: 2760, y: 2801 }, { x: 2760, y: 2805 }, { x: 2777, y: 2805 }] };
/** In Marim's prison (the cell, or the way round the guards' house): no running from an archer or a spider behind the wall, only the lock and the way out. */
const PRISON = [...JAIL.cell, [2760, 2796, 2777, 2805]];
const jailed = t => Boolean(t) && (t.z ?? 0) === 0 && within(PRISON, t);
async function breakJail({ sdk, actions, edible = null, most = 900 }) {
    const at = () => sdk.client.read.location(sdk.client.read.self()), inside = () => { const t = at(); return Boolean(t) && (t.z ?? 0) === 0 && within(JAIL.cell, t); };
    if (!inside()) return null;
    let passed = 0, before = null, blows = 0;
    const wait = async () => { await sdk.client.actions.waitForTicks(1); passed++; };
    const guard = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => JAIL.guards.test(n.name ?? "") && within(JAIL.house, n));
    const eat = async () => { const hp = sdk.client.read.hitpoints?.(sdk.client.read.self()); if (!edible || !(Number(hp?.current ?? hp) <= JAIL.low)) return; const food = bagItems(sdk).find(edible); if (food) { await actions.eatFood?.(food.name); await wait(); } };
    while (passed < most && blows <= JAIL.blows) {
        await eat();
        const now = guard(), leaves = now && before && before.y <= 2797 && now.y > before.y;
        before = now ? { x: now.x, y: now.y } : before;
        if (!leaves) { if (passed % 20 === 0 && near(at(), JAIL.stand) > 0) sdk.client.write.walk(JAIL.stand.x, JAIL.stand.y, true); await wait(); continue; }
        for (let from = passed; inside() && passed - from < JAIL.quick;) {
            const door = (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).find(l => l.x === JAIL.door.x && l.y === JAIL.door.y && (l.options ?? []).includes("Pick-lock"));
            if (!door) { await wait(); continue; }
            await actions.interactLoc(door, "Pick-lock", { timeoutTicks: 6 });
            for (let t = 0; t < 7 && inside(); t++) await wait();
        }
        if (inside()) { sdk.client.write.walk(JAIL.stand.x, JAIL.stand.y, true); before = null; continue; }
        sdk.client.write.walk(JAIL.hide.x, JAIL.hide.y, true);
        const homeward = () => { const g = guard(); return g && g.x < 2772 && g.y >= 2800; };
        for (let t = 0; t < JAIL.wait && !inside() && !homeward(); t++) { await wait(); if (!inside()) await eat(); }
        for (const corner of JAIL.way) {
            if (inside()) break;
            sdk.client.write.walk(corner.x, corner.y, true);
            for (let t = 0; t < 20 && !inside() && near(at(), corner) > 0; t++) await wait();
            if (inside()) break;
        }
        if (!inside() && near(at(), JAIL.way.at(-1)) === 0) return "out of the cell";
        // Hit: put back after a while on the floor.
        for (let t = 0; t < 20 && !inside(); t++) await wait();
        if (!inside()) return "out of the cell, not all the way";
        blows++; before = null;
    }
    return "still in the cell";
}

/** A walk, whatever it is for: out of Marim's cell first, and out again and on when the archers shot it down on the way. */
async function walkFromJail({ sdk, walk, out }) {
    const inside = () => { const t = sdk.client.read.location(sdk.client.read.self()); return Boolean(t) && (t.z ?? 0) === 0 && within(JAIL.cell, t); };
    await out();
    const went = await walk();
    if (!inside() || !/^failed/.test(String(went))) return went;
    await out();
    return inside() ? went : walk();
}

module.exports = { jailed, walkFromJail, breakJail, watchedWay, distances, nextLeg, corners, sneak, guardLeg, pastGuards };
