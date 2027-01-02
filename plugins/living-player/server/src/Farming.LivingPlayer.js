"use strict";

// Farming patches a player plants and comes back to (allotments, hops, flowers, herbs): rake the weeds, plant with a seed dibber, leave,
// come back, harvest (a spade for allotments and hops; herbs and flowers are picked) or clear a dead crop. Pure, like Interaction: the
// patches are the map's (the SDK row's at.locs / at.locIds, sdk.data.cache.objectSites), the patch's state is what the client shows of it
// (its look's name and options), and the patches it planted are its own memory (`farm`, kept in the Living Player's life). The plugin's
// `farm` step does the clicks and is judged by Farming XP. Nothing here names a crop or a place.
const Places = require("./Places.LivingPlayer");
const { toolStep } = require("./Life.LivingPlayer");
const { nearFirst } = require("./World.LivingPlayer");
const Account = require("./Account.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const carried = (poss, t) => poss.holds?.(t)?.carried ?? (poss.has(t) ? 1 : 0);
const banked = (poss, t) => poss.holds?.(t)?.banked ?? 0;

// The patch kinds this executor plays: one crop from seeds, raked, planted with a dibber and harvested or picked (Wiki, Farming).
// Trees, hardwood trees and fruit trees: a sapling planted with a spade, its health checked when grown (most of their XP, the row's
// checkXp), chopped with an axe, the stump cleared and planted again. Bushes: seeds with a dibber, health checked, berries picked,
// dug up with a spade and planted again (Wiki, Farming; TSPS Patches.Farming: check-health, chop down, clear, pick).
// The special patches go the same way (Wiki; TSPS Patches.Farming: a sapling wants a spade, any other seed a dibber). Not Hespori: its
// harvest is a boss fight.
const KINDS = new Set(["ALLOTMENT", "HOPS", "FLOWER", "HERB", "BUSH", "TREE", "HARDWOOD_TREE", "FRUIT_TREE",
    "CACTUS", "MUSHROOM", "BELLADONNA", "GRAPES", "SEAWEED", "CORAL", "ANIMA", "CALQUAT", "SPIRIT_TREE", "CRYSTAL_TREE", "CELASTRUS", "REDWOOD"]);
const DUG = new Set(["ALLOTMENT", "HOPS", "BUSH", "CACTUS", "MUSHROOM", "BELLADONNA", "GRAPES", "SEAWEED", "CORAL", "ANIMA"]);
const TREES = new Set(["TREE", "HARDWOOD_TREE", "FRUIT_TREE", "CELASTRUS", "REDWOOD"]);
const PICKED_TREES = new Set(["CALQUAT", "SPIRIT_TREE", "CRYSTAL_TREE"]); // never chopped down
// What a patch wants before its seed, and the tool that puts it in ("Treat the vine patch with saltpetre first.").
const TREAT = { GRAPES: { item: "Saltpetre", tool: ["Gardening trowel"] } };
const AXES = ["Bronze axe", "Iron axe", "Steel axe", "Black axe", "Mithril axe", "Adamant axe", "Rune axe", "Dragon axe", "Crystal axe", "Infernal axe", "3rd age axe"];
/** The tools a patch kind needs, any one of each group (Wiki: a rake for weeds, a seed dibber for seeds, a spade to dig, an axe for a tree). */
const toolGroupsFor = kind => PICKED_TREES.has(kind) ? [["Rake"], ["Spade"]] : TREES.has(kind) ? [["Rake"], ["Spade"], AXES] : [["Rake"], ["Seed dibber"], ...(DUG.has(kind) ? [["Spade"]] : []), ...(TREAT[kind] ? [TREAT[kind].tool] : [])];
const toolsFor = kind => toolGroupsFor(kind).map(g => g[0]);

/** Whether a method row is a crop this executor plays (Registry's `farm` row). */
const isCrop = m => m.skill === "farming" && m.kind === "make" && KINDS.has(m.at?.patch) && (m.at?.locs ?? []).length > 0 && m.inputs?.length === 1;
const methodsOf = registry => registry.methods.filter(m => m.skill === "farming" && m.stage === "executable" && m.capability === "farm");

// A player goes back after the first growth cycles (Wiki: 5 to 20 minutes a stage for these crops) and then now and then; a patch left
// a day is forgotten (it died, or another account's character tends it).
const FIRST_LOOK_MS = 20 * 60000, LOOK_AGAIN_MS = 15 * 60000, FORGET_MS = 24 * 3600000;
// A tree grows for hours (Wiki: an oak 3 h 20, a magic tree 6 h 40, a fruit tree 16 h): looked at after two hours, then every hour, and kept
// two days. A bush is looked at after an hour.
const SLOW = { TREE: [2, 1, 48], HARDWOOD_TREE: [2, 1, 48], FRUIT_TREE: [2, 1, 48], BUSH: [1, 0.5, 24],
    ...Object.fromEntries(["CACTUS", "ANIMA", "CALQUAT", "SPIRIT_TREE", "CRYSTAL_TREE", "CELASTRUS", "REDWOOD"].map(k => [k, [2, 1, 48]])), MUSHROOM: [1, 0.5, 24], BELLADONNA: [1, 0.5, 24] };
const firstLook = kind => SLOW[kind] ? SLOW[kind][0] * 3600000 : FIRST_LOOK_MS;
const lookAgain = kind => SLOW[kind] ? SLOW[kind][1] * 3600000 : LOOK_AGAIN_MS;
const keepFor = kind => SLOW[kind] ? SLOW[kind][2] * 3600000 : FORGET_MS;

/** The patches of a method's kind near `here`, one per patch object (an allotment's tiles are one patch), nearest first. */
function patchesOf(world, m, here, limit = 40) {
    const ids = new Set(m.at?.locIds ?? m.method?.at?.locIds ?? []);
    const row = m.at ? m : m.method;
    const sites = (world.sitesNamed?.(row.at.locs, here, limit, { anyFloor: true, ...(ids.size ? { ids: [...ids] } : {}) }) ?? []).filter(s => !ids.size || s.id == null || ids.has(s.id));
    const out = [];
    for (const s of sites) {
        // Tiles of one patch: the same object within a few tiles of one already listed.
        if (out.some(o => o.id === s.id && (o.z ?? 0) === (s.z ?? 0) && Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)) <= 6)) continue;
        out.push({ id: s.id, x: s.x, y: s.y, z: s.z ?? 0, patch: row.at.patch, locs: row.at.locs, d: Math.max(Math.abs(s.x - here.x), Math.abs(s.y - here.y)) });
    }
    return out.sort((a, b) => a.d - b.d);
}

// ---- memory: the patches it planted ----
const keyOf = p => p.id + "@" + p.x + "," + p.y + "," + (p.z ?? 0);
const fresh = (e, now) => now - (e.plantedAt ?? 0) < keepFor(e.patch);
/** Remember a patch it planted. */
const planted = (farm, patch, method, now) => ({ ...farm, [keyOf(patch)]: { id: patch.id, x: patch.x, y: patch.y, z: patch.z ?? 0, patch: patch.patch, locs: patch.locs, method, plantedAt: now, lookAt: now + firstLook(patch.patch) } });
/** After a look: harvested, cleared or gone patches are forgotten; a growing one is looked at again later. */
function looked(farm, id, now, state) {
    const out = {};
    for (const [k, e] of Object.entries(farm ?? {})) {
        if (e.id !== id) { out[k] = e; continue; }
        if (["harvested", "cleared", "lost"].includes(state)) continue;
        out[k] = { ...e, lookAt: now + (state === "checked" ? 0 : lookAgain(e.patch)), last: state };
    }
    return out;
}
/** Planted patches due a look, oldest first; those left a day are not. */
const due = (farm, now) => Object.values(farm ?? {}).filter(e => fresh(e, now) && now >= e.lookAt).sort((a, b) => a.lookAt - b.lookAt);
/** The memory without patches left a day. */
const pruned = (farm, now) => Object.fromEntries(Object.entries(farm ?? {}).filter(([, e]) => fresh(e, now)));

const away = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/**
 * The patch as the client shows it: its own object, else the nearest loc on its tile (its look may be another object). A redwood's nine
 * parts fill 8x8 tiles and only the outer ones can be reached: the one nearest the player.
 */
function patchLoc(near, p, here) {
    if (p.patch === "REDWOOD") return near.filter(l => away(l, p) <= 4 && l.id !== p.id && /redwood/i.test(l.name ?? "")).sort((a, b) => away(a, here) - away(b, here))[0] ?? near.find(l => l.id === p.id) ?? null;
    return near.find(l => l.id === p.id) ?? near.filter(l => away(l, p) <= 1).sort((a, b) => away(a, p) - away(b, p))[0] ?? null;
}

/**
 * What to do at a patch, from what the client shows of it (`loc`: its look's name and options; `patch.locs`: the patch's own names).
 * Rake: weeds. plant: the empty patch (its own name, no Rake). Harvest / Pick: grown. Clear: dead. wait: growing or diseased.
 */
function atPatch(loc, patch) {
    if (!loc) return { do: "lost" };
    const has = o => (loc.options ?? []).some(x => lower(x) === lower(o));
    const first = re => (loc.options ?? []).find(x => re.test(String(x ?? ""))) ?? null;
    if (has("Rake")) return { do: "Rake" };
    // A grown tree or bush: its health checked first (the XP), then its fruit or berries, then the axe, then the stump.
    if (has("Check-health")) return { do: "Check-health" };
    if (has("Harvest")) return { do: "Harvest" };
    const pick = first(/^pick(-[a-z]+)?$/i);
    if (pick) return { do: pick };
    const chop = first(/^chop( down|-down)?$/i);
    if (chop) return { do: chop };
    // An empty vine patch offers "Dig", and once treated has a name of its own: both are planted.
    const own = (patch.locs ?? []).some(n => lower(n) === lower(loc.name)), clear = first(/^(clear|dig-up|dig)$/i);
    if (/^treated patch$/i.test(loc.name ?? "")) return { do: "plant" };
    if (clear && !(own && /^dig$/i.test(clear))) return { do: clear };
    if (has("Cure") || /^diseased /i.test(loc.name ?? "")) return { do: "wait", why: "diseased" };
    if (own) return { do: "plant" };
    return { do: "wait", why: "growing" };
}

/**
 * The next Farming step: tend a planted patch that is due, else plant the best crop it has seeds for at the nearest free patch of
 * its kind (getting the tools first), else idle with the reason. `farm`: its memory of planted patches.
 */
function next({ world, registry, pin = null, level = 1, poss, persona, acquire, obtain, here, places = {}, now = 0, policy = null, farm = {} }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (rules.trains && !rules.trains("farming", level)) return { do: "idle", why: "a " + rules.build + " build does not train farming" };
    const dueNow = due(farm, now)[0];
    if (dueNow) return { do: "farm", action: "tend", skill: "farming", method: dueNow.method, patch: dueNow, area: { name: dueNow.locs?.[0] ?? "patch", x: dueNow.x, y: dueNow.y, z: dueNow.z } };
    const all = methodsOf(registry);
    if (!all.length) return { do: "idle", why: "no farming patch this package can play" };
    let usable = all.filter(m => m.level <= level);
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no farming method called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs farming " + exact.level + " for " + pin };
        usable = [exact];
    }
    const mine = new Set(Object.values(pruned(farm, now)).map(e => keyOf(e)));
    // A crop's whole XP: planting, the health check (most of a tree's, read.skillMethods checkXp) and the harvest.
    const total = m => (m.xp ?? 0) + (m.method.checkXp ?? 0) + (m.method.harvestXp ?? 0);
    // Best XP among the crops it has the seeds for (carried, else banked), each at its nearest patch not already its own.
    const seeds = m => carried(poss, m.method.inputs[0].name) + banked(poss, m.method.inputs[0].name);
    const options = nearFirst(reach => usable.map(m => ({ m, patch: patchesOf(world, m.method, here).find(p => !mine.has(keyOf(p)) && p.d <= reach
        && !Places.avoid(places, Places.key("patch", p.x, p.y), now)) }))
        .filter(o => o.patch), { far: Boolean(pin) }).sort((a, b) => (seeds(b.m) >= b.m.method.inputs[0].count) - (seeds(a.m) >= a.m.method.inputs[0].count) || total(b.m) - total(a.m));
    if (!options.length) return { do: "idle", why: "no free " + [...new Set(usable.map(m => m.method.at.locs[0]))].slice(0, 3).join(", ") + " known within reach" };
    const { m, patch } = options[0], row = m.method, seed = row.inputs[0];
    for (const group of toolGroupsFor(row.at.patch)) {
        if (group.some(t => atHand(poss, t))) continue;
        const tool = group.find(t => banked(poss, t) > 0) ?? group[0];
        if (rules.bank !== false && banked(poss, tool) > 0) return { do: "withdraw", from: "bank", items: [tool], forMethod: "farming" };
        return toolStep({ tool, id: world.itemId?.(tool), forMethod: "farming", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain a " + tool };
    }
    if (carried(poss, seed.name) < seed.count) {
        if (rules.bank !== false && banked(poss, seed.name) >= seed.count) return { do: "withdraw", from: "bank", items: [seed.name], forMethod: "farming" };
        // A tree's sapling it does not have is raised (read.skillMethods `raise`), as a player raises one.
        if (row.raise) return raiseStep({ world, row, patch, poss, rules, acquire, persona, obtain, places, now, here });
        return toolStep({ tool: seed.name, id: world.itemId?.(seed.name), amount: seed.count, forMethod: "farming", poss, rules, acquire, persona, obtain, places, now, here })
            ?? { do: "idle", why: "no " + seed.name + " and no way found to get " + seed.count };
    }
    const treat = TREAT[row.at.patch]?.item ?? null;
    if (treat && carried(poss, treat) < 1) return rules.bank !== false && banked(poss, treat) > 0 ? { do: "withdraw", from: "bank", items: [treat], forMethod: "farming" }
        : toolStep({ tool: treat, id: world.itemId?.(treat), forMethod: "farming", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain " + treat + " for the " + row.at.locs[0] };
    return { do: "farm", action: "plant", ...(treat ? { treat } : {}), skill: "farming", method: m.name, key: m.key, seed: seed.name, count: seed.count, products: row.outputs ?? [],
        patch: { id: patch.id, x: patch.x, y: patch.y, z: patch.z, patch: patch.patch, locs: patch.locs }, area: { name: patch.locs[0], x: patch.x, y: patch.y, z: patch.z } };
}

/**
 * The next step to raise a tree's sapling (Wiki, Sapling; TSPS Services.Farming): a watered seedling is left to grow (idle: something
 * else meanwhile); a seedling is watered with a watering can; the seed is sown in a filled plant pot with a gardening trowel; an empty
 * plant pot is filled at the patch it will plant (empty and weeded; the plugin rakes it first). What it lacks comes from the bank, else
 * is got as a tool is (toolStep: bought, or gathered).
 */
function raiseStep({ world, row, patch, poss, rules, acquire, persona, obtain, places, now, here }) {
    const R = row.raise;
    const has = n => carried(poss, n) > 0, inBank = n => rules.bank !== false && banked(poss, n) > 0;
    const get = n => inBank(n) ? { do: "withdraw", from: "bank", items: [n], forMethod: "farming" }
        : toolStep({ tool: n, id: world.itemId?.(n), forMethod: "farming", poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain " + n + " to raise " + row.inputs[0].name };
    const tool = group => group.find(t => atHand(poss, t)) ?? null;
    const lacking = group => tool(group) ? null : get(group.find(t => inBank(t)) ?? group[0]);
    if (has(R.watered) || inBank(R.watered)) return { do: "idle", growing: true, why: R.watered + " growing into " + row.inputs[0].name };
    const [trowel, cans] = R.tools ?? [["Gardening trowel"], ["Watering can(8)"]];
    if (has(R.seedling) || inBank(R.seedling)) {
        if (!has(R.seedling)) return get(R.seedling);
        return lacking(cans) ?? { do: "farm", action: "raise", stage: "water", skill: "farming", method: row.name, use: [R.seedling, tool(cans)] };
    }
    const noTrowel = lacking(trowel);
    if (noTrowel) return noTrowel;
    if (!has(R.seed)) return get(R.seed);
    if (has(R.filled) || inBank(R.filled)) return has(R.filled) ? { do: "farm", action: "raise", stage: "sow", skill: "farming", method: row.name, use: [R.seed, R.filled] } : get(R.filled);
    if (!has(R.pot)) return get(R.pot);
    return { do: "farm", action: "raise", stage: "fill", skill: "farming", method: row.name, pot: R.pot, filled: R.filled,
        patch: { id: patch.id, x: patch.x, y: patch.y, z: patch.z, patch: patch.patch, locs: patch.locs }, area: { name: patch.locs[0], x: patch.x, y: patch.y, z: patch.z } };
}

/** Whether what a patch wants done puts something in the bag. Raking with a full one leaves the weeds; planting empties it. */
const needsRoom = what => /^(?:harvest|pick|chop)/i.test(what ?? "");

module.exports = { patchLoc, needsRoom, raiseStep, KINDS, toolsFor, toolGroupsFor, AXES, isCrop, methodsOf, patchesOf, planted, looked, due, pruned, atPatch, next, FIRST_LOOK_MS, LOOK_AGAIN_MS, FORGET_MS };
