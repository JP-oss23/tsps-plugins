"use strict";

// The character's own session agenda, inside the time the plan gave it (login and logout stay with the plan): what kind of session
// this is, when it is bored of an activity, and when to wrap up. Pure.

/**
 * What kind of session: a long grind for someone patient who likes repetition, money-making for a wealth-minded character short of
 * coins, supply preparation for an ironman, a short session for the impatient, otherwise an ordinary one. `{ kind, boredAfter }` where
 * boredAfter is the minutes on one activity before it wants a change (null: never, it can spend the whole session on it).
 */
function session({ persona = {}, policy = {}, coins = 0 }) {
    const repetition = persona.likes?.repetition ?? 0;
    const patience = persona.patience ?? 50;
    // A completionist rotates: it moves on after half an hour and reconsiders, rather than grinding one thing (its build's rule).
    if (policy.build === "completionist") return { kind: "rotation", boredAfter: 30 };
    if (patience >= 70 && repetition >= 0) return { kind: "grind", boredAfter: null };
    if (persona.aspiration === "wealth" && coins < 1000) return { kind: "money", boredAfter: repetition > 0 ? null : 90 };
    if (/ironman|ultimate|hardcore|group/.test(policy.mode ?? "")) return { kind: "supplies", boredAfter: 75 };
    if (patience < 30 || repetition < 0) return { kind: "short", boredAfter: 20 + Math.round(patience / 5) };
    return { kind: "ordinary", boredAfter: 45 + Math.round(patience / 2) };
}

/** Whether it is bored of the activity it has been doing for `minutes` this session. */
const bored = (agenda, minutes) => agenda.boredAfter != null && minutes >= agenda.boredAfter;

/**
 * Wrap up near the end of the time it has: with products or catch in the inventory and a bank it may use, bank them first so nothing
 * is left half done. `left`: minutes left; returns a step or null.
 */
function wrapUp({ left, items = [], policy = {} }) {
    if (left > 5 || !items.length) return null;
    if (policy.bank === false) return null;
    return { do: "bank", items, why: "end of session: put things away" };
}

/** The shortest step a bored character still takes: a last few minutes rather than none (the chooser then moves it on). */
const LAST_STEP_MINUTES = 5;

/**
 * How long one step runs, in minutes, from what the character wants: a grinder (never bored) has no length of its own, so the bag,
 * its progress or the session ends it (Infinity); anyone else works until it would be bored of the activity (agenda.boredAfter less
 * `onActivity`, the minutes already spent on it this session), half again for an activity it likes (`liking` > 0), half for one it
 * dislikes. `task`: a task-sized step's own length (a diary lap, one log), kept as it is.
 */
function stepLength({ agenda = {}, onActivity = 0, liking = 0, task = null }) {
    return task != null ? task
        : agenda.boredAfter == null ? Infinity
        : Math.max(LAST_STEP_MINUTES, Math.round((agenda.boredAfter - onActivity) * (liking > 0 ? 1.5 : liking < 0 ? 0.5 : 1)));
}

/**
 * How many minutes it keeps to a goal it chose, the same clock a step runs to: until it would be bored of it, or for a grinder the
 * rest of its session (`left`), at least a last step; null when no end is known (kept for the session).
 */
function commitment({ agenda = {}, left = Infinity }) {
    if (agenda.boredAfter != null) return agenda.boredAfter;
    return Number.isFinite(left) ? Math.max(LAST_STEP_MINUTES, Math.round(left)) : null;
}

module.exports = { session, bored, wrapUp, stepLength, commitment, LAST_STEP_MINUTES };
