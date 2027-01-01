"use strict";

// The server's side of the client plugin "Living Player Panel": it asks over the client's plugin channel, and is answered only while
// the player asking is an administrator or above. The rank is read again for every message; what the client says of itself counts for
// nothing. The panel's buttons go through the same words as ::living (Town), so neither can do what the other cannot.
const Settings = require("./Settings.LivingPlayer");

const CHANNEL = "living-player-panel";
const PAGE = 25, RECENT = 8;
const short = (text, most = 120) => (text == null ? null : String(text).slice(0, most));

/** A step in a few words: what it does and to what (a target may be a search pattern). */
function inWords(step) {
    if (!step) return null;
    const what = step.questName ?? step.target ?? step.item ?? (Array.isArray(step.items) ? step.items.slice(0, 3).join(", ") : null) ?? step.skill;
    return [step.do, what && String(what).replace(/\(\?:|[\\^$()?]/g, "").replace(/\|/g, " or ")].filter(Boolean).join(" ");
}

const row = ([name, now]) => ({ name, doing: short(now?.doing, 40), step: short(now?.step, 80), total: now?.total ?? null });
function list({ from, find }) {
    const part = typeof find === "string" ? find.trim().toLowerCase().slice(0, 20) : "";
    const all = Settings.everyone().filter(([name]) => name.toLowerCase().includes(part)).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
    const start = Number.isInteger(from) && from > 0 ? Math.min(from, Math.max(0, all.length - 1)) : 0;
    return { type: "list", from: start, of: all.length, rows: all.slice(start, start + PAGE).map(row) };
}
function one({ name }) {
    const now = Settings.everyone().find(([other]) => other === name)?.[1];
    if (!now) return { type: "gone", name: short(name, 20) };
    return { type: "one", ...row([name, now]), why: short(now.why), went: short(now.went, 20), at: now.at ?? null, combat: now.combat ?? null, quests: now.quests ?? null, goal: short(now.goal, 80),
        recent: (now.journal ?? []).slice(-RECENT).reverse().map(e => ({ at: e.at, text: short(e.text) })) };
}

/** `say(words)` runs ::living's words and gives what it answers; `state()` how the group is. */
function register(api, { say, state }) {
    const status = () => ({ type: "status", ...state(), memory: Math.round(process.memoryUsage().rss / 1048576) });
    const settings = () => ({ type: "settings", rows: Settings.listed() });
    const answers = {
        settings: () => [settings()],
        status: () => [status()], list: data => [list(data)], one: data => [one(data)],
        do: ({ words }) => (Array.isArray(words) && words.length > 0 && words.length <= 2 && words.every(w => typeof w === "string" && w.length < 20) ? [{ type: "said", text: short(say(words), 240) }, status()] : []),
    };
    api.onCustomEvent("network:plugin-message", event => {
        if (event.channel !== CHANNEL) return;
        event.handled = true;
        const type = event.data?.type;
        const replies = !api.core.PlayerRights.hasAdminRights(event.player) ? [{ type: "refused" }] : Object.hasOwn(answers, type) ? answers[type](event.data) : [];
        for (const reply of replies) event.player.getSession().sendClientPacket(api.core.encodePluginMessage(CHANNEL, reply));
    });
}

module.exports = { CHANNEL, PAGE, inWords, register };
