"use strict";

// Slayer, as a player plays it (owner, 2026-12-20: the next base skill after Runecrafting): the strongest master its combat and Slayer
// levels allow gives it a task, it fights the monsters that count until the task's count is 0, then goes back for the next. Pure.
// Every fact comes from TSPS through the SDK: the task, count and master as the client's task overlay shows them
// (`read.getSlayerTask`, the Slayer varps the client is sent), the monsters a task counts (`slayerTaskMonsters`), where a master
// stands (the NPC map by name). No task or master table here: the masters are the NPCs whose menu offers Assignment
// (`npcClusterKeys("nameOptions")`), and their levels what each said when it refused (its memory, `life.slayerMasters`), as a
// player learns them (the SDK has no master list: project rules put a new fact in the script's memory before `sdk.data`).

const lower = s => String(s ?? "").toLowerCase();
// Masters it does not use yet: Konar's tasks name a place (Slayer areas), Mortimer offers a choice in his own interface.
const SKIP = /^(konar quo maten|mortimer)$/i;

/**
 * The master it goes to: the strongest whose combat and Slayer levels it meets, among those the map shows where it may go
 * (`where(master)`: their tile, or null: none on the map, members' land on a free world, the Wilderness for a careful account).
 * The Wilderness master (Krystilia) only when its rules allow the Wilderness. `{ master, at }` or null.
 */
function master({ masters = [], combat = 3, slayer = 1, rules = {}, where = () => null }) {
    const ok = masters.filter(m => (m.combat ?? 0) <= combat && (m.slayer ?? 1) <= slayer && !SKIP.test(m.name ?? "") && (!m.wilderness || rules.wilderness === true))
        .map(m => ({ master: m, at: where(m) })).filter(x => x.at);
    // A master never asked (`tried: false`) first: once each, so it learns their levels; then the strongest whose levels it knows.
    return ok.sort((a, b) => Number(a.master.tried === false ? 0 : 1) - Number(b.master.tried === false ? 0 : 1) || (b.master.combat ?? 0) - (a.master.combat ?? 0))[0] ?? null;
}

/** The lower-case names of the NPCs whose menu offers Assignment, from `npcClusterKeys("nameOptions")` ("turael:assignment"). */
function assigners(keys = []) {
    return [...new Set(keys.map(String).filter(k => /:assignment$/i.test(k)).map(k => k.replace(/:assignment$/i, "").toLowerCase()))];
}

/** The levels a master asked for when it refused (TSPS Masters.Slayer: "Come back when you have a combat level of N and a Slayer level of M."), or null. */
function heardNeeds(lines = []) {
    const text = lines.map(String).join(" ");
    if (!/not yet experienced enough/i.test(text)) return null;
    const combat = /combat level of (\d+)/i.exec(text), slayer = /slayer level of (\d+)/i.exec(text);
    return combat || slayer ? { combat: combat ? Number(combat[1]) : 0, slayer: slayer ? Number(slayer[1]) : 1 } : null;
}

/**
 * Its memory of the masters after a step (`life.slayerMasters`, by lower-case name): `need` (the levels a refusal named), `gave` (it
 * gave a task), `replacesTasks` (asked while holding another master's task, `step.swap`: it gave one, or not). Other steps leave it.
 */
function mastersAfter(prev = {}, step, result = {}) {
    if (step?.do !== "slayer-assign" || !step.master) return prev ?? {};
    const key = lower(step.master), was = prev?.[key] ?? {};
    const need = heardNeeds(result.heard ?? []);
    const next = { ...was, ...(need ? { need } : {}), ...(result.newTask ? { gave: true } : {}), ...(step.swap ? { replacesTasks: Boolean(result.newTask) } : {}) };
    return { ...(prev ?? {}), [key]: next };
}

/** The masters as `master`/`next` take them, from the Assignment NPCs it knows of and its memory of them. */
function mastersFrom(names = [], memory = {}) {
    return names.map(name => {
        const m = memory?.[lower(name)] ?? {};
        return { name, names: [name], ...(m.need ? { combat: m.need.combat, slayer: m.need.slayer } : {}), tried: Boolean(m.need || m.gave), ...(m.replacesTasks !== undefined ? { replacesTasks: m.replacesTasks } : {}) };
    });
}

const assign = (to, why, swap = false) => ({ do: "slayer-assign", npc: to.master.name, names: to.master.names ?? [to.master.name], master: to.master.name, at: to.at, skill: "slayer", why, ...(swap ? { swap: true } : {}) });

/**
 * The next Slayer step. `task`: read.getSlayerTask (`{ task, remaining, master }`); `monsters(task)`: the names that count for it;
 * `fight(names, task)`: the fight step at the nearest of them it may fight, or null. A task it has no master for, or none at all,
 * is asked for; a task it cannot fight is swapped at a master whose tasks replace another's (`replacesTasks`: Turael), as a player
 * does with a task too strong for it; one it cannot swap waits (idle, `blocked: "slayer"`) while it trains elsewhere.
 */
function next({ task = null, masters = [], combat = 3, slayer = 1, rules = {}, where = () => null, monsters = () => [], fight = () => null, pin = null }) {
    // A master asked for by name (a method check): that one, or none.
    if (pin) masters = masters.filter(m => (m.names ?? [m.name]).some(n => [].concat(pin).some(p => lower(p) === lower(n))));
    if (rules.combat === false) return { do: "idle", why: "a " + (rules.build ?? "this") + " build does not fight", skill: "slayer" };
    if (!task?.task || !(task.remaining > 0)) {
        const to = master({ masters, combat, slayer, rules, where });
        if (!to) return { do: "idle", why: "no Slayer master it can reach at combat " + combat + (pin ? " called " + [].concat(pin)[0] : ""), skill: "slayer", blocked: "slayer" };
        return assign(to, (task?.master ? "back to " : "asks ") + to.master.name + " for a Slayer task");
    }
    const names = monsters(task.task) ?? [];
    const step = names.length ? fight(names, task) : null;
    const left = "slayer task: " + task.remaining + " " + task.task + " left";
    // A step that gets the task's gear first (kit) keeps its own reason.
    if (step) return { ...step, skill: "slayer", slayerTask: task.task, why: step.do === "fight" || !step.why ? left : step.why + " (" + left + ")" };
    // Where a master is known to replace another's task; else one not yet asked with a task in hand (it learns whether they do).
    const others = masters.filter(m => (m.combat ?? 0) <= combat && (m.slayer ?? 1) <= slayer && !SKIP.test(m.name ?? "") && !(m.names ?? [m.name]).some(n => lower(n) === lower(task.master)));
    const swap = [...others.filter(m => m.replacesTasks === true), ...others.filter(m => m.replacesTasks === undefined && m.tried !== undefined)]
        .map(m => ({ master: m, at: where(m) })).filter(x => x.at)[0];
    if (swap && task.master) return assign(swap, "cannot fight its " + task.task + " task: asks " + swap.master.name + " for another", true);
    return { do: "idle", why: "cannot fight its " + task.task + " task yet", skill: "slayer", blocked: "slayer" };
}

/**
 * The gear a Slayer monster asks for (TSPS's `needs` on its combat row: Equipment.Slayer's own rules), against what the character has.
 * `have`: `worn`, `carried` and `banked` item names, `wielded` and `ammo` names, the `spell` it fights with, `done(quest)`.
 * Returns `{ ok: true, keep }` (`keep`: the worn names the fight depends on, which no gear upgrade may replace), or the first thing
 * missing: `{ equip: name }` it carries, `{ withdraw: name }` from its bank, else `{ get: [names], amount }` to buy, any one of them;
 * each with `why`. Kinds: `protect` and `harmWorn` (worn, any one), `harmWith` (the only weapons, ammunition or spell that hurt it),
 * `finish` (an item to finish it with, carried; one used up a kill needs `kills` of them).
 */
function kit(needs, { worn = [], carried = [], banked = [], wielded = null, ammo = null, spell = null, done = () => false, kills = 1 } = {}) {
    if (!needs) return { ok: true, keep: [] };
    const keep = [];
    const find = (list, test) => list.find(n => n && test(String(n))) ?? null;
    // One of `tests` worn, else carried (wear it), else banked (take it out), else to get: `names` in the order to try.
    const wornOr = (tests, names, why) => {
        const on = find(worn, n => tests.some(t => t(n)));
        if (on) { keep.push(on); return null; }
        const bag = find(carried, n => tests.some(t => t(n)));
        if (bag) return { equip: bag, why: "wears its " + lower(bag) + ": " + why };
        const bank = find(banked, n => tests.some(t => t(n)));
        if (bank) return { withdraw: bank, why: "takes out its " + lower(bank) + ": " + why };
        return { get: names, amount: 1, why };
    };
    const prefix = p => (/^slayer helmet$/i.test(p) ? n => /slayer helmet/i.test(n) : n => lower(n).startsWith(lower(p)));
    if (needs.protect?.length) {
        const usable = needs.protect.filter(p => (needs.protectQuests?.[p] ?? []).every(q => done(q)));
        // A Slayer helmet is made, not bought: asked for last.
        const miss = wornOr(usable.map(prefix), [...usable].sort((a, b) => Number(/slayer helmet/i.test(a)) - Number(/slayer helmet/i.test(b))), "its hits always land without one");
        if (miss) return miss;
    }
    if (needs.harmWorn?.length) {
        const miss = wornOr(needs.harmWorn.map(x => n => lower(n) === lower(x)), needs.harmWorn, "nothing hurts it without one");
        if (miss) return miss;
    }
    if (needs.harmWith) {
        const h = needs.harmWith, weapons = (h.weapons ?? []).map(prefix);
        const hurts = (wielded && weapons.some(t => t(wielded))) || (ammo && (h.ammo ?? []).some(w => lower(ammo).includes(lower(w)))) || (spell && (h.spells ?? []).some(s => lower(s) === lower(spell)));
        if (!hurts) {
            const bag = find(carried, n => weapons.some(t => t(n)));
            if (bag) return { equip: bag, why: "wields its " + lower(bag) + ": nothing else hurts it" };
            const bank = find(banked, n => weapons.some(t => t(n)));
            if (bank) return { withdraw: bank, why: "takes out its " + lower(bank) + ": nothing else hurts it" };
            return { get: (h.weapons ?? []).map(w => (/leaf-bladed$/i.test(w) ? w + " sword" : w)), amount: 1, why: "only " + [...(h.weapons ?? []), ...(h.ammo ?? []).map(a => a + " ammunition"), ...(h.spells ?? [])].join(", ") + " hurt it" };
        }
        if (wielded && weapons.some(t => t(wielded))) keep.push(wielded);
    }
    if (needs.finish) {
        const f = needs.finish, is = list => n => (list ?? []).some(x => lower(x) === lower(n));
        const finishes = (wielded && is(f.weapons)(wielded)) || worn.some(is(f.equipped)) || carried.some(is([...(f.items ?? []), ...(f.sprays ?? [])]))
            || carried.filter(is(f.consumed)).length >= 1;
        if (!finishes) {
            const all = [...(f.items ?? []), ...(f.consumed ?? []), ...(f.sprays ?? [])];
            const bank = find(banked, is(all));
            if (bank) return { withdraw: bank, amount: is(f.consumed)(bank) ? kills : 1, why: "takes out its " + lower(bank) + " to finish it" };
            return { get: all, amount: f.items?.length ? 1 : kills, why: "it must be finished with " + all.slice(0, 2).join(" or ") };
        }
        for (const n of [wielded, ...worn]) if (n && (is(f.weapons)(n) || is(f.equipped)(n))) keep.push(n);
    }
    return { ok: true, keep };
}

module.exports = { master, next, kit, SKIP, assigners, heardNeeds, mastersAfter, mastersFrom };
