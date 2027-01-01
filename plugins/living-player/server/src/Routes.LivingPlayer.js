"use strict";

// The routes one character has asked for, remembered as a player remembers a closed road. The planner (sdk.client.actions.planRoute) spreads
// a search over game ticks, within a share all bots have of each; a search that finds nothing is the dearest there is (seconds), so it
// is not repeated for a while. The memory is the character's own (`memory()`, kept in its script state): what one could not find
// says nothing of another's way, whose quests, items and levels are its own.
const { bagItems } = require("./Bag.LivingPlayer");

const FAILED_MS = 10 * 60 * 1000;   // a route that was not there: from the same 8x8 area, with the same options
const PLANNED_MS = 60 * 1000;       // a route it planned: from the same tile, so ranking the same few banks searches each once
// A destination with no route from two different areas (64x64 regions: two corners of one rooftop are one place) is cut off from everywhere
// it walks (the Tutorial Island bank: 21 s a search, again from each new area; seen live). Only "no-route" counts, not
// "needs-requirements" (a quest may open it), and not the search limit.
const DEAD_END_MS = 60 * 60 * 1000, DEAD_END_AREAS = 2;
// A search that took LONG_MS and found nothing (no way, or the planner's limit first) is not made again from the same region for LONG_FOR,
// with that reach or a nearer one. The answer stays what it was: a limit is still "unsure".
const LONG_MS = 15000, LONG_FOR = 30 * 60 * 1000;
// A gate on the way (a toll, a guild door, a quest's boat): "needs-requirements" from one region to one place holds from anywhere near and
// with any reach. Kept by the destination tile, not a block: a guild's block also holds the tiles outside its door.
const GATED_MS = 30 * 60 * 1000;
const MOST = { failed: 500, deadEnds: 200, long: 100, gated: 300, planned: 40 };

/** One character's memory of routes. */
const memory = () => ({ failed: new Map(), deadEnds: new Map(), long: new Map(), gated: new Map(), planned: new Map() });

function put(memory, kind, key, value) {
    const map = memory[kind];
    map.delete(key);
    map.set(key, value);
    if (map.size > MOST[kind]) map.delete(map.keys().next().value);
}

// What a gate asked for and this player lacked, by kind (the planner's `needs[].unmet`: "items X=1", "quest X", "varbit ...", else a
// skill), stamped with what the player has of those kinds (`means`): a gate remembered for want of a pass is asked again once the bag
// changes, one for want of a level once a level does, one for want of a varbit or varp once that one changes.
const kindsOf = result => [...new Set((result?.needs ?? []).flatMap(n => n?.unmet ?? []).map(u => /^items /.test(u) ? "items" : /^quest /.test(u) ? "quests" : /^var(bit|p) /.test(u) ? "vars" : "skills"))].sort();
// The varbits and varps a gate asked for, each with its value now; null when one cannot be read (two such answers prove nothing).
function varsOf(result, value) {
    const asked = [...new Set((result.needs ?? []).flatMap(n => n?.unmet ?? []).map(u => /^var(?:bit|p) \d+/.exec(u)?.[0]).filter(Boolean))].sort();
    const now = asked.map(v => { try { return value(...v.split(" ")) ?? null; } catch { return null; } });
    return now.includes(null) ? null : asked.map((v, i) => v + ":" + now[i]).join(",");
}
// Null: what it asked for cannot be seen, so the answer is not remembered.
function stampOf(result, means) {
    if (result?.result !== "needs-requirements" || !means) return "";
    const kinds = kindsOf(result), vars = kinds.includes("vars") ? varsOf(result, means.value) : "";
    return vars === null ? null : kinds.map(k => k + "=" + (k === "vars" ? vars : means[k]())).join(";");
}

/** What it has that a gate may ask for. Items by name, with the count only for coins (a toll): one more log in the bag is no new means. */
const meansOf = sdk => {
    const { read } = sdk.client;
    return {
        items: () => [...new Set([...bagItems(sdk), ...read.getEquipment()].filter(i => i?.name).map(i => /^coins$/i.test(i.name) ? "Coins x" + (i.amount ?? 1) : i.name))].sort().join("|"),
        skills: () => read.getSkills().map(s => s?.level ?? 0).join(","),
        quests: () => String((read.getQuestHelper()?.catalog?.quests ?? []).filter(q => /COMPLETE|FINISHED/i.test(q?.status ?? "")).length),
        value: (kind, id) => kind === "varp" ? read.getVarp(Number(id)) : read.getVarbit(Number(id)),
    };
};

/**
 * The route planner of one character, to await: `plan(x, y, z, options)`, `search` with its `memory`. `here()` is the tile it stands on,
 * `means` what it has (meansOf). `stats` counts what was searched and what was remembered.
 */
function remembering({ search, memory, here, means = null, now = Date.now }) {
    const stats = { searched: 0, failed: 0, remembered: 0, reused: 0, ms: 0 };
    const live = (kind, key) => { const known = memory[kind].get(key); return known && known.until > now() ? known : null; };
    const plan = async (x, y, z, options = {}) => {
        const from = here() ?? {}, tile = x + "," + y + "," + (z ?? 0), asked = tile + ":" + JSON.stringify(options), level = "," + (from.z ?? 0) + ">";
        const area = (from.x >> 6) + "," + (from.y >> 6), place = area + level + tile;
        const near = (from.x >> 3) + "," + (from.y >> 3) + level + asked, exact = Number.isFinite(from.x) ? from.x + "," + from.y + level + asked : null;
        const { reach, exact: onIt, ...rest } = options, tiles = Object.keys(rest).length ? null : onIt ? 0 : reach ?? 1;
        const same = known => known && known.stamp === stampOf(known.result, means) ? known.result : null;
        const long = live("long", place);
        const known = same(live("failed", near)) ?? (live("deadEnds", asked)?.areas.size >= DEAD_END_AREAS ? { result: "no-route" } : null)
            ?? same(live("gated", place)) ?? (long && tiles !== null && long.reach >= tiles ? long.result : null);
        if (known) { stats.remembered += 1; return known; }
        const had = exact && live("planned", exact);
        if (had) { stats.reused += 1; return had.result; }

        const started = now(), result = await search(x, y, z, options), took = now() - started;
        stats.searched += 1;
        stats.ms += took;
        if (result?.result === "planned") { if (exact) put(memory, "planned", exact, { result, until: now() + PLANNED_MS }); return result; }
        if (result?.result === "no-route" && tiles !== null && took >= LONG_MS) put(memory, "long", place, { result, reach: Math.max(tiles, long?.reach ?? 0), until: now() + LONG_FOR });
        // A search its limit stopped is unknown, not a failure.
        if (!result || result.reason === "search-limit") return result;
        stats.failed += 1;
        // The last few it could not reach, for the result (which destinations fail, from where, and how long each took).
        stats.misses = [...(stats.misses ?? []), (from.x ?? "?") + "," + (from.y ?? "?") + level + tile + " " + result.result + " " + took + "ms"].slice(-6);
        if (result.result === "no-route" && !result.reason) put(memory, "deadEnds", asked, { areas: new Set([...(live("deadEnds", asked)?.areas ?? []), area]), until: now() + DEAD_END_MS });
        const stamp = stampOf(result, means);
        if (stamp === null) return result;
        if (result.result === "needs-requirements") put(memory, "gated", place, { result, stamp, until: now() + GATED_MS });
        put(memory, "failed", near, { result, stamp, until: now() + FAILED_MS });
        return result;
    };
    return Object.assign(plan, { stats });
}

/** The planner for this character. walkTo takes no charter ship unless told to, so neither does a plan (seen live: the way to Keldagrim). */
const planner = (sdk, memory) => remembering({
    search: (x, y, z, options) => sdk.client.actions.planRoute(x, y, z, { avoid: ["charter_ships"], ...options }),
    memory, means: meansOf(sdk), here: () => sdk.client.read.location(sdk.client.read.self()),
});

module.exports = { memory, planner, remembering, FAILED_MS, PLANNED_MS, GATED_MS, DEAD_END_MS };
