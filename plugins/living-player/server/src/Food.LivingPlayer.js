"use strict";

// Food, in one place (owner brief, 2026-12-20: "a consistent food classification system"): what is food, what it heals, how much a
// character takes to a fight, and how many raw fish make a cooking trip worth the walk. Pure. Fighting, Life, Inventory and the bank
// steps all ask here, so cooked meat is food to every one of them and a trip for two shrimps is nobody's idea of a batch.
//
// Heals are the game's (OSRS Wiki, Food; a cake's three bites together). A server's own table wins when the caller has one
// (`healOf`: sdk.data.server.foodBite), so a food TSPS heals differently is judged as it plays.
const lower = s => String(s ?? "").toLowerCase();
const FOODS = [
    ["Shark", 20], ["Monkfish", 16], ["Swordfish", 14], ["Bass", 13], ["Lobster", 12], ["Cake", 12], ["Tuna", 10], ["Salmon", 9],
    ["Pike", 8], ["Trout", 7], ["Cod", 7], ["Mackerel", 6], ["Herring", 5], ["Bread", 5], ["Sardine", 4], ["Shrimps", 3],
    ["Cooked chicken", 3], ["Cooked meat", 3], ["Anchovies", 1],
].map(([name, heal]) => ({ name, heal }));
// Eaten when carried, never fetched or bought for a fight (a pie's two bites, wine's Attack loss: not a fighter's supplies).
const EXTRA = ["Chocolate cake", "Meat pie", "Stew", "Cabbage", "Potato", "Baked potato", "Jug of wine"];
const HEAL = new Map(FOODS.map(f => [lower(f.name), f.heal]));
const FOOD = new RegExp("^(" + [...FOODS.map(f => f.name), ...EXTRA].map(lower).join("|") + ")$", "i");

const isFood = name => FOOD.test(String(name ?? ""));
/** What one portion heals; `healOf(name)` (the server's table) first, 0 for what is not food. */
const heal = (name, healOf = null) => { const own = healOf ? Number(healOf(name)) : NaN; return Number.isFinite(own) && own > 0 ? own : HEAL.get(lower(name)) ?? 0; };
/** Food names a fighter takes from its bank, best first; `easy` (a fight that barely hurts) the least first, so sharks are not spent on rats. */
const ranked = ({ easy = false, healOf = null } = {}) => FOODS.map(f => f.name).sort((a, b) => (easy ? 1 : -1) * (heal(a, healOf) - heal(b, healOf)));

// Planned combat uses a departure minimum. Only a quest step may specify a smaller load.
function combatLoad(persona = {}, step = {}) {
    const normal = (persona.risk ?? 50) >= 70 ? 8 : (persona.risk ?? 50) <= 30 ? 16 : 12;
    const limit = step?.questFoodLimit;
    return (step?.quest || step?.questName) && Number.isInteger(limit) && limit >= 0 ? Math.min(normal, limit) : normal;
}
const minBatch = persona => combatLoad(persona);
function plannedCombat(step) {
    return step?.do === "fight" || step?.startsFight === true || (step?.do === "cast" && !step.teleport)
        || (step?.do === "qh-npc" && /^attack$/i.test(step.option ?? ""));
}
/** The food a planned attack needs now. A full load is for setting off: at the place of a fight of its own choosing it goes on until a
 *  third is left (seen live: one Warrior killed, one trout eaten, and back to the bank with 11 of 12). */
const AT_FIGHT = 20;
/** Words that put what heals at the fight itself ("heal yourself and the prince using bandages from the chests in the area"). */
const BANDAGED = /\bheal\b[^.]*\bbandages\b[^.]*\b(?:chests?|box(?:es)?)\b/i;
function loadNow(step, want, here = null) {
    if (BANDAGED.test(step?.why ?? "")) return Math.ceil(want / 3);
    // A quest's own foe is whole again when it is left (Ranis): half a load will do there.
    const own = step?.do === "fight", at = own ? step.area : step?.do === "qh-npc" ? step.at : null;
    const there = at && here && (at.z ?? 0) === (here.z ?? 0) && Math.max(Math.abs(at.x - here.x), Math.abs(at.y - here.y)) <= AT_FIGHT;
    return there ? Math.ceil(want / (own ? 3 : 2)) : want;
}
/** For a quest's fight: a fair load, and no room in the bag for the rest (what fills it is the quest's own). */
const FAIR_LOAD = 8;
const fairLoad = (step, { have = 0, want = 0, free = Infinity }) => /^qh-/.test(step?.do ?? "") && !step.fellHere && !step.feeds && have >= FAIR_LOAD && free < want - have;
const SETS_OFF = 3 / 4; // of a load, once it has topped up for a fight of its own choosing: a portion eaten then is not fetched again
/** Healing ate into the food a fight needs: what is short, or null. A quest's own fight with no bank in reach, or in its own
 *  copy of a place (`copied`), goes on (Fighting.provision). */
function shortAfterHealing(step, { have = 0, want = 0, here = null, stranded = false, copied = false, below = false, free = Infinity } = {}) {
    if (below && /^qh-/.test(step?.do ?? "")) want = have >= want / 2 ? have : want; // let in with half (Fighting.provision)
    if (!plannedCombat(step) || fairLoad(step, { have, want, free }) || have >= Math.min(loadNow(step, want, here), step.do === "fight" ? Math.ceil(want * SETS_OFF) : want) || ((stranded || copied) && step.do === "qh-npc")) return null;
    return "food after healing (" + have + "/" + want + ")";
}
function edible(item, itemId) {
    if (!isFood(item?.name) || item.noted || (item.amount ?? item.count ?? 1) !== 1) return false;
    const id = item.id != null ? itemId?.(item.name) : null;
    return id == null || item.id !== id + 1;
}
/**
 * Whether to eat another portion between steps (nothing attacking it; a fight eats in its own loop). A fighter (its next step is a
 * fight, or it is banking, fleeing or preparing for one) eats until it is full, as a player tops up before going back in: while the
 * hitpoints missing are at least what its smallest food heals, so none is wasted. Anyone else eats only when under half, up to three
 * quarters. `carried`: the item names in the bag.
 */
function eatMore({ hp = 0, max = 1, carried = [], fighter = false, attacked = false, healOf = null } = {}) {
    if (attacked || hp >= max) return false;
    const foods = carried.filter(isFood);
    if (!foods.length) return false;
    if (!fighter) return hp < 0.75 * max;
    const least = Math.min(...foods.map(n => heal(n, healOf) || 3));
    return max - hp >= least;
}

/**
 * The raw batch to cook for a fight: the edible deficit plus a burn allowance, at least a normal batch, never more than the bag
 * holds. `need` edible portions wanted, `have` edible carried, `raw` cookable raw items carried, `free` empty slots.
 * `{ deficit, target, enough }`: enough when the raw it carries is the batch (with no room left, whatever it carries is the batch).
 */
function rawBatch({ need = null, have = 0, raw = 0, free = 28, persona = {}, burn = 0.3 } = {}) {
    const deficit = Math.max(0, (need ?? combatLoad(persona)) - have);
    const wanted = Math.max(minBatch(persona), Math.ceil(deficit * (1 + burn)));
    const target = Math.max(1, Math.min(wanted, raw + Math.max(0, free)));
    return { deficit, target, enough: raw >= target };
}

module.exports = { fairLoad, BANDAGED, loadNow, shortAfterHealing, FOOD, FOODS, isFood, heal, ranked, combatLoad, minBatch, plannedCombat, edible, rawBatch, eatMore };
