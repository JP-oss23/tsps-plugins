"use strict";

// Mining -> Smelting -> Smithing: a miner who wants to smith smelts its ore into bars at a furnace and hammers them into items at an
// anvil. Pure. What can be smelted and smithed, at which level, from what, with which tool and where: TSPS's own Smithing tables
// through the SDK (`world.methods("smithing")`, World.LivingPlayer.js). Furnaces and anvils: where the map places them
// (`world.sites`). The anvil's grid is the SDK's (`actions.smithAtAnvil`).

const Places = require("./Places.LivingPlayer");
const { exactly } = require("./Activity.LivingPlayer");

const HAMMER = "Hammer";
const lower = s => String(s ?? "").toLowerCase();
// A bar used on a furnace with a mould (cannonballs, at.use) is not a bar smelted from ore.
const isSmelt = m => m.kind === "make" && (m.at?.locs ?? []).includes("Furnace") && m.inputs.length > 0 && !m.at?.use;
const isSmith = m => m.kind === "make" && (m.at?.locs ?? []).includes("Anvil") && m.inputs.length === 1;

/** Whether a name is something smelted or smithed (a bar, a bronze dagger): a product to bank or sell. */
const isProduct = (world, name) => world.methods("smithing").some(m => (isSmelt(m) || isSmith(m)) && m.outputs.some(o => lower(o) === lower(name)));

/** The item to smith: of the anvil methods its level allows from a bar it carries, the highest level the bars pay for. */
function productFor(world, level, count, pin = null) {
    // Same level: more XP a click (a full helm over a knife); then the later row (a bronze axe over a dagger: a woodcutter can use it).
    return world.methods("smithing", level).filter(isSmith).filter(m => !pin || m.name === pin.name).filter(m => count(m.inputs[0].name) >= m.inputs[0].count)
        .map((m, i) => ({ m, i })).sort((a, b) => b.m.level - a.m.level || (b.m.xp ?? 0) * b.m.inputs[0].count - (a.m.xp ?? 0) * a.m.inputs[0].count || b.i - a.i)
        .map(({ m }) => ({ name: m.outputs[0] ?? m.name, bar: m.inputs[0].name, bars: m.inputs[0].count, level: m.level }))[0] ?? null;
}

/** The bar to smelt from what it carries (or, `has`, from the bank): the highest level whose every ore it has. */
function barFor(world, level, has, pin = null) {
    // Pinned: that bar, or the bar the pinned product is smithed from.
    const want = !pin ? null : isSmelt(pin) ? pin.name : pin.inputs?.[0]?.name;
    return world.methods("smithing", level).filter(isSmelt).filter(m => !want || m.name.toLowerCase() === String(want).toLowerCase()).filter(m => m.inputs.every(i => has(i.name) >= i.count))
        .sort((a, b) => b.level - a.level)[0] ?? null;
}

/** Whether a miner smelts and smiths its ore: its build trains Smithing, it does not dislike it, and it likes it or trains everything. */
function wantsToSmith({ rules, persona, level = 1 }) {
    if (!rules.trains("smithing", level)) return false;
    const liking = persona?.likes?.smithing ?? 0;
    if (liking < 0) return false;
    return liking > 0 || ["skiller", "completionist"].includes(rules.build);
}

/** Same floor first; when none on it, every floor (the walk takes stairs and ladders), so a character upstairs is never stranded. */
const { byFloor } = require("./World.LivingPlayer");
/**
 * The nearest placed objects of this name it has not learned to avoid, on its floor (else any floor). A site the map marks with
 * `quests` (sdk.client.read.objectSites: Doric's anvils before Doric's Quest) is skipped until `questDone` says each is done.
 */
function nearest(world, name, here, places = {}, now = 0, kind = "furnace", questDone = () => true) {
    return byFloor(world.sites(name, here, 12, { anyFloor: true }).filter(p => (p.quests ?? []).every(q => questDone(q))), here).map(p => ({ name: p.name, x: p.x, y: p.y, z: p.z ?? 0, k: Places.key(kind, p.x, p.y), d: Math.max(Math.abs(p.x - here.x), Math.abs(p.y - here.y)) }))
        .filter(p => !Places.avoid(places, p.k, now))
        .sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || a.d - b.d);
}

/**
 * The smithing step for a miner, or null to go on mining: smith the bars it carries (getting a hammer first), smelt the ore it carries,
 * or take ore out of the bank when it carries none. `count(name)`: carried; `banked(name)`: in the bank; `atHand(name)`: carried or
 * worn. `getTool(name)`: the shared tool step (Life.toolStep) or null. `more`: it can still mine now (a pickaxe and room in the bag): then
 * ore is smelted by the batch (MIN_BATCH bars' worth), not a pair at a time; without it (bag full, no pickaxe) it smelts what it has.
 */
const MIN_BATCH = 8;
function next({ world, pin = null, focus = null, level = 1, rules, persona, here, places = {}, now = 0, count, banked, atHand, getTool, free = 28, questDone = () => true, more = false }) {
    if (focus === "smithing" ? !rules.trains("smithing", level) : !wantsToSmith({ rules, persona, level })) return null;
    // A pinned method (a plan's `method`, an objective's exact one): that product or that bar, never the best other (seen live: a
    // probe pinned to Bronze dagger smithed 23 Bronze axes).
    const row = pin ? world.methods("smithing", 99).find(m => [m.name, m.outputs?.[0]].some(n => String(n ?? "").toLowerCase() === String(pin).toLowerCase())) ?? null : null;
    const product = row && !isSmith(row) ? null : productFor(world, level, count, row);
    if (product) {
        if (atHand(HAMMER)) {
            const anvil = nearest(world, "Anvil", here, places, now, "anvil", questDone)[0];
            if (!anvil) return { do: "idle", why: "no anvil known that it may use" };
            return { do: "smith", skill: "smithing", product: product.name, bar: product.bar, bars: product.bars, anvil, k: anvil.k, products: [product.name] };
        }
        if (rules.bank && banked(HAMMER) > 0) return { do: "withdraw", from: "bank", items: [HAMMER], forMethod: "smithing" };
        return getTool(HAMMER);
    }
    const bar = barFor(world, level, count, row);
    const worth = bar ? Math.min(...bar.inputs.map(i => Math.floor(count(i.name) / i.count))) : 0;
    if (bar && more && worth < MIN_BATCH) return null;
    if (bar) {
        const furnace = nearest(world, "Furnace", here, places, now, "furnace", questDone)[0];
        if (!furnace) return { do: "idle", why: "no furnace known that it may use" };
        return { do: "smelt", skill: "smithing", bar: bar.name, ores: bar.inputs.map(i => i.name), furnace, k: furnace.k, products: [bar.name] };
    }
    // Nothing to smelt carried: take ore for whole bars from the bank when it carries none of it (free space shared by the bar's ores).
    const inBank = barFor(world, level, banked, row);
    if (rules.bank && inBank && inBank.inputs.every(i => count(i.name) === 0)) {
        const per = inBank.inputs.reduce((a, i) => a + i.count, 0);
        const each = Math.min(Math.floor(free / per), ...inBank.inputs.map(i => Math.floor(banked(i.name) / i.count)));
        if (each > 0) return { do: "withdraw", from: "bank", items: inBank.inputs.map(i => i.name), amounts: Object.fromEntries(inBank.inputs.map(i => [i.name, each * i.count])), forMethod: "smithing" };
    }
    return null;
}

/** The bar on the anvil for that product: the one of that very name on the grid, else one that has it in its name. */
async function strike({ actions, product, bar }) {
    const made = await actions.smithAtAnvil(exactly(product), bar);
    return made?.reason === "no_product" ? actions.smithAtAnvil(product, bar) : made;
}

module.exports = { strike, MIN_BATCH, HAMMER, nearest, next, productFor, barFor, wantsToSmith, isProduct };
