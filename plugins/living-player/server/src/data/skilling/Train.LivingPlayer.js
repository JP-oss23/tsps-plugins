"use strict";

// How a character could train a skill at its level, from the Wiki guides (Training.LivingPlayer.js). Pure: no gameplay.
// Attack, Strength and Defence share the "melee" guide. Methods are the Wiki's sections, not verified as playable.
const { methods } = require("./Training.LivingPlayer.js");

const GUIDE = { attack: "melee", strength: "melee", defence: "melee", hitpoints: "melee" };

// Methods whose level range covers the level, best Wiki rate first. A free-to-play account sees only f2p guides.
function methodsFor(skill, level, { members = true } = {}) {
    const list = methods[GUIDE[skill] ?? skill] ?? [];
    return list
        .filter(m => (members || m.m === "f2p") && (m.min ?? 0) <= level && (m.max === undefined || level <= m.max))
        .sort((a, b) => (b.xph?.[1] ?? 0) - (a.xph?.[1] ?? 0));
}

// The next methods that open above the level, nearest first: what the character is working toward.
function ahead(skill, level, { members = true } = {}) {
    return (methods[GUIDE[skill] ?? skill] ?? []).filter(m => (members || m.m === "f2p") && (m.min ?? 0) > level).sort((a, b) => a.min - b.min).slice(0, 5);
}

module.exports = { methodsFor, ahead, GUIDE };
