"use strict";

// Why the character is doing what it does: lifetime ambition, long-term objective, current milestone, session objective, immediate
// activity, individual action. Pure. The chain is rebuilt each step from what it owns and knows, and the milestone it was working on is
// kept in the note so an interrupted goal is resumed next session. Needs are resolved with a visited set and a depth limit, so a
// circular need ("coins need fishing, fishing needs a rod, a rod needs coins") ends as a blocked goal instead of trapping it.

const AMBITIONS = {
    wealth: { objective: "save 10,000 coins", milestone: ({ coins }) => coins < 10000 ? "earn " + (Math.min(10000, Math.max(100, coins * 2))) + " coins" : null },
    maxing: { objective: "raise every skill it can", milestone: ({ levels }) => lowest(levels) },
    specialist: { objective: "master its favourite skill", milestone: ({ levels, favourite }) => favourite ? favourite + " " + ((levels[favourite] ?? 1) + 5) : null },
};
const lowest = levels => {
    const trainable = Object.entries(levels ?? {}).filter(([s]) => ["fishing", "cooking", "woodcutting", "mining"].includes(s)).sort((a, b) => a[1] - b[1])[0];
    return trainable ? trainable[0] + " " + (trainable[1] + 1) : null;
};

const DOES = { fish: "fishing", gather: "gathering", cook: "cooking", bank: "banking", sell: "selling", buy: "buying", fetch: "fetching", withdraw: "taking from the bank", drop: "dropping", flee: "leaving danger", idle: "nothing" };

/**
 * Resolve what a goal needs, depth first: `needs(goal)` lists the goals it depends on, `done(goal)` says whether it is met.
 * Returns the chain from the goal to the first thing that can be done now, or `{ blocked }` when a need loops back or runs too deep.
 */
function resolve(goal, { needs = () => [], done = () => false, depth = 6 } = {}) {
    const visiting = new Set();
    const walk = (g, d) => {
        if (done(g)) return { chain: [] };
        if (visiting.has(g)) return { blocked: "circular: " + [...visiting, g].join(" -> ") };
        if (d > depth) return { blocked: "too deep at " + g };
        visiting.add(g);
        for (const n of needs(g)) {
            const sub = walk(n, d + 1);
            if (sub.blocked) { visiting.delete(g); return sub; }
            if (sub.chain.length) { visiting.delete(g); return { chain: [g, ...sub.chain] }; }
        }
        visiting.delete(g);
        return { chain: [g] };
    };
    return walk(goal, 0);
}

/**
 * The six levels for this step. persona.aspiration picks the ambition; the milestone is the saved one while it is unmet (resumed), else
 * a new one; the session objective is the activity; the immediate activity and action come from the step.
 */
function chain({ persona = {}, levels = {}, coins = 0, activity = "fishing", step = {}, saved = null, planned = null }) {
    const ambition = AMBITIONS[persona.aspiration] ?? AMBITIONS.maxing;
    // The progression planner's step, when it has one, is the milestone: the reason and the milestone then agree.
    if (planned) {
        const action = step.tile ? "walk to " + step.tile.x + "," + step.tile.y : step.area ? "work at " + step.area.name : step.item ? step.do + " " + step.item : step.do ?? "wait";
        return { ambition: persona.aspiration ?? "maxing", objective: planned.objective, milestone: planned.milestone, resumed: Boolean(planned.resumed), planned: true,
            session: activity, activity: DOES[step.do] ?? step.do ?? "nothing", action };
    }
    const favourite = Object.entries(persona.likes ?? {}).find(([k, v]) => v > 0 && ["fishing", "cooking", "woodcutting", "mining"].includes(k))?.[0] ?? activity;
    const met = m => {
        if (!m) return true;
        const coinGoal = /^earn (\d+) coins$/.exec(m);
        if (coinGoal) return coins >= Number(coinGoal[1]);
        const levelGoal = /^(\w+) (\d+)$/.exec(m);
        return levelGoal ? (levels[levelGoal[1]] ?? 1) >= Number(levelGoal[2]) : false;
    };
    const resumed = saved?.milestone && !met(saved.milestone);
    const milestone = resumed ? saved.milestone : ambition.milestone({ coins, levels, favourite }) ?? "keep playing";
    const action = step.tile ? "walk to " + step.tile.x + "," + step.tile.y : step.area ? "work at " + step.area.name : step.items ? step.do + " " + step.items.join(", ") : step.item ? step.do + " " + step.item : step.do ?? "wait";
    return {
        ambition: persona.aspiration ?? "maxing",
        objective: ambition.objective,
        milestone,
        resumed: Boolean(resumed),
        session: activity,
        activity: DOES[step.do] ?? step.do ?? "nothing",
        action,
    };
}

module.exports = { resolve, chain, AMBITIONS };
