"use strict";

// What a character should know before a fight, from the generated monster mechanics. Pure: levels in, advice out.
// Advice is a candidate from the Wiki's first version of the page, not a guarantee (special mechanics are not modelled).
const { monsters, defenceOrder } = require("./Mechanics.LivingPlayer.js");
const { bestFor } = require("./Equip.LivingPlayer.js");

const STYLE_OF = { stab: "melee", slash: "melee", crush: "melee", magic: "magic", light: "ranged", standard: "ranged", heavy: "ranged" };
const PROTECT = { melee: "protect_from_melee", ranged: "protect_from_missiles", magic: "protect_from_magic" };

const lookup = key => monsters[String(key).replace(/^monsters\//, "")];

// Attack types ordered by how little the monster resists them, each with the style it belongs to. Lower defence is better.
function attackTypes(key) {
    const m = lookup(key);
    if (!m?.d) return [];
    return defenceOrder.map((type, i) => ({ type, style: STYLE_OF[type], defence: m.d[i] })).sort((a, b) => a.defence - b.defence);
}

// The combat styles the monster uses against the player, as protection prayers: dragonfire and unknown styles are left out.
function protectWith(key) {
    const m = lookup(key);
    const out = new Set();
    for (const s of m?.st ?? []) {
        const style = /magic/i.test(s) ? "magic" : /range|missile|arrow/i.test(s) ? "ranged" : /stab|slash|crush|melee/i.test(s) ? "melee" : null;
        if (style) out.add(PROTECT[style]);
    }
    return [...out];
}

// Everything in one answer. { known, eligible, missing, bestStyle, order, spell, protect, immune, gear }.
function plan(key, levels, task = false) {
    const m = lookup(key);
    if (!m) return { known: false };
    const missing = [];
    if (task && m.sl && (levels.slayer ?? 1) < m.sl[0]) missing.push({ skill: "slayer", level: m.sl[0] });
    const order = attackTypes(key);
    // A style is usable if the character has gear for it and trains it: its skill is at least 70% of the best of the three
    // (melee counts attack and strength). Otherwise a level-1 mage would be sent to magic because the monster resists it least.
    const skill = { melee: Math.max(levels.attack ?? 1, levels.strength ?? 1), ranged: levels.ranged ?? 1, magic: levels.magic ?? 1 };
    const top = Math.max(...Object.values(skill));
    const usable = order.filter(o => skill[o.style] >= 0.7 * top && Object.keys(bestFor(levels, o.style)).length);
    const best = usable[0] ?? order[0] ?? null;
    return {
        known: true,
        eligible: missing.length === 0,
        missing,
        bestStyle: best?.style ?? null,
        bestType: best?.type ?? null,
        order,
        spell: m.w ? { element: m.w[0], bonusPercent: m.w[1] } : null,
        protect: protectWith(key),
        immune: m.im ?? [],
        slayer: m.sl ? { level: m.sl[0], xp: m.sl[1], category: m.sl[2], masters: m.sl[3] ? m.sl[3].split(",") : [] } : null,
        hitpoints: m.hp ?? null,
        maxHit: m.mh ?? null,
        gear: best ? bestFor(levels, best.style) : {},
    };
}

module.exports = { attackTypes, protectWith, plan, lookup };
