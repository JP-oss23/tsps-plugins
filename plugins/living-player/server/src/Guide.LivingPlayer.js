"use strict";

// The Quest Helper panel of one character: asking it for a quest's guide, and shutting it. The server holds a guide (some megabytes, 128 at
// most) for as long as its panel is open, or half an hour.

/** The guide for a quest with two sides (Shield of Arrav): the gang it is in or asked to join (varps 145 and 146), else half of them each, by name. */
function guideOf(key, varp, name) {
    if (key !== "shield_of_arrav") return null;
    const blackArm = varp(146) >= 2 || (varp(145) < 8 && [...String(name)].reduce((n, c) => n + c.charCodeAt(0), 0) % 2 === 0);
    return blackArm ? "SHIELD_OF_ARRAV_BLACK_ARM_GANG" : "SHIELD_OF_ARRAV_PHOENIX_GANG";
}

/** `{ ask, close }` for the run of one character. */
function guide(sdk) {
    const { read, write, actions } = sdk.client;
    let panel = null; // "open" once a guide was asked for, "shut" after close
    // The SDK's own ask does not know the panel was shut: its first answer after that is "Select a quest before evaluating", and it selects
    // it on the next.
    const ask = async (key, options = {}) => {
        const variant = guideOf(key, id => read.getVarp(id) ?? 0, read.getPlayer()?.name), again = panel === "shut";
        const go = () => actions.questHelper(key, variant ? { variant, ...options } : options);
        panel = "open";
        const answer = await go();
        return again && !answer?.success && /select a quest/i.test(String(answer?.message ?? "")) ? go() : answer;
    };
    // Shuts it, as a player does who is done with a quest. Not when the newest answer is another session's: that is the player's own panel.
    const close = () => {
        if (panel !== "open") return;
        panel = "shut";
        const { catalog, results = [], error } = read.getQuestHelper() ?? {};
        const newest = [catalog, ...results, error].filter(m => m?.session).reduce((a, m) => !a || (m.tick ?? 0) >= (a.tick ?? 0) ? m : a, null);
        if (String(newest?.session ?? "").startsWith("sdk-")) write.questHelper({ type: "close", protocol: 1, session: newest.session });
    };
    return { ask, close };
}

module.exports = { guide };
