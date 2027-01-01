"use strict";

// Hunter traps a player lays from the bag (bird snares, box traps; read.skillMethods `at.trap`): pick the best creature it can trap that
// the map shows, get the trap, walk to the creatures, lay up to its level's limit, and click what each laid trap shows. Pure, like
// Interaction: the plugin's `trap` step does the clicks (write.useItem "Lay", actions.interactLoc, actions.pickupItem) and judges
// the step by Hunter XP. Nothing here names a creature or a trap's ids: the trap is the method's tool, the states are the trap's options.
const Places = require("./Places.LivingPlayer");
const { toolStep } = require("./Life.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const { nearFirst, byFloor, floorCost } = require("./World.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const banked = (poss, t) => (poss.holds?.(t)?.banked ?? 0) > 0;
const LAID_FROM_BAG = new Set(["bird", "box"]);

/** Traps it may have set at once (Wiki, Hunter: one, and one more at levels 20, 40, 60 and 80). */
const trapLimit = level => 1 + [20, 40, 60, 80].filter(l => level >= l).length;

/** Whether a method is a trap laid from the bag (Registry's `trap` row uses this). */
const isTrap = m => m.skill === "hunter" && m.kind === "gather" && LAID_FROM_BAG.has(m.at?.trap) && Boolean(m.tools?.[0]?.[0]) && (m.at?.npcs ?? []).length > 0;

/**
 * Whether a method is a trap set on a loc the map places (read.skillMethods `at.locIds` and `at.option`: a deadfall on a Boulder, a net
 * trap on a Young tree, the monkey's Large boulder). A pitfall (`at.tease`) needs the creature teased and chased in: not played.
 */
const isSiteTrap = m => m.skill === "hunter" && m.kind === "gather" && (m.at?.locIds ?? []).length > 0 && Boolean(m.at?.option) && !m.at?.tease && (m.at?.npcs ?? []).length > 0;

const methodsOf = registry => registry.methods.filter(m => m.skill === "hunter" && m.stage === "executable" && ["trap", "trap-site"].includes(m.capability));

/** The nearest group of the method's creatures it has not learned to avoid: `{ name, x, y, z, k }`. */
function whereFor(world, m, here, places, now, reach = Infinity) {
    return byFloor(world.npcsNamed(m.method.at.npcs, here) ?? [], here)
        .map(a => ({ name: a.key ?? a.name, x: a.x, y: a.y, z: a.z ?? 0, k: Places.key("hunt", a.x >> 3, a.y >> 3, m.name), d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) }))
        .filter(a => a.d <= reach && !Places.avoid(places, a.k, now))
        .sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || floorCost(a, here) - floorCost(b, here))[0] ?? null;
}

/** Whether a trap step laid for an item (`wanted`: { item, count }) has as many as it wanted. */
const enough = (step, bag) => Boolean(step.wanted) && bag.filter(i => lower(i.name) === lower(step.wanted.item)).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0) >= step.wanted.count;

/** The next Hunter step: a `trap` step, a step that gets the trap, or idle with the reason. `pin`: an exact method name; `wanted`: what it is caught for. */
function next({ world, registry, pin = null, level = 1, poss, persona, acquire, obtain, here, places = {}, now = 0, policy = null, wanted = null }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (rules.trains && !rules.trains("hunter", level)) return { do: "idle", why: "a " + rules.build + " build does not train hunter" };
    const all = methodsOf(registry);
    if (!all.length) return { do: "idle", why: "no hunter trap this package can play" };
    let usable = all.filter(m => m.level <= level);
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no hunter method called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs hunter " + exact.level + " for " + pin };
        usable = [exact];
    }
    // Best XP first among those whose creatures it can find; a pinned one wherever they are, a chosen one within a session's walk.
    const placed = nearFirst(reach => usable.map(m => ({ m, at: whereFor(world, m, here, places, now, reach) })).filter(x => x.at), { far: Boolean(pin) })
        .sort((a, b) => b.m.xp - a.m.xp || (a.m.key < b.m.key ? -1 : 1));
    if (!placed.length) return { do: "idle", why: "no " + (usable[0]?.method.at.npcs.join(", ") ?? "creature") + " to trap known within reach at hunter " + level };
    const { m, at } = placed[0], row = m.method;
    if (m.capability === "trap-site") {
        // Its tools in hand (a knife), then what each setting takes (logs, a net trap, a banana): from the bank, else got as a tool is.
        const missing = (row.tools ?? []).map(g => g.find(t => atHand(poss, t)) ? null : g[0]).find(Boolean);
        const lacking = missing ?? (row.inputs ?? []).map(i => (i.any ?? [i.name]).some(n => poss.count?.(n) > 0 || poss.has(n)) ? null : i.name).find(Boolean);
        if (lacking) {
            if (rules.bank !== false && banked(poss, lacking)) return { do: "withdraw", from: "bank", items: [lacking], forMethod: "hunter" };
            return toolStep({ tool: lacking, id: world.itemId?.(lacking), forMethod: "hunter", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain " + lacking };
        }
        return { do: "trap", site: true, skill: "hunter", method: m.name, key: m.key, trap: row.at.trap, sites: row.at.locIds, option: row.at.option, inputs: row.inputs ?? [],
            tool: null, targets: row.at.npcs, limit: trapLimit(level), area: { name: at.name, x: at.x, y: at.y, z: at.z }, k: at.k, products: row.outputs ?? [], ...(wanted ? { wanted } : {}) };
    }
    const tool = row.tools[0][0];
    if (!atHand(poss, tool)) {
        if (rules.bank !== false && banked(poss, tool)) return { do: "withdraw", from: "bank", items: [tool], forMethod: "hunter" };
        return toolStep({ tool, id: world.itemId?.(tool), forMethod: "hunter", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain a " + tool };
    }
    return { do: "trap", skill: "hunter", method: m.name, key: m.key, trap: row.at.trap, tool, targets: row.at.npcs, limit: trapLimit(level),
        area: { name: at.name, x: at.x, y: at.y, z: at.z }, k: at.k, products: row.outputs ?? [], ...(wanted ? { wanted } : {}) };
}

const same = (a, b) => a.x === b.x && a.y === b.y;
const named = (o, tool) => lower(o.name) === lower(tool);
const offers = (o, option) => (o.options ?? []).some(x => lower(x) === lower(option));

/**
 * What to click on the traps it laid (`laid`: `{ x, y, id }`, the loc id it showed when set), from what the client shows: `locs` and
 * `ground` in view. Check: it caught something. Dismantle: it shows another loc without Check (it fell; the trap comes back to the bag).
 * Take: the trap lies on the ground again. Forget: neither there (taken, or another player's now). A trap still as it was set waits.
 */
function react({ laid = [], locs = [], ground = [], tool }) {
    const out = [];
    for (const t of laid) {
        // A catch goes by another name than its trap ("Shaking box").
        const loc = locs.find(l => same(l, t) && offers(l, "Check")) ?? locs.find(l => same(l, t) && named(l, tool));
        if (loc && offers(loc, "Check")) { out.push({ x: t.x, y: t.y, click: "Check", loc }); continue; }
        if (loc && loc.id !== t.id && offers(loc, "Dismantle")) { out.push({ x: t.x, y: t.y, click: "Dismantle", loc }); continue; }
        if (loc) continue;
        const item = ground.find(g => same(g, t) && named(g, tool));
        out.push(item ? { x: t.x, y: t.y, click: "Take", item } : { x: t.x, y: t.y, click: "Forget" });
    }
    return out;
}

const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** The nearest site in view to set a trap on: one of the row's loc ids, offering its option, not one it set. */
function siteFor({ locs = [], sites = [], option, laid = [], here }) {
    return locs.filter(l => sites.includes(l.id) && offers(l, option) && !laid.some(t => same(t, l))).sort((a, b) => dist(a, here) - dist(b, here))[0] ?? null;
}

/**
 * What to click on the traps it set on sites: Check a catch; Dismantle one that shows another loc with Dismantle (it fell); Forget one
 * whose site offers the setting option again (it collapsed, or another took it). One still as it was set waits.
 */
function reactSite({ laid = [], locs = [], option }) {
    const out = [];
    for (const t of laid) {
        const loc = locs.find(l => same(l, t));
        if (!loc) { out.push({ x: t.x, y: t.y, click: "Forget" }); continue; }
        if (offers(loc, "Check")) out.push({ x: t.x, y: t.y, click: "Check", loc });
        else if (offers(loc, option)) out.push({ x: t.x, y: t.y, click: "Forget" });
        else if (loc.id !== t.id && offers(loc, "Dismantle")) out.push({ x: t.x, y: t.y, click: "Dismantle", loc });
    }
    return out;
}

/** Where to lay the next trap: where it stands if no trap is there, else the nearest free tile (not blocked, no trap) within 3. */
function layTile(here, laid = [], blocked = () => false) {
    const z = here.z ?? 0, free = t => !blocked(t) && !laid.some(l => same(l, t));
    if (free(here)) return { x: here.x, y: here.y, z };
    for (let r = 1; r <= 3; r++) {
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const t = { x: here.x + dx, y: here.y + dy, z };
            if (free(t)) return t;
        }
    }
    return null;
}

/** What a full bag gives up of what its traps are set with, so that a catch has somewhere to go: ROOM places, two of them kept. */
const ROOM = 4, KEPT = 2;
function surplus({ inputs = [], bag = [] }) {
    const names = new Set(inputs.flatMap(i => i.any ?? [i.name]).map(lower)), held = bag.filter(i => names.has(lower(i.name)));
    return held.slice(KEPT).reverse().slice(0, Math.max(0, ROOM - (28 - bag.length)));
}

module.exports = { surplus, enough, trapLimit, isTrap, isSiteTrap, siteFor, reactSite, methodsOf, next, react, layTile, LAID_FROM_BAG };
