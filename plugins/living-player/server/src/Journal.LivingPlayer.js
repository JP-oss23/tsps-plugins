"use strict";

// The character's own record of what happened to it: level-ups, purchases, sales, first catches and why it gave something up, plus the
// shop prices it has seen. Bounded (the newest entries win) and pure: the plugin passes what it observed before and after a step.
const KEEP = 40;      // journal entries
const PRICES = 60;    // items with a remembered price
const STALE = 24 * 60 * 60 * 1000; // a price seen more than a day ago is still a guess, but a stale one

const lower = s => String(s ?? "").toLowerCase();

// Where the bot stood when an entry happened, from its snapshot; absent when no position is known.
function pos(at) {
    return Number.isFinite(at?.x) && Number.isFinite(at?.y) ? { where: { x: at.x, y: at.y, z: Number.isFinite(at.z) ? at.z : 0 } } : {};
}

function entry(now, kind, text, extra = {}) {
    return { at: now, kind, text, ...extra };
}

/**
 * The journal and prices after one step. levels: { before: {skill: level}, after }; snaps: Activity snapshots before and after;
 * step/result/verdict: what was done and how it went; stop: why the run gave up, if it did.
 */
function record(life = {}, { step, result = {}, verdict, levels = {}, snaps = {}, stop = null, now = Date.now() }) {
    const journal = [...(life.journal ?? [])];
    const prices = { ...(life.prices ?? {}) };
    for (const [skill, level] of Object.entries(levels.after ?? {})) {
        const was = levels.before?.[skill];
        if (was != null && level > was) journal.push(entry(now, "level", skill + " " + level, { skill, level }));
    }
    const diff = name => (snaps.after?.items?.[lower(name)] ?? 0) - (snaps.before?.items?.[lower(name)] ?? 0);
    if (step?.do === "buy" && verdict?.status === "SUCCESS") {
        const got = diff(step.item), paid = -(verdict.gained?.coins ?? 0);
        journal.push(entry(now, "bought", "bought " + got + " " + step.item + " for " + paid, { item: step.item, paid }));
    }
    if (step?.do === "buy" && result.price != null) {
        const p = prices[lower(step.item)] ?? {};
        prices[lower(step.item)] = { ...p, buy: result.price, where: result.keeper ?? p.where ?? null, seen: now, times: (p.times ?? 0) + 1 };
    }
    if (step?.do === "sell" && verdict?.status === "SUCCESS") {
        for (const name of step.items ?? []) {
            const sold = -diff(name);
            if (sold <= 0) continue;
            const each = Math.round((verdict.gained.coins / sold) * 10) / 10;
            const p = prices[lower(name)] ?? {};
            prices[lower(name)] = { ...p, sell: each, where: result.keeper ?? p.where ?? null, seen: now, times: (p.times ?? 0) + 1 };
            journal.push(entry(now, "sold", "sold " + sold + " " + name + " for " + verdict.gained.coins, { item: name, coins: verdict.gained.coins }));
        }
    }
    if (step?.do === "fish" || step?.do === "cook") {
        const known = new Set(journal.filter(e => e.kind === "first").map(e => lower(e.item)));
        for (const [name, n] of Object.entries(snaps.after?.items ?? {})) {
            if (n > (snaps.before?.items?.[name] ?? 0) && /^raw |^(shrimps|anchovies|sardine|herring|trout|salmon|tuna|lobster|swordfish)$/.test(name) && !known.has(name)) {
                journal.push(entry(now, "first", "first " + name, { item: name }));
            }
        }
    }
    // Cornered (fleeing got nowhere) is the danger's, not the activity's: noted, but not as giving the activity up (seen live:
    // Roofer, attacked and unable to get away, "abandoned" smithing, combat and firemaking in six seconds).
    if (stop && step?.do === "flee") journal.push(entry(now, "cornered", stop, pos(snaps.after?.at)));
    else if (stop) {
        const activity = result?.goal?.session ?? step?.skill ?? (step?.do === "fish" ? "fishing" : step?.do ?? null);
        // The same give-up again is counted on the last entry (since `first`, latest `at`), not written again: an idling bot once wrote
        // one every 70 s and pushed every real memory out of the journal (seen live).
        const last = journal.at(-1);
        if (last?.kind === "abandoned" && last.text === stop && last.activity === activity) {
            journal[journal.length - 1] = { ...last, at: now, first: last.first ?? last.at, times: (last.times ?? 1) + 1, ...pos(snaps.after?.at) };
        } else journal.push(entry(now, "abandoned", stop, { activity, ...pos(snaps.after?.at) }));
    }
    // Keep the newest prices, and the newest journal entries.
    const kept = Object.entries(prices).sort((a, b) => (b[1].seen ?? 0) - (a[1].seen ?? 0)).slice(0, PRICES);
    return { journal: journal.slice(-KEEP), prices: Object.fromEntries(kept) };
}

/** A remembered price with how much to trust it: `{ buy, sell, confidence: "fresh" | "stale" | "none" }`. */
function priceOf(life, name, now = Date.now()) {
    const p = life?.prices?.[lower(name)];
    if (!p) return { confidence: "none" };
    return { ...p, confidence: now - (p.seen ?? 0) > STALE ? "stale" : "fresh" };
}

/** Why it last gave up on an activity, if that was recent: a reason to try something else first. */
function recentlyAbandoned(life, activity, now = Date.now(), within = 30 * 60 * 1000) {
    return (life?.journal ?? []).filter(e => e.kind === "abandoned" && e.activity === activity && now - e.at < within).at(-1) ?? null;
}

module.exports = { record, priceOf, recentlyAbandoned, KEEP, PRICES };
