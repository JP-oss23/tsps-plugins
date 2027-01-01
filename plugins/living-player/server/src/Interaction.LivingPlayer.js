"use strict";

// Reusable NPC interaction for every skill method that is "click this option on one of these NPCs and train": Pickpocket for Thieving,
// and any later row of the same shape. Pure, like Gathering: pick the method, find where its NPCs stand (the map's npcClusters by
// name), get the tool, then return an `interact` step the plugin runs with the SDK's click (pickpocketNpc for Pickpocket, interactNpc
// otherwise) and verifies by the skill's XP. Nothing here names a skill, an NPC or an option.
const Places = require("./Places.LivingPlayer");
const { toolStep } = require("./Life.LivingPlayer");
const Account = require("./Account.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const banked = (poss, t) => (poss.holds?.(t)?.banked ?? 0) > 0;

const methodsOf = (registry, skill) => registry.methods.filter(m => m.skill === skill && m.stage === "executable" && m.capability === "npc-interact");

const { nearFirst, byFloor, floorCost } = require("./World.LivingPlayer");
/** The nearest group of one of the method's NPCs that offers its option, and that it has not learned to avoid: `{ name, x, y, z, k }`. */
function whereFor(world, m, here, places, now, reach = Infinity) {
    const groups = m.method.at.npcIds?.length ? world.npcsWithIds?.(m.method.at.npcIds, here) ?? [] : world.npcsNamedOffering ? world.npcsNamedOffering(m.method.at.npcs, m.method.at.option, here) : world.npcsNamed(m.method.at.npcs, here);
    return byFloor(groups, here)
        .map(a => ({ name: a.key ?? a.name, x: a.x, y: a.y, z: a.z ?? 0, k: Places.key("npc", a.x >> 3, a.y >> 3, m.name), d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) }))
        .filter(a => a.d <= reach && !Places.avoid(places, a.k, now))
        // Another floor counts as further (byFloor's weight): the distance alone ignores it and sent a probe to the Falador wall's guards
        // upstairs, where it never arrived, past a group on its own floor (live probe 2026-12-19).
        .sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || floorCost(a, here) - floorCost(b, here))[0] ?? null;
}

/** The next step for an interaction skill: an interact step, a tool step, or idle with the reason. `pin`: an exact method name. */
function next({ world, registry, skill, pin = null, level = 1, poss, persona, acquire, obtain, here, places = {}, now = 0, policy = null, attacked = false, questDone = () => true }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (attacked && rules.fleeWhenAttacked) return { do: "flee", why: rules.mode + "/" + rules.build };
    if (!rules.trains(skill, level)) return { do: "idle", why: "a " + rules.build + " build does not train " + skill };
    const all = methodsOf(registry, skill);
    if (!all.length) return { do: "idle", why: "no " + skill + " interaction this package can play" };
    // A target the game refuses until a quest is done (read.skillMethods `quests`: the Digsite student, "You need to complete The Dig Site
    // before you can do that.", live probe 2026-12-19) waits for it.
    const owed = m => (m.method.quests ?? []).find(q => !questDone(q)) ?? null;
    // A target that claims only some NPCs of its name (`at.npcIds`: the level-20 Guard is the H.A.M. storeroom's, not Varrock's) is found
    // by those ids (world.npcsWithIds). On an SDK that cannot, it is left alone: the name's nearest group would be the wrong NPCs.
    const byId = m => (m.method.at?.npcIds ?? []).length > 0 && world.npcsWithIds?.(m.method.at.npcIds, here) == null;
    let usable = all.filter(m => m.level <= level && !owed(m) && !byId(m));
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no " + skill + " method called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs " + skill + " " + exact.level + " for " + pin };
        if (owed(exact)) return { do: "idle", blocked: "quest", quest: owed(exact), why: pin + " needs " + owed(exact) + " first" };
        if (byId(exact)) return { do: "idle", blocked: "sdk", why: pin + " is only some " + exact.method.at.npcs.join("/") + " NPCs (by id), and no map read finds NPCs by id" };
        usable = [exact];
    }
    if (!usable.length) return { do: "idle", why: "no " + skill + " target it can use at level " + level };
    // Best first among those whose NPCs it can find, by XP; the ones it cannot find are said so.
    // A pinned method goes to its NPCs wherever they are; a chosen one stays within a session's walk.
    const placed = nearFirst(reach => usable.map(m => ({ m, at: whereFor(world, m, here, places, now, reach) })).filter(x => x.at), { far: Boolean(pin) }).sort((a, b) => b.m.xp - a.m.xp || (a.m.key < b.m.key ? -1 : 1));
    if (!placed.length) return { do: "idle", why: "no " + (usable[0]?.method.at.npcs.slice(0, 3).join(", ") ?? skill) + " known within reach at level " + level };
    const { m, at } = placed[0], row = m.method;
    const tool = (row.tools ?? []).find(g => !g.some(t => atHand(poss, t)));
    if (tool) {
        const inBank = tool.find(t => banked(poss, t));
        if (rules.bank && inBank) return { do: "withdraw", from: "bank", items: [inBank], forMethod: skill };
        return toolStep({ tool: tool[0], id: world.itemId(tool[0]), forMethod: skill, poss, rules, acquire, persona, obtain, places, now, here }) ?? { do: "idle", why: "no way found to obtain a " + tool[0] };
    }
    return { do: "interact", skill, method: m.name, key: m.key, option: row.at.option, targets: row.at.npcs, ...(row.at.npcIds?.length ? { npcIds: row.at.npcIds } : {}), area: { name: at.name, x: at.x, y: at.y, z: at.z }, k: at.k, products: row.outputs ?? [] };
}

/**
 * The NPC in view to click for a step that names ids: the nearest of them, null when none is; undefined when any of its name will do.
 * `cut`: those it could not reach even from beside them, left alone (then one is picked by name too).
 */
function oneOf(npcs = [], step = {}, cut = new Set()) {
    if (!step.npcIds?.length && !cut.size) return undefined;
    const names = (step.targets ?? []).map(t => String(t).toLowerCase());
    const meant = n => (step.npcIds?.length ? step.npcIds.includes(n.shownId ?? n.id) || step.npcIds.includes(n.id) : names.includes(String(n.name ?? "").toLowerCase()));
    return npcs.filter(n => meant(n) && !cut.has(n.index)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] ?? null;
}

/** A pocket the game said it cannot reach ("caught" is only for want of XP): the way there is the trouble, not the hand. */
const outOfReach = (r, refused) => (refused && r?.success === false && r.reason === "caught" ? { success: false, reason: "cant_reach", message: "I can't reach that!" } : r);

/**
 * How the clicks go, one result at a time: `{ fails, caught, rest }`, `rest` the ticks before the next. Caught and stunned is part of
 * pickpocketing (method check 2026-12-24: Fremennik citizens at 45 Thieving, given up after six), so it does not count as a failure.
 */
function tally({ fails = 0, caught = 0 } = {}, r) {
    if (r?.success !== false) return { fails: 0, caught: 0, rest: 0 };
    return r?.reason === "caught" ? { fails, caught: caught + 1, rest: 8 } : { fails: fails + 1, caught, rest: 2 };
}
const givesUp = ({ fails = 0, caught = 0 } = {}) => fails >= 6 || caught >= 30;

/** A click told as "caught" for want of XP, though the bag holds more than before: some pockets give none (the Digsite's student). */
const picked = (r, before, after) => r?.success === false && r.reason === "caught" && after > before ? { ...r, success: true } : r;

/** Walks up to the nearest loc `is` means when it is seen but further off than a click looks (`walk(tile, tolerance)`); whether it had to. */
const CLICK_LOOKS = 12, SEEN = 50;
async function nearTo({ sdk, walk, is }) {
    const here = sdk.client.read.location(sdk.client.read.self()), off = l => Math.max(Math.abs(l.x - here.x), Math.abs(l.y - here.y));
    const loc = (sdk.client.read.getNearbyLocs?.({ radius: SEEN }) ?? []).filter(is).sort((a, b) => off(a) - off(b))[0];
    if (!loc || off(loc) <= CLICK_LOOKS) return false;
    await walk({ x: loc.x, y: loc.y, z: here.z ?? 0 }, 4);
    return true;
}

module.exports = { nearTo, outOfReach, methodsOf, oneOf, picked, tally, givesUp, next };
