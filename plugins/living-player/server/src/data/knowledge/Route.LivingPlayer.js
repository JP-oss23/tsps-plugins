"use strict";

// Routes through the proposed method catalogue. Nothing here claims a method works in game:
// every record is unverified until proved over the agent MCP.
const data = require("./Methods.LivingPlayer");
const index = require("./WorldIndex.LivingPlayer");

const usable = m => !m.levelAbove99;

function methodsFor(skill, level) {
    return data.methods.filter(m => m.skill === skill && usable(m) && m.level <= level);
}

function obtain(item) {
    return data.methods.filter(m => m.outputs.includes(item));
}

function consumers(item) {
    return data.methods.filter(m => item in m.inputs);
}

// A level is a gap when no catalogued method starts at or below it, or the best known method
// starts below it with nothing further up to take over (no method beyond the highest unlock).
function routeCoverage() {
    const skills = {};
    let uncovered = 0;
    for (const e of index.entries.filter(x => x.family === "skills")) {
        const name = e.name.toLowerCase();
        const own = data.methods.filter(m => m.skill === name && usable(m));
        const levels = own.map(m => m.level);
        const lo = levels.length ? Math.min(...levels) : null;
        const hi = levels.length ? Math.max(...levels) : null;
        const gaps = [];
        for (let level = 1; level <= 98; level++) if (lo === null || level < lo || level > hi) gaps.push(level);
        uncovered += gaps.length;
        skills[name] = { methods: own.length, lowest: lo, highest: hi, gaps, verified: own.filter(m => m.verified).length };
    }
    return { skills, total: { methods: data.methods.length, uncovered } };
}

module.exports = { methodsFor, obtain, consumers, routeCoverage };
