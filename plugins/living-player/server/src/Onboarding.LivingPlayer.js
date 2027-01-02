"use strict";

// A new character's first login, played as a player plays it (owner, 21 Dec: bots get the starter kit a player gets, from the game).
// A plan row with `setup: { onboarded: false }` keeps the first-login screens; this answers them with client clicks, reading only what the
// client shows: the tutorial varp (281: 1 past experience, 2 Gielinor Guide, 1000 done), the open interfaces and the chatbox dialogue.
// The character designer: a random look (skipTutorial). The past-experience screen (929): its answer, a resume on 929:4 whose sub is the
// slot, as the screen's own script sends. The Gielinor Guide: Talk-to, "Yes, skip", and "No, thanks." to the Ironman question (an
// account's mode is the plan's choice, not made here). Tutorial Island's exit then gives the starter kit and puts it in Lumbridge.
// Every screen is read again each turn, so a click that did not land is made again; it gives up after `turns` with what it saw.

const TUTORIAL_VARP = 281;
const PAST_EXPERIENCE = 1, GIELINOR_TALK = 2, COMPLETED = 1000;
const DESIGNER = 679, EXPERIENCE = 929, EXPERIENCE_ANSWERS = (929 << 16) | 4;
const ANSWERS = { new: 1, returning: 2, experienced: 3 };

/** How it describes itself on the past-experience screen: most say experienced, some returning, a few new (from its seed). */
function experienceOf(seed = 0) {
    const roll = Math.abs(Number(seed) || 0) % 20;
    return roll < 12 ? "experienced" : roll < 17 ? "returning" : "new";
}

const clean = s => String(s ?? "").replace(/<[^>]*>/g, "").trim();

/** Whether this account is still on its first-login screens (the tutorial started, not finished). */
function pending(sdk) {
    const v = sdk.client.read.getVarp?.(TUTORIAL_VARP) ?? 0;
    return v >= PAST_EXPERIENCE && v < COMPLETED && !elsewhere(sdk);
}
// The island and its caves, by map square. Its first screens open wherever the account stands.
const ISLAND = { x: [3008, 3199], y: [[3008, 3135], [9408, 9535]] };
/** Past those screens and off the island: a step left behind (an account set up with its quests done), and no Gielinor Guide to go to. */
function elsewhere(sdk) {
    let at = null;
    try { at = sdk.client.read.location?.(sdk.client.read.self()); } catch { return false; }
    if (!at || at.x >= 6400 || sdk.client.read.isInterfaceOpen?.(DESIGNER) || sdk.client.read.isInterfaceOpen?.(EXPERIENCE) || (sdk.client.read.getVarp?.(TUTORIAL_VARP) ?? 0) <= GIELINOR_TALK) return false;
    return !(at.x >= ISLAND.x[0] && at.x <= ISLAND.x[1] && ISLAND.y.some(([from, to]) => at.y >= from && at.y <= to));
}

/**
 * Answers the first-login screens. `sdk` is the flat client SDK (reads and writes), `actions` its actions (skipTutorial, talkTo,
 * waitForTicks). Returns null when there is nothing to do, else { done, steps, why? }.
 */
async function firstLogin(sdk, actions, { seed = 0, turns = 60 } = {}) {
    if (!pending(sdk)) return null;
    const steps = [];
    const wait = n => (actions.waitForTicks ?? sdk.client.actions.waitForTicks)(n);
    const note = s => { if (steps.at(-1) !== s) steps.push(s); };
    for (let turn = 0; turn < turns; turn++) {
        const progress = sdk.client.read.getVarp?.(TUTORIAL_VARP) ?? 0;
        if (progress >= COMPLETED || progress < PAST_EXPERIENCE) {
            try { await actions.dismissBlockingUI?.(); } catch { /* the welcome box and quest scroll: best effort */ }
            return { done: true, steps };
        }
        if (sdk.client.read.isInterfaceOpen?.(DESIGNER)) {
            note("design");
            await actions.skipTutorial({ randomizeAppearance: true });
            continue;
        }
        if (sdk.client.read.isInterfaceOpen?.(EXPERIENCE)) {
            const answer = experienceOf(seed);
            note("experience: " + answer);
            sdk.client.write.send({ type: "dialogue_continue", widgetId: EXPERIENCE_ANSWERS, childIndex: ANSWERS[answer] });
            await wait(2);
            continue;
        }
        const dialog = sdk.client.read.getDialog?.() ?? null;
        const options = (dialog?.options ?? []).map(clean);
        const pick = options.findIndex(o => /^yes, skip$/i.test(o));
        const decline = options.findIndex(o => /^no, thanks\.?$/i.test(o));
        if (pick >= 0 || decline >= 0) {
            note(pick >= 0 ? "skip the island" : "not an Ironman");
            sdk.client.write.clickDialog(pick >= 0 ? pick : decline);
            await wait(2);
            continue;
        }
        if (dialog) {
            sdk.client.write.continueDialog?.();
            await wait(1);
            continue;
        }
        if (progress === GIELINOR_TALK) {
            note("talk to the Gielinor Guide");
            let talked = null;
            try { talked = await actions.talkTo(/^Gielinor Guide$/i, { timeoutTicks: 30 }); } catch (error) { talked = { success: false, message: String(error?.message ?? error) }; }
            if (!talked?.success) await wait(3);
            continue;
        }
        if (progress === PAST_EXPERIENCE) { await wait(2); continue; } // the screen opens once the design is confirmed
        // Past the Gielinor Guide (an island in progress): the skip is offered only by him, so it cannot be skipped from here.
        return { done: false, steps, why: "Tutorial Island in progress (step " + progress + "); only the Gielinor Guide offers the skip" };
    }
    return { done: false, steps, why: "still on the first-login screens after " + turns + " turns (step " + (sdk.client.read.getVarp?.(TUTORIAL_VARP) ?? "?") + ")" };
}

const Journal = require("./Journal.LivingPlayer");
const RETRY_FIRST_TICKS = 50, RETRY_MAX_TICKS = 1000; // about 30 s, then doubling, to at most 10 minutes

/**
 * After a first login that did not finish: the journal with it as a give-up (the same one again counted on one entry, so the panel's
 * troubleshooting shows it once with how often), and how long to wait before the next run tries again (longer each time, capped), so a
 * bot that cannot get through does not retry every minute unseen (seen live: 25 bots stood at the Gielinor Guide for 8 minutes).
 */
function afterFailure(life = {}, first, { now = Date.now(), at = null } = {}) {
    if (!first || first.done) return { journal: life.journal ?? [], waitTicks: 0 };
    const { journal } = Journal.record(life, {
        step: { do: "onboarding" }, result: { goal: { session: "onboarding" } }, stop: first.why ?? "first login not finished", snaps: { after: { at } }, now,
    });
    const times = journal.at(-1)?.times ?? 1;
    return { journal, waitTicks: Math.min(RETRY_MAX_TICKS, RETRY_FIRST_TICKS * 2 ** Math.min(times - 1, 10)) };
}

module.exports = { firstLogin, pending, afterFailure, experienceOf, TUTORIAL_VARP, ANSWERS };
