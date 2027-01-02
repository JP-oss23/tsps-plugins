"use strict";

// Quests: getting there. Doors, stairs, gates, boats, mazes, and the ways out of a scene.
const { bagItems } = require("./Bag.LivingPlayer");
const World = require("./World.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Helper = require("./Helper.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const {
    apart, next, lower, stepWords, INSTANCE_X, QUIET_SCENES, QUIET_MS, JUMP, WAYS_MOST, HOPS_MOST, HOP_ENDS, HOP_JOINS, HOP_ON, PLACE,
    SENT_TO, BACK_TO, shut, foughtFor, shows, lead, GUIDE_TRIES, SAME_MENU_MOST,
} = require("./QuestCore.LivingPlayer");

/** Underground (under the map, y 6400 on) with a target on the surface: climb up first, as no route is planned out from below. */
const climbOut = (here, target) => Boolean(here && target) && World.underground(here) && !World.offSurface(target);
/**
 * The planner found no route and the step is on another floor: the option of a ladder in view to take first. Down from anywhere upstairs
 * to the ground; up only for a target close by, as a ladder here leads to the floor above here. Null when a floor is not what is wrong.
 */
function otherFloor(here, target, walk) {
    if (!here || !target || !/^failed: No route/.test(String(walk ?? "")) || World.offSurface(here) !== World.offSurface(target)) return null;
    const from = here.z ?? 0, to = target.z ?? 0;
    if (to < from) return "Climb-down";
    return to > from && Math.max(Math.abs(here.x - target.x), Math.abs(here.y - target.y)) <= 15 ? "Climb-up" : null;
}
/**
 * What a step with no route to it is for, to be reached room by room: the thing itself when in view (`seen`), else its tile, as the far
 * room of a maze is not drawn from the near one. Null for one too far to be in the same maze, on another floor, or with a way there.
 */
function barredBy({ seen = [], step, here, walk }) {
    if (!step?.at || !step.ids?.length || !here || !/^failed: No route/.test(String(walk ?? ""))) return null;
    const off = e => Math.max(Math.abs(e.x - step.at.x), Math.abs(e.y - step.at.y));
    const it = seen.filter(e => step.ids.includes(e.id) || step.ids.includes(e.displayId)).sort((a, b) => off(a) - off(b))[0];
    if (it) return it;
    return (here.z ?? 0) === (step.at.z ?? 0) && off(here) <= Places.MAZE_ACROSS ? { id: step.ids[0], x: step.at.x, y: step.at.y, z: step.at.z ?? 0 } : null;
}
/** The nearest ladder or stairs in view to another floor and the option to click: the one saying the way (`floor`), else a plain Climb; or null. */
function stairsFor(locs, floor) {
    if (!floor) return null;
    const ways = (locs ?? []).filter(l => /ladder|stair/i.test(l.name ?? "")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    for (const option of [floor, "Climb"]) { const loc = ways.find(l => (l.options ?? []).includes(option)); if (loc) return { loc, option }; }
    return null;
}
/** The ladders and stairs in view that go the way of `floor`, nearest first, until one takes it to another floor: "Climb-down 3022,3518", or null. */
const STAIRS_MOST = 4;
/** `leads(loc)`: whether the map has a way back from the floor it wants at that place; those come first, as others may lead out of the place. */
async function takeStairs({ sdk, actions, floor, leads = () => false }) {
    const z = () => sdk.client.read.location(sdk.client.read.self())?.z ?? 0, from = z(), tried = [];
    for (let n = 0; floor && n < STAIRS_MOST; n++) {
        const left = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => !tried.includes(l.x + "," + l.y));
        const stairs = stairsFor(left.filter(leads), floor) ?? stairsFor(left, floor);
        if (!stairs) return null;
        tried.push(stairs.loc.x + "," + stairs.loc.y);
        await actions.interactLoc(stairs.loc, stairs.option, { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3);
        if (z() !== from) return stairs.option + " " + tried.at(-1);
    }
    return null;
}
/** What `find(here)` finds from here; nothing, on an upper floor: the same from each floor below, by the stairs in view (some no route knows). */
async function fromBelow({ sdk, actions, find }) {
    const here = () => sdk.client.read.location(sdk.client.read.self()); let found = await find(here()), climbed = null;
    while (!found && here().z > 0 && here().z < 4) {
        const took = await takeStairs({ sdk, actions, floor: "Climb-down" });
        if (!took) break;
        climbed = took; found = await find(here());
    }
    return { found, climbed };
}
/** "Keep 4+ tiles distance": a step back from a foe (`size` tiles wide) that is nearer, to a tile past that and within a bow's reach. Whether it went. */
const KEEP_OFF = /\bkeep (\d)\+? tiles?(?: of)? (?:distance|away)\b/i, BOW_REACH = 7;
function keepOff({ sdk, text }) {
    const want = Number(KEEP_OFF.exec(String(text ?? ""))?.[1] ?? 0);
    return async (foe, size = 1) => {
        if (!want || !foe) return false;
        const me = sdk.client.read.location(sdk.client.read.self()), away = t => Math.max(foe.x - t.x, t.x - (foe.x + size - 1), foe.y - t.y, t.y - (foe.y + size - 1));
        if (away(me) > want) return false;
        const spots = [];
        for (let x = me.x - BOW_REACH; x <= me.x + BOW_REACH; x++) for (let y = me.y - BOW_REACH; y <= me.y + BOW_REACH; y++) { const t = { x, y, z: me.z ?? 0 }, d = away(t); if (d > want && d <= BOW_REACH) spots.push({ t, far: Math.max(Math.abs(x - me.x), Math.abs(y - me.y)) }); }
        const to = spots.sort((a, b) => a.far - b.far).find(s => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), s.t) !== true)?.t;
        if (!to) return false;
        sdk.client.write.walk(to.x, to.y, true);
        for (let t = 0; t < 4 && away(sdk.client.read.location(sdk.client.read.self())) <= want; t++) await sdk.client.actions.waitForTicks(1);
        return true;
    };
}
/**
 * "Search the chests ... until you have at least 20 Ice Arrows": one of several over a wide place holds them, another each time. The one just
 * clicked (`loc`) gave nothing (`messages`): each other of the step's ids that the map has (`sites`, by name) within ROUND_WIDE tiles is
 * walked to, opened when it is shut, and searched. How many were.
 */
const ROUND_WIDE = 64, NOTHING = /\b(?:find|found|contains?|is) nothing\b|\bnothing (?:inside|of interest|in (?:it|here|there))\b/i;
async function searchRound({ sdk, step, loc, messages = [], sites, walk, act }) {
    if (!/^search\b.*\buntil you have\b/i.test(String(step?.why ?? "")) || !loc?.name || !messages.some(m => NOTHING.test(String(m?.text ?? "")))) return 0;
    const same = l => l.x === loc.x && l.y === loc.y, names = [...new Set([loc.name, loc.name.replace(/^open\b/i, "Closed")])];
    const rest = (sites(names) ?? []).filter(s => (step.ids ?? []).includes(s.id) && !same(s) && (s.z ?? 0) === (loc.z ?? 0) && apart(s, loc) <= ROUND_WIDE);
    let n = 0;
    for (const s of rest) {
        if (await walk(s) !== "ok") break;
        const there = () => (sdk.client.read.getNearbyLocs?.({ radius: 6 }) ?? []).find(l => l.x === s.x && l.y === s.y && (step.ids ?? []).includes(l.id)), offers = re => (there()?.options ?? []).find(o => re.test(String(o ?? "")));
        if (!offers(/^search\b/i) && offers(/^open\b/i)) { await act(there(), offers(/^open\b/i)); for (let t = 0; t < 5 && !offers(/^search\b/i); t++) await sdk.client.actions.waitForTicks(1); }
        const search = offers(/^search\b/i);
        if (!search) continue;
        await act(there(), search); n++;
    }
    return n;
}
/**
 * "Search the marked crates on the catwalk AND DOWN THE STAIRS": some of them hold what is needed. After `loc`, each other of the step's ids
 * in view, then up or down the stairs that lead to that floor of the place (`leads(stairs, floor)`) and the same there. How many were searched.
 */
async function searchFloors({ sdk, actions, step, loc, act, leads }) {
    if (!/^search\b.*\b(?:up|down) the stairs\b/i.test(String(step?.why ?? "")) || !loc) return 0;
    const done = new Set([loc.id]), z = () => sdk.client.read.location(sdk.client.read.self())?.z ?? 0, inView = () => sdk.client.read.getNearbyLocs?.({ radius: 25 }) ?? [];
    const round = async () => {
        for (let l; (l = inView().find(e => (step.ids ?? []).includes(e.id) && (e.z ?? 0) === z() && !done.has(e.id)));) { done.add(l.id); await act(l); }
    };
    await round();
    for (const floor of ["Climb-up", "Climb-down"]) {
        const stairs = stairsFor(inView().filter(l => leads(l, floor)), floor), from = z();
        if (!stairs || done.size >= step.ids.length) continue;
        await actions.interactLoc(stairs.loc, stairs.option, { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3);
        if (z() !== from) { await round(); break; }
    }
    return done.size - 1;
}
/**
 * Somebody followed unseen (Children of the Sun's guard): TAIL_BEHIND tiles behind along the way they took, still while they stand, back the
 * way it came when they turn towards it. Until they are out of view, a line opens, or they have stood for TAIL_STOOD ticks.
 * `{ end: "gone" | "talk" | "stood", ticks }`, or null when nobody is there to follow.
 */
const TAIL_BEHIND = 5, TAIL_NEAR = 3, TAIL_STOOD = 60;
async function tail({ sdk, ids = [], most = 600, behind: gap = TAIL_BEHIND, narrow = false }) {
    const off = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), me = () => sdk.client.read.location(sdk.client.read.self());
    const theirs = [], mine = [me()];
    let missing = 0, stood = 0, ticks = 0, to = null;
    for (; ticks < most; ticks++) {
        if (sdk.client.read.getDialog?.()) return { end: "talk", ticks };
        const them = (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => ids.includes(n.id)), here = me(), last = theirs.at(-1);
        if (!them) {
            if (++missing >= 10) return theirs.length ? { end: "gone", ticks } : null;
            await sdk.client.actions.waitForTicks(1); continue;
        }
        missing = 0;
        if (off(mine.at(-1), here)) mine.push({ x: here.x, y: here.y });
        // The first sight of them does not say whether they walk: taken as standing until they are seen to move.
        if (!last || off(last, them)) { theirs.push({ x: them.x, y: them.y }); stood = last ? 0 : 1; } else if (++stood >= TAIL_STOOD) return { end: "stood", ticks };
        const behind = off(here, them);
        // One who looks back (`gap` past TAIL_BEHIND) is lost two tiles past it: closer while they walk, a click being a tick late, and off again
        // to where they do not see once they stand.
        if (gap > TAIL_BEHIND) {
            const keep = stood ? gap - 1 : gap - 2;
            // Who sees only the quarter he looks to (`narrow`: the guard, back the way he came) does not see round his last corner: a spot nearer
            // along his way than the far one, from which the next bend is not lost.
            const from = theirs.at(-2) ?? them, bx = Math.sign(from.x - them.x), by = Math.sign(from.y - them.y);
            const hid = t => off(t, them) >= keep || (narrow && off(t, them) > TAIL_BEHIND && Math.abs(bx * (t.y - them.y) - by * (t.x - them.x)) > bx * (t.x - them.x) + by * (t.y - them.y));
            // While they walk, by the steps along their way: one who comes back round a block is near as the crow flies, and lost once past it.
            const on = theirs.findLastIndex(t => off(t, here) <= 1), steps = stood || on < 0 ? behind : Math.max(behind, theirs.length - 1 - on);
            // Begun late, he is first seen well on his way: where he was first seen is then no place to go (up to him as he stands, and back,
            // over and over), but the last tile on the way to him that he does not see.
            const short = { x: here.x, y: here.y };
            for (let n = 0; n < behind; n++) {
                const t = { x: short.x + Math.sign(theirs[0].x - short.x), y: short.y + Math.sign(theirs[0].y - short.y) };
                if (hid(t)) Object.assign(short, t); else break;
            }
            const nearer = theirs.findLastIndex(hid);
            const spot = stood ? (nearer > on && (on >= 0 || behind > keep) ? theirs[nearer] : behind > keep ? short : hid(here) ? (to && !hid(to) && off(to, here) ? here : null) : mine.findLast(hid))
                : steps > keep ? theirs.at(-1 - keep) ?? theirs[0] : null;
            if (spot && (off(spot, here) || (to && off(to, here)))) { sdk.client.write.walk(spot.x, spot.y, stood > 0 || steps > keep + 1); to = spot; }
            await sdk.client.actions.waitForTicks(1);
            continue;
        }
        // Where they walked TAIL_BEHIND tiles ago; too close, the last place of its own that is far enough, else straight away from them.
        const next = behind > gap ? theirs.findLast(t => off(t, them) >= gap)
            : behind <= TAIL_NEAR ? mine.findLast(t => off(t, them) >= gap) ?? { x: here.x + (Math.sign(here.x - them.x) || -1) * 2, y: here.y + Math.sign(here.y - them.y) * 2 } : null;
        if (next && off(next, here)) sdk.client.write.walk(next.x, next.y, behind > gap * 2);
        await sdk.client.actions.waitForTicks(1);
    }
    return { end: "stood", ticks };
}
/**
 * The Temple of Light's entrance: whoever steps into the beam between its light doors is walked through, which no route tells of. "in" or
 * "out" once through, "stuck", or null when the place it goes to (`at`) is on its own side of it, or not here at all.
 */
const TEMPLE = { x: [1855, 1960], y: [4605, 4670], beam: 1917, row: 4639 };
async function throughBeam({ sdk, actions, at }) {
    const near = t => t && t.x >= TEMPLE.x[0] && t.x <= TEMPLE.x[1] && t.y >= TEMPLE.y[0] && t.y <= TEMPLE.y[1], inside = t => t.x < TEMPLE.beam;
    const here = () => sdk.client.read.location(sdk.client.read.self()), from = here();
    if (!near(at) || !near(from) || inside(at) === inside(from)) return null;
    const w = await actions.walkTo(inside(from) ? TEMPLE.beam - 3 : TEMPLE.beam + 1, TEMPLE.row, 0, { z: 0, run: true, timeoutTicks: 150 });
    if (!w?.success) return "stuck";
    sdk.client.write.walk(inside(from) ? TEMPLE.beam - 1 : TEMPLE.beam, TEMPLE.row, false);
    for (let t = 0; t < 8; t++) { await sdk.client.actions.waitForTicks(1); if (inside(here()) !== inside(from) && here().x !== TEMPLE.beam) return inside(from) ? "out" : "in"; }
    return "stuck";
}
/**
 * Where else what a step fights stands, nearest first, when there is no way to the one it was sent to (Lunar Diplomacy's Suqah in the ship's
 * cell, the nearest of forty): `sites` are the map's own, on its floor; none for somebody spoken to, who is one person.
 */
const OTHERS_TRIED = 3, OTHERS_REACH = 150;
function othersOf({ step, sites, here }) {
    if (step?.do !== "qh-npc" || !/^attack$/i.test(step.option ?? "") || !step.at || !here) return [];
    const off = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    return (sites ?? []).filter(s => (s.z ?? 0) === (step.at.z ?? 0) && off(s, step.at) > 5 && off(s, here) <= OTHERS_REACH)
        .sort((a, b) => off(a, here) - off(b, here)).slice(0, OTHERS_TRIED).map(s => ({ x: s.x, y: s.y, z: s.z ?? 0 }));
}
/** Doors that shut behind whoever opened them, and that no route knows of: the tile inside to walk to at once. */
const SHUTS_AGAIN = [{ x: 1706, y: 9706, z: 0, to: { x: 1708, y: 9706 } }]; // The Final Dawn's temple, the far eastern room
async function stepInside({ sdk, loc }) {
    const to = SHUTS_AGAIN.find(d => d.x === loc?.x && d.y === loc?.y && d.z === (loc?.z ?? 0))?.to;
    if (!to) return null;
    const there = () => { const me = sdk.client.read.location(sdk.client.read.self()); return me.x === to.x && me.y === to.y; };
    sdk.client.write.walk(to.x, to.y);
    for (let t = 0; t < 6 && !there(); t++) await sdk.client.actions.waitForTicks(1);
    return there();
}
/** "Step onto the red teleporter": a tile with nothing to click takes who walks onto it, and who stands on it already once it is off and on again. Whether it took it; null for other words. */
async function stepOnto({ sdk, loc, text = "", option = null }) {
    if (!loc || option || !/\b(?:step|stand|walk) on(?:to)?\b/i.test(text)) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), on = () => { const at = me(); return at.x === loc.x && at.y === loc.y && (at.z ?? 0) === (loc.z ?? 0); };
    const until = async (done, most) => { for (let t = 0; t < most && !done(); t++) await sdk.client.actions.waitForTicks(1); return done(); };
    for (const [dx, dy] of [[0, -1], [-1, 0], [0, 1], [1, 0]]) { if (!on()) break; sdk.client.write.walk(loc.x + dx, loc.y + dy); await until(() => !on(), 3); }
    const taken = () => { const at = me(); return (at.z ?? 0) !== (loc.z ?? 0) || Math.max(Math.abs(at.x - loc.x), Math.abs(at.y - loc.y)) > 20; };
    sdk.client.write.walk(loc.x, loc.y);
    if (!(await until(() => on() || taken(), 15))) return false;
    return until(taken, 6);
}
const cantReach = c => Boolean(c && c.success === false && (c.reason === "cant_reach" || /can.t reach/i.test(String(c.message ?? ""))));
/** A walk with no way known (a copied area, whose doors and pits no plan knows) goes on through what stands between, as a click out of reach does. */
async function walkThrough({ walk, through }) {
    const walked = await walk();
    return walked?.success === false && /^No route\b/i.test(String(walked.message ?? "")) ? through({ ...walked, reason: "cant_reach" }, async () => {
        const again = await walk();
        return again?.success === false && /^No route\b/i.test(String(again.message ?? "")) ? { ...again, reason: "cant_reach" } : again;
    }) : walked;
}
/** Walks up to a thing: right beside it, or as near as there is a way to, for one too wide to stand beside its corner (a castle's stairs). */
async function walkUp(walk) {
    let w = null;
    for (const near of [1, 2, 3]) { w = await walk(near); if (w?.success !== false || !/no route/i.test(String(w.message ?? ""))) break; }
    return w;
}
/**
 * A click the game would not walk to, tried the ways a player does: the thing's other side, the door of the room when it is a few tiles off
 * (`near`: walking up to it first led out of the fortress and round, to stand beside it through its wall), closer to it, the doors on the
 * way, then what there is to climb over. Somebody behind a counter is spoken to over it before a door is touched (`overCounter`). `denied()`: a guild said no.
 */
async function wayTo({ click, redo, near = false, otherSide, approach, openBarrier, across, overCounter = async () => false, denied = () => false }) {
    const side = await otherSide();
    if (side === "through") return { success: true, message: "went through it" };
    if (side) click = await redo();
    if (near && cantReach(click) && await openBarrier()) click = await redo();
    if (cantReach(click) || click?.reason === "timeout") { if (await approach()) click = await redo(); }
    if (denied()) return click;
    if (cantReach(click) && await overCounter()) click = await redo();
    for (let d = 0; d < 3 && cantReach(click); d++) {
        if (!await openBarrier()) break;
        click = await redo();
    }
    for (let o = 0; o < 2 && cantReach(click); o++) {
        if (!await across()) break;
        await approach();
        click = await redo();
    }
    return click;
}
/**
 * An NPC no tile beside which can be reached (behind a counter, among crates) is spoken to over what is between, as the game allows from the
 * nearest tile there is: that tile, with a way to it (`plan`) and nothing between that would stop a shot. Whether it now stands on it.
 */
const COUNTER_WIDE = 3, COUNTER_WALKS = 3;
async function overCounter({ sdk, actions, plan, target, result }) {
    if (target?.index == null || typeof plan !== "function" || typeof sdk.client.queries.projectileClear !== "function") return false;
    const z = target.z ?? 0, from = sdk.client.read.location(sdk.client.read.self()), far = t => Math.hypot(t.x - target.x, t.y - target.y), spots = [];
    if ((from.z ?? 0) !== z) return false;
    const clear = t => { try { return sdk.client.queries.projectileClear(sdk.client.read.self(), t, { x: target.x, y: target.y, z }) === true; } catch { return false; } };
    for (let x = target.x - COUNTER_WIDE; x <= target.x + COUNTER_WIDE; x++) for (let y = target.y - COUNTER_WIDE; y <= target.y + COUNTER_WIDE; y++)
        if (Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) > 1) spots.push({ x, y, z });
    let lost = 0;
    for (const t of spots.filter(clear).sort((a, b) => far(a) - far(b))) {
        if (t.x === from.x && t.y === from.y) return false; // the nearest there is, and refused from it
        if ((await plan(t.x, t.y, z, { reach: 0 }).catch(() => null))?.result !== "planned") continue;
        // Planned through a door that turns out to be locked (the Gorge's pub): the next one.
        if (!(await actions.walkTo(t.x, t.y, 0, { z, run: true, timeoutTicks: 60 }))?.success) { if (++lost >= COUNTER_WALKS) return false; continue; }
        result.overCounter = (target.name ?? "it") + "@" + target.x + "," + target.y + " from " + t.x + "," + t.y;
        return true;
    }
    return false;
}
/** "Travel to the chaos altar ..." with nothing pointed at: its talisman, held, on the ruins that lead there (`rows`: the runecrafting methods);
 * else its tiara or a Runecraft cape, worn, which lets in with a click. Null otherwise. */
function toAltar({ step, inv = [], worn = [], rows = [] }) {
    const why = String(step?.why ?? "");
    const which = /^enter the (\w+) altar\b/i.exec(why)?.[1] ?? (step?.at || step?.ids?.length ? null : /^(?:travel|go) to the (\w+) altar\b/i.exec(why)?.[1]);
    const talisman = which && inv.find(i => lower(i.name) === lower(which) + " talisman");
    const entry = which && rows.map(r => r.at?.entry).find(e => e?.tile && (e.use ?? []).some(u => lower(u) === lower(which) + " talisman"));
    const pass = talisman ? null : new RegExp("^(?:(?:runecraft|runecrafting|max) cape|" + which + " tiara)\\b", "i"), on = pass && worn.some(i => pass.test(i?.name ?? "")), has = pass && inv.find(i => pass.test(i.name));
    if (entry && (on || has)) return { ...step, do: "qh-loc", ids: entry.locIds ?? [], option: "Enter", wear: on ? [] : [has.name], at: { x: entry.tile.x, y: entry.tile.y, z: entry.tile.z ?? 0 } };
    return entry && talisman ? { ...step, do: "qh-use", item: talisman.name, kind: "loc", ids: entry.locIds ?? [], at: { x: entry.tile.x, y: entry.tile.y, z: entry.tile.z ?? 0 } } : null;
}
/**
 * On a map of places just opened (the glider's), the button of the one the words name: its label, then the button the interface lists next
 * to it. Waits for the flight. The place's name, or null when no open interface shows one the words name.
 */
async function pickPlace({ sdk, text }) {
    await sdk.client.actions.waitForTicks(2);
    for (const { groupId } of sdk.client.read.getInterfaces?.() ?? []) {
        const parts = sdk.client.read.interfaceComponents?.(groupId) ?? [], place = c => String(c?.text ?? "").replace(/<br>/g, " ").trim();
        const label = parts.find(c => place(c) && lower(text).includes(lower(place(c))) && parts.some(b => b.id === c.id + 1 && /_button$/.test(b.name ?? "")));
        if (!label) continue;
        const from = sdk.client.read.location(sdk.client.read.self()), still = () => { const at = sdk.client.read.location(sdk.client.read.self()); return Math.max(Math.abs(at.x - from.x), Math.abs(at.y - from.y)) < 20; };
        sdk.client.write.clickComponent(parts.find(b => b.id === label.id + 1).uid, 1);
        for (let t = 0; t < 20 && still(); t++) await sdk.client.actions.waitForTicks(1);
        return place(label);
    }
    return null;
}
/** Turn the way the words say to look (Words.LOOK): a player faces the way it last walked, so one tile back and one on. That way, or null. */
async function lookTo({ sdk, text }) {
    const way = lower(Words.LOOK.exec(text ?? "")?.[1]), push = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] }[way];
    if (!push || !sdk.client.write?.walk) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), step = async (x, y) => { sdk.client.write.walk(x, y, false); for (let t = 0; t < 4 && (me().x !== x || me().y !== y); t++) await sdk.client.actions.waitForTicks(1); return me().x === x && me().y === y; };
    const { x, y } = me();
    const back = await step(x - push[0], y - push[1]);
    return (await step(back ? x : x + push[0], back ? y : y + push[1])) ? way : null;
}
/**
 * "Push the south-west monolith north once.": what is pushed goes away from the player, so it stands on the other side first (one or two
 * tiles wide; either tile of that side). The way, or null: other words, or no way to that side.
 */
async function standToPush({ sdk, actions, npc, text }) {
    const way = lower(/\bpush\b[^.]* (north|south|east|west)(?= (?:once|twice)\b|\.|$)/i.exec(text ?? "")?.[1]);
    const sides = { north: [[0, -1], [1, -1]], south: [[0, 1], [0, 2], [1, 2]], east: [[-1, 0], [-1, 1]], west: [[1, 0], [2, 0], [2, 1]] }[way];
    if (!sides || !npc) return null;
    for (const [dx, dy] of sides) {
        const x = npc.x + dx, y = npc.y + dy;
        await actions.walkTo(x, y, 0, { z: npc.z ?? 0, timeoutTicks: 30 });
        const me = sdk.client.read.location(sdk.client.read.self());
        if (me?.x === x && me?.y === y) return way;
    }
    return null;
}
/** The monkeys' warehouse (Monkey Madness I): its light floor calls the guards, so to the crate by the dark one, along the east wall. */
const WAREHOUSE = { inside: [2756, 2769, 2764, 2773], by: [[2768, 2766], [2768, 2769]] };
async function roundFloor({ sdk, step }) {
    if (!/\bnot walk on the light floor\b/i.test(step?.why ?? "") || !sdk.client.write?.walk) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), [x0, x1, y0, y1] = WAREHOUSE.inside, on = ([x, y]) => me().x === x && me().y === y;
    if (me().x < x0 || me().x > x1 || me().y < y0 || me().y > y1 || on(WAREHOUSE.by.at(-1))) return null;
    for (const t of WAREHOUSE.by) { sdk.client.write.walk(t[0], t[1], false); for (let n = 0; n < 12 && !on(t); n++) await sdk.client.actions.waitForTicks(1); }
    return on(WAREHOUSE.by.at(-1));
}
/**
 * The step has no way on foot from here, and an earlier step went in there by a click (`log.ways`): that step again. `here`: where it is by
 * the map. Null when it is there, was not refused, or knows no such way.
 */
const REALM_WIDE = 200;
/**
 * By an item kept after it took it somewhere (Holy Grail's whistle; `held`, what it carries): out of there by the same item where it stands,
 * and back in by it from where it was used. That use again, or null.
 */
function byItem({ ways, step, here, held }) {
    const kept = ways.filter(w => w.do === "qh-item" && w.item && !w.with?.length && held.some(n => lower(n) === lower(w.item)));
    if (apart(here, step.at) <= REALM_WIDE) return null;
    const back = kept.find(w => w.at && apart(w.to, step.at) <= REALM_WIDE);
    return back ?? (out => out && { ...out, at: null })(kept.find(w => apart(w.to, here) <= REALM_WIDE)) ?? null;
}
/** A way back in that has itself had no route this often is none (`shut`, counted by `questLogAfter`); one refused less goes first. */
const SHUT_MOST = 2;
function wayBack({ log, step, here, held = [] }) {
    if (!step?.at || !here || !/No route/.test(log?.last?.why ?? "") || log.last.step !== stepWords(step).slice(0, 160)) return null;
    const near = apart(here, step.at), ways = [...(log.ways ?? [])].reverse().filter(w => !(w.shut >= SHUT_MOST)).sort((a, b) => (a.shut ?? 0) - (b.shut ?? 0));
    const way = ways.find(w => w.do !== "qh-item" && apart(w.to, step.at) <= 120 && near > 200) ?? byItem({ ways, step, here, held });
    if (!way) return null;
    const { to: _, with: __, shut: ___, ...played } = way;
    return { ...played, quest: step.quest, questName: step.questName, skill: "questing", helperQuest: true, helper: { kind: "Again", text: played.why }, ...(step.keep ? { keep: step.keep } : {}), ...(step.fetch ? { fetch: step.fetch } : {}), again: "way" };
}
/** Where a click took it over something no way on foot leads back across (`plan`, from where it is now): a lake by tree and plank; else null. */
async function hoppedTo({ plan, from, to }) {
    if (typeof plan !== "function" || !from || !to || to.x >= INSTANCE_X || from.x >= INSTANCE_X || apart(from, to) < 2 || apart(from, to) > JUMP) return null;
    const back = await plan(from.x, from.y, from.z ?? 0, { reach: 1 }).catch(() => null);
    return back?.result === "no-route" ? { x: to.x, y: to.y, z: to.z ?? 0 } : null;
}
/** A step "through" a thing that took it to the far side: that thing and which way it went ({ step, name, x, y, dx, dy }), else null. */
function wentThrough({ step, loc, from, to }) {
    const dx = (to?.x ?? 0) - (from?.x ?? 0), dy = (to?.y ?? 0) - (from?.y ?? 0), far = Math.max(Math.abs(dx), Math.abs(dy));
    if (!loc || !from || !to || (from.z ?? 0) !== (to.z ?? 0) || far < 2 || far > 5 || !/\bthrough\b/i.test(step?.why ?? "")) return null;
    return { step: stepWords(step), name: loc.name, x: loc.x, y: loc.y, dx: Math.abs(dx) === far ? Math.sign(dx) : 0, dy: Math.abs(dx) === far ? 0 : Math.sign(dy) };
}
const FURTHER = 8, ASIDE = 3;
/** Through one already (`log.through`) and on its far side, the step the same: the next of that name the same way on is the one it means. */
function furtherOn({ log, step, seen = [], here }) {
    const t = log?.through, on = (a, b) => (a.x - b.x) * t.dx + (a.y - b.y) * t.dy, aside = (a, b) => Math.abs(t.dx ? a.y - b.y : a.x - b.x);
    if (step?.do !== "qh-loc" || !t || !here || t.step !== stepWords(step) || on(here, t) <= 0 || on(here, t) > 5 || aside(here, t) > ASIDE) return step;
    const next = seen.filter(l => l.name === t.name && (l.z ?? 0) === (here.z ?? 0) && aside(l, t) <= ASIDE && on(l, t) > 0 && on(l, t) <= FURTHER).sort((a, b) => on(a, t) - on(b, t))[0];
    return next ? { ...step, ids: [next.id], at: { x: next.x, y: next.y, z: next.z ?? 0 } } : step;
}
/**
 * No route to the step, and earlier clicks crossed to where it is (`log.hops`, in order): the next of them from `here`, one after another.
 * Null when it was not refused, knows no such crossing, or is over already.
 */
function crossBack({ log, step, here }) {
    if (!step?.at || !here || !/No route/.test(log?.last?.why ?? "") || log.last.step !== stepWords(step).slice(0, 160)) return null;
    // The crossing that ends nearest to it: the way back may set it down within reach of it too, on the shore.
    const hops = log.hops ?? [], ends = hops.map(h => ((h.to.z ?? 0) === (step.at.z ?? 0) ? apart(h.to, step.at) : Infinity)), end = ends.lastIndexOf(Math.min(...ends));
    if (end < 0 || ends[end] > HOP_ENDS) return null;
    let first = end;
    while (first > 0 && hops[first].at && apart(hops[first - 1].to, hops[first].at) <= HOP_JOINS) first -= 1;
    const chain = hops.slice(first, end + 1), off = chain.map(h => ((h.to.z ?? 0) === (here.z ?? 0) ? apart(h.to, here) : Infinity)), least = Math.min(...off), on = least <= HOP_ON ? off.lastIndexOf(least) : -1; // the far bank of the nearest
    if (on === chain.length - 1) return null;
    const { to: _, with: __, ...played } = chain[on + 1];
    return { ...played, quest: step.quest, questName: step.questName, skill: "questing", helperQuest: true, helper: { kind: "Again", text: played.why }, ...(step.keep ? { keep: step.keep } : {}), again: "hop" };
}
/** "Re-enter the Kharazi Jungle.", with no place given: the tile an earlier step of the quest sent it to by that name (`log.places`). */
function toNamedPlace({ log, step }) {
    const name = step?.do === "qh-words" && !step.at ? BACK_TO.exec(String(step.why ?? ""))?.[1].trim() : null, at = name && log?.places?.[name];
    return at ? { ...step, do: "qh-walk", at } : step;
}
/** With no way to the step's place: whether what it sees of it here is another place's (Eagles' Peak: Nickolaus in the nest, not in his camp), tried twice. */
const elsewhere = (step, here, fails = 0) => Boolean(fails >= 2 && step?.at && here && Math.max(Math.abs(here.x - step.at.x), Math.abs(here.y - step.at.y)) > 100);
const HERD_FORGET = 4, HERD_MOST = 200, HERD_STILL = 8; // prods of one animal, and prods in a row that did not move it
const SIDES = [[1, 0], [0, -1], [0, 1], [-1, 0]];
/**
 * The pushes ([dx, dy] each) that bring an animal from `from` to within HERD_NEAR of `to`, straight ones only, as a click on it from a corner
 * steps to its side first; [] when there, null when there is no way. A push sends it RUN tiles, or as far as is open. `shut(tile)`: neither it
 * nor its driver can stand there; `refused(tile, push)`: a push that did not work (a fence). A turn costs the walk round it.
 */
const TURN = 2, HERD_AROUND = 40, RUN = 4, HERD_NEAR = 2;
const nearTo = (t, to) => Math.max(Math.abs(t.x - to.x), Math.abs(t.y - to.y)) <= HERD_NEAR;
function driveTo({ from, to, shut = () => false, refused = () => false }) {
    const queue = [[{ x: from.x, y: from.y, side: -1, back: null }]], seen = new Set();
    const away = p => Math.abs(p.x - from.x) > HERD_AROUND + Math.abs(to.x - from.x) || Math.abs(p.y - from.y) > HERD_AROUND + Math.abs(to.y - from.y);
    for (let cost = 0; cost < queue.length; cost++) for (const p of queue[cost] ?? []) {
        if (nearTo(p, to)) { const way = []; for (let q = p; q.back; q = q.back) way.unshift(SIDES[q.side]); return way; }
        const key = p.x + "," + p.y + "," + p.side;
        if (seen.has(key)) continue;
        seen.add(key);
        SIDES.forEach((push, side) => {
            if (shut({ x: p.x - push[0], y: p.y - push[1] })) return;
            let at = p;
            for (let n = 0; n < RUN && !(n && nearTo(at, to)); n++) {
                const next = { x: at.x + push[0], y: at.y + push[1] };
                if (refused(at, push) || shut(next) || away(next)) break;
                at = next;
            }
            if (at !== p) (queue[cost + 1 + (p.side < 0 || p.side === side ? 0 : TURN)] ??= []).push({ ...at, side, back: p });
        });
    }
    return null;
}
/**
 * Drive an animal to `to` (Sheep Herder's gate): a prod sends it up to RUN tiles the way its prodder faces, so stand behind it (a plain click
 * on the tile: planning each walk took nine ticks a prod, seen live), prod, and wait until it stands again; near the tile it is prodded
 * as it is, and goes in. Where a push stopped short is learnt and gone round; when that leaves no way it is forgotten, as another player's
 * prod looks the same. Over when it is out of view (penned, its options gone).
 */
async function herd({ sdk, actions, npc, to, option = "Prod" }) {
    const now = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => n.index === npc.index && n.id === npc.id && (n.options ?? []).includes(option)) ?? null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), on = t => me().x === t.x && me().y === t.y, same = (a, b) => a.x === b.x && a.y === b.y;
    const blocked = new Map(), bad = new Map(), edge = (t, push) => t.x + "," + t.y + ">" + push;
    const shut = t => { const k = t.x + "," + t.y; if (!blocked.has(k)) blocked.set(k, sdk.client.queries.tileBlocked?.(sdk.client.read.self(), { x: t.x, y: t.y, z: npc.z ?? 0 }) === true); return blocked.get(k); };
    const refused = (t, push) => (bad.get(edge(t, push)) ?? 0) >= 2;
    const count = (t, push, n) => bad.set(edge(t, push), (bad.get(edge(t, push)) ?? 0) + n);
    let it = now(), still = 0, forgot = 0;
    if (it) await actions.walkTo(it.x, it.y, 1, { z: it.z ?? 0, run: true, timeoutTicks: 40 }).catch(() => null);
    for (let i = 0; i < HERD_MOST && still < HERD_STILL && (it = now()); i++) {
        const was = { x: it.x, y: it.y };
        let push = null;
        if (!nearTo(was, to)) {
            push = driveTo({ from: was, to, shut, refused })?.[0];
            if (!push && bad.size && forgot++ < HERD_FORGET) { bad.clear(); continue; }
            if (!push) return { success: false, message: "no way to drive it from " + was.x + "," + was.y };
            const behind = { x: was.x - push[0], y: was.y - push[1] };
            if (!on(behind) && sdk.client.write?.walk) {
                const far = Math.max(Math.abs(me().x - behind.x), Math.abs(me().y - behind.y));
                if (far <= 8) { sdk.client.write.walk(behind.x, behind.y, true); for (let t = 0; t < far + 3 && !on(behind); t++) await sdk.client.actions.waitForTicks(1); }
            }
            if (!on(behind)) await actions.walkTo(behind.x, behind.y, 0, { z: it.z ?? 0, run: true, timeoutTicks: 12 }).catch(() => null);
            const there = now();
            if (there && !same(there, was)) continue; // it wandered meanwhile
            if (!on(behind)) { count(was, push, 2); still++; continue; }
        }
        await actions.interactNpc(now() ?? it, option, { timeoutTicks: 10 });
        // It sets off the tick after, and stands again some tiles on.
        let last = was, idle = 0;
        for (let t = 0; t < RUN + 4 && idle < 2 && (it = now()); t++) {
            idle = same(it, last) ? idle + 1 : 0; last = { x: it.x, y: it.y };
            if (push && nearTo(it, to)) break;
            await sdk.client.actions.waitForTicks(1);
        }
        if (!it) break;
        if (same(last, was)) { if (push) count(was, push, 1); still++; continue; }
        still = 0;
        if (!push || nearTo(last, to)) continue;
        const gone = (last.x - was.x) * push[0] + (last.y - was.y) * push[1], straight = last.x - was.x === gone * push[0] && last.y - was.y === gone * push[1];
        if (gone <= 0 || !straight) count(was, push, 2); // nudged aside: a fence before it
        else if (gone < RUN) count(last, push, 2);
    }
    it = now();
    return !it ? { success: true, message: "driven in" } : { success: false, message: (still >= HERD_STILL ? "it would not move from " : "still outside at ") + it.x + "," + it.y };
}
/** A step for an NPC that gives no place and none in view: with the nearest the map has of the name its words give (what an item is used on, for a use). */
function whereItLives(step, { here = null, npcs = [], names = [], npcsNamed = () => [] } = {}) {
    if ((here?.x ?? 0) >= INSTANCE_X) return step; // in a quest's own copy it is somebody of that copy (Crab Quest's crab)
    const use = step?.do === "qh-use" && step.kind === "npc";
    if (!step || !(use || step.do === "qh-npc") || step.at || npcs.some(e => Helper.showsAs(e, step.ids ?? []))) return step;
    const who = Words.namedIn(use ? String(step.why).replace(/^.*? on (?=(?:an?|the|one|any)\b)/i, "") : step.why, names), spot = who ? npcsNamed([who])?.[0] : null;
    return spot ? { ...step, at: { x: spot.x, y: spot.y, z: spot.z ?? 0 } } : step;
}
const QUICK_OPENS = 3, QUICK_MOST = 15;
/** A short talk read to its end and no longer: what comes of it is waiting (a villager lured follows for a few ticks only). */
async function saidQuick(sdk) {
    for (let t = 0, quiet = 0, heard = false; t < QUICK_MOST && quiet < (heard ? 1 : QUICK_OPENS); t++) {
        if (sdk.client.read.getDialog?.()) { sdk.client.write.continueDialog(); heard = true; quiet = 0; } else quiet += 1;
        await sdk.client.actions.waitForTicks(1);
    }
}
const ROB_ROUNDS = 4, BLOWS_MOST = 6, SEEN_FROM = 15, HIDE_WITHIN = 14, SPOTS_MOST = 3, LEADS_MOST = 100, LED_MOST = 20;
/**
 * A pocket picked by a trick (`step.rob`; The Feud). "distract": the talk with `npc`, then the one nearest to it that offers Pickpocket.
 * "knock-out": `npc` is lured to a tile nobody else can see (the client's own sight lines), struck there until it sleeps, and robbed.
 */
async function rob({ sdk, actions, npc, step, talkOn }) {
    const all = () => sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], me = () => sdk.client.read.location(sdk.client.read.self()), can = (n, o) => (n.options ?? []).includes(o);
    const gap = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    if (step.rob === "distract") {
        await actions.interactNpc(npc, "Talk-to", { timeoutTicks: 30 }); await talkOn();
        const who = all().find(n => n.index === npc.index) ?? npc;
        const mark = all().filter(n => n.index !== npc.index && can(n, "Pickpocket")).sort((a, b) => gap(a, who) - gap(b, who))[0];
        return mark ? actions.interactNpc(mark, "Pickpocket", { timeoutTicks: 20 }) : { success: false, message: "nobody near " + npc.name + " to rob" };
    }
    const it = () => all().find(n => n.index === npc.index) ?? null;
    const sees = (from, z = me().z ?? 0) => all().some(n => n.index !== npc.index && (n.options ?? []).some(o => /^(?:pickpocket|attack|talk-to)$/i.test(o)) && gap(n, from) <= SEEN_FROM
        && sdk.client.queries.projectileClear?.(sdk.client.read.self(), { x: from.x, y: from.y, z }, { x: n.x, y: n.y, z }) !== false);
    // Whoever follows walks and opens no door, and only for some 25 ticks.
    const leads = async t => { const way = await sdk.client.actions.planRoute(t.x, t.y, t.z, { avoid: ["charter_ships"], teleports: false, reach: 0 }); return !way || (way.result === "planned" && (way.legs ?? []).every(l => l.kind === "walk") && (way.cost ?? 0) <= LED_MOST); };
    const tried = new Set(); let why = "no place out of sight";
    for (let round = 0; round < ROB_ROUNDS && it(); round++) {
        if (sees(me()) || gap(me(), it()) > 2) {
            const from = me(), spots = [];
            for (let dx = -HIDE_WITHIN; dx <= HIDE_WITHIN; dx++) for (let dy = -HIDE_WITHIN; dy <= HIDE_WITHIN; dy++) spots.push({ x: from.x + dx, y: from.y + dy, z: from.z ?? 0 });
            const hidden = [];
            let ways = 0;
            for (const t of spots.sort((a, b) => gap(a, from) - gap(b, from))) {
                if (hidden.length >= SPOTS_MOST || ways >= LEADS_MOST) break;
                if (tried.has(t.x + "," + t.y) || sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) === true || sees(t, t.z)) continue;
                ways += 1;
                if (!await leads(t)) { tried.add(t.x + "," + t.y); continue; }
                hidden.push(t);
            }
            if (!it()) return { success: false, message: "it went away" };
            if (!hidden.length) return { success: false, message: why };
            if (can(it(), "Lure")) { await actions.interactNpc(it(), "Lure", { timeoutTicks: 30 }); await saidQuick(sdk); }
            for (const t of hidden) {
                tried.add(t.x + "," + t.y);
                if ((await actions.walkTo(t.x, t.y, 0, { z: t.z, run: false, timeoutTicks: 25 }).catch(() => null))?.success) break;
            }
            for (let t = 0; t < 6 && it() && gap(me(), it()) > 2; t++) await sdk.client.actions.waitForTicks(1);
        }
        if (!it() || gap(me(), it()) > 2) { why = "it did not follow out of sight"; continue; }
        if (sees(me())) { why = "somebody can still see: no place out of sight"; continue; }
        for (let blow = 0; blow < BLOWS_MOST && it(); blow++) {
            const since = sdk.client.read.tick?.() ?? 0;
            await actions.interactNpc(it(), "Knock-Out", { timeoutTicks: 15 });
            for (let t = 0; t < 3 && !asleep(it(), since); t++) await sdk.client.actions.waitForTicks(1);
            if (asleep(it(), since)) return actions.interactNpc(it(), "Pickpocket", { timeoutTicks: 12 });
            if (sees(me())) break;
        }
        why = "it was not knocked out";
    }
    return { success: false, message: why };
}
/** Struck down since `since`: it snores over its head. */
const asleep = (npc, since) => /^z{3,}/i.test(npc?.chat ?? "") && (npc.chatTick ?? -1) >= since;
/** A talk it was driven off twice running is seen through, as a player does among weaker or unshakable attackers (the bandits' camp). */
const leftTwice = (step, log) => /^qh-/.test(step?.do ?? "") && (log?.trail?.length ?? 0) >= 2 && log.trail.slice(-2).every(t => t.startsWith(step.do + " FAILED: leaving: "));
/** What it does is the way out itself, or done among creatures it need not kill: running from them only keeps it there. */
const goingOut = step => step?.do === "qh-loc" ? /^(?:exit|leave|escape)\b/i.test(String(step.why ?? "")) : step?.do === "qh-use" && /^Use the sulphuric acid on the egg sac\b/i.test(String(step.why ?? ""));
const standsFor = (step, log) => goingOut(step) || leftTwice(step, log) || foughtFor(step, log) || (step?.do === "qh-take" ? /^qh-take INTERRUPTED: attacked\b/.test((log?.trail ?? []).filter(t => !/^qh-npc IN_PROGRESS: did some of it\b/.test(t)).at(-1) ?? "") : step?.do === "qh-npc" && /^talk-to$/i.test(step.option ?? "") && (log?.trail?.length ?? 0) >= 2 && log.trail.slice(-2).every(t => /^qh-npc IN_PROGRESS: did some of it\b/.test(t)));
/** Waits, up to `most` ticks, until no NPC called `name` is seen within a room's reach (5 tiles) of `loc`; whether they left. */
async function waitGone({ sdk, name, loc, most = 200 }) {
    const there = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).some(n => String(n.name ?? "").toLowerCase() === name && (n.z ?? 0) === (loc.z ?? 0) && Math.max(Math.abs(n.x - loc.x), Math.abs(n.y - loc.y)) <= 5);
    for (let t = 0; there(); t += 2) { if (t >= most) return false; await sdk.client.actions.waitForTicks(2); }
    return true;
}
/**
 * In a quest's own copy of a place, whose steps name the real place's tiles: the step with its tile in the copy (`copy`), when its target
 * is not in view, so it is walked to (A Soul's Bane's next room, taken for a silent scene and left by Home Teleport). `template(x, y, z)`:
 * the real tile a copy's tile shows. `locs`: the objects of its kind in view: with none of them at its tile it is still walked to (`afar`),
 * since an object of the same id nearby may be another way altogether (Neypotzli's entrances). The step itself when the copy is of another place, or turned there.
 */
const COPY_REACH = 64;
const CHUNKS = 7; // each way: a scene is 13 of them across
/** Where a copy near `here` has the map's tile `at`, chunk by chunk, or null. */
function partOf(at, here, template) {
    const chunk = v => v >> 3;
    for (let i = -CHUNKS; i <= CHUNKS; i++) for (let j = -CHUNKS; j <= CHUNKS; j++) {
        const x0 = (chunk(here.x) + i) << 3, y0 = (chunk(here.y) + j) << 3, z = here.z ?? 0, of = template(x0, y0, z);
        if (!of || chunk(of.x) !== chunk(at.x) || chunk(of.y) !== chunk(at.y) || (of.z ?? 0) !== (at.z ?? 0)) continue;
        for (let k = 0; k < 64; k++) { const x = x0 + (k & 7), y = y0 + (k >> 3), t = template(x, y, z); if (t && t.x === at.x && t.y === at.y) return { x, y, z }; }
    }
    return null;
}
function inCopy(step, { here, template, seen = false, locs = [] } = {}) {
    if (seen && !locs.length || !/^qh-/.test(step?.do ?? "") || !step.at || step.at.x >= INSTANCE_X || (here?.x ?? 0) < INSTANCE_X) return step;
    const real = template(here.x, here.y, here.z ?? 0);
    // A copy may be put together from several places (the mill's cellar and the end of its tunnel, seen live): the chunk that is the step's own.
    if (!real || (real.z ?? 0) !== (step.at.z ?? 0) || Math.max(Math.abs(real.x - step.at.x), Math.abs(real.y - step.at.y)) > COPY_REACH) { const spot = partOf(step.at, here, template); return spot ? { ...step, at: spot, real: step.at, copy: true } : step; }
    const at = { x: here.x + step.at.x - real.x, y: here.y + step.at.y - real.y, z: here.z ?? 0 }, back = template(at.x, at.y, at.z);
    return back && back.x === step.at.x && back.y === step.at.y ? { ...step, at, real: step.at, copy: true, ...(seen && !locs.some(l => Math.max(Math.abs(l.x - at.x), Math.abs(l.y - at.y)) <= 3) ? { afar: true } : {}) } : step;
}
const EXIT = /^(exit|leave|escape|quit|go-?back|return|disembark)\b/i;
/** `planned`: the guide's step this one is an errand for; `cooling`: Home Teleport, the only way to that errand, cannot be cast yet. */
function inInstance({ here = null, step = {}, dialog = null, quiet = 0, npcs = [], locs = [], ground = [], screen = false, planned = null, cooling = false } = {}) {
    const watch = { do: "watch", why: "in a scene", questName: step?.questName ?? null, prefer: step?.prefer ?? [] };
    if (dialog) return watch;
    const named = (list, name) => Boolean(name) && list.some(e => String(e?.name ?? "").toLowerCase() === String(name).toLowerCase());
    const tile = step?.at ?? step?.tile ?? null;
    // A Quest Helper step whose NPC, object or item is here by its ids, or that is done in the bag or an interface, is played here,
    // whatever tile it names (a quest's own copy of a place keeps the place's coordinates in its steps: A Ruff Situation's outlaws).
    const seen = [...npcs, ...locs].some(e => [e?.id, e?.displayId, e?.shownId].some(id => id != null && (step?.ids ?? []).includes(id)));
    if (/^qh-/.test(step?.do ?? "") && (seen || ["qh-combine", "qh-item", "qh-widget", "qh-emote", "qh-sail"].includes(step.do))) return step;
    // A puzzle of words alone whose `screen` is open (pipesOpen).
    if (step?.do === "qh-words" && screen) return step;
    // A fight's creatures roam all of the place: looked for there (lookRound).
    if (step?.do === "qh-npc" && step.option === "Attack" && (step.quest || step.questName)) return step;
    // On an object that no tile is told for, it is wherever the player stands (building Pandemonium's cargo hold aboard its boat).
    if (step?.do === "qh-loc" && !tile) return step;
    // So is somebody the guide names no tile for (Crab Quest's crab, past the sharks, seen live).
    if (step?.do === "qh-npc" && !tile && step.ids?.length && (step.quest || step.questName)) return step;
    // An item to pick up lies on the floor of the same place (Eagles' Peak's silver feather, seen live).
    if (step?.do === "qh-take" && (!tile || ground.some(g => (step.ids ?? []).includes(g?.id)))) return step;
    const quest = Boolean(step?.questName || step?.quest || step?.qh);
    if (quest && ((tile?.x ?? 0) >= INSTANCE_X || named(npcs, step.npc) || named(locs, step.object ?? step.loc))) return step;
    if (quiet < QUIET_SCENES) return watch;
    const exit = locs.map(l => ({ l, option: (l?.options ?? []).find(o => EXIT.test(String(o))) })).filter(e => e.option)
        .sort((a, b) => (a.l.distance ?? 0) - (b.l.distance ?? 0))[0];
    // A potion is no more than wished for: what can be played here is, without it. Food is worth the trip.
    const wished = [...(step?.items ?? []), ...(step?.item ? [step.item] : [])], spares = /^(?:withdraw|buy)$/.test(step?.do ?? "") && wished.length > 0 && wished.every(n => /\(\d\)$/.test(n));
    const facing = planned?.do === "qh-npc" && planned.option === "Attack" && npcs.some(n => [n?.id, n?.shownId].some(id => id != null && (planned.ids ?? []).includes(id)));
    if ((spares || facing || (!exit && cooling)) && planned && planned !== step && /^qh-(?!get)/.test(planned.do ?? "") && inInstance({ here, step: planned, quiet, npcs, locs, ground, screen }) === planned) return planned;
    const why = "an instance with nothing to watch or do" + (step?.do && !/^qh-(?!get)|^idle|^watch|^wait/.test(step.do) ? " (it wants to " + [step.do, ...(step.items ?? (step.item ? [step.item] : []))].join(" ").slice(0, 50) + ")" : "");
    return exit ? { do: "leave-scene", exit: { name: exit.l.name, option: exit.option, x: exit.l.x, y: exit.l.y }, why: why + ": " + exit.option + " by the " + exit.l.name }
        : { do: "home", why: why + ": home teleport", ...(quest && step.quest ? { quest: step.quest, questName: step.questName, strands: true, ...(step.do === "withdraw" && step.forMethod === "questing" ? { fetches: step.items ?? [] } : {}) } : {}) };
}
/** A quest's battle on a town's own tiles, begun anew once left (Song of the Elves' two Ardougnes): no place in it tells it from the town, only the step. */
const ownBattle = step => step?.quest === "song_of_the_elves" && /^Kill the (?:1[01] mourners|15 knights)\b/i.test(step.why ?? "");
/** Whether whoever the step wants is looked for that way: in a copy of a place, a foe, or anybody the step gives no place for (Crab Quest's crab). */
const looksAbout = (step, copied = false) => Boolean((copied || step?.copy) && (step?.option === "Attack" || !step?.at));
/**
 * An object step with no place, and none of its objects in view (or each in view tried in vain): it walks to where the map has one, the
 * next one after a failed try. A player walks the dungeon until it sees one (the Observatory's marked chests, seen live: the crate by the stairs searched 88 times). Within
 * PLACED_FAR tiles, so in the place it is in. "Chest@x,y", or null.
 */
const PLACED_FAR = 80;
/** `real(tile)`: the map's own tile a tile of a quest's private copy shows; what the map has is walked to in the copy, over its stairs. */
async function toPlaced({ sdk, actions, step, shows, tries = 0, real = t => t }) {
    if (step?.at || !step?.ids?.length) return null;
    const seen = (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).filter(l => shows(l, step.ids));
    if (seen.length > tries) return null;
    const me = sdk.client.read.location(sdk.client.read.self()), on = real(me) ?? me, copied = on.x !== me.x || on.y !== me.y;
    let sites = [], ways = [];
    try {
        const all = (sdk.data.cache.objectSites?.({ name: /./, near: { x: on.x, y: on.y, ...(copied ? {} : { z: on.z ?? 0 }) }, radius: PLACED_FAR, limit: 500 }) ?? []).map(s => ({ ...s, x: s.x + me.x - on.x, y: s.y + me.y - on.y }));
        ways = all.filter(s => /ladder|stair/i.test(s.name ?? ""));
        sites = all.filter(s => shows(s, step.ids))
        .sort((a, b) => ((a.z ?? 0) !== (me.z ?? 0)) - ((b.z ?? 0) !== (me.z ?? 0))); } catch { return null; }
    // Nowhere round here (it died and woke in Lumbridge): the one place in the world that has it.
    if (!sites.length && !seen.length && !copied) {
        const rows = [...new Set(step.ids.map(id => sdk.data.cache.locType?.(id)?.name).filter(Boolean))].flatMap(name => { try { return sdk.data.cache.objectSites?.({ name, id: step.ids, limit: 5000 }) ?? []; } catch { return []; } }).filter(s => step.ids.includes(s.id));
        const to = rows[0];
        if (!to || rows.some(s => Math.max(Math.abs(s.x - to.x), Math.abs(s.y - to.y)) > PLACED_FAR)) return null;
        await actions.walkTo(to.x, to.y, 2, { z: to.z ?? 0, run: true, timeoutTicks: 1500 }).catch(() => null);
        return to.name + "@" + to.x + "," + to.y;
    }
    const rest = sites.filter(s => !seen.some(l => l.x === s.x && l.y === s.y)), turn = tries % ((seen.length + rest.length) || 1);
    const to = turn < seen.length ? null : rest[turn - seen.length];
    if (!to) return null;
    if (copied && (to.z ?? 0) !== (me.z ?? 0)) await takeStairs({ sdk, actions, floor: (to.z ?? 0) < (me.z ?? 0) ? "Climb-down" : "Climb-up",
        leads: l => ways.some(w => (w.z ?? 0) === (to.z ?? 0) && Math.max(Math.abs(w.x - l.x), Math.abs(w.y - l.y)) <= 2) });
    await actions.walkTo(to.x, to.y, 2, { z: to.z ?? 0, run: true, timeoutTicks: 150 }).catch(() => null);
    return to.name + "@" + to.x + "," + to.y;
}
/**
 * A fight may close in the place itself, on the real map's tiles (The Ides of Milk's bull takes the cow field and its gates; live
 * 2026-12-23: bots that let him out with no food stood at the gate, "No route" to every bank). With a gate in view that offers a way out
 * and no route (`plan`, the travel planner) to where the step goes, or home when it names no place: that gate, by the option that does
 * not ask first. The step itself while the planner finds a way or cannot say, for a quest's fight or what is used where it stands, and for
 * a quest's step in this very place (IN_PLACE tiles, the same floor): Eagles' Peak has it shout across a chasm no way leads over.
 * `refused(loc)`: a way out that would not be reached a moment ago, in the next cave by the map (Zogre Flesh Eaters, seen live).
 */
const IN_PLACE = 64, FAR_EXIT = 15; // an exit further off than this takes a way to it
const QUICK_EXIT = /^quick-?(?:escape|exit|leave)\b/i, HOME = { x: 3222, y: 3218, z: 0 };
async function sealedExit(step, { here = null, locs = [], plan = null, refused = () => false } = {}) {
    if (!step || !here || here.x >= INSTANCE_X || typeof plan !== "function") return step;
    const own = /^qh-/.test(step.do ?? "");
    if (own && (step.option === "Attack" || !step.at)) return step;
    if (own && (step.at.z ?? 0) === (here.z ?? 0) && Math.max(Math.abs(step.at.x - here.x), Math.abs(step.at.y - here.y)) <= IN_PLACE) return step;
    const exits = locs.map(l => ({ l, option: (l?.options ?? []).find(o => QUICK_EXIT.test(String(o))) ?? (l?.options ?? []).find(o => EXIT.test(String(o))) }))
        .filter(e => e.option && !refused(e.l)).sort((a, b) => (a.l.distance ?? 0) - (b.l.distance ?? 0));
    if (!exits.length) return step;
    const to = own ? step.at : HOME, way = await Promise.resolve().then(() => plan(to.x, to.y, to.z ?? 0)).catch(() => null);
    // The planner goes by the map: a door it means to open where one of these stands now, which offers no such thing, is no way out.
    const shut = (way?.legs ?? []).some(leg => { const t = leg?.transport, e = t?.object && exits.find(e => e.l.x === t.object.x && e.l.y === t.object.y); return e && !e.l.options.some(o => o && lower(t.menu).startsWith(lower(o))); });
    if (way?.result !== "no-route" && !shut) return step;
    const { l, option } = exits[0];
    if ((l.distance ?? 0) > FAR_EXIT && (await Promise.resolve().then(() => plan(l.x, l.y, l.z ?? here.z ?? 0)).catch(() => null))?.result === "no-route") return step;
    return { do: "leave-scene", sealed: true, exit: { name: l.name, option, x: l.x, y: l.y }, why: "no way out of here but the " + l.name + ": " + option + (OWED.has(step.do) ? ", for " + (step.why ?? step.do) : ""), ...(OWED.has(step.do) ? { owed: step } : {}) };
}
/**
 * What it left such a place for (`owed`: food from the bank before its fight) is known only inside: outside the guide just asks it back in.
 * Kept over the one step that got out (`owedAfter`), and done next unless it has to run (`owedFirst`).
 */
const OWED = new Set(["withdraw", "bank", "buy", "qh-get"]);
const OVER = /^(?:climb|jump|step)-?(?:over|through)$|^(?:squeeze|crawl)-?(?:through|past|under|over)$/i, OVER_NEAR = 8;
/**
 * Going home only because no bank, shop or way is in reach (`step`): over the wall or through the gap right beside it first, which the routes
 * may not know (seen live: In Aid of the Myreque's inn, in over its broken wall and then half an hour for the teleport). Each is tried
 * once (`refused(loc)`); the `errand` it wanted comes next.
 */
function overWall(step, { errand = null, here = null, locs = [], refused = () => false } = {}) {
    if (step?.do !== "home" || !(step.out || /^no shop or bank it can reach/.test(step.why ?? "")) || !here || here.x >= INSTANCE_X) return step;
    const e = locs.map(l => ({ l, option: (l?.options ?? []).find(o => OVER.test(String(o))) }))
        .filter(({ l, option }) => option && (l.distance ?? 0) <= OVER_NEAR && !refused(l)).sort((a, b) => (a.l.distance ?? 0) - (b.l.distance ?? 0))[0];
    return e ? { do: "leave-scene", over: true, exit: { name: e.l.name, option: e.option, x: e.l.x, y: e.l.y }, why: "no way on from here: " + e.option + " the " + e.l.name, ...(OWED.has(errand?.do) ? { owed: errand } : {}) } : step;
}
/** Whether a `leave-scene` step got out: back on the real map, or for a fight closed in there (`sealed`), its gate gone. */
function leftScene(step, { here = null, locs = [], clicked = null } = {}) {
    if (!here || here.x >= INSTANCE_X) return false;
    if (step?.over) return clicked?.success === true;
    return !step?.sealed || !locs.some(l => l.x === step.exit.x && l.y === step.exit.y && (l.options ?? []).includes(step.exit.option));
}
/** Clicks the way out `exit` that inInstance chose: that very one, however many share its name and however far off it is in view. */
async function takeExit({ sdk, actions, exit }) {
    const it = (sdk.client.read.getNearbyLocs?.({ radius: 30 }) ?? []).find(l => l.x === exit.x && l.y === exit.y && (l.options ?? []).includes(exit.option));
    return it ? actions.interactLoc(it, exit.option, { timeoutTicks: 40 }) : { success: false, message: "the " + exit.name + " is no longer in view" };
}
/**
 * "Cross the bridge to the south.": a bridge slung between two things that each offer Cross-bridge is climbed onto at the near one, walked
 * along and left at the other; the click alone only climbs up, and the next one down again (In Aid of the Myreque, seen live, nine
 * tries each). `step.at`: the end the guide points at, which it starts from. Null where there are not two ends in view.
 */
const BRIDGE_LONG = 12;
async function crossBridge({ sdk, actions, step }) {
    if (step?.do !== "qh-loc" || !step.at || !/\bcross the bridge\b/i.test(String(step.why ?? ""))) return null;
    const ends = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => step.ids?.includes(l.id) && (l.options ?? []).includes("Cross-bridge") && apart(l, step.at) <= BRIDGE_LONG);
    const near = ends.find(l => l.x === step.at.x && l.y === step.at.y), far = ends.find(l => l !== near && (l.x === near?.x || l.y === near?.y));
    if (!near || !far) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), dx = Math.sign(near.x - far.x), dy = Math.sign(near.y - far.y);
    const past = l => (me().x - l.x) * dx + (me().y - l.y) * dy; // how far on the near side of that end it stands
    const on = () => past(far) > 0 && past(near) < 0, waitFor = async done => { for (let t = 0; t < 12 && !done(); t++) await sdk.client.actions.waitForTicks(1); return done(); };
    const fail = message => ({ success: false, message });
    if (!on() && past(near) >= 0) { await actions.interactLoc(near, "Cross-bridge", { timeoutTicks: 30 }); if (!await waitFor(on)) return fail("did not get onto the bridge"); }
    if (on()) {
        const end = { x: far.x + dx, y: far.y + dy };
        if (me().x !== end.x || me().y !== end.y) { sdk.client.write.walk(end.x, end.y, false); if (!await waitFor(() => me().x === end.x && me().y === end.y)) return fail("did not get along the bridge"); }
        await actions.interactLoc(far, "Cross-bridge", { timeoutTicks: 30 });
    }
    return await waitFor(() => past(far) < 0) ? { success: true, message: "crossed the bridge" } : fail("did not get off the bridge");
}
/**
 * "Use the strange potion on the cup of tea": the item from the bag used on the one of that name that lies in view, and whether anything
 * came of it (the bag changed or somebody speaks). Null for other words, or with either of the two not there.
 */
/** "Locate with the keystone fragment on the marked tile": that thing's own Locate, on that very tile (the walk there ends beside it now and then); null for other words. */
async function locateHere({ sdk, step }) {
    const thing = /^locate with (?:the |your )?(.+?) on the marked tile\b/i.exec(String(step?.why ?? ""))?.[1], held = thing && step.at ? (bagItems(sdk) ?? []).find(i => lower(i?.name) === lower(thing)) : null;
    if (!held) return null;
    const there = () => { const me = sdk.client.read.location(sdk.client.read.self()); return me.x === step.at.x && me.y === step.at.y; };
    for (let n = 0; n < 3 && !there(); n++) { sdk.client.write.walk(step.at.x, step.at.y); for (let t = 0; t < 8 && !there(); t++) await sdk.client.actions.waitForTicks(1); }
    if (!there()) return { success: false, message: "not on the marked tile" };
    sdk.client.write.useItem(held.slot, "Touch"); await sdk.client.actions.waitForTicks(3);
    return { success: true, message: "locates with the " + held.name };
}
/** Stairs with an up and a down, and the same words as at the last climb: on the way it was going (seen live: Demon Slayer's "Go to the
 *  Varrock Castle kitchen" from the tower's top went down one floor and up again, for ever). Null when that says nothing. */
function sameWay(log, step, options = []) {
    const went = log?.[step?.quest]?.climbed;
    const up = options.find(o => /^climb-up$/i.test(o ?? "")), down = options.find(o => /^climb-down$/i.test(o ?? ""));
    return went && up && down && went.step === stepWords(step) ? (went.up ? up : down) : null;
}
/**
 * Turned back at a gate that asks a toll of who comes in, by one who goes out, which is free (Port Phasmatys' barriers, whose Pay-toll the
 * route clicks): its Pass option. The gate's name once through, else null.
 */
const NOT_PASS = /\byou may not pass\b/i;
async function passOut({ sdk, actions, messages = [] }) {
    if (!messages.some(m => NOT_PASS.test(String(m?.text ?? "")))) return null;
    const gate = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (l.options ?? []).includes("Pass") && l.options.some(o => /^pay-toll/i.test(o ?? ""))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    if (!gate) return null;
    // Through: on its other side, across it as it is turned (a step along it is not).
    const side = () => { const t = sdk.client.read.location(sdk.client.read.self()); return (gate.orientation ?? 0) % 2 === 0 ? Math.sign(t.x - gate.x) : Math.sign(t.y - gate.y); };
    const from = side(), through = () => side() * from < 0;
    await actions.interactLoc(gate, "Pass", { timeoutTicks: 20 });
    for (let t = 0; t < 12 && !through(); t++) await sdk.client.actions.waitForTicks(1);
    return through() ? gate.name : null;
}
// The way to Paterdomus with Ivan (burgh_map): a route is chosen, and its Travel clicked. The long one, of four juvinates of level 50.
const TREK = { group: 53, route: 28, travel: 37, step: /^Talk to Ivan\b.*\btemple trek\b/i };
/** That map, once the talk has opened it: null with another step, or when none opens. */
async function pickRoute({ sdk, step }) {
    if (!TREK.step.test(String(step?.why ?? ""))) return null;
    const up = () => Boolean(sdk.client.read.isInterfaceOpen?.(TREK.group));
    for (let t = 0; t < 4 && !up(); t++) await sdk.client.actions.waitForTicks(1);
    if (!up()) return null;
    for (const part of [TREK.route, TREK.travel]) { sdk.client.write.clickComponent(TREK.group * 65536 + part, 1); await sdk.client.actions.waitForTicks(1); }
    for (let t = 0; t < 10 && up(); t++) await sdk.client.actions.waitForTicks(1);
    return { success: !up(), message: "takes the long route with Ivan" };
}
// Garden of Tranquillity's two statues, each on its trolley (gt_trolley's forms: 1392 the king, 1391 Saradomin): the line the guide draws for
// it, turn by turn, first to where it is hauled over ("Much puffing and panting later...") and then through the palace garden, and its plinth.
const CART_GARDEN = [[3215, 3500], [3226, 3500], [3226, 3495], [3230, 3495]];
const CARTS = {
    1392: { out: [[3232, 3218], [3235, 3218], [3235, 3226], [3252, 3226]], garden: [...CART_GARDEN, [3230, 3487], [3232, 3487]], plinth: [3233, 3233, 3487] },
    // Round the statue's base at 2965,3381.
    1391: { out: [[2965, 3380], [2967, 3380], [2967, 3383], [2965, 3383], [2965, 3402]], garden: [...CART_GARDEN, [3230, 3484], [3231, 3484], [3231, 3479]], plinth: [3229, 3230, 3479] }
};
const CART_STILL = 6, CART_MOST = 150; // pushes in a row that did not move it, and clicks in all
/** Where it goes next from `at`: the end of the last stretch of the line it stands on, or, off the line, its nearest turn. */
function cartNext(line, at) {
    const on = (v, a, b) => v >= Math.min(a, b) && v <= Math.max(a, b);
    for (let i = line.length - 2; i >= 0; i--) if (on(at.x, line[i][0], line[i + 1][0]) && on(at.y, line[i][1], line[i + 1][1]) && !(at.x === line[i + 1][0] && at.y === line[i + 1][1])) return line[i + 1];
    return [...line].sort((a, b) => Math.hypot(a[0] - at.x, a[1] - at.y) - Math.hypot(b[0] - at.x, b[1] - at.y))[0];
}
/** Pushes the trolley from behind, four tiles at a time where the way is that long, to beside its plinth, and places the statue. */
async function haul({ sdk, actions }) {
    const now = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => CARTS[n.shownId ?? n.id] && (n.options ?? []).includes("Push")) ?? null;
    let still = 0, it = now();
    for (let i = 0; i < CART_MOST && it && still < CART_STILL; i++, it = now()) {
        const { out, garden, plinth } = CARTS[it.shownId ?? it.id], was = { x: it.x, y: it.y };
        if (Math.max(plinth[0] - it.x, it.x - plinth[1], Math.abs(it.y - plinth[2])) <= 1) {
            await actions.interactNpc(it, "Place", { timeoutTicks: 10 });
            for (let t = 0; t < 8 && now(); t++) await sdk.client.actions.waitForTicks(1);
            if (!now()) return { success: true, message: "places the statue on its plinth" };
            still++; continue;
        }
        const [x, y] = cartNext(it.y > 3450 ? garden : out, it), dx = Math.sign(x - it.x), side = dx && !(still >= 3 && y !== it.y);
        const [px, py] = side ? [dx, 0] : [0, Math.sign(y - it.y)], far = side ? Math.abs(x - it.x) : Math.abs(y - it.y);
        const me = sdk.client.read.location(sdk.client.read.self());
        if (me.x !== it.x - px || me.y !== it.y - py) await actions.walkTo(it.x - px, it.y - py, 0, { z: it.z ?? 0, run: true, timeoutTicks: 15 }).catch(() => null);
        await actions.interactNpc(now() ?? it, far >= 4 && !still ? "Big-push" : "Push", { timeoutTicks: 6 });
        // It sets off the tick after and stands again some tiles on, or behind the palace once the screen is back.
        let last = was, idle = 0;
        for (let t = 0; t < 14 && idle < 3; t++) { await sdk.client.actions.waitForTicks(1); const n = now(); if (!n) continue; idle = n.x === last.x && n.y === last.y ? idle + 1 : 0; last = { x: n.x, y: n.y }; }
        still = last.x === was.x && last.y === was.y ? still + 1 : 0;
    }
    return { success: false, message: it ? "the trolley would not move from " + it.x + "," + it.y : "the trolley is gone" };
}
// Somebody who goes between two places by the minute: the guide marks one and says to hop worlds, the Wiki's maps (Islwyn, Eluned) have both.
const ELVES = { step: /\b(?:islwyn|eluned)\b/i, at: { x: 2289, y: 3148, z: 0 } };
const ROVES = { roving_elves: ELVES, mournings_end_part_i: ELVES };
/** The step with their other place, every other try, when none of them is in view where the guide has them. */
function otherPlace(step, { tries = 0, npcs = [] } = {}) {
    const roves = step?.do === "qh-npc" && step.at && tries % 2 ? ROVES[step.quest] : null;
    return roves?.step.test(String(step.why ?? "")) && !npcs.some(n => (step.ids ?? []).includes(n.id)) ? { ...step, at: { ...roves.at } } : step;
}
// The fairy ring's dials (interface 398): each dial's letters as its varbit counts them, its button on (+1) and the one after it back, and Confirm.
const RING_DIALS = { group: 398, varbit: 3985, letters: ["ADCB", "ILKJ", "PSRQ"], turn: 19, confirm: 26 };
/**
 * Aboard its own boat (a boat's deck lies from x INSTANCE_X on) while the step's object is on the land in view: off by the gangplank, what it
 * did; else null.
 */
async function ashore({ sdk, actions, loc }) {
    const here = () => sdk.client.read.location(sdk.client.read.self());
    if (!loc || loc.x >= INSTANCE_X || here().x < INSTANCE_X || (loc.options ?? []).includes("Disembark")) return null;
    const plank = (sdk.client.read.getNearbyLocs?.({ radius: 30 }) ?? []).filter(l => (l.options ?? []).includes("Disembark")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    if (!plank) return null;
    await actions.interactLoc(plank, "Disembark", { timeoutTicks: 20 });
    for (let t = 0; t < 6 && here().x >= INSTANCE_X; t++) await sdk.client.actions.waitForTicks(1);
    return here().x < INSTANCE_X ? "Disembark by the " + plank.name : null;
}
/** The codes the step names, dialled in order, each at the ring it then stands by (Fairytale II's way to the hideout); null when it names none. */
async function dialRings({ sdk, actions, text }) {
    const codes = Words.ringCodes(text), done = [];
    if (!codes.length) return null;
    const until = async (ok, ticks) => { for (let t = 0; t < ticks && !ok(); t++) await sdk.client.actions.waitForTicks(1); return ok(); };
    const rings = radius => (sdk.client.read.getNearbyLocs?.({ radius }) ?? []).filter(l => /^fairy ring$/i.test(l.name ?? "") && (l.options ?? []).includes("Configure")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(RING_DIALS.group)), failed = why => ({ success: false, message: why + " (" + (done.join(", ") || "none") + " dialled)" });
    for (const code of codes) {
        const ring = () => rings(15)[0] ?? null, far = ring() ? null : rings(60)[0];
        if (far) await actions.walkTo(far.x, far.y, 2, { z: far.z ?? 0, run: true });
        if (!(await until(() => Boolean(ring()), 12))) return failed("no fairy ring in view");
        await actions.interactLoc(ring(), "Configure", { timeoutTicks: 30 });
        if (!(await until(open, 8))) return failed("the dials did not open");
        await sdk.client.actions.waitForTicks(1);
        for (let d = 0; d < 3; d++) {
            const want = RING_DIALS.letters[d].indexOf(code[d]), now = () => (sdk.client.read.getVarbit(RING_DIALS.varbit + d) ?? 0) & 3;
            for (let n = 0; n < 4 && now() !== want; n++) {
                const was = now(), back = (want - was + 4) % 4 === 3 ? 1 : 0;
                sdk.client.write.clickComponent((RING_DIALS.group << 16) | (RING_DIALS.turn + 2 * d + back), 1);
                await until(() => now() !== was, 4);
            }
            if (now() !== want) return failed("a dial did not turn to " + code);
        }
        sdk.client.write.clickComponent((RING_DIALS.group << 16) | RING_DIALS.confirm, 1);
        if (!(await until(() => !open(), 10))) return failed(code + " was not taken");
        done.push(code);
        await sdk.client.actions.waitForTicks(8); // the trip, or the ring that keeps it where it is
    }
    return { success: true, message: "dialled " + done.join(", ") };
}
// Past Juna in the Chasm of Tears: a weeping wall gives a tear a tick while its stream is blue and takes one while it is green (varbit 455 counts).
const TEARS = { count: 455, wall: 6660, west: 3253, east: 3260, south: 9514, north: 9520, floor: 2, ticks: 300 };
/** "Collect 20 tears", once let in: at a wall whose stream is blue until it changes, then at another. Null when the step is not that, or outside. */
async function collectTears({ sdk, actions, step }) {
    const want = Number(/\bcollect (\d+) tears\b/i.exec(step?.why ?? "")?.[1]), inside = () => { const t = sdk.client.read.location(sdk.client.read.self()); return Boolean(t) && (t.z ?? 0) === TEARS.floor && t.x >= TEARS.west && t.x <= TEARS.east && t.y >= TEARS.south && t.y <= TEARS.north; };
    if (!want || !inside()) return null;
    const got = () => sdk.client.read.getVarbit(TEARS.count) ?? 0;
    let on = null, best = 0;
    for (let t = 0; t < TEARS.ticks && inside() && best < want; t++) {
        best = Math.max(best, got());
        const locs = sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? [], blue = locs.filter(l => l.name === "Blue tears"), here = sdk.client.read.location(sdk.client.read.self());
        if (!on || !blue.some(l => l.x === on.x && l.y === on.y)) {
            const next = blue.sort((a, b) => apart(a, here) - apart(b, here))[0], wall = next && locs.find(l => l.id === TEARS.wall && l.x === next.x && l.y === next.y);
            on = wall && (await actions.interactLoc(wall, "Collect-from", { timeoutTicks: 15 }))?.success !== false ? wall : null;
        }
        await sdk.client.actions.waitForTicks(1);
    }
    best = Math.max(best, got());
    if (best >= want) await sdk.client.actions.waitForTicks(8); // it is walked out past her, and she speaks
    return { success: best >= want, message: "collected " + best + " tears" };
}
const NO_BOAT = /\bcannot board your boat as it is (?:lost at sea|capsized|currently docked)\b/i, BOAT_PICK = { group: 934, boats: 5, most: 5 };
/** Its boat is not at this port: the shipwright in view brings it (Recover-boat, one of its boats after another until he names his price), for the fee. Who did, or null. */
async function recoverBoat({ sdk, actions, messages = null }) {
    if (messages && !messages.some(m => NO_BOAT.test(m?.text ?? ""))) return null;
    const until = async (ok, ticks) => { for (let t = 0; t < ticks && !ok(); t++) await sdk.client.actions.waitForTicks(1); return ok(); };
    for (let slot = 1; slot <= BOAT_PICK.most; slot++) {
        const wright = (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).filter(n => (n.options ?? []).includes("Recover-boat")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
        if (!wright) return null;
        await actions.interactNpc(wright, "Recover-boat", { timeoutTicks: 40 });
        if (!(await until(() => Boolean(sdk.client.read.isInterfaceOpen?.(BOAT_PICK.group)), 8))) return null;
        sdk.client.write.clickComponentWithOption((BOAT_PICK.group << 16) | BOAT_PICK.boats, 1, slot);
        const yes = () => (sdk.client.read.getDialog?.()?.options ?? []).findIndex(o => /^yes, (?:pay|recover)\b/i.test(String(o?.text ?? o)));
        for (let t = 0; t < 6 && yes() < 0; t++) { await sdk.client.actions.waitForTicks(1); if (sdk.client.read.getDialog?.() && !sdk.client.read.getDialog().options?.length) sdk.client.write.continueDialog?.(); }
        if (yes() < 0) continue;
        sdk.client.write.clickDialog(yes());
        await sdk.client.actions.waitForTicks(12); // the wizard brings it
        return wright.name;
    }
    return null;
}
const BOAT_GONE = new Set([253, 254]); // the port a boat's varbit names when it was lost at sea, or capsized
/** A step that boards or sails its own boat, with none left in any port (`ports`: each boat's, by its varbit): a shipwright first, the nearest
 *  (`wrights()`), who has it brought for a fee out of the bank. With one in view already, the boarding asks him itself (recoverBoat).
 *  No way to him from here (the quest's own `entry` says so, wayOut): home first. */
function lostBoat(step, { ports = [], here = null, entry = null, wrights = () => [] } = {}) {
    const boards = step?.do === "qh-sail" || (step?.do === "qh-loc" && /^(?:board (?:your|the) (?:ship|boat)|sail to)\b/i.test(String(step.why ?? "")));
    if (!boards || !here || !ports.length || !ports.every(p => BOAT_GONE.has(p))) return step;
    const to = [...(wrights() ?? [])].sort((a, b) => apart(a, here) - apart(b, here))[0];
    const ask = to ? { do: "qh-npc", ids: [], option: "Recover-boat", at: { x: to.x, y: to.y, z: to.z ?? 0 }, quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), ...(step.helperQuest ? { helperQuest: true } : {}),
        ...(step.helper ? { helper: step.helper } : {}), ...(step.keep ? { keep: step.keep } : {}), prefer: [], why: "Have a Shipwright recover the boat lost at sea." } : step;
    return (to && entry && farFromHome(here) && wayOut(ask, entry)) || ask;
}
/** A walk refused for the very quest it is on (`message`: "The way to (x, y, z) needs: Enter Hole (quest Swan Song)"): the route data has it open
 *  once the quest is done, and the quest itself leads through. Walked up to and clicked, one after the other; whether it came through one.
 *  What else the planner's shortest way asks for (a canoe) is left to the walk up to it, which goes round or is refused. */
async function ownWay({ sdk, actions, questName, message }) {
    const to = / to \((\d+), (\d+), (\d+)\) needs: /.exec(String(message ?? ""))?.slice(1).map(Number);
    if (!to || !questName) return false;
    const plan = await sdk.client.actions.planRoute(...to, { avoid: ["charter_ships"] }).catch(() => null);
    if (plan?.result !== "needs-requirements") return false;
    let through = false;
    for (const way of plan.needs) {
        if (!way.from || way.unmet?.length !== 1 || lower(way.unmet[0]) !== "quest " + lower(questName)) continue;
        if (!await throughOwn({ sdk, actions, way })) break;
        through = true;
    }
    return through;
}
async function throughOwn({ sdk, actions, way }) {
    const [x, y, z = 0] = way.from;
    if ((await actions.walkTo(x, y, 1, { z, run: true }))?.success === false) return false;
    const option = e => (e.options ?? []).find(o => o && lower(way.menu).startsWith(lower(o) + " ")), near = list => (list ?? []).find(e => (way.id == null ? lower(option(e) + " " + e.name) === lower(way.menu) : e.id === way.id) && option(e));
    const loc = near(sdk.client.read.getNearbyLocs?.({ radius: 5 })), npc = loc ? null : near(sdk.client.read.getNearbyNpcs?.({ radius: 8 }));
    if (!loc && !npc) return false;
    const at = () => { const t = sdk.client.read.location(sdk.client.read.self()); return [t.x, t.y, t.z ?? 0].join(); }, before = at();
    const r = loc ? await actions.interactLoc(loc, option(loc), { timeoutTicks: 20 }) : await actions.interactNpc(npc, option(npc), { timeoutTicks: 20 });
    if (r?.success === false) return false;
    const there = () => { const t = sdk.client.read.location(sdk.client.read.self()); return Math.max(Math.abs(t.x - way.to[0]), Math.abs(t.y - way.to[1])) <= 2 && at() !== before; };
    for (let t = 0; t < 10 && !there(); t++) await sdk.client.actions.waitForTicks(1);
    return there();
}
/** Where an emote "next to" somebody is played when the guide has no tile: the place the map has of who the words name; they stroll. */
function emotePlace({ step, npcs = [], here = null, clusters = () => [] }) {
    if (step?.at || !here) return null;
    const who = npcs.find(n => n.name && lower(step?.why ?? "").includes(lower(n.name)));
    if (!who) return null;
    const home = (clusters("names", [lower(who.name)], here) ?? []).find(c => (c.z ?? 0) === (here.z ?? 0) && Math.max(Math.abs(c.x - here.x), Math.abs(c.y - here.y)) <= 15);
    return home ? { x: home.x, y: home.y, z: home.z ?? 0 } : null;
}
/** "Board your ship", and the game has said it lies at another port (questLogAfter `dock`): that port's gangplank (`planks(at)`: those round a
 *  tile). The SDK places the first port only (`first`, sailingDock: the Pandemonium). */
function toMyBoat(step, { log = {}, first = null, planks = () => [], here = null } = {}) {
    // Beside it, with no other port told of: there it lies (Pandemonium's shipyard), and who sails off to Port Sarim is not taken back.
    const dock = log?.[step?.quest]?.dock, mine = first && (/^pandemonium$/i.test(dock ?? "") || (!dock && here && apart(here, first) <= 60));
    if (step?.do !== "qh-loc" || !/^board (?:your|the) (?:ship|boat)\b/i.test(String(step.why ?? "")) || !mine) return step;
    const plank = [...planks(first)].sort((a, b) => apart(a, first) - apart(b, first))[0];
    return plank ? { ...step, ids: [plank.id], at: { x: plank.x, y: plank.y, z: plank.z ?? 0 } } : step;
}
/** Where to look for its boat's gangplank with none in view, one after the other: the nearest ones when it lies at another port than the first
 *  (`ports`: each boat's, by its varbit; the port's place is told nowhere), then the first port's. */
const FIRST_PORT = 1, PLANKS_TRIED = 2; // the Pandemonium's
const boatPlanks = ({ ports = [], here = null, first = null, planks = () => [] }) => [...(here && ports.some(p => p !== FIRST_PORT && !BOAT_GONE.has(p)) ? (planks(here) ?? []).slice(0, PLANKS_TRIED) : []), ...(first ? [first] : [])];
const BY_MOORING = 16;
/** The walk to this very step's place just failed (`last`, the quest log's) and the account `owns` a boat: the mooring beside the place
 *  (`moorings(at)`), to sail to and go ashore (qh-sail, `ashore`). A small island has no other way. */
function byBoat(step, { last = null, owns = false, here = null, moorings = () => [] } = {}) {
    if (!/^qh-(?:loc|npc)$/.test(step?.do ?? "") || !step.at || !owns || !here || apart(here, step.at) <= BY_MOORING || !NO_WAY.test(last?.why ?? "") || last.step !== String(step.why ?? "").slice(0, 160)) return step;
    const to = moorings(step.at).filter(m => apart(m, step.at) <= BY_MOORING).sort((a, b) => apart(a, step.at) - apart(b, step.at))[0];
    return to ? { do: "qh-sail", at: { x: to.x, y: to.y, z: to.z ?? 0 }, ashore: true, quest: step.quest, questName: step.questName, ...(step.helperQuest ? { helperQuest: true } : {}), ...(step.keep ? { keep: step.keep } : {}), ...(step.helper ? { helper: step.helper } : {}), why: step.why } : step;
}
const OTHERS = 4;
/** What it clicked cannot be reached: the others of its kind that offer the same (`alike`), nearest first, until one can. `{ loc, click }`. */
async function orAnother({ click, loc, alike = [], option, here, act }) {
    const next = cantReach(click) ? alike.filter(l => l !== loc && (l.x !== loc.x || l.y !== loc.y) && (l.options ?? []).includes(option)).sort((a, b) => apart(a, here) - apart(b, here)).slice(0, OTHERS) : [];
    for (const l of next) { const c = await act(l); if (!cantReach(c)) return { loc: l, click: c }; }
    return { loc, click };
}
/** No route on, shut in by jungle, and something to cut it with: the plant beside it nearest to the way there is cut (`act`), which takes a few
 *  swings and leaves the player on its far side. 1 when it is through, else null. */
const JUNGLE = /^jungle (?:tree|bush)$/i, CHOPPING = 80; // ticks: one roll in four on a tree, each four ticks
async function cutThrough({ sdk, at, walk, where, act }) {
    if (!at || !/No route/.test(String(walk ?? "")) || !bagItems(sdk).some(i => /\bmachete\b/i.test(i.name))) return null;
    const here = where(), way = l => Math.hypot(l.x - at.x, l.y - at.y);
    const next = (sdk.client.read.getNearbyLocs?.({ radius: 3 }) ?? []).filter(l => JUNGLE.test(l.name ?? "") && (l.options ?? []).some(o => /^chop[- ]down$/i.test(o ?? "")) && Math.max(Math.abs(l.x - here.x), Math.abs(l.y - here.y)) <= 1 && way(l) < way(here)).sort((a, b) => way(a) - way(b))[0];
    if (!next) return null;
    await act(next);
    const stands = () => { const now = where(); return now.x === here.x && now.y === here.y; };
    for (let t = 0; t < CHOPPING && stands(); t++) await sdk.client.actions.waitForTicks(1);
    return stands() ? null : 1;
}
/**
 * The tile puzzle on the pyramid's door (Icthlarin's Little Helper): a press turns a tile and those round it, and all of them are to show
 * their face (0). Which to press is worked out for the whole board at once, then each is pressed. Null when it is not open.
 */
const TILES = { group: 147, first: 4, varbit: 420, size: 5, rounds: 3 };
const tilesOpen = sdk => (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === TILES.group);
function pressesFor(board) {
    const n = TILES.size, near = (a, b) => Math.abs(a % n - b % n) <= 1 && Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1;
    const rows = board.map((back, i) => [...board.map((_, j) => (near(i, j) ? 1 : 0)), back ? 1 : 0]), leads = [];
    for (let col = 0; col < board.length; col++) {
        const at = rows.findIndex((r, i) => i >= leads.length && r[col]);
        if (at < 0) continue; // any press does here: none
        [rows[leads.length], rows[at]] = [rows[at], rows[leads.length]];
        const lead = rows[leads.length];
        rows.forEach((r, i) => { if (i !== leads.length && r[col]) r.forEach((v, k) => { r[k] = v ^ lead[k]; }); });
        leads.push(col);
    }
    return rows.slice(leads.length).some(r => r[board.length]) ? null : leads.filter((_, i) => rows[i][board.length]);
}
async function turnTiles({ sdk }) {
    if (!tilesOpen(sdk)) return null;
    const board = () => Array.from({ length: TILES.size ** 2 }, (_, i) => sdk.client.read.getVarbit(TILES.varbit + i) ?? 0);
    for (let n = 0; n < TILES.rounds && tilesOpen(sdk) && board().some(Boolean); n++) {
        const presses = pressesFor(board());
        if (!presses) return { success: false, message: "no way to turn the tiles" };
        for (const i of presses) { sdk.client.write.clickComponent((TILES.group << 16) | (TILES.first + i), 1); await sdk.client.actions.waitForTicks(1); }
        await sdk.client.actions.waitForTicks(1);
    }
    for (let t = 0; t < 5 && tilesOpen(sdk); t++) await sdk.client.actions.waitForTicks(1);
    return tilesOpen(sdk) ? { success: false, message: "the door's tiles are still open" } : { success: true, message: "turned the door's tiles" };
}
/** An NPC it clicked cannot be reached: the others of that name in view, as orAnother has it for objects. `{ npc, click }`. */
async function orNamesake({ click, npc, npcs = [], option, here, act }) {
    const got = await orAnother({ click, loc: npc, alike: npcs.filter(n => n.index !== npc.index && n.name === npc.name), option, here, act });
    return { npc: got.loc, click: got.click };
}
/**
 * Dream Mentor's screen of Cyrisus's bank (260): Quest Helper marks the pieces on it, one set for each combat style by the player's own levels
 * (its CyrisusArmourSet), and knows them by their places in the bank, which the varbits hold for the head, body, legs, feet and weapon.
 * Null when it is not open.
 */
const CYRISUS = { group: 260, bank: (260 << 16) | 42, bits: [3627, 3628, 3629, 3630, 3631], melee: [15, 2, 27, 30, 19], ranged: [16, 3, 26, 31, 21], magic: [17, 1, 28, 29, 20] };
async function gearCyrisus({ sdk, actions }) {
    if (!(sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === CYRISUS.group)) return null;
    const level = n => { const s = sdk.client.read.getSkill?.(n); return s?.baseLevel ?? s?.level ?? 1; };
    const melee = level("attack") + level("strength"), ranged = level("ranged") * 1.5, magic = level("magic") * 1.5;
    const set = melee >= ranged && melee >= magic ? CYRISUS.melee : ranged > magic && ranged > melee ? CYRISUS.ranged : CYRISUS.magic;
    const wrong = () => set.filter((place, i) => (sdk.client.read.getVarbit(CYRISUS.bits[i]) ?? 0) !== place);
    for (let n = 0; n < 2 && wrong().length; n++) for (const place of wrong()) { sdk.client.write.clickComponentWithOption(CYRISUS.bank, 1, place, -1); await sdk.client.actions.waitForTicks(2); }
    const left = wrong().length;
    await actions.closeInterface?.();
    await sdk.client.actions.waitForTicks(1);
    return left ? { success: false, message: left + " of Cyrisus's pieces did not go in the chest" } : { success: true, message: "packed Cyrisus's armour" };
}
/**
 * Between a Rock...'s schematic, open on its screen (113, its buttons 114): three drawings, each turned upright and moved in fives onto the
 * same place, by what the client is shown of them. One is picked at a time. Null when it is not open.
 */
const DRAWINGS = { group: 113, buttons: 114, up: 31, right: 32, left: 33, down: 34, turn: 30, near: 2,
    parts: [{ child: 11, pick: 24, on: 261, x: 240, y: 170, seq: 1856 }, { child: 6, pick: 25, on: 262, x: 235, y: 170, seq: 1860 }, { child: 8, pick: 26, on: 263, x: 235, y: 175, seq: 1864 }] };
const DRAWING_CLICKS = 80; // for one of them: across the whole sheet and back
async function joinDrawings({ sdk }) {
    const D = DRAWINGS;
    if (!sdk.client.read.isInterfaceOpen?.(D.group)) return null;
    const press = async child => { sdk.client.write.clickComponent((D.buttons << 16) | child, 1); await sdk.client.actions.waitForTicks(1); };
    const off = part => {
        const s = sdk.client.read.getWidgetState?.((D.group << 16) | part.child);
        if (!s?.position) return null;
        if (s.animation !== part.seq) return D.turn;
        const dx = part.x - s.position.x, dy = part.y - s.position.y;
        return dx > D.near ? D.right : dx < -D.near ? D.left : dy > D.near ? D.down : dy < -D.near ? D.up : 0;
    };
    for (const part of D.parts) {
        for (let n = 0; n < DRAWING_CLICKS && off(part); n++) {
            const wrong = D.parts.find(o => Boolean(sdk.client.read.getVarp(o.on)) !== (o === part));
            await press(wrong ? wrong.pick : off(part));
        }
        if (off(part) !== 0) return { success: false, message: "a drawing of the schematic did not come to its place" };
    }
    return { success: true, message: "put the schematic together" };
}
/**
 * Enlightened Journey's flight to Taverley, its controls open (471): each control moves the balloon a column on, by so much up or down. It
 * follows the guide's heights for each of the three screens, by what the client is told of the screen, the column and the height. Null when not open.
 */
const FLIGHT = { group: 471, dist: 2882, height: 2883, map: 2884, moves: 80, controls: { 2: 17, 1: 24, 0: 4, "-1": 6, "-2": 9 },
    heights: ["578888888888666555555", "556677777777777888888", "888888888655556666655"] };
async function flyBalloon({ sdk }) {
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(FLIGHT.group)), at = () => [FLIGHT.map, FLIGHT.dist, FLIGHT.height].map(v => sdk.client.read.getVarbit(v) ?? 0);
    if (!open()) return null;
    for (let n = 0; n < FLIGHT.moves && open(); n++) {
        const [map, dist, height] = at(), next = Number(FLIGHT.heights[map - 1]?.[dist + 1]);
        if (!next) return { success: false, message: "this flight's way is not known" };
        sdk.client.write.clickComponent((FLIGHT.group << 16) | FLIGHT.controls[Math.max(-2, Math.min(2, next - height))], 1);
        for (let t = 0; t < 4; t++) { await sdk.client.actions.waitForTicks(1); if (!open() || at().join() !== [map, dist, height].join()) break; }
    }
    return open() ? { success: false, message: "the balloon did not come down" } : { success: true, message: "flew the balloon" };
}
/**
 * How near a Quest Helper step's tile is near enough: its very tile to dig, to stand on a spot or for an emote of its own, else a few off.
 * A walk that got there in vain (`fails`) goes onto the tile itself, every other time: the guide's place may begin just there.
 */
function nearEnough(step, fails = 0) {
    if (step.beside) return 1; // besideMark
    if (step.do === "qh-shoot") return 0;
    if (/^(?:dig|bury)$/.test(step.verb ?? "") || step.exact || (step.do === "qh-walk" && /\bstand\b/i.test(step.why ?? ""))) return 0;
    if (step.do === "qh-emote") return step.ids?.length ? 1 : 0;
    if (step.again === "way" && step.do === "qh-item") return 0; // byItem: where it worked before
    if (step.then || step.picks) return 1; // castBeside, bloomFor
    return step.do === "qh-walk" ? (fails % 2 ? 0 : 2) : 5;
}
/** The same in a quest's own copy of a place, where three tiles off always did: nearer when the step wants it. */
const nearInCopy = (step, fails = 0) => Math.min(3, nearEnough(step, fails));
/** Under the map (`here`) with no way to the bank it set off for: no other bank has one either (Lost City's Entrana dungeon). */
const shutIn = (here, walk, questName = null) => World.underground(here) && (/^failed: No route from/.test(String(walk ?? "")) || Boolean(questName) && /^failed: The way to /.test(String(walk ?? "")) && String(walk).includes("(quest " + questName + ")")); // its own quest, done, opens the way out
/**
 * No way from where it stands to the step's place, WAY_TRIES times in a row: Home Teleport, and on from there, once a step. Some places are
 * entered from another side than the last one was (Watchtower's east cave, from outside the ogre city). The step to play, or null.
 */
/** Far enough from Lumbridge for its Home Teleport to be a way out, under the map too; not in a quest's own copy of a place. */
const farFromHome = here => here.x < INSTANCE_X && Math.max(Math.abs(here.x - 3222), Math.abs(here.y - 3218)) > 120;
/**
 * A bridge whose gap the planner knows no way over, as the game carries a player across it for a click on its far bank and turns back who
 * weighs too much (Temple of Ikov, under 0 kg; SDK row "ikov-bridge"). `far`: the room only it leads to; `ends`: its bank there and here.
 */
const BRIDGES = { temple_of_ikov: { far: { x: [2630, 2648], y: [9815, 9835] }, ends: [{ x: 2647, y: 9828 }, { x: 2651, y: 9828 }] } };
async function overBridge({ sdk, actions, step, walk }) {
    const bridge = BRIDGES[step?.quest], here = sdk.client.read.location(sdk.client.read.self());
    if (!bridge || !step.at || !here || !/^failed: No route/.test(String(walk ?? "")) || !sdk.client.write?.walk) return false;
    const beyond = t => t.x >= bridge.far.x[0] && t.x <= bridge.far.x[1] && t.y >= bridge.far.y[0] && t.y <= bridge.far.y[1];
    if (beyond(here) === beyond(step.at)) return false;
    const [from, to] = beyond(here) ? bridge.ends : [...bridge.ends].reverse(), me = () => sdk.client.read.location(sdk.client.read.self());
    const there = await actions.walkTo(from.x, from.y, 0, { z: 0, run: true, timeoutTicks: 100 }).catch(() => null);
    if (!there?.success) return false;
    sdk.client.write.walk(to.x, to.y, false);
    for (let t = 0; t < 15 && beyond(me()) !== beyond(step.at); t++) await sdk.client.actions.waitForTicks(1);
    return beyond(me()) === beyond(step.at);
}
/**
 * A gate into the Wilderness it stands before, on the way to a step in there: the route planner leaves its warning to the player. Clicked, and
 * the warning answered Yes. Whether it is through now: level 1 begins a few tiles past the gate.
 */
const WILD_SCREEN = 475;
async function intoWild({ sdk, actions, step, walk }) {
    const level = t => sdk.client.queries.wildernessLevelAt?.(t.x, t.y) ?? 0, me = () => sdk.client.read.location(sdk.client.read.self());
    if (!step?.at || !/^failed: No route/.test(String(walk ?? "")) || !level(step.at) || typeof actions.answerWarning !== "function") return false;
    const gate = (sdk.client.read.getNearbyLocs?.({ radius: 4 }) ?? []).find(l => /\b(?:gate|door)\b/i.test(l.name ?? "") && (l.options ?? []).includes("Open")), past = () => me().y > gate.y; // it lies north
    if (!gate || past()) return false;
    await actions.interactLoc(gate, "Open", { timeoutTicks: 15 });
    for (let t = 0; t < 10 && !past(); t++) {
        if (sdk.client.read.isInterfaceOpen?.(WILD_SCREEN)) sdk.client.write.send({ type: "dialogue_continue", widgetId: (WILD_SCREEN << 16) | 1, childIndex: 1 }); // Yes; not one the SDK knows
        else await actions.answerWarning(true);
        await sdk.client.actions.waitForTicks(1);
    }
    return past();
}
const NO_ROUTE_FROM = /failed: No route from (\([-\d, ]+\))/;
const WAY_TRIES = 3, NO_WAY = /^failed: (?:No route from|The way to .* needs: )/;
const emptyCopy = (step, entry) => Boolean(step.copy) && /^no NPC [\d/]+ in view/.test(entry?.last?.why ?? "");
/** Whether the way out (`wayOut`) is to be looked for where it stands: far from home, or in a copy of a place with nobody left in it. */
const seeksOut = (step, here, entry) => farFromHome(here) || emptyCopy(step, entry);
/** `locs`: those in view, for the way out of a copy by its own door or climb; without one, by the teleport. */
function wayOut(step, entry, locs = []) {
    const errand = ["buy", "withdraw", "bank"].includes(step?.do) && step.forMethod === "questing"; // for the quest, from a bank, a shop or the Exchange
    if (!(errand || (/^qh-/.test(step?.do ?? "") && step.at)) || !entry?.stuck) return null;
    const at = stepWords(step) || step.do + " " + (step.item ?? (step.items ?? []).join(", "));
    // Two steps by turns, neither with a way from the one tile it stands on, count as one (King's Ransom, seen live: 600 tries).
    const from = (entry.trail ?? []).slice(-2 * WAY_TRIES).map(t => NO_ROUTE_FROM.exec(t)?.[1]), shutIn = from.length === 2 * WAY_TRIES && from[0] && from.every(f => f === from[0]) ? "from " + from[0] : null;
    if (shutIn && entry.stuck.step !== stepWords(step) && entry.wentOut !== shutIn) return { do: "home", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), out: shutIn, why: "no way anywhere from here: home, and on from there" };
    if (entry.stuck.step !== stepWords(step) || entry.stuck.n < WAY_TRIES || entry.wentOut === at) return null;
    // A copy of its own whose monster is gone, dead with its drop not taken (Fairytale I's Tanglefoot): entered anew, it is back.
    const empty = emptyCopy(step, entry);
    if (!empty && !NO_WAY.test(entry.last?.why ?? "")) return null;
    const door = empty ? [EXIT, /^climb(?:-?(?:up|down|out))?$/i].map(way => locs.map(l => ({ l, option: (l?.options ?? []).find(o => way.test(String(o))) })).filter(e => e.option).sort((a, b) => (a.l.distance ?? 0) - (b.l.distance ?? 0))[0]).find(Boolean) : null;
    if (door) return { do: "leave-scene", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), out: at, exit: { name: door.l.name, option: door.option, x: door.l.x, y: door.l.y }, why: "nothing left in here: out by the " + door.l.name + ", and in again" };
    return { do: "home", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), out: at, why: empty ? "nothing left in here: home, and in again" : "no way there from here: home, and on from there" };
}
/** Whether it can play this quest step where it stands, with no bank or shop: a stranded player does that before it teleports home. */
const playsHere = step => /^qh-(?!get$|watch$|disarm$)/.test(step?.do ?? "");
/** Where the route takes this very boat or lift, in its menu's words ("2: Icyene Graveyard."), lower case; null when the route names none. */
async function routeAnswer({ sdk, tile, clicked }) {
    const way = await sdk.client.actions.planRoute(tile.x, tile.y, tile.z ?? 0, { avoid: ["charter_ships"] }).catch(() => null);
    const ride = (way?.legs ?? []).find(l => l.kind === "transport")?.transport;
    // What is clicked may show under another id than the route's (Burgh de Rott's boat): its option and name are the same.
    const same = ride && (ride.id === clicked.id || lower(ride.menu) === lower(clicked.option + " " + clicked.name));
    return same && ride?.info ? lower(ride.info.replace(/^\d+: /, "")) : null; // "2: Slepe." or the bare name ("Molch")
}
const OTHER_ANSWER = GUIDE_TRIES + (GUIDE_TRIES % 2 ? 0 : 1); // the count of tries at which answerFor gives another than the one asked for
const TAKEN_ALONG = ["take me", "i need to return", "i'd like to travel", "i want to go", "go back to", "yes"]; // what a player says to somebody who takes them along
/**
 * Walks to `tile`, answering what a door, gate or stairs ask on the way (at most four times). Stairs that ask "Climb up or down?" are told
 * the way to the tile's floor (seen live: Taverley Dungeon's steps, always up), and not clicked again once they took it there; a door
 * is. "ok", why it failed, or null when nothing asked, so the caller keeps its own failure.
 */
async function throughQuestion({ sdk, actions, tile, tolerance, opts, watch, result, prefer }) {
    const here = () => sdk.client.read.location(sdk.client.read.self()) ?? {}, floor = t => t?.z ?? 0;
    let asked = false, came = null, w = await actions.walkTo(tile.x, tile.y, tolerance, opts);
    for (let n = 0; n < 4 && !w?.success && w?.reason === "dialogue" && w.clicked; n++) {
        asked = true; result.asked = String(w.message ?? "").slice(0, 80);
        const from = here(), door = w.clicked, way = Math.sign(floor(tile) - floor(from));
        const named = await routeAnswer({ sdk, tile, clicked: door });
        await watch(40, 12, named ? [named] : door.kind === "npc" ? TAKEN_ALONG : way ? (way < 0 ? ["climb down", "climb-down"] : ["climb up", "climb-up"]) : prefer ?? [],
            null, came === door.id + "|" + door.x + "," + door.y ? OTHER_ANSWER : 0); // back at the door that took it through: that was not the way
        // An answer that took it through moved it: another click would bring it back.
        const at = here(), moved = at.x !== from.x || at.y !== from.y || floor(at) !== floor(from);
        if (moved) came = door.id + "|" + door.x + "," + door.y;
        (result.askedAt ??= []).push(door.name + " " + [from.x, from.y] + " > " + [at.x, at.y] + (named ? " (" + named + ")" : ""));
        if (door.kind !== "npc" && !moved) {
            const offered = (() => { try { return sdk.client.read.getNearbyLoc?.(door.x, door.y, door.id)?.options ?? []; } catch { return []; } })();
            sdk.client.write.interactLoc(door.x, door.y, door.id, offered.find(o => /^(open|enter|pass|go-through|walk-through)/i.test(String(o))) ?? 1);
            await sdk.client.actions.waitForTicks(4);
        }
        w = await actions.walkTo(tile.x, tile.y, tolerance, opts);
    }
    return w?.success ? "ok" : asked ? Places.walkFailure(w?.message) : null;
}
/** An item of the step that offers the verb its words open with ("Fill form cr-4p": Fill-in): `{ item, option }`, or null to use one on the other. */
/**
 * "Enter the temple": some places do their part as a player walks in, once what is worn or carried is right. Already inside, and the step has
 * not moved on twice: it walks a dozen tiles off, another side each time, to come in anew. Where to, or null when that is not the case.
 */
async function enterAgain({ sdk, step, fails, walk }) {
    if (step?.do !== "qh-walk" || !step.at || fails < 2 || !/^enter\b/i.test(step.why ?? "")) return null;
    const here = sdk.client.read.location(sdk.client.read.self()), { x, y, z = 0 } = step.at;
    if (!here || (here.z ?? 0) !== z || Math.max(Math.abs(here.x - x), Math.abs(here.y - y)) > 6) return null;
    const sides = [[12, 0], [-12, 0], [0, 12], [0, -12]];
    for (let n = 0; n < sides.length; n++) {
        const [dx, dy] = sides[(fails - 2 + n) % sides.length], to = { x: x + dx, y: y + dy, z };
        if (!String(await walk(to)).startsWith("failed")) return "left to " + to.x + "," + to.y;
    }
    return null;
}
// The Enchanted Key's eleven spots as Quest Helper lists them (each within four tiles of the game's), by their bit of the varbit that holds
// the ones found, and how far off each reading of the key is.
const KEY_FOUND = 1391, KEY_SPOTS = [[2715, 3610], [3303, 3345], [2969, 3300], [3295, 3222], [3158, 3178], [3161, 3490], [3034, 3437], [2419, 3378], [3018, 3162], [2617, 3243], [2444, 3447]];
const KEY_READS = [["key is steaming", 0, 4], ["burning hot", 5, 30], ["very hot", 30, 60], ["it's warm", 58, 120], ["it's cold", 119, 500], ["it's freezing", 499, Infinity]];
/**
 * The Enchanted Key: feels it, keeps the spots that reading leaves, walks to the nearest and feels again, and digs where it steams; one
 * treasure a call. What came of it, or null when the step is another or the key or spade is not in the bag.
 */
async function followKey({ sdk, step, walk, says }) {
    if (!/\benchanted key to locate\b/i.test(step?.why ?? "")) return null;
    const held = name => (bagItems(sdk) ?? []).find(i => i.name === name), apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    if (!held("Enchanted key") || !held("Spade")) return null;
    const last = () => says().reduce((t, m) => Math.max(t, m.serial ?? 0), 0), since = n => says().filter(m => (m.serial ?? 0) > n).map(m => String(m.text ?? ""));
    const found = sdk.client.read.getVarbit(KEY_FOUND) ?? 0;
    let left = KEY_SPOTS.map(([x, y], bit) => ({ x, y, z: 0, bit })).filter(s => !(found >> s.bit & 1)), refused = null;
    const about = new Set();
    for (let n = 0; n < KEY_SPOTS.length * 3; n++) {
        const before = last(), here = sdk.client.read.location(sdk.client.read.self());
        sdk.client.write.useItem(held("Enchanted key").slot, "Feel");
        await sdk.client.actions.waitForTicks(2);
        const read = since(before).map(t => KEY_READS.find(([words]) => t.toLowerCase().includes(words))).find(Boolean);
        if (!read) return "the key told nothing";
        if (read[1] === 0) {
            const dug = last();
            sdk.client.write.useItem(held("Spade").slot, "Dig");
            await sdk.client.actions.waitForTicks(4);
            return (sdk.client.read.getVarbit(KEY_FOUND) ?? 0) !== found ? "dug up a treasure" : since(dug).at(-1) ?? "dug and found nothing";
        }
        // The guide's spot is a few tiles off the game's, so the reading may be too.
        left = left.filter(s => { const d = apart(here, s); return d >= read[1] - 5 && d <= read[2] + 5; });
        // Burning within a few tiles of a spot: the tiles round it, once each.
        const near = left.find(s => apart(here, s) <= 9);
        if (near && !about.has(near.bit)) { about.add(near.bit); left = [...[[3, 3], [-3, -3], [3, -3], [-3, 3]].map(([x, y]) => ({ ...near, x: near.x + x, y: near.y + y, round: true })), ...left.filter(s => s !== near)]; }
        let there = null;
        while (left.length && !there) {
            left.sort((a, b) => Number(b.round ?? false) - Number(a.round ?? false) || apart(here, a) - apart(here, b));
            const next = left.shift(), way = await walk(next);
            if (typeof way === "string" && way.startsWith("failed")) refused = way;
            else { there = next; if (!next.round) left.push(next); }
        }
        if (!there) return refused ?? "no spot left that fits the key";
    }
    return "followed the key without end";
}
/**
 * Tristan's key piece (Dragon Slayer II): the orb, felt, says which of the eight winds the piece lies on, and hurts for 10. What of the swamp each
 * reading leaves is kept, and it feels again from the middle of that. What came of it, or null when the step is another or it lacks orb or spade.
 */
const SWAMP = { x: [3400, 3600], y: [3320, 3480] }, WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"], ORB_HURTS = 10, ORB_FEELS = 16;
async function followOrb({ sdk, step, walk, says, edible = () => false }) {
    if (!/\blocator orb\b.*\blocate\b/i.test(step?.why ?? "")) return null;
    const held = name => (bagItems(sdk) ?? []).find(i => i.name === name);
    if (!held("Locator orb") || !held("Spade")) return null;
    const last = () => says().reduce((t, m) => Math.max(t, m.serial ?? 0), 0), since = n => says().filter(m => (m.serial ?? 0) > n).map(m => String(m.text ?? ""));
    const health = () => sdk.client.read.getPlayer?.()?.hitpoints ?? 99;
    let left = [];
    for (let x = SWAMP.x[0]; x <= SWAMP.x[1]; x++) for (let y = SWAMP.y[0]; y <= SWAMP.y[1]; y++) left.push({ x, y, z: 0 });
    for (let n = 0; n < ORB_FEELS; n++) {
        for (let food; health() <= ORB_HURTS * 4 && (food = (bagItems(sdk) ?? []).find(edible));) { sdk.client.write.useItem(food.slot, "Eat"); await sdk.client.actions.waitForTicks(3); }
        if (health() <= ORB_HURTS * 2) return "too hurt to feel the orb";
        const before = last(), here = sdk.client.read.location(sdk.client.read.self());
        sdk.client.write.useItem(held("Locator orb").slot, "Feel");
        await sdk.client.actions.waitForTicks(2);
        const read = since(before).join(" ");
        if (/\bpulses strongly\b/i.test(read)) {
            const dug = last();
            sdk.client.write.useItem(held("Spade").slot, "Dig");
            await sdk.client.actions.waitForTicks(4);
            return "dug: " + (since(dug).at(-1) ?? "nothing said");
        }
        const wind = WINDS.indexOf(/\bpulls you ([a-z-]+)/i.exec(read)?.[1]?.toLowerCase());
        if (wind < 0) return "the orb told nothing";
        // An eighth of the round, and a hair more for how it rounds; never the tiles it stands by.
        const off = s => { const d = Math.abs(Math.atan2(s.x - here.x, s.y - here.y) - wind * Math.PI / 4) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
        left = left.filter(s => apart(here, s) > 1 && off(s) <= Math.PI / 8 + 0.01);
        let there = false;
        for (let tries = 0; left.length && !there && tries < 8; tries++) {
            const mid = left.reduce((a, s) => ({ x: a.x + s.x / left.length, y: a.y + s.y / left.length }), { x: 0, y: 0 });
            // The middle one; after it, others spread through what is left: water and trees are no place to stand.
            const next = tries ? left[Math.floor(left.length * ((tries * 0.382) % 1))] : left.reduce((a, s) => (apart(s, mid) < apart(a, mid) ? s : a));
            there = !/fail|no route|unreachable/i.test(String(await walk(next)));
        }
        if (!there) return "no way on to where the orb pulls";
    }
    return "the orb led nowhere";
}

module.exports = {
    climbOut, otherFloor, barredBy, stairsFor, takeStairs, fromBelow, keepOff, searchRound, searchFloors, tail, throughBeam, othersOf,
    stepInside, stepOnto, cantReach, walkThrough, walkUp, wayTo, overCounter, toAltar, pickPlace, lookTo, standToPush, roundFloor, wayBack,
    hoppedTo, wentThrough, furtherOn, crossBack, toNamedPlace, elsewhere, herd, whereItLives, rob, standsFor, waitGone, inCopy, inInstance,
    ownBattle, looksAbout, toPlaced, sealedExit, overWall, leftScene, takeExit, crossBridge, locateHere, sameWay, passOut, pickRoute, haul,
    otherPlace, ashore, dialRings, collectTears, recoverBoat, lostBoat, ownWay, emotePlace, toMyBoat, boatPlanks, byBoat, orAnother,
    cutThrough, tilesOpen, turnTiles, orNamesake, gearCyrisus, joinDrawings, flyBalloon, nearEnough, nearInCopy, shutIn, farFromHome,
    overBridge, intoWild, seeksOut, wayOut, playsHere, throughQuestion, enterAgain, followKey, followOrb,
};
