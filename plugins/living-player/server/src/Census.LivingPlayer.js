"use strict";

// One character's account history, for comparing a population: where it started (total level, wealth), where it is now, what it
// trained, which activities it chose and why, how often it changed, how long it stood idle or stuck, its deaths and retreats, the
// quests it finished and the gear it got. Built only from what its own client saw, step by step, and kept in its note.

const STUCK = new Set(["MISSING_REQUIREMENTS", "FAILED", "UNREACHABLE", "UNAFFORDABLE", "UNSAFE"]);

/**
 * The census after one step. `skills`: [{name, baseLevel}]; `wealth`: coins carried plus banked (as last seen); `step`: what it did;
 * `v`: its verdict ({status, why}); `chose`: {activity, why}; `encounter`: a fight's outcome; `worn`: names of worn items; `ms`: time.
 */
function update(prev, { now, skills = [], wealth = 0, step = {}, v = {}, chose = null, encounter = null, died = false, worn = [], ms = 0 }) {
    const levels = Object.fromEntries(skills.map(s => [String(s.name).toLowerCase(), s.baseLevel ?? 1]));
    const total = Object.values(levels).reduce((a, b) => a + b, 0);
    const c = prev?.start ? { ...prev } : { since: now, start: { total, wealth, levels }, activities: {}, changes: 0, steps: 0, idleMs: 0, stuckMs: 0,
        deaths: 0, retreats: 0, quests: [], gear: [], decisions: [] };
    c.steps += 1;
    c.now = { total, wealth, at: now };
    c.trained = Object.fromEntries(Object.entries(levels).filter(([k, l]) => l > (c.start.levels[k] ?? l)).map(([k, l]) => [k, l - c.start.levels[k]]));
    if (chose?.activity) {
        c.activities = { ...c.activities, [chose.activity]: (c.activities[chose.activity] ?? 0) + 1 };
        if (c.current && c.current !== chose.activity) {
            c.changes += 1;
            c.decisions = [...c.decisions, { at: now, from: c.current, to: chose.activity, why: chose.why ?? null }].slice(-12);
        }
        c.current = chose.activity;
    }
    if (step.do === "idle") c.idleMs += ms;
    if (STUCK.has(v.status)) c.stuckMs += ms;
    // A death in any step (a woodcutter killed at its tree too), once.
    if (encounter?.died || died) c.deaths += 1;
    if (encounter?.retreated) c.retreats += 1;
    if (step.questName && /complete/i.test(v.why ?? "") && !c.quests.includes(step.questName)) { c.quests = [...c.quests, step.questName]; c.questTimes = [...(c.questTimes ?? []), now].slice(-20); }
    const newGear = worn.filter(n => n && !c.gear.includes(n));
    if (newGear.length) c.gear = [...c.gear, ...newGear].slice(-20);
    return c;
}

/** One line per character for a population table: start and end, gains, choices, changes, time stuck, memories held. */
function summary(c, life = {}) {
    if (!c?.start) return null;
    const mins = ms => Math.round(ms / 60000);
    return {
        total: c.start.total + " -> " + c.now.total, wealth: c.start.wealth + " -> " + c.now.wealth, trained: c.trained ?? {},
        quests: c.quests, gear: c.gear, chose: c.activities, changes: c.changes, deaths: c.deaths, retreats: c.retreats,
        idleMin: mins(c.idleMs), stuckMin: mins(c.stuckMs), steps: c.steps, hours: +((c.now.at - c.since) / 3600000).toFixed(1),
        memories: { places: Object.keys(life.places ?? {}).length, monsters: Object.keys(life.monsters ?? {}).length, prices: Object.keys(life.prices ?? {}).length },
        lastDecisions: c.decisions.slice(-3),
    };
}

module.exports = { update, summary };
