"use strict";

// Experience rewards a player uses (owner, 2026-12-20: "make sure bots use any lamps or quest rewards too"): a lamp it carries (a quest's,
// a diary's, a random event's genie lamp) is rubbed, a tome or book of knowledge read, and the experience put where it helps: the skill
// its plan is training toward, else one players find slow, its lowest first. Never a skill its build may not train (a pure's Defence:
// Account.trains), and never one under the reward's level (the interface says so; the action refuses it and the next is tried). Pure.

const lower = s => String(s ?? "").toLowerCase();
// Rewards a player uses from the bag, and the option that opens the skill choice (xpreward). Names as the game has them.
const REWARD = [
    { name: /\blamp$/i, option: "Rub" },
    { name: /^(book of knowledge|tome of experience)/i, option: "Read" },
];
// Skills players put rewards into when nothing they are training needs it: the slow or costly ones (Wiki: Lamp, "commonly used on").
const SLOW = ["herblore", "prayer", "construction", "agility", "runecrafting", "slayer", "farming", "hunter", "thieving", "smithing", "crafting", "sailing"];
// Lamps that are not experience rewards (a light source, a quest's oil lamp).
const NOT_REWARD = /^(oil lamp|candle lantern|bullseye lantern|empty oil lamp|unlit|lit |lamp oil|bug lantern|sapphire lantern|emerald lantern)/i;

/** The reward items in the bag: `[{ name, slot, option }]`, `skip(name)` those it gave up on lately. */
function carried(inventory = [], skip = () => false) {
    const out = [];
    for (const i of inventory) {
        const name = String(i?.name ?? "");
        if (!name || NOT_REWARD.test(name) || skip(name)) continue;
        const r = REWARD.find(x => x.name.test(name));
        if (r) out.push({ name, slot: i.slot, option: r.option });
    }
    return out;
}

/**
 * The skills to offer the reward, best first: the skill its plan trains toward, then the slow skills, lowest level first, then any
 * other, lowest first. Only skills its build trains at their level (`trains(skill, level)`).
 */
function skills({ levels = {}, goal = null, trains = () => true }) {
    const all = Object.keys(levels).filter(s => s !== "combat" && s !== "overall");
    // Every one at 99: any it may train will do. Some quests end only once their lamps are rubbed (One Small Favour).
    const may = all.filter(s => trains(s, levels[s] ?? 1)), gains = may.some(s => (levels[s] ?? 1) < 99);
    const ok = s => may.includes(s) && (!gains || (levels[s] ?? 1) < 99);
    const byLevel = list => list.filter(ok).sort((a, b) => (levels[a] ?? 1) - (levels[b] ?? 1));
    const first = goal && lower(goal) in levels && ok(lower(goal)) ? [lower(goal)] : [];
    const slow = byLevel(SLOW.filter(s => s in levels && !first.includes(s)));
    const rest = byLevel(all.filter(s => !first.includes(s) && !slow.includes(s)));
    return [...first, ...slow, ...rest];
}

/** The step that uses one reward, or null. */
function next({ inventory = [], levels = {}, goal = null, trains = () => true, skip = () => false }) {
    const r = carried(inventory, skip)[0];
    if (!r) return null;
    const order = skills({ levels, goal, trains });
    if (!order.length) return null;
    return { do: "rub", item: r.name, slot: r.slot, option: r.option, skills: order.slice(0, 8), why: (r.option === "Rub" ? "rubs its " : "reads its ") + lower(r.name) + " for " + order[0] + " experience" };
}

// Coin pouches from pickpocketing (owner, 2026-12-20: "bots also need to open coinpouches"): the game stops a pickpocket at 28 held
// ("You need to empty your coin pouches"), and players open the stack before then, the patient ones near the cap, the others sooner.
const POUCH = /^coin pouch$/i;
const POUCH_LIMIT = 28;
/** How many pouches it lets pile up before it opens them (patience 0 to 100: 8 to 28). */
const pouchAt = (persona = {}) => Math.min(POUCH_LIMIT, Math.round(8 + 20 * Math.max(0, Math.min(100, persona.patience ?? 50)) / 100));
/** The pouch stack in the bag and how many: `{ slot, count, option }`, or null. */
function pouches(inventory = []) {
    const p = inventory.find(i => POUCH.test(String(i?.name ?? "")));
    if (!p) return null;
    const options = p.options ?? [];
    const all = options.findIndex(o => /^open-all$/i.test(String(o ?? "")));
    const one = options.findIndex(o => /^open$/i.test(String(o ?? "")));
    return { slot: p.slot, count: p.amount ?? p.count ?? 1, option: all >= 0 ? all + 1 : one >= 0 ? one + 1 : 1 };
}
/** Open them now? Any held outside a pickpocketing trip (`thieving` false), or at its own count on one, or when the game refused. */
function openPouches({ inventory = [], persona = {}, thieving = false, refused = false }) {
    const p = pouches(inventory);
    if (!p) return null;
    return !thieving || refused || p.count >= pouchAt(persona) ? p : null;
}

module.exports = { REWARD, SLOW, carried, skills, next, POUCH_LIMIT, pouchAt, pouches, openPouches };
