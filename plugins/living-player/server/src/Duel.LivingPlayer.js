"use strict";

// What a fight will be like before it is fought, as a player with a damage calculator knows: damage a tick, ticks a kill, damage taken a
// kill, food and kills a trip. Pure: the game's published formulas (Wiki: Damage per second/Melee, /Ranged, /Magic) over what a player can
// look up: its levels, the items it wears (sdk.data.db.item: bonuses, attackSpeed) and the monster's stat block (sdk.data.db.monsters).
// An estimate of plain attacks: special mechanics, prayers, potions and set effects are not in it.

const B = { stab: 0, slash: 1, crush: 2, magic: 3, ranged: 4, dStab: 5, dSlash: 6, dCrush: 7, dMagic: 8, dRanged: 9, strength: 10, rangedStrength: 11, magicDamage: 12 };
const Food = require("./Food.LivingPlayer.js");
const Styles = require("./Styles.LivingPlayer.js");
const WEAPON = 3, LEAST_HEAL = 3, ELEMENT = /^(air|wind|water|earth|fire)\b/i;
const UNARMED_SPEED = 4, SPELL_SPEED = 5;
const SAFE = 0.4;     // the share of its hitpoints it keeps back: it eats or leaves before that

/** The chance an attack roll beats a defence roll. */
const accuracy = (attack, defence) => (attack > defence ? 1 - (defence + 2) / (2 * (attack + 1)) : attack / (2 * (defence + 1)));
const total = (worn, i) => worn.reduce((t, d) => t + Number(d?.bonuses?.[i] ?? 0), 0);

/** Its own attack: `{ roll, against, maxHit, speed }`, `against` the monster's defence it is rolled against; null when it cannot be told. */
function offence({ levels, worn, style, monster, spell }) {
    const weapon = worn.find(d => d?.equipSlot === WEAPON) ?? null, defence = monster.bonuses.defence;
    const speed = weapon?.attackSpeed ?? UNARMED_SPEED, effective = l => (levels[l] ?? 1) + 8;
    const maxOf = (level, bonus) => Math.floor((effective(level) * (bonus + 64) + 320) / 640);
    if (style === "melee") {
        // The type its weapon is best at, which its usual stances use.
        const type = ["stab", "slash", "crush"].sort((a, b) => Number(weapon?.bonuses?.[B[b]] ?? 0) - Number(weapon?.bonuses?.[B[a]] ?? 0))[0];
        return { roll: effective("attack") * (total(worn, B[type]) + 64), against: defence[weapon ? type : "crush"], maxHit: maxOf("strength", total(worn, B.strength)), speed };
    }
    if (style === "ranged") {
        const kind = /CROSSBOW|BALLISTA/i.test(weapon?.weaponInterface ?? "") ? "heavy" : /THROW|DART|KNIFE|JAVELIN|CHINCHOMPA/i.test(weapon?.weaponInterface ?? "") ? "light" : "standard";
        return { roll: effective("ranged") * (total(worn, B.ranged) + 64), against: defence[kind], maxHit: maxOf("ranged", total(worn, B.rangedStrength)), speed };
    }
    if (!spell?.maxHit) return null;
    const weak = monster.elementalWeakness?.element === spell.element ? monster.elementalWeakness.percent / 100 : 0;
    return { roll: effective("magic") * (total(worn, B.magic) + 64) * (1 + weak), against: defence.magic, byMagic: true, maxHit: Math.floor(spell.maxHit * (1 + total(worn, B.magicDamage) / 100 + weak)), speed: SPELL_SPEED };
}

/** What the monster's attack does a tick, by the worst of its types: melee, ranged or magic rolls against what it wears; an unknown type always lands. */
function harm({ levels, worn, monster }) {
    const types = monster.attackTypes?.length ? monster.attackTypes : ["crush"], m = monster.levels, b = monster.bonuses, def = levels.defence ?? 1;
    const lands = type => {
        const t = String(type).toLowerCase();
        if (/^(stab|slash|crush|melee)/.test(t)) return accuracy((m.attack + 9) * (b.attack + 64), (def + 8) * (total(worn, B[{ stab: "dStab", slash: "dSlash" }[t] ?? "dCrush"]) + 64));
        if (/^range/.test(t)) return accuracy((m.ranged + 9) * (b.ranged + 64), (def + 8) * (total(worn, B.dRanged) + 64));
        if (/^magic/.test(t)) return accuracy((m.magic + 9) * (b.magic + 64), (Math.floor(0.7 * (levels.magic ?? 1) + 0.3 * def) + 8) * (total(worn, B.dMagic) + 64));
        return 1;
    };
    return Math.max(...types.map(lands)) * (monster.maxHit ?? 0) / 2 / (monster.attackSpeed || 4);
}

/**
 * One fight: `{ accuracy, maxHit, perTick, ticks, taken, burst }`: damage a tick, ticks to kill it, damage taken over them, the most one
 * hit does. `worn`: the items it wears (ammunition too); `spell`: `{ maxHit, element }` for magic; `protect`: a protection prayer against
 * all it does. Null for a monster whose stats are not known, or magic without a spell.
 */
function duel({ levels = {}, worn = [], style = "melee", monster, spell = null, protect = false }) {
    if (!(monster?.hitpoints > 0) || !monster.levels || !monster.bonuses?.defence) return null;
    const mine = offence({ levels, worn, style, monster, spell });
    if (!mine) return null;
    const hit = accuracy(mine.roll, ((mine.byMagic ? monster.levels.magic : monster.levels.defence) + 9) * (mine.against + 64));
    const perTick = hit * mine.maxHit / 2 / mine.speed;
    // Never fewer than one landed hit: a chicken takes a swing as well.
    const ticks = perTick > 0 ? Math.max(mine.speed / hit, monster.hitpoints / perTick) : Infinity;
    return { accuracy: hit, maxHit: mine.maxHit, perTick, ticks, taken: protect ? 0 : harm({ levels, worn, monster }) * ticks, burst: protect ? 0 : monster.maxHit ?? 0 };
}

/** A trip of it: food a kill, kills before it must leave (`food` pieces healing `heal` each), and whether one hit could take what it keeps back. */
function trip(fight, { hitpoints = 10, food = 0, heal = 0 }) {
    const room = hitpoints * (1 - SAFE) + food * heal;
    return { foodPerKill: heal > 0 ? fight.taken / heal : Infinity, kills: fight.taken > 0 ? Math.floor(room / fight.taken) : Infinity, risky: fight.burst >= hitpoints * SAFE };
}

// A trip shorter than this is mostly walking. By the estimate, which leaves out what else bites it, food eaten late and fights cut short: live
// 2026-12-23 level 20 archers got two kills a trip of what it gave them five to seven of.
const FIT_KILLS = 10;

/**
 * The view a character takes of a monster before it goes: `judge({ name, level })` → `{ fit, kills, perTick, eatAt }`, null when it cannot
 * look the monster up. `fit`: no single hit could kill it from what it keeps back, and its food (`food` pieces healing `heal`) lasts a trip
 * of FIT_KILLS. `eatAt`: the share of its hitpoints under which the monster's best hit could kill it. `monstersOf(name)`: the stat rows
 * (sdk.data.db.monsters); the one of the level it would meet is judged.
 */
function judge({ levels = {}, worn = [], style = "melee", spell = null, food = 0, heal = 0, monstersOf = () => [] }) {
    const seen = new Map(), hitpoints = levels.hitpoints ?? 10;
    const look = ({ name, level }) => {
        const rows = (monstersOf(name) ?? []).filter(m => m.hitpoints > 0);
        const monster = rows.find(m => m.combatLevel === level) ?? [...rows].sort((a, b) => Math.abs(a.combatLevel - level) - Math.abs(b.combatLevel - level))[0];
        const fight = monster?.maxHit != null ? duel({ levels, worn, style, monster, spell }) : null;
        if (!fight) return null;
        const t = trip(fight, { hitpoints, food, heal });
        return { fit: !t.risky && t.kills >= FIT_KILLS, kills: t.kills, perTick: fight.perTick, eatAt: (fight.burst + 1) / hitpoints };
    };
    return m => { const k = m.name + ":" + m.level; if (!seen.has(k)) seen.set(k, look(m)); return seen.get(k); };
}

/**
 * `judge` from what the client knows: what it wears (getEquipment, sdk.data.db.item), the monster's facts (sdk.data.db.monsters), its spell's
 * hardest hit (skillMethods) and the best of the `foods` it owns. `style` null: the one its weapon fights in. An SDK without the monsters'
 * stats, or a spell without its `maxHit`, gives no view, and the level decides as before.
 */
function judgeFor({ sdk, world, levels = {}, style = null, spell = null, food = 0, foods = [] }) {
    const worn = (sdk?.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0).map(i => world.item(i.id)).filter(Boolean);
    const row = spell ? (world.methods("magic") ?? []).find(m => m.kind === "cast" && m.name === spell) : null;
    return judge({ levels, worn, style: style ?? Styles.styleOf(worn.find(d => d.equipSlot === WEAPON)) ?? "melee", food, heal: Math.max(LEAST_HEAL, ...foods.map(n => Food.heal(n))),
        spell: row?.maxHit ? { maxHit: row.maxHit, element: ELEMENT.exec(row.name)?.[1].toLowerCase() ?? null } : null, monstersOf: name => world.monsters({ npc: name }) ?? [] });
}

module.exports = { accuracy, duel, trip, judge, judgeFor, SAFE, FIT_KILLS };
