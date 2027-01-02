"use strict";
/**
 * Lunar Diplomacy's Dream World: the three challenges the guide only talks about (the race, the clouds and the logs; it points at every click of the
 * other three). The tiles are the dream's real ones; the player is in a copy (getInstanceTile and getTemplateTile). Everything is read as the client
 * shows it: the locs in view, the varbits Quest Helper draws the clouds' way from, the bag, the conversation that ends each one.
 */
const { bagItems } = require("./Bag.LivingPlayer");
const FLOOR = 2, GROUND = [1728, 5056, 1791, 5119];
const TEXTS = { race: /^race to the end of the course\b/i, clouds: /^work out the route across the cloud tiles\b/i, logs: /^chop 20 logs and deposit them\b/i };

const spot = sdk => { const t = sdk.client.read.location(sdk.client.read.self()), at = t && sdk.client.read.getTemplateTile?.(t.x, t.y, t.z ?? 0); return at && t.x >= 6400 && at.x >= GROUND[0] && at.x <= GROUND[2] && at.y >= GROUND[1] && at.y <= GROUND[3] ? at : null; };
const gameOf = step => (step?.quest === "lunar_diplomacy" ? Object.keys(TEXTS).find(k => TEXTS[k].test(String(step.why ?? ""))) ?? null : null);
/** Whether this step is one of those three, and the player is in the dream. */
const dreaming = (sdk, step) => Boolean(gameOf(step) && spot(sdk));
/** The locs in view, each with its real tile (`on`). */
const locsOf = sdk => (sdk.client.read.getNearbyLocs?.({ radius: 40 }) ?? []).map(l => ({ ...l, on: sdk.client.read.getTemplateTile(l.x, l.y, l.z ?? FLOOR) })).filter(l => l.on);
const click = (sdk, loc) => sdk.client.write.interactLoc(loc.x, loc.y, loc.id, (loc.options ?? []).find(Boolean));

const RACE = { finish: { x: 1786, y: 5107 }, ticks: 260, again: 3, expert: "Ethereal Expert" };
/** Over each hurdle in turn and on to the end. A click while it is held (before "Go", in a jump) is lost, so each is made again. */
async function race({ sdk, actions, talkOn }) {
    const from = spot(sdk)?.y;
    let best = from;
    for (let t = 0; t < RACE.ticks && spot(sdk) && !sdk.client.read.getDialog?.(); t++) {
        const me = spot(sdk);
        best = Math.max(best, me.y);
        if (t % RACE.again === 0) {
            const next = locsOf(sdk).filter(l => l.name === "Hurdle" && l.on.y > me.y).sort((a, b) => a.on.y - b.on.y)[0];
            if (next) click(sdk, next);
            else { const to = sdk.client.read.getInstanceTile(RACE.finish.x, RACE.finish.y, FLOOR); if (to) sdk.client.write.walk(to.x, to.y, true); }
        }
        await sdk.client.actions.waitForTicks(1);
    }
    // "Talk to me first": the last race is over, and the guide still says to run it.
    if (best === from && sdk.client.read.getDialog?.()) { await talkOn?.(); await actions?.talkTo?.(RACE.expert); await talkOn?.(); return "asks for another race"; }
    return "ran the race";
}

const CLOUDS = { columns: [1731, 1734, 1737, 1740], rows: 8, south: 5085, apart: 3, begin: 5108, end: 5083, varbits: [2412, 2413, 2414, 2415], falls: 3, wait: 20, again: 4 };
/** The way over the real clouds from the north edge (or the cloud it stands on) to the south edge, as tiles, the shortest there is; null when there is none. */
function cloudsWay(bits, me) {
    const { columns, rows, south, apart, begin, end } = CLOUDS, real = (c, r) => c >= 0 && c < columns.length && r >= 0 && r < rows && Boolean((bits[c] >> r) & 1);
    const c0 = columns.indexOf(me?.x), r0 = (me?.y - south) / apart, on = c0 >= 0 && Number.isInteger(r0) && real(c0, r0);
    const line = on ? [{ c: c0, r: r0, way: [] }] : columns.map((_, c) => ({ c, r: rows - 1, way: [{ c, r: rows - 1 }] })).filter(s => real(s.c, s.r)), seen = new Set(line.map(s => s.c + "," + s.r));
    for (const s of line) {
        if (s.r === 0) return [...s.way.map(t => ({ x: columns[t.c], y: south + apart * t.r })), { x: columns[s.c], y: end }].map((t, i) => (i === 0 && !on ? { ...t, first: begin } : t));
        for (const [dc, dr] of [[0, -1], [1, 0], [-1, 0], [0, 1]]) {
            const c = s.c + dc, r = s.r + dr;
            if (real(c, r) && !seen.has(c + "," + r)) { seen.add(c + "," + r); line.push({ c, r, way: [...s.way, { c, r }] }); }
        }
    }
    return null;
}
async function clouds({ sdk }) {
    const over = () => !spot(sdk) || Boolean(sdk.client.read.getDialog?.());
    for (let tries = 0; tries < CLOUDS.falls && !over(); tries++) {
        const way = cloudsWay(CLOUDS.varbits.map(v => sdk.client.read.getVarbit(v) ?? 0), spot(sdk));
        if (!way) return "sees no way over the clouds";
        for (const to of way) {
            const there = () => { const me = spot(sdk); return me?.x === to.x && me.y === to.y; };
            for (let t = 0; t < CLOUDS.wait && !there() && !over(); t++) {
                if (t % CLOUDS.again === 0) { const loc = locsOf(sdk).find(l => l.on.x === to.x && l.on.y === to.y && (l.options ?? []).some(Boolean)); if (loc) click(sdk, loc); }
                await sdk.client.actions.waitForTicks(1);
            }
            if (over()) return "crossed the clouds";
            if (!there()) break;
            // The landing: a jump before it is over is lost.
            await sdk.client.actions.waitForTicks(CLOUDS.apart);
        }
    }
    return over() ? "crossed the clouds" : "fell off the clouds";
}

const LOGS = { trees: [[1749, 5110], [1749, 5112], [1751, 5108], [1751, 5114]], pile: [1759, 5110], want: 20, load: 10, ticks: 700, again: 12 };
/** His own four trees in turn, whichever stands nearest, and the logs to his own pile by tens. */
async function logs({ sdk }) {
    const held = () => (bagItems(sdk) ?? []).filter(i => /^(?:dream|strange) logs?$/i.test(i.name ?? "")).length, is = (l, [x, y]) => l.on.x === x && l.on.y === y;
    let piled = 0, on = null, since = 0;
    for (let t = 0; t < LOGS.ticks && spot(sdk) && !sdk.client.read.getDialog?.(); t++) {
        const me = spot(sdk), have = held(), seen = locsOf(sdk), full = (bagItems(sdk) ?? []).length >= 28;
        if (on?.pile ? have === 0 : on && have > on.have) { if (on.pile) piled += on.have; on = null; }
        if (on && !on.pile && !seen.some(l => is(l, on.at) && l.name === "Dream tree")) on = null;
        if (!on || t - since >= LOGS.again) {
            const far = l => Math.max(Math.abs(l.on.x - me.x), Math.abs(l.on.y - me.y)), enough = have > 0 && (full || have >= LOGS.load || have + piled >= LOGS.want);
            const next = enough ? seen.find(l => is(l, LOGS.pile) && (l.options ?? []).some(Boolean)) : seen.filter(l => l.name === "Dream tree" && LOGS.trees.some(at => is(l, at))).sort((a, b) => far(a) - far(b))[0];
            if (next) { click(sdk, next); on = { at: [next.on.x, next.on.y], have, pile: enough }; since = t; }
        }
        await sdk.client.actions.waitForTicks(1);
    }
    return "cut and piled the logs";
}

/** Plays the step when it is one of the three; what it did, or null. */
async function play({ sdk, actions = null, step, talkOn = null }) {
    return dreaming(sdk, step) ? { race, clouds, logs }[gameOf(step)]({ sdk, actions, talkOn }) : null;
}
module.exports = { play, dreaming, cloudsWay };
