"use strict";

// Quests: locks, codes, tiles, pipes, wheels and the other puzzles.
const { bagItems } = require("./Bag.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const {
    QUESTS, shut, apart, JUMP, WAYS_MOST, lower, next,
} = require("./QuestCore.LivingPlayer");

/** Dairy cows (map objects) to milk, where the map has them: the nearest of each herd, nearest first, without those `skip` says no to. */
const DAIRY_MOST = 4, HERD_SPAN = 15;
function dairyCows({ sdk, here, skip = () => false }) {
    let sites;
    try { sites = sdk.data.cache.objectSites?.({ name: /^dairy cow$/i, near: here }) ?? []; } catch { sites = []; }
    const out = [];
    for (const c of [...sites].sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))) {
        if (out.length < DAIRY_MOST && !skip(c) && !out.some(o => Math.max(Math.abs(o.x - c.x), Math.abs(o.y - c.y)) <= HERD_SPAN)) out.push({ x: c.x, y: c.y, z: c.z ?? 0 });
    }
    return out;
}
/** Whether this character takes up questing: it likes it, or it is a completionist; and some quest here is not done yet. */
function wantsToQuest({ persona = {}, rules, done = () => false }) {
    const liking = persona.likes?.questing ?? 0;
    if (liking < 0) return false;
    if (!(liking > 0 || rules?.build === "completionist")) return false;
    return Object.values(QUESTS).some(q => !done(q.name));
}
// What a boss calls up in its fight, to be killed at once: Xamphur's hands (he cannot be hurt while they live); the Champion of Scabaras' rift
// (it engulfs whoever leaves it) and swarm.
const SUMMONED = { a_kingdom_divided: [/^Fight Xamphur\b/i, [10957, 10958]], beneath_cursed_sands: [/^Fight the Champion of Scabaras\b/i, [11485, 11484]],
    a_night_at_the_theatre: [/^Fight Hespori\b/i, [11193]], // her flowers: she cannot be hurt while one stands
    the_heart_of_darkness: [/^Defeat the waves of enemies\b/i, [13773, 13774, 13775, 13776, 13777, 13778]] }; // the brawlers of a wave, one after another
const summonedBy = step => { const row = SUMMONED[step?.quest]; return row?.[0].test(String(step.why ?? "")) ? n => row[1].includes(n?.id) : null; };
/** What the words say to do repeatedly, done again (`act`) until the guide's step changes, at most OVER_AGAIN times; how often. */
const OVER_AGAIN = 12;
async function overAgain({ step, again, act }) {
    if (!/\brepeatedly\b/i.test(String(step.why ?? ""))) return 0;
    let n = 0;
    for (; n < OVER_AGAIN; n++) {
        const now = await again();
        if (now?.helper?.text && now.helper.text !== step.helper?.text) break;
        await act();
    }
    return n;
}
/**
 * A click under attack: every blow keeps the player busy, so its wait runs to the end (thirty ticks) long after it worked. Another floor, something
 * new in the bag, or what it `uses` gone from it, and it is over. Not what is eaten or drunk meanwhile: that only leaves the bag, or a dose fewer.
 */
async function untilWorked({ sdk, act, loc, uses = null }) {
    const bag = () => { const held = new Map(); for (const i of bagItems(sdk) ?? []) held.set(i.id, { name: i.name, n: (held.get(i.id)?.n ?? 0) + (i.count ?? i.amount ?? 1) }); return held; };
    const had = bag(), from = sdk.client.read.location(sdk.client.read.self());
    let over = false;
    const click = act().finally(() => { over = true; });
    click.catch(() => {});
    while (!over) {
        await Promise.race([click, sdk.client.actions.waitForTicks(1)]);
        if (over || !Danger.threats({ npcs: sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? [], me: sdk.client.read.getPlayer?.() ?? {} }).length) continue;
        const at = sdk.client.read.location(sdk.client.read.self()), now = bag();
        if ((at?.z ?? 0) !== (from?.z ?? 0) || (uses != null && (now.get(uses)?.n ?? 0) < (had.get(uses)?.n ?? 0))
            || [...now].some(([id, i]) => i.n > (had.get(id)?.n ?? 0) && !/\(\d\)$|^vial$/i.test(i.name ?? ""))) return { success: true, result: "worked", message: "it worked", loc };
    }
    return click;
}
const WALKS_MOST = 6, RUN_MOST = 80; // clicks for one walk; tiles a click's wait covers at a run, further was not walked
/**
 * A click on something a long way round: its wait may end while the player still walks there (Waterfall's ladder, four tiles off behind the
 * hedges of the gnomes' maze), so it is clicked again until it is there. Standing still, or taken somewhere else, that was the click.
 * One that showed nothing and moved nobody, on an object the map says is out of reach, is "I can't reach that!" (Tenzing's shut door).
 */
async function walkedTo({ sdk, actions = null, act: click1, loc = null, uses = null }) {
    const act = loc ? () => untilWorked({ sdk, act: click1, loc, uses }) : click1;
    const here = () => sdk.client.read.location(sdk.client.read.self());
    let click = null, moved = 0;
    // At what it clicked, however the wait ended: a foe on it never lets it stand idle, and a second click on a gate goes back through it.
    const there = at => click.loc && at && (at.z ?? 0) === (click.loc.z ?? 0) && Math.max(Math.abs(at.x - click.loc.x), Math.abs(at.y - click.loc.y)) <= 2;
    for (let i = 0; i < WALKS_MOST; i++) {
        const from = here();
        click = await act();
        // A warning on the way in (Shantay Pass's desert): the quest leads there, so yes, and what it lets happen.
        if (click?.result === "interface" && actions?.answerWarning && sdk.client.queries.getWarning?.()?.question) {
            const past = await actions.answerWarning(true);
            await sdk.client.actions.waitForTicks(5);
            return past?.success ? { ...click, result: "idle", message: String(click.message ?? "") + ", past the warning" } : past;
        }
        const to = here();
        moved = from && to ? Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) : 0;
        if (click?.result !== "timeout" || sdk.client.read.getDialog?.() || !moved || moved > RUN_MOST || (from.z ?? 0) !== (to.z ?? 0) || there(to)) break;
    }
    const shut = () => { try { return sdk.client.queries.canReachObject?.(sdk.client.read.self(), click.loc) === false; } catch { return false; } };
    if (click?.success && click.result === "idle" && click.loc && !moved && !sdk.client.read.getDialog?.() && shut()) return { ...click, success: false, reason: "cant_reach", message: "I can't reach that!" };
    return click;
}
/**
 * "Cross the grid by trial and error" (Underground Pass; Regicide goes back over it): squares of two by two tiles between two spear walls,
 * most of which give way and drop the player on spikes below, for 15 hitpoints. The path is each player's own and stays the same, so what
 * gave way and what held is kept (`known`: { gaps, firm }, squares counted from the side it comes in by). It walks over what held to the
 * nearest square not yet tried, the furthest over first, eats before a fall could leave it at 15, and climbs out of the pit by the rocks.
 * `{ success, message, known }`, or null when the words ask for no such thing or no walls are in view.
 */
const GRID_WORDS = /\bcross the grid by trial and error\b/i, GRID_FALL = 15, GRID_FALLS = 5;
async function crossGrid({ sdk, actions, text, known = null, edible = () => false }) {
    if (!GRID_WORDS.test(String(text ?? ""))) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), hp = () => sdk.client.read.getPlayer?.()?.hitpoints ?? 99;
    const gaps = new Set(known?.gaps), firm = new Set(known?.firm), falls = gaps.size;
    const out = (success, message) => ({ success, message, known: { gaps: [...gaps], firm: [...firm] } });
    const until = async (done, most) => { for (let t = 0; t < most && !done(); t++) await sdk.client.actions.waitForTicks(1); return done(); };
    const area = () => {
        const walls = (sdk.client.read.getNearbyLocs?.({ radius: 25 }) ?? []).filter(l => /^spear wall$/i.test(l.name ?? "")), ys = [...new Set(walls.map(l => l.y))].sort((a, b) => a - b);
        const xs = walls.filter(l => l.y === ys[0]).map(l => l.x).filter(x => walls.some(l => l.x === x && l.y === ys.at(-1)));
        return ys.length < 2 || xs.length < 3 ? null : { west: Math.min(...xs), east: Math.max(...xs), south: ys[0] + 1, columns: Math.floor((Math.max(...xs) - Math.min(...xs)) / 2), rows: Math.floor((ys.at(-1) - ys[0] - 1) / 2) };
    };
    let grid = area();
    if (!grid) return null;
    // Its own tile in a square: two in line are two steps apart, so no walk between neighbours treads on a third.
    const tile = ([c, r]) => ({ x: grid.east - 1 - 2 * c, y: grid.south + 2 * r });
    const go = async ({ x, y }, most = 12) => { sdk.client.write.walk(x, y, false); return until(() => me().x === x && me().y === y, most); };
    const below = () => Math.abs(me().x - grid.east) > 30 || Math.abs(me().y - grid.south) > 30;
    while (gaps.size - falls < GRID_FALLS) {
        const at = me(), column = Math.floor((grid.east - 1 - at.x) / 2), row = Math.floor((at.y - grid.south) / 2), inside = at.x < grid.east && at.x >= grid.west;
        if (at.x < grid.west) return out(true, "over the grid");
        // Breadth first over what held, from where it stands: the way to each square not yet tried that borders on it.
        const seen = new Set(), queue = (inside ? [[[column, row]]] : [...Array(grid.rows).keys()].map(r => [[0, r]])), tries = [];
        if (inside) firm.add(column + "," + row);
        for (const way of queue) {
            const [c, r] = way.at(-1), key = c + "," + r;
            if (c < 0 || r < 0 || r >= grid.rows || seen.has(key) || gaps.has(key)) continue;
            seen.add(key);
            if (c >= grid.columns || !firm.has(key)) { tries.push(way); continue; }
            for (const [dc, dr] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) queue.push([...way, [c + dc, r + dr]]);
        }
        const way = tries.sort((a, b) => b.at(-1)[0] - a.at(-1)[0] || a.length - b.length)[0];
        if (!way) { gaps.clear(); firm.clear(); return out(false, "every square of the grid it could reach gave way: it starts over"); }
        const last = way.at(-1), over = last[0] >= grid.columns;
        for (let n = 0; !over && hp() <= 2 * GRID_FALL + 5 && n < 5; n++) {
            const food = (bagItems(sdk) ?? []).find(i => edible(i));
            if (!food && hp() > GRID_FALL + 5) break;
            if (!food) return out(false, "a fall takes " + GRID_FALL + " hitpoints, and it has " + hp() + " and nothing to eat");
            sdk.client.write.useItem(food.slot, "Eat"); await sdk.client.actions.waitForTicks(3);
        }
        if (!inside && !(await go({ x: grid.east, y: tile(way[0]).y }, 20))) return out(false, "could not get to the grid's edge");
        for (const square of inside ? way.slice(1) : way) {
            const to = square[0] >= grid.columns ? { x: grid.west - 1, y: tile(square).y } : tile(square);
            const there = await go(to);
            if (square === last && !over) await until(below, 5);
            if (below()) { firm.delete(square.join()); gaps.add(square.join()); break; }
            if (!there) return out(false, "stopped short on the grid");
            if (!over || square !== last) firm.add(square.join());
        }
        if (below()) {
            const rocks = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (l.options ?? []).some(o => /^climb/i.test(o ?? ""))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
            await until(rocks, 6);
            const out_ = rocks();
            if (out_) await actions.interactLoc(out_, out_.options.find(o => /^climb/i.test(o ?? "")), { timeoutTicks: 25 });
            if (!out_ || !(await until(() => !below(), 10))) return out(false, "fell through, and found no way up");
        }
    }
    return out(false, "learnt " + (gaps.size - falls) + " more squares that give way");
}
const jumpedTo = (from, to) => (from && to && apart(from, to) > JUMP ? { x: to.x, y: to.y, z: to.z ?? 0 } : null);
/**
 * "Navigate the maze, or use the shortcut…" (Underground Pass, Regicide), with no place given: a walk to the pipe that lies behind it. The
 * route planner knows the maze's bridges and the shortcut. `sites(name)`: the map's, nearest first; `fails`: the next pipe after a failed one.
 */
function pastMaze({ step, sites, fails = 0 }) {
    const pipes = step?.do === "qh-words" && !step.at && /^navigate the maze\b/i.test(String(step.why ?? "")) ? sites("Pipe") ?? [] : [];
    const { x, y, z = 0 } = pipes[fails % pipes.length] ?? {};
    return pipes.length ? { ...step, do: "qh-walk", at: { x, y, z } } : step;
}
const windowShut = (sdk, clicks) => typeof sdk.client.read.isInterfaceOpen === "function" && clicks.length > 0 && clicks.every(c => !sdk.client.read.isInterfaceOpen(c.id >>> 16));
/** The `n`th place to click down such a list (from 0): LIST_SPOTS of them over its whole length, then the top again. The rows above may be locked. */
const LIST_SPOTS = 64;
const rowSlot = (sdk, id, n) => Math.floor((n % LIST_SPOTS) * (Math.max(0, ...(sdk.client.read.getWidgetState?.(id)?.flags ?? []).map(f => f.to)) / LIST_SPOTS));
/** Waits until an NPC with `name` in its name is in view, as long as a bait lasts (a chompy looks four times in 100 ticks); whether it came. */
const BAIT_LASTS = 110;
async function waitCome({ sdk, name, most = BAIT_LASTS }) {
    const here = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).some(n => String(n.name ?? "").toLowerCase().split(/\s+/).includes(name));
    for (let t = 0; !here(); t += 2) { if (t >= most) return false; await sdk.client.actions.waitForTicks(2); }
    return true;
}
/**
 * The pushes that bring a mirror into line with `mark` and facing it: the tiles it goes to in turn ([] when it stands so already), or null
 * when none do. It is pushed from the far side and faces the way it went. `shut(tile)`: a tile that cannot be
 * stood on, `limit(tile)`: one it does not go to. The shortest by the steps taken, walks round it included.
 */
const PUSHES_MOST = 8;
function pushesTo({ mirror, me, facing, mark, shut = () => false, limit = () => false }) {
    const done = (m, f) => !!f && (m.x === mark.x || m.y === mark.y) && f[0] === Math.sign(mark.x - m.x) && f[1] === Math.sign(mark.y - m.y);
    const key = (m, p, f) => [m.x, m.y, p.x, p.y, f].join();
    const open = [{ m: mirror, p: me, f: facing, cost: 0, path: [] }], seen = new Set();
    while (open.length) {
        open.sort((a, b) => a.cost - b.cost);
        const { m, p, f, cost, path } = open.shift();
        if (done(m, f)) return path;
        if (seen.has(key(m, p, f)) || path.length >= PUSHES_MOST) continue;
        seen.add(key(m, p, f));
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
            const to = { x: m.x + dx, y: m.y + dy }, from = { x: m.x - dx, y: m.y - dy };
            if (shut(to) || limit(to) || shut(from)) continue;
            // Straight across it is walked round: two steps more.
            const walk = Math.abs(from.x - p.x) + Math.abs(from.y - p.y) + (from.x + p.x === 2 * m.x && from.y + p.y === 2 * m.y ? 2 : 0);
            open.push({ m: to, p: m, f: [dx, dy], cost: cost + walk + 2, path: [...path, to] });
        }
    }
    return null;
}
/**
 * Turns back what is thrown with a mirror: each time a mark (a swirl) shows where the next one comes from, the mirror is pushed into its row
 * or column, facing it, until the mirror can no longer be pushed (it is over). Where the mirror cannot go is learnt from it not going there.
 */
const MARK_WAIT = 40, REFLECT_MOST = 400;
async function reflect({ sdk, actions, name }) {
    const all = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).filter(n => (n.options ?? []).includes("Push"));
    const now = () => { const them = all(); return them.find(n => String(n.name ?? "").toLowerCase() === name) ?? them[0] ?? null; };
    const near = g => { const at = sdk.client.read.location(sdk.client.read.self()); return Math.max(Math.abs(g.x - at.x), Math.abs(g.y - at.y)) <= 12; };
    const refused = new Set(), start = sdk.client.read.tick();
    let it = now(), facing = null, seen = null, quiet = sdk.client.read.tick();
    if (!it) return { success: false, message: "no " + name + " to push in view" };
    while ((it = now()) && sdk.client.read.tick() - start < REFLECT_MOST) {
        const mark = (sdk.client.read.getGraphics?.({ sinceTick: sdk.client.read.tick() - 15 }) ?? []).filter(near).at(-1) ?? null;
        if (mark) { quiet = mark.tick; seen = mark; }
        else if (sdk.client.read.tick() - quiet > MARK_WAIT) return { success: false, message: "nothing marks where the next comes from" };
        const mirror = { x: it.x, y: it.y }, me = sdk.client.read.location(sdk.client.read.self());
        const limit = t => refused.has(t.x + "," + t.y);
        const shut = t => (t.x !== mirror.x || t.y !== mirror.y) && sdk.client.queries.tileBlocked?.(sdk.client.read.self(), { x: t.x, y: t.y, z: it.z ?? 0 }) === true;
        const [to] = (seen && pushesTo({ mirror, me, facing, mark: seen, shut, limit })) ?? [];
        if (!to) { await sdk.client.actions.waitForTicks(1); continue; }
        const way = [to.x - mirror.x, to.y - mirror.y], from = { x: mirror.x - way[0], y: mirror.y - way[1] };
        if (me.x !== from.x || me.y !== from.y) {
            const walk = await actions.walkTo(from.x, from.y, 0, { z: it.z ?? 0, run: true, timeoutTicks: 8 }).catch(() => null);
            const at = sdk.client.read.location(sdk.client.read.self());
            if (at.x !== from.x || at.y !== from.y) { if (!walk?.success) await sdk.client.actions.waitForTicks(1); continue; }
        }
        await actions.interactNpc(it, "Push", { timeoutTicks: 4 });
        const moved = () => { const n = now(); return !n || n.x !== mirror.x || n.y !== mirror.y; };
        for (let t = 0; t < 3 && !moved(); t++) await sdk.client.actions.waitForTicks(1);
        if (moved()) facing = way; else refused.add(to.x + "," + to.y);
    }
    return it ? { success: false, message: "the " + name + " did not turn enough of them back" } : { success: true, message: "turned back with the " + name };
}
// What its unfinished quests need, as the client's Quest Helper panel lists it (sdk.client.actions.questHelper: the overview's item
// requirements, ids and quantities), kept in its notes (`cache`: questKey -> { at, done, items: [{ id, quantity }] }). The owner,
// 2026-12-20: "shouldnt quest helper bridge tell the bots what they need to get?"; a player reads the same list before setting out.
// How far a client's scene reaches each way (at least): Quest Helper judges a lever or door by the scene, near or far.
// It is 104 tiles across, from six map chunks before the player's: 48 to 51 each way by where in its chunk it stands. An object past its
// edge makes the guide fail.
const scene = at => (at ? Math.min(...[at.x & 7, at.y & 7].map(o => Math.min(48 + o, 55 - o))) : 48);
/**
 * A ride the words ask for (a magic carpet, a ship) is sat out: it waits for it to set off (RIDE_STARTS ticks) and then until it has stood
 * still for as long. Quest Helper goes by where the player is, and over the desert it asked for a Shantay pass again: the bots flew to
 * Pollnivneach and walked back, for an hour (The Feud, seen live). Whether it rode.
 */
const RIDE = /\b(?:travel|ride|fly|sail|carpet|ship|boat|ferry|glider|balloon)\b/i, RIDE_STARTS = 8, RIDE_MOST = 200;
async function rideOut({ sdk, text }) {
    if (!RIDE.test(String(text ?? ""))) return false;
    const at = () => { const l = sdk.client.read.location(sdk.client.read.self()); return l.x + "," + l.y + "," + (l.z ?? 0); };
    let last = at(), still = 0, rode = false;
    for (let t = 0; t < RIDE_MOST && still < RIDE_STARTS; t++) {
        await sdk.client.actions.waitForTicks(1);
        const now = at();
        if (now === last) still += 1; else { rode = true; still = 0; last = now; }
    }
    return rode;
}
const owedAfter = (result, verdict) => result?.step?.do === "leave-scene" && verdict?.status === "SUCCESS" ? result.step.owed ?? null : null;
const owedFirst = (step, owed) => owed && !["flee", "recover", "leave-scene"].includes(step?.do) ? owed : step;
// A lock of letters: the names its slots have in the cache, as the letters it shows are the client's own drawing of them.
const LOCK_LETTERS = 26, LOCK_SLOTS = ["totemquest_combodoor_code"];
// Peer's lock (The Fremennik Trials) shows its letters as text: its interface, their parts and the part that enters them.
const LOCK_TEXTS = { 298: { slots: [43, 44, 45, 46], enter: 56 } };
/**
 * "... move the slots to the solution 'KURT'" with the lock open: each slot turned the short way round to its letter, then entered. The
 * arrows are the interface's own <slot>_left and <slot>_right. Null when the words give no word or no such lock is open.
 */
async function turnLock({ sdk, text }) {
    const word = Words.lockWord(text);
    if (!word) return null;
    const texts = LOCK_TEXTS[(sdk.client.read.getInterfaces?.() ?? []).find(i => LOCK_TEXTS[i.groupId])?.groupId];
    const shown = (sdk.client.read.getInterfaces?.() ?? []).map(i => sdk.client.read.interfaceComponents?.(i.groupId) ?? []).find(c => c.filter(x => /_left$/.test(x.name)).length === word.length && (texts ? LOCK_TEXTS[c[0].uid >>> 16] : c.some(x => /enter$/.test(x.name))));
    const side = end => shown.filter(x => x.name.endsWith(end)).sort((a, b) => (a.name < b.name ? -1 : 1));
    const group = shown ? shown[0].uid >>> 16 : 0;
    const slots = texts ? texts.slots.map(c => group * 65536 + c) : shown ? LOCK_SLOTS.map(n => [...word].map((_, i) => sdk.data.cache.varbit?.(n + (i + 1)))).find(ids => ids.every(id => id != null)) : null;
    if (!shown || !slots) return null;
    const at = slot => (texts ? String(sdk.client.read.getWidgetText?.(slot) ?? "").replace(/<[^>]*>/g, "").trim().charCodeAt(0) - 64 : sdk.client.read.getVarbit(slot));
    const left = side("_left"), right = side("_right");
    for (const [i, letter] of [...word].entries()) {
        const want = letter.charCodeAt(0) - 64;
        for (let n = 0; n < LOCK_LETTERS && at(slots[i]) !== want; n++) {
            const on = (want - at(slots[i]) + LOCK_LETTERS) % LOCK_LETTERS;
            sdk.client.write.clickComponent((on <= LOCK_LETTERS / 2 ? right : left)[i].uid, 1);
            await sdk.client.actions.waitForTicks(1);
        }
        if (at(slots[i]) !== want) return { success: false, message: "slot " + (i + 1) + " of the lock does not turn to " + letter };
    }
    // More than one part is named so (KURT's label "enter" is not its button "tribalenter"): each until the lock shuts.
    for (const x of shown.filter(x => (texts ? x.uid === group * 65536 + texts.enter : /enter$/.test(x.name))).sort((a, b) => b.name.length - a.name.length)) {
        sdk.client.write.clickComponent(x.uid, 1);
        await sdk.client.actions.waitForTicks(2);
        if (!(sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === group)) return { success: true, message: "entered " + word };
    }
    return { success: false, message: "the lock stays shut on " + word };
}
/**
 * A puzzle that is shut is opened again from what the quest last worked on (`worked`, the log's), walked back to when it is not in view.
 * `{ click, target }`, or null with nowhere remembered.
 */
const PUZZLE_OPENS = 8;
async function openPuzzle({ sdk, actions, worked, text, through }) {
    if (!worked) return null;
    const there = () => (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).filter(l => l.name && (l.options ?? []).some(o => o && !/^examine$/i.test(o)) && Math.max(Math.abs(l.x - worked.x), Math.abs(l.y - worked.y)) <= 1)
        .sort((a, b) => Math.hypot(a.x - worked.x, a.y - worked.y) - Math.hypot(b.x - worked.x, b.y - worked.y))[0];
    const here = sdk.client.read.location(sdk.client.read.self());
    let loc = (here?.z ?? 0) === (worked.z ?? 0) ? there() : null;
    if (!loc) { await actions.walkTo(worked.x, worked.y, 2, { z: worked.z ?? 0, run: true }); loc = there(); }
    const target = "the puzzle at " + worked.x + "," + worked.y;
    if (!loc) return { target, click: { success: false, message: "nothing to open the puzzle from is at " + worked.x + "," + worked.y } };
    const groups = () => (sdk.client.read.getInterfaces?.() ?? []).map(i => i.groupId), before = new Set(groups());
    const act = () => walkedTo({ sdk, actions, act: () => actions.interactLoc(loc, Words.optionFor(text, loc.options), { timeoutTicks: 30 }) });
    const click = await through(await act(), act, loc);
    const opened = () => groups().some(g => !before.has(g));
    for (let t = 0; t < PUZZLE_OPENS && !opened(); t++) await sdk.client.actions.waitForTicks(1);
    return { target: loc.name + "@" + loc.x + "," + loc.y, click: opened() || click?.success === false ? click : { success: false, message: "the " + loc.name + " did not open a puzzle" } };
}
/** A door or trapdoor its click found locked, which offers Pick-lock: picked until it is open (one click keeps trying), up to `most` ticks. The loc as it is then, else null. */
async function pickLock({ sdk, actions, loc, messages = [], most = 60 }) {
    const pick = (loc?.options ?? []).find(o => /^pick[- ]?lock$/i.test(o ?? ""));
    if (!pick || !messages.some(m => /\blocked\b/i.test(String(m?.text ?? "")))) return null;
    await actions.interactLoc(loc, pick, { timeoutTicks: 20 });
    for (let t = 0; t < most; t++) {
        const now = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => l.x === loc.x && l.y === loc.y && (l.id === loc.id || l.name === loc.name));
        if (now && !(now.options ?? []).includes(pick)) return now;
        await sdk.client.actions.waitForTicks(1);
    }
    return null;
}
// A keypad the client draws itself, so the guide never sees a digit in it (Meat and Greet's locked box): the code its words give, sent as its own last button does.
const KEYPADS = { meat_and_greet: { group: 888, code: 2546, step: /^(?:Reset the code|Click \d|Submit the code)\.$/i },
    // The Ribbiting Tale's letter lock (NALIA): its own number, as the client sends it.
    the_ribbiting_tale_of_a_lily_pad_labour_dispute: { group: 809, code: 334490, step: /\bchest\b|\bcode\b|\bconfirm\b|\barrows?\b/i },
    // Ghorrock's gate of letters, its chest, and its gate of four ways (LEFT, UP, LEFT, DOWN).
    secrets_of_the_north: [{ group: 809, code: 359470, step: /\bBLOOD\b/ }, { group: 809, code: 740200, step: /\bchest\b/i }, { group: 810, code: 1794, step: /\bLEFT - UP\b|\barrow puzzle\b/i }] };
// The two chests of The Heart of Darkness's tower: what opens them differs for each player and is written in a paper it carries, in the words that stand out in colour.
// The first letter of each is turned to on its own wheel (the client's, as drawn); each direction is one of four, the first counting least.
const WHEELS = ["LWABPEMDTR", "APORILCETN", "WERILANUTO", "EIDAOWKNRU"], WAYS = ["makt", "takam", "uitt", "silam"];
const READ_CODES = { the_heart_of_darkness: [
    { group: 809, chest: [1638, 3217, 54376], paper: 29878, page: 392, from: 43, to: 74, code: words => words.map((w, i) => WHEELS[i].indexOf(w[0].toUpperCase())).concat(0, 0) },
    { group: 810, chest: [1636, 3225, 54374], paper: 29879, page: 808, from: 10, to: 16, code: words => { const ways = words.map(w => WAYS.indexOf(lower(w))); return ways.includes(-1) ? ways : [ways.reduce((n, w, i) => n + w * 4 ** i, 0), 4]; } },
] };
/** One of those locks up: reads its paper, opens the chest again and sends the code. Null with none up, no paper, or a page that does not say. */
async function enterReadCode({ sdk, step }) {
    const lock = READ_CODES[step?.quest]?.find(l => sdk.client.read.isInterfaceOpen?.(l.group)), paper = lock && (bagItems(sdk) ?? []).find(i => i.id === lock.paper);
    if (!paper) return null;
    sdk.client.write.closeModal(); await sdk.client.actions.waitForTicks(1);
    sdk.client.write.useItem(paper.slot, "Read");
    for (let t = 0; t < 5 && !sdk.client.read.isInterfaceOpen(lock.page); t++) await sdk.client.actions.waitForTicks(1);
    const words = [];
    if (sdk.client.read.isInterfaceOpen(lock.page)) for (let c = lock.from; c <= lock.to; c++) words.push(...[...String(sdk.client.read.getWidgetText(lock.page * 65536 + c) ?? "").matchAll(/<col=faf9f6>([a-z]+)/gi)].map(m => m[1]));
    sdk.client.write.closeModal(); await sdk.client.actions.waitForTicks(1);
    const digits = words.length === 4 ? lock.code(words) : [-1];
    if (digits.includes(-1)) return null;
    sdk.client.write.interactLoc(...lock.chest);
    for (let t = 0; t < 8 && !sdk.client.read.isInterfaceOpen(lock.group); t++) await sdk.client.actions.waitForTicks(1);
    if (!sdk.client.read.isInterfaceOpen(lock.group)) return null;
    const code = Number(digits.join(""));
    sdk.client.write.countDialog(code); await sdk.client.actions.waitForTicks(2);
    return code;
}
async function enterCode({ sdk, step }) {
    return READ_CODES[step?.quest] ? enterReadCode({ sdk, step }) : padCode({ sdk, step });
}
/** The code of the lock that is up, where the step's words are for it; null otherwise. */
async function padCode({ sdk, step }) {
    const pad = [KEYPADS[step?.quest] ?? []].flat().find(p => p.step.test(String(step.why ?? "")) && sdk.client.read.isInterfaceOpen?.(p.group));
    if (!pad) return null;
    sdk.client.write.countDialog(pad.code); await sdk.client.actions.waitForTicks(2);
    return pad.code;
}
// A safe with a dial of numbered buttons (The Feud's, behind the mayor's picture): its button for 1, the others after it. A turn within three ticks of the last is lost.
const DIALS = { the_feud: { group: 330, one: 3, turn: 4 } };
/** Dials the code the step's words give ("Enter the code 1, 1, 2, 3, 5, 8."), once the safe is up; null when they give none or no safe comes. */
async function dialSafe({ sdk, step }) {
    const safe = DIALS[step?.quest], code = /\benter the code ((?:\d, ?)+\d)\b/i.exec(String(step?.why ?? ""))?.[1]?.match(/\d/g).map(Number);
    if (!safe || !code) return null;
    const up = () => Boolean(sdk.client.read.isInterfaceOpen?.(safe.group));
    for (let t = 0; t < 5 && !up(); t++) await sdk.client.actions.waitForTicks(1);
    if (!up()) return null;
    for (const digit of code) { sdk.client.write.clickComponent(safe.group * 65536 + safe.one + digit - 1, 1); await sdk.client.actions.waitForTicks(safe.turn); }
    for (let t = 0; t < 12 && up(); t++) await sdk.client.actions.waitForTicks(1); // it swings open and is emptied
    return { success: !up(), message: "dials " + code.join(", ") };
}
// The cell's lock in King's Ransom (kr_picklock): four tumblers, 0 to 5 high, one chosen at a time. `at`: the first tumbler's height, the others after it.
const TUMBLERS = { group: 588, first: 20, up: 12, down: 13, check: 14, at: 3901, chosen: 3905, top: 5 };
/** Sets each tumbler to the height the step's words give ("Tumbler 1: 3.") and tries the lock; null with none given, or no lock up. */
async function pickTumblers({ sdk, step }) {
    const heights = [...String(step?.why ?? "").matchAll(/\btumbler \d: (\d)/gi)].map(m => Number(m[1])), lock = TUMBLERS;
    if (heights.length !== 4 || !sdk.client.read.isInterfaceOpen?.(lock.group)) return null;
    const press = async part => { sdk.client.write.clickComponent(lock.group * 65536 + part, 1); await sdk.client.actions.waitForTicks(1); };
    for (const [i, height] of heights.entries()) {
        const at = () => sdk.client.read.getVarbit(lock.at + i);
        if (at() === height) continue;
        await press(lock.first + i);
        for (let n = 0; n <= lock.top && at() !== height && sdk.client.read.getVarbit(lock.chosen) === i + 1; n++) await press(at() < height ? lock.up : lock.down);
    }
    await press(lock.check);
    for (let t = 0; t < 5 && sdk.client.read.isInterfaceOpen(lock.group); t++) await sdk.client.actions.waitForTicks(1);
    return { success: !sdk.client.read.isInterfaceOpen(lock.group), message: "sets the tumblers to " + heights.join(", ") };
}
// A Kingdom Divided's two riddles of Rose's (varbit 12296 is the quest): the lock in the Forthos Ruins, whose digits are under four stone
// piles, and the five statues by the Legless Faun, pressed in the order its panel names (12306.. hold which one was pressed when).
const ROSE = { quest: "a_kingdom_divided", stage: 12296, piles: { R: [1678, 3567], O: [1670, 3575], S: [1672, 3571], E: [1680, 3576] }, pile: 42446, vines: 42444, lock: 42445,
    pillar: 42449, wall: 42450, names: 42448, pressed: [12306, 12307, 12308, 12309, 12312], cities: [["Hosidius", 42452], ["Arceuus", 42451], ["Shayzien", 42455], ["Lovakengj", 42453], ["Piscarilius", 42454]] };
async function roseRiddles({ sdk, actions, step, walk }) {
    const stage = () => sdk.client.read.getVarbit(ROSE.stage) ?? 0, here = () => sdk.client.read.location(sdk.client.read.self()), by = (x, y) => Boolean(here()) && apart(here(), { x, y }) <= 20;
    const lock = stage() >= 46 && stage() < 50 && by(1674, 3575), statues = stage() >= 70 && stage() < 74 && by(1775, 3682);
    if (step?.quest !== ROSE.quest || (!lock && !statues)) return null;
    const failed = message => ({ success: false, message });
    const until = async (done, ticks = 10) => { for (let t = 0; t < ticks && !done(); t++) await sdk.client.actions.waitForTicks(1); return Boolean(done()); };
    const quiet = async () => { for (let t = 0; t < 6 && sdk.client.read.getDialog?.(); t++) { sdk.client.write.continueDialog(); await sdk.client.actions.waitForTicks(1); } };
    const click = async (id, at = null) => {
        await quiet();
        const loc = (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).find(l => l.id === id && (!at || (l.x === at[0] && l.y === at[1])));
        if (loc) await actions.interactLoc(loc, (loc.options ?? []).find(Boolean), { timeoutTicks: 30 });
        return Boolean(loc);
    };
    const words = () => String(sdk.client.read.getDialog?.()?.text ?? "").replace(/<[^>]*>/g, " ");
    // A click may be lost to a step not yet ended: three of each.
    const tries = async one => { for (let t = 0; t < 3; t++) if (await one()) return true; return false; };
    if (lock) {
        const inside = () => (here()?.x ?? 0) <= 1671 && here().y >= 3576 && here().y <= 3581;
        const through = want => tries(async () => inside() === want || (await click(ROSE.vines) && await until(() => inside() === want)));
        const code = {};
        for (const [letter, at] of Object.entries(ROSE.piles)) {
            if (!await through(false)) return failed("no way out through the vines");
            await walk({ x: at[0], y: at[1], z: 0 }, 2);
            const read = () => new RegExp("'" + letter + " - (\\d)'").exec(words())?.[1];
            if (!await tries(async () => await click(ROSE.pile, at) && await until(read) && Boolean(code[letter] = read()))) return failed("nothing read under the stones for " + letter);
        }
        if (!await through(true)) return failed("no way in through the vines");
        const opened = await tries(async () => {
            if (!await click(ROSE.lock) || !await until(() => sdk.client.read.getPrompt?.()?.kind === "amount")) return stage() >= 50;
            sdk.client.write.countDialog(Number(Object.values(code).join("")));
            return until(() => stage() >= 50);
        });
        await quiet();
        return { success: opened, message: opened ? "the lock is open" : "the lock stays shut" };
    }
    const up = want => tries(async () => ((here()?.z ?? 0) === 1) === want || (await click(want ? ROSE.pillar : ROSE.wall) && await until(() => ((here()?.z ?? 0) === 1) === want)));
    if (!await up(true)) return failed("no way up the pillar");
    let order = [];
    const named = () => { const said = words(); return ROSE.cities.map((c, i) => [said.indexOf(c[0]), i + 1]).filter(([k]) => k >= 0).sort((a, b) => a[0] - b[0]).map(([, n]) => n); };
    if (!await tries(async () => await click(ROSE.names) && await until(() => named().length === ROSE.cities.length) && Boolean(order = named()))) return failed("the panel names no order");
    if (!await up(false)) return failed("no way down the wall");
    const pressed = () => ROSE.pressed.map(v => sdk.client.read.getVarbit(v) ?? 0).filter(Boolean);
    // Begun wrong, the rest are pressed as well: all five spring back.
    for (let n = 0; n < 15 && stage() < 74; n++) {
        const was = pressed(), next = order.find(c => !was.includes(c));
        if (!await click(ROSE.cities[next - 1][1]) || !await until(() => sdk.client.read.getDialog?.()?.options?.length)) continue;
        sdk.client.write.clickDialog(Math.max(0, sdk.client.read.getDialog().options.findIndex(o => /^press it in/i.test(String(o.text ?? o)))));
        await until(() => pressed().length !== was.length || stage() >= 74);
    }
    await quiet();
    return { success: stage() >= 74, message: stage() >= 74 ? "the statues are in order" : "the statues are not in order" };
}
/**
 * A letter lock open on its screen (Sir Ren's door: four letters, an arrow each side, a button to enter) and the guide's own answer
 * ("The answer is FISH."): each letter is read off the screen and turned the shorter way round until it shows the right one, then
 * entered. Null when the lock is not open or the words give no answer of four letters.
 */
const LOCK = { group: 285, letter: 43, left: 47, right: 48, enter: 56 };
async function letterLock({ sdk, text }) {
    const word = /\banswer is ([a-z]{4})\b/i.exec(String(text ?? ""))?.[1].toUpperCase();
    if (!word || !sdk.client.read.isInterfaceOpen?.(LOCK.group)) return null;
    const uid = child => (LOCK.group << 16) | child, off = i => {
        const shown = String(sdk.client.read.getWidgetText?.(uid(LOCK.letter + i)) ?? "").trim().toUpperCase();
        return /^[A-Z]$/.test(shown) ? (word.charCodeAt(i) - shown.charCodeAt(0) + 26) % 26 : null;
    };
    for (let i = 0; i < word.length; i++) {
        for (let turns = 0; off(i) && turns < 30; turns++) {
            sdk.client.write.clickComponent(uid((off(i) <= 13 ? LOCK.right : LOCK.left) + 2 * i), 1);
            await sdk.client.actions.waitForTicks(1);
        }
        if (off(i) !== 0) return { success: false, message: "letter " + (i + 1) + " of the lock did not turn to " + word[i] };
    }
    sdk.client.write.clickComponent(uid(LOCK.enter), 1);
    await sdk.client.actions.waitForTicks(3);
    return { success: true, message: "entered " + word };
}
/** The parts by name of the pipe screen the words speak of ("Connect the pipes as marked"), or null when it is not open. */
function pipeParts(sdk, text) {
    if (!/\bconnect the pipes\b/i.test(String(text ?? ""))) return null;
    for (const { groupId, type } of sdk.client.read.getInterfaces?.() ?? []) {
        if (type === 1) continue;
        const parts = new Map((sdk.client.read.interfaceComponents?.(groupId) ?? []).map(c => [String(c.name ?? "").split(":").pop(), c.uid]));
        if (parts.has("inletam")) return parts;
    }
    return null;
}
const pipesOpen = (sdk, text) => Boolean(pipeParts(sdk, text));
/**
 * Elemental Workshop II's junction box, open on its screen: the three connections the guide draws, an inlet and then its other end, less
 * those that are in place. The box shuts on the third. Null when it is not open.
 */
const PIPES = [["a", "3"], ["b", "c"], ["1", "2"]];
async function joinPipes({ sdk, text }) {
    const parts = pipeParts(sdk, text);
    if (!parts) return null;
    for (const [from, to] of PIPES) {
        const pipe = parts.get("connection" + from + "_" + to + "_l");
        if (pipe != null && sdk.client.read.isWidgetHidden?.(pipe) === false) continue;
        for (const end of [from, to]) { sdk.client.write.clickComponent(parts.get("inlet" + end + "m"), 1); await sdk.client.actions.waitForTicks(2); }
    }
    return pipesOpen(sdk, text) ? { success: false, message: "the junction box is still open" } : { success: true, message: "joined the pipes" };
}
/**
 * The Forsaken Tower's power grid, open on its screen: each square turned to where the guide has it (4: a straight piece, right either
 * way up). Its last one shuts it. A click that did not take is given again, a few times. Null when it is not open.
 */
const GRID = { group: 624, squares: (624 << 16) | 2, first: 7811, right: [0, 0, 1, 0, 4, 1, 3, 0, 4, 3, 0, 1, 0, 3, 4, 3, 3, 1, 1, 4, 2, 0, 2, 2, 2, 3, 2, 0, 0, 1, 3, 4, 4, 0, 1, 2] };
const GRID_CLICKS = 5; // for a square, which is right after two at most
async function alignGrid({ sdk }) {
    const open = () => (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === GRID.group);
    if (!open()) return null;
    for (const [i, right] of GRID.right.entries()) {
        for (let n = 0; n < GRID_CLICKS && open(); n++) {
            const now = sdk.client.read.getVarbit(GRID.first + i) ?? 0, off = right === 4 ? now % 2 : (right - now + 4) % 4;
            if (!off) break;
            sdk.client.write.clickComponentWithOption(GRID.squares, off === 3 ? 2 : 1, i);
            await sdk.client.actions.waitForTicks(1);
        }
    }
    await sdk.client.actions.waitForTicks(1);
    return open() ? { success: false, message: "the power grid is still open" } : { success: true, message: "aligned the power grid" };
}
/**
 * The mausoleum's lock (Sins of the Father): five by five, a click turns a tile from blank to star to cross to blank. A star counts its column's
 * number to its row's sum and its row's to its column's; the sums stand beside the grid. Any board that has them all opens it.
 */
const STARS = { group: 665, grid: 32, columns: 19, rows: 26, starred: 2715, crossed: 2716, size: 5, rounds: 3 };
function starsFor(columns, rows) {
    const n = STARS.size, all = [...Array(1 << n).keys()], worth = bits => all.slice(0, n).reduce((sum, c) => sum + (bits & (1 << c) ? c + 1 : 0), 0);
    const from = (r, left) => {
        if (r === n) return left.every(v => v === 0) ? 0 : null;
        for (const bits of all.filter(b => worth(b) === rows[r])) {
            const then = left.map((v, c) => v - (bits & (1 << c) ? r + 1 : 0));
            const rest = then.some(v => v < 0) ? null : from(r + 1, then);
            if (rest !== null) return rest | (bits << (r * n));
        }
        return null;
    };
    return from(0, columns);
}
async function starLock({ sdk }) {
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(STARS.group));
    if (!open()) return null;
    const sums = first => Array.from({ length: STARS.size }, (_, i) => Number.parseInt(sdk.client.read.getWidgetText?.((STARS.group << 16) | (first + i)), 10));
    const stars = starsFor(sums(STARS.columns), sums(STARS.rows));
    if (stars === null) return { success: false, message: "no way to star the lock" };
    for (let n = 0; n < STARS.rounds && open(); n++) for (let slot = 0; slot < STARS.size ** 2 && open(); slot++) {
        const bit = 1 << slot, starred = Boolean((sdk.client.read.getVarp(STARS.starred) ?? 0) & bit), want = Boolean(stars & bit);
        if (starred === want) continue;
        // A cross is wiped first; a star too many becomes a cross, which counts for nothing.
        for (let clicks = want && ((sdk.client.read.getVarp(STARS.crossed) ?? 0) & bit) ? 2 : 1; clicks > 0; clicks--) { sdk.client.write.clickComponentWithOption((STARS.group << 16) | STARS.grid, 1, slot); await sdk.client.actions.waitForTicks(1); }
    }
    for (let t = 0; t < 5 && open(); t++) await sdk.client.actions.waitForTicks(1);
    return open() ? { success: false, message: "the lock is still shut" } : { success: true, message: "opened the mausoleum's lock" };
}
/** The window a goblin potion opens ("Select your goblin"): any will do, confirmed. Quest Helper knows it by words the client writes itself. */
const GOBLIN = { group: 739, confirm: 30 };
async function becomeGoblin({ sdk }) {
    const open = () => (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === GOBLIN.group);
    if (!open()) return null;
    sdk.client.write.clickComponent((GOBLIN.group << 16) | GOBLIN.confirm, 1);
    for (let t = 0; t < 6 && open(); t++) await sdk.client.actions.waitForTicks(1);
    return open() ? { success: false, message: "the goblin window is still open" } : { success: true, message: "became a goblin" };
}
/**
 * The two locks of Olaf's cavern. The picture wall (253): four levers, each turning two of the four disks (varbits 3541 to 3544, 4 is
 * upright). It pulls each once and watches what turns, then pulls the shortest way to all upright, and the last button. The rusty gate
 * (252): the hole of the key's shape, by the game's number for it (the guide counts them as an older client did). Null when neither is open.
 */
const PICTURE = { group: 253, levers: [8, 9, 10, 11], done: 12, disks: [3541, 3542, 3543, 3544] }, HOLES = { group: 252, square: 9, cross: 10, triangle: 11, circle: 12, star: 13 };
async function oldLock({ sdk, text }) {
    const click = async (group, child, gone) => { sdk.client.write.clickComponent((group << 16) | child, 1); for (let t = 0; t < 5 && !gone(); t++) await sdk.client.actions.waitForTicks(1); return gone(); };
    const shape = /^click the (square|cross|triangle|circle|star) key hole\b/i.exec(String(text ?? ""))?.[1].toLowerCase();
    if (shape && sdk.client.read.isInterfaceOpen?.(HOLES.group)) {
        const through = await click(HOLES.group, HOLES[shape], () => !sdk.client.read.isInterfaceOpen(HOLES.group));
        return { success: through, message: through ? "the key went into the " + shape + " hole" : "the " + shape + " hole did not take the key" };
    }
    const shown = () => Boolean(sdk.client.read.isInterfaceOpen?.(PICTURE.group));
    if (!shown()) return null;
    const now = () => PICTURE.disks.map(v => (sdk.client.read.getVarbit(v) ?? 0) % 4), turns = {};
    const pull = async lever => { const was = now(); const moved = await click(PICTURE.group, lever, () => now().some((d, i) => d !== was[i])); return moved ? now().map((d, i) => (d - was[i] + 4) % 4) : null; };
    for (const lever of PICTURE.levers) if (!(turns[lever] = await pull(lever))) return { success: false, message: "lever " + lever + " of the picture wall did not move" };
    // The shortest way from here to every disk upright (0 as counted here).
    const from = now().join(), way = new Map([[from, []]]), queue = [from];
    while (queue.length && !way.has("0,0,0,0")) {
        const at = queue.shift();
        for (const lever of PICTURE.levers) {
            const next = at.split(",").map((d, i) => (Number(d) + turns[lever][i]) % 4).join();
            if (!way.has(next)) { way.set(next, [...way.get(at), lever]); queue.push(next); }
        }
    }
    if (!way.has("0,0,0,0")) return { success: false, message: "no way to set the picture upright" };
    for (const lever of way.get("0,0,0,0")) if (!(await pull(lever))) return { success: false, message: "lever " + lever + " of the picture wall did not move" };
    const opened = await click(PICTURE.group, PICTURE.done, () => !shown());
    return { success: opened, message: opened ? "set the picture upright" : "the picture wall stays shut" };
}
/**
 * Oaknock's machine (The Eyes of Glouphrie), one of its screens open: discs of the worth it asks for (varbits 2510 to 2513), one on the lock
 * (145), then sets of one, two and three on the panel (189). A disc is worth its colour's place in the rainbow times its shape's number. What
 * is missing it makes at the exchanger beside it (111), which gives other discs of the same worth, and asks for `more` when the bag has too
 * little. The offer is not readable, so it takes what comes: nothing is lost by it. Null when none is open.
 * Yewnock's (The Path of Glouphrie) is the same with its own screens: it shows three discs (varps 3997 to 3999) and wants one worth the
 * first two and two worth the third, each in a place of its own; his exchanger stays open.
 */
const DISCS = { lock: 145, panel: 189, exchanger: 111, side: 185 << 16, asks: 2510, selected: 856, most: 35, rounds: 12, again: 3, small: 8,
    colours: ["red", "orange", "yellow", "green", "blue", "indigo", "violet"], shapes: { circle: 1, triangle: 3, square: 4, pentagon: 5 } };
const discWorth = name => { const [colour, shape] = lower(name).split(" "); return (DISCS.colours.indexOf(colour) + 1) * (DISCS.shapes[shape] ?? 0); };
const discIdWorth = id => (id >= 9597 && id <= 9624 ? (Math.floor((id - 9597) / 4) + 1) * Object.values(DISCS.shapes)[(id - 9597) % 4] : 0);
const YEWNOCKS = { machine: 848, exchanger: 849, side: 852 << 16, shows: 3997, places: [[19], [20, 21]], reset: 25, submit: 26, gives: [9, 14, 19], change: 40, accept: 37 };
const DISC_WORTHS = new Set(DISCS.colours.flatMap(c => Object.keys(DISCS.shapes).map(s => discWorth(c + " " + s))));
/** Every way to take `n` of `discs` (each `{ name, id, worth, amount }`): `see(taken, rest)` until it says so. */
function takings(discs, n, see, from = 0, taken = []) {
    if (!n) return see(taken, discs);
    for (let i = from; i < discs.length; i++) {
        if (discs[i].amount < 1) continue;
        const rest = discs.map((d, k) => k === i ? { ...d, amount: d.amount - 1 } : d);
        if (takings(rest, n - 1, see, i, [...taken, discs[i]])) return true;
    }
    return false;
}
/** The discs for `sets` (`[{ n, worth }]`): `{ sets, rest }` with as many sets made as can be, null for one that is not. */
function discSets(discs, sets) {
    let best = null;
    const made = b => b.sets.filter(Boolean).length;
    const next = (at, got, rest) => {
        if (at === sets.length) { const now = { sets: got, rest }; if (!best || made(now) > made(best)) best = now; return made(best) === sets.length; }
        const sum = t => t.reduce((s, d) => s + d.worth, 0), seen = new Set();
        const all = takings(rest, sets[at].n, (t, left) => {
            const key = t.map(d => d.id).join(); if (sum(t) !== sets[at].worth || seen.has(key)) return false;
            seen.add(key); return next(at + 1, [...got, t], left);
        });
        return all || (sets.length - at - 1 + got.filter(Boolean).length > (best ? made(best) : -1) && next(at + 1, [...got, null], rest));
    };
    next(0, [], discs);
    return best;
}
/** What to change for the set `{ n, worth }`: up to three discs worth as much as the one it lacks, or as little more as can be; not a worth given `again` times in vain (`tried`). Null when too poor. */
function discsToChange(rest, { n, worth }, tried = new Map(), again = DISCS.again) {
    let best = null;
    takings(rest, n - 1, (kept, left) => {
        const lacks = worth - kept.reduce((s, d) => s + d.worth, 0);
        if (!DISC_WORTHS.has(lacks)) return false;
        for (const k of [1, 2, 3]) if (takings(left, k, t => {
            const over = t.reduce((s, d) => s + d.worth, 0) - lacks;
            if ((tried.get(over + lacks) ?? 0) >= again) return false;
            if (over >= 0 && over + lacks <= DISCS.most && over < Math.max(lacks, DISCS.small) && (!best || over < best.over)) best = { over, discs: t };
            return best?.over === 0;
        })) return true;
        return false;
    });
    return best?.discs ?? null;
}
/** Too many small ones: the two or three of the most worth the exchanger takes, for fewer and bigger ones. */
function discsToMerge(rest) {
    let best = null;
    for (const k of [2, 3]) takings(rest, k, t => { const sum = t.reduce((s, d) => s + d.worth, 0); if (sum <= DISCS.most && sum > (best?.sum ?? 0)) best = { sum, discs: t }; return false; });
    return best?.discs ?? null;
}
/** Three more discs from Brimstail, who offers them under another answer once the panel is open. `walk(at)`, `talk(npc, answers)`: whether discs came. */
const DISC_ANSWERS = ["I can't work out what to do with these discs!", "I think Oaknock's machine is now unlocked, what do I do now?"];
async function moreDiscs({ sdk, walk, talk }) {
    const him = () => (sdk.client.read.getNearbyNpcs?.({ radius: 40 }) ?? []).find(n => n.name === "Brimstail"), here = sdk.client.read.location(sdk.client.read.self());
    const held = () => bagItems(sdk).reduce((t, i) => t + (discWorth(i.name) > 0 ? i.amount ?? i.count ?? 1 : 0), 0), before = held();
    if (!him()) { const site = (sdk.data.server.npcClusters?.("names", ["brimstail"], here) ?? [])[0]; if (!site) return false; await walk({ x: site.x, y: site.y, z: site.z ?? here?.z ?? 0 }); }
    const npc = him();
    return Boolean(npc && await talk(npc, DISC_ANSWERS)) && held() > before;
}
async function workDiscs({ sdk, actions, more = async () => false }) {
    const Y = YEWNOCKS, isOpen = g => Boolean(sdk.client.read.isInterfaceOpen?.(g)), his = isOpen(Y.machine) || isOpen(Y.exchanger);
    const D = his ? { ...DISCS, lock: null, panel: Y.machine, exchanger: Y.exchanger, side: Y.side, rounds: 60, again: 40 } : DISCS, stage = () => [D.lock, D.panel, D.exchanger].find(g => g && isOpen(g));
    if (!stage()) return null;
    const until = async (done, ticks = 5) => { for (let t = 0; t < ticks && !done(); t++) await sdk.client.actions.waitForTicks(1); return done(); };
    const held = () => bagItems(sdk).map(i => ({ name: i.name, id: i.id, slot: i.slot, worth: discWorth(i.name), amount: i.amount ?? i.count ?? 1 })).filter(d => d.worth > 0);
    const press = (group, child) => sdk.client.write.clickComponent((group << 16) | child, 1), picked = id => (sdk.client.read.getVarp(D.selected) ?? -1) === id;
    // A disc's cell is its place among the discs as the screen opened: nothing leaves the bag until it shuts.
    const put = async (group, child, disc, took = () => true) => {
        sdk.client.write.clickComponentWithOption(D.side, 1, his ? disc.slot : held().findIndex(d => d.id === disc.id), disc.id);
        if (!(await until(() => picked(disc.id)))) return false;
        press(group, child);
        return until(() => !picked(disc.id) && took());
    };
    const go = async (name, group) => {
        if (isOpen(group)) return true;
        await actions.closeInterface?.(); await sdk.client.actions.waitForTicks(1);
        const loc = (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).find(l => name.test(l.name) && l.options?.some(Boolean));
        if (loc) await actions.interactLoc(loc, loc.options.find(Boolean), { timeoutTicks: 20 });
        return until(() => isOpen(group));
    };
    const MACHINE = his ? /^yewnock's machine$/i : /^oaknock's machine$/i, EXCHANGER = his ? /^yewnock's exchanger$/i : /^oaknock's exchanger$/i;
    if (isOpen(D.exchanger)) { await actions.closeInterface?.(); await sdk.client.actions.waitForTicks(1); (!his && await go(MACHINE, D.lock)) || await go(MACHINE, D.panel); }
    const at = stage(), asks = [0, 1, 2, 3].map(n => sdk.client.read.getVarbit(D.asks + n) ?? 0);
    const shown = n => discIdWorth(sdk.client.read.getVarp(Y.shows + n) ?? -1);
    const sets = his ? [{ n: 1, worth: shown(0) && shown(1) && shown(0) + shown(1) }, { n: 2, worth: shown(2) }] : at === D.lock ? [{ n: 1, worth: asks[0] }] : [1, 2, 3].map(n => ({ n, worth: asks[n] }));
    if (!at || at === D.exchanger || sets.some(s => !s.worth)) return { success: false, message: "the disc machine does not show what it wants" };
    let tried = new Map(), had = 0;
    for (let round = 0; round < D.rounds; round++) {
        const found = discSets(held(), sets), lacks = sets.find((_, i) => !found.sets[i]), made = found.sets.filter(Boolean).length;
        if (made !== had) { had = made; tried = new Map(); }
        if (!lacks) {
            if (!(await go(MACHINE, at))) return { success: false, message: "the disc machine did not open again" };
            const [first, submit] = his ? [0, Y.submit] : at === D.lock ? [8, 12] : [24, 27];
            if (at === D.panel) { press(at, his ? Y.reset : 38); await sdk.client.actions.waitForTicks(1); }
            for (const [i, set] of found.sets.entries()) for (const [k, disc] of set.entries()) if (!(await put(at, his ? Y.places[i][k] : first + i, disc))) return { success: false, message: "a " + disc.name + " did not go into the machine" };
            press(at, submit);
            const worked = await until(() => !isOpen(at), 8);
            return { success: worked, message: worked ? "put the right discs into the machine" : "the machine did not take the discs" };
        }
        const change = discsToChange(found.rest, lacks, tried, D.again) ?? (his ? discsToMerge(found.rest) : null);
        if (!change) { await actions.closeInterface?.(); if (!(await more())) return { success: false, message: "too few discs for the machine" }; tried = new Map(); continue; }
        const paid = change.reduce((s, d) => s + d.worth, 0), before = held().map(d => d.id + ":" + d.amount).sort().join();
        tried.set(paid, (tried.get(paid) ?? 0) + 1);
        if (!(await go(EXCHANGER, D.exchanger))) return { success: false, message: "the disc exchanger did not open" };
        for (const [k, disc] of change.entries()) if (!(await put(D.exchanger, his ? Y.gives[k] : 14, disc))) return { success: false, message: "a " + disc.name + " did not go into the exchanger" };
        press(D.exchanger, his ? Y.change : 13); await sdk.client.actions.waitForTicks(2);
        press(D.exchanger, his ? Y.accept : 17);
        if (his) await sdk.client.actions.waitForTicks(1);
        else if (!(await until(() => !isOpen(D.exchanger)))) return { success: false, message: "the exchanger kept its discs" };
        await sdk.client.actions.waitForTicks(1);
        // The very discs it put in came back (a green circle always does): no use giving them again.
        if (held().map(d => d.id + ":" + d.amount).sort().join() === before && (!his || paid <= 4)) tried.set(paid, D.again);
    }
    return { success: false, message: "changed discs " + D.rounds + " times, the right ones did not come yet" };
}
/**
 * The lock of four runes on the Island of Stone's door (interface 622), open: the next guess is the one whose answer parts the codes left the most.
 * A press on a slot shows its next rune (empty, then six); the hints say how many are right (2) and how many in another place (1).
 */
const RUNE_LOCK = { group: 622, slots: [8, 15, 21, 27], go: 33, shown: 9477, tries: 9481, hints: 9482, faces: 6, most: 9, wait: 6 };
function runeMarks(guess, code) {
    const rest = code.filter((r, i) => r !== guess[i]), right = code.length - rest.length;
    return right * 10 + guess.filter((r, i) => { if (r === code[i]) return false; const at = rest.indexOf(r); if (at < 0) return false; rest.splice(at, 1); return true; }).length;
}
async function pickRunes({ sdk }) {
    const { group, slots, go, shown, tries, hints, faces, most, wait } = RUNE_LOCK, open = () => sdk.client.read.isInterfaceOpen?.(group) === true, bit = id => sdk.client.read.getVarbit(id) ?? 0;
    if (!open() || !sdk.client.write?.clickComponent) return null;
    let codes = Array.from({ length: faces ** slots.length }, (_, n) => slots.map((_, i) => 1 + Math.floor(n / faces ** i) % faces));
    for (let n = 0; n < most; n++) {
        const every = Math.max(1, Math.floor(codes.length / 40));
        const parts = c => { const by = new Map(); for (const o of codes) { const m = runeMarks(c, o); by.set(m, (by.get(m) ?? 0) + 1); } return Math.max(...by.values()); };
        const guess = codes.filter((_, i) => i % every === 0).map(c => ({ c, left: parts(c) })).reduce((a, b) => (b.left < a.left ? b : a)).c;
        for (const [i, child] of slots.entries()) for (let p = 0; p <= faces && open() && bit(shown + i) !== guess[i]; p++) { sdk.client.write.clickComponent((group << 16) | child); await sdk.client.actions.waitForTicks(1); }
        if (slots.some((_, i) => bit(shown + i) !== guess[i])) return { success: false, message: "the rune lock's slots do not turn" };
        const before = bit(tries);
        sdk.client.write.clickComponent((group << 16) | go);
        for (let t = 0; t < wait && open() && bit(tries) === before; t++) await sdk.client.actions.waitForTicks(1);
        await sdk.client.actions.waitForTicks(1);
        if (!open()) return { success: true, message: "answered the rune lock " + (n + 1) + " times: it shut" };
        if (bit(tries) === before) return { success: false, message: "the rune lock takes no guess" };
        const said = slots.map((_, i) => bit(hints + i)), marks = said.filter(h => h === 2).length * 10 + said.filter(h => h === 1).length;
        codes = codes.filter(c => runeMarks(guess, c) === marks);
        if (!codes.length) return { success: false, message: "no runes fit what the lock says" };
    }
    return { success: false, message: "the rune lock stays shut" };
}

module.exports = {
    dairyCows, wantsToQuest, summonedBy, OVER_AGAIN, overAgain, walkedTo, crossGrid, jumpedTo, pastMaze, windowShut, rowSlot, waitCome,
    reflect, scene, rideOut, owedAfter, owedFirst, turnLock, openPuzzle, pickLock, enterCode, padCode, dialSafe, pickTumblers, roseRiddles,
    letterLock, pipesOpen, joinPipes, alignGrid, starLock, becomeGoblin, oldLock, moreDiscs, workDiscs, pickRunes,
};
